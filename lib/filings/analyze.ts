import 'server-only';
import type Anthropic from '@anthropic-ai/sdk';
import { unstable_cache } from 'next/cache';
import { AI_MODEL, NO_ADVICE_RULE, getAiClient, isAccountProblem, isAiEnabled, parseJsonObject, responseText } from '@/lib/ai';
import { SEC_FETCH_HEADERS } from './service';
import { COVER_PAGE_MAX_CHARS, edgarFolder, htmlToText, pickPressReleaseExhibit } from './document-text';
import { normalizeTone, type FilingAnalysis, type Tone } from './tone';

/**
 * Reads one official document (SEC or AMF) with Claude: a plain-French
 * summary plus the tone of the news for the company (positive, neutral,
 * negative). One analysis per document for every user, cached 30 days, so a
 * page view never triggers a new Claude call for a document already read.
 */

// About 15k tokens: the start of a 10-Q holds the statements and the MD&A.
const MAX_TEXT_CHARS = 60_000;
// Annual reports as PDF can be huge; above this we refuse rather than pay for it.
const MAX_PDF_BYTES = 8 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 15_000;

class DocumentFetchError extends Error {}

async function fetchOk(url: string): Promise<Response> {
    let res: Response;
    try {
        res = await fetch(url, { headers: SEC_FETCH_HEADERS, cache: 'no-store', signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    } catch (error) {
        throw new DocumentFetchError(`GET ${url} failed: ${String(error)}`);
    }
    if (!res.ok) throw new DocumentFetchError(`GET ${url} -> ${res.status}`);
    return res;
}

/**
 * We download the PDF ourselves and send it inline. Letting Claude fetch the
 * URL depended on Anthropic's servers reaching the DILA file host.
 */
async function pdfBlock(url: string): Promise<Anthropic.ContentBlockParam> {
    const res = await fetchOk(url);
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length > MAX_PDF_BYTES) throw new DocumentFetchError(`PDF too large (${bytes.length} bytes)`);
    return { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: bytes.toString('base64') } };
}

/** An 8-K main document is often a cover page: the news is in Exhibit 99.1. */
async function withPressRelease(url: string, text: string): Promise<string> {
    const folder = edgarFolder(url);
    if (!folder || text.length > COVER_PAGE_MAX_CHARS) return text;
    try {
        const index = await (await fetchOk(`${folder}/index.json`)).json();
        const exhibit = pickPressReleaseExhibit(index);
        if (!exhibit) return text;
        const exhibitText = htmlToText(await (await fetchOk(`${folder}/${exhibit}`)).text());
        return `${text}\n\n[Annexe jointe : ${exhibit}]\n${exhibitText}`;
    } catch (error) {
        console.error('8-K exhibit lookup failed:', error);
        return text;
    }
}

async function documentContent(url: string): Promise<Anthropic.ContentBlockParam> {
    if (/\.pdf($|\?)/i.test(url)) return pdfBlock(url);
    const text = await withPressRelease(url, htmlToText(await (await fetchOk(url)).text()));
    if (text.length < 40) throw new DocumentFetchError(`empty document ${url}`);
    const cut = text.length > MAX_TEXT_CHARS;
    return { type: 'text', text: `${cut ? '[Document tronqué : seul le début est fourni]\n' : ''}${text.slice(0, MAX_TEXT_CHARS)}` };
}

const TONE_RULE = `"tone" : "positive", "neutral" ou "negative". C'est la tonalité de la nouvelle pour l'entreprise, au vu du seul document :
- "positive" : le document contient une bonne nouvelle nette pour l'entreprise (résultats en hausse, contrat important, relèvement de perspectives, achat d'actions par un dirigeant…).
- "negative" : il contient une mauvaise nouvelle nette (baisse des résultats, perspectives abaissées, perte, litige, départ subit d'un dirigeant clé, vente massive…).
- "neutral" : document de routine, nouvelle mitigée, ou rien qui permette de trancher. En cas de doute, "neutral".
"toneReason" : une phrase factuelle qui justifie la tonalité avec un élément précis du document.
Ce n'est ni une prévision de cours, ni un objectif de cours, ni une recommandation : ne parle pas de ce que le lecteur devrait faire.`;

async function analyze(url: string, symbol: string, title: string): Promise<FilingAnalysis> {
    const prompt = `Voici une publication officielle de la société ${symbol} (« ${title} »).
Explique-la en français à un investisseur particulier qui découvre la finance. Réponds avec un objet JSON :
- "summary" : ce qui a été publié, en 2 phrases, avec les chiffres clés exacts du document.
- "keyPoints" : 3 à 5 points factuels tirés du document (chiffres, dates, noms).
- "whyItMatters" : 2 phrases sur pourquoi ce type d'information peut compter, de façon générale.
- ${TONE_RULE}
${NO_ADVICE_RULE}
N'utilise que le contenu du document. Si une information manque, ne l'invente pas.
Réponds uniquement avec l'objet JSON {"summary":"...","keyPoints":["..."],"whyItMatters":"...","tone":"...","toneReason":"..."}.`;

    const response = await getAiClient().messages.create({
        model: AI_MODEL,
        // Haiku 5.5 thinks before answering and those tokens count here: keep room
        max_tokens: 4000,
        output_config: { effort: 'low' },
        messages: [{ role: 'user', content: [await documentContent(url), { type: 'text', text: prompt }] }],
    });
    const parsed = parseJsonObject<Record<string, unknown>>(responseText(response.content));
    if (!parsed?.summary) throw new Error(`unparseable answer (stop_reason=${response.stop_reason})`);
    const tone: Tone = normalizeTone(parsed.tone);
    return {
        status: 'ok',
        summary: String(parsed.summary),
        keyPoints: (Array.isArray(parsed.keyPoints) ? parsed.keyPoints : []).map(String).slice(0, 5),
        whyItMatters: String(parsed.whyItMatters ?? ''),
        tone,
        toneReason: String(parsed.toneReason ?? ''),
    };
}

const failed = (status: Exclude<FilingAnalysis['status'], 'ok'>): FilingAnalysis =>
    ({ status, summary: '', keyPoints: [], whyItMatters: '', tone: null, toneReason: '' });

/** Cached analysis of one document. Failures are not cached (they throw inside the cache). */
export async function analyzeFiling(url: string, symbol: string, title: string): Promise<FilingAnalysis> {
    if (!isAiEnabled()) return failed('ai_unavailable');
    try {
        return await unstable_cache(() => analyze(url, symbol, title), ['filing-analysis-v2', url], { revalidate: 30 * 86400 })();
    } catch (error) {
        console.error(`filing analysis failed for ${url}:`, error);
        if (error instanceof DocumentFetchError) return failed('document_unreachable');
        return failed(isAccountProblem(error) ? 'ai_unavailable' : 'error');
    }
}
