import 'server-only';
import type Anthropic from '@anthropic-ai/sdk';
import { unstable_cache } from 'next/cache';
import { AI_MODEL, NO_ADVICE_RULE, getAiClient, isAccountProblem, isAiEnabled, parseJsonObject, responseText } from '@/lib/ai';
import { SEC_FETCH_HEADERS } from './service';
import { COVER_PAGE_MAX_CHARS, edgarFolder, htmlToText, pickPressReleaseExhibit } from './document-text';
import { normalizeTone, type FilingAnalysis, type Tone } from './tone';

/**
 * Reads one official document (SEC or AMF) with Claude: a plain-English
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
        return `${text}\n\n[Attached exhibit: ${exhibit}]\n${exhibitText}`;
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
    return { type: 'text', text: `${cut ? '[Document truncated: only the beginning is provided]\n' : ''}${text.slice(0, MAX_TEXT_CHARS)}` };
}

const TONE_RULE = `"tone": "positive", "neutral" or "negative". This is the tone of the news for the company, based on the document alone:
- "positive": the document contains clearly good news for the company (higher results, a major contract, raised outlook, share purchase by an executive...).
- "negative": it contains clearly bad news (lower results, cut outlook, a loss, litigation, sudden departure of a key executive, large sale...).
- "neutral": routine document, mixed news, or nothing that allows a call. When in doubt, "neutral".
"toneReason": one factual sentence that justifies the tone with a specific element of the document.
This is not a price forecast, a price target or a recommendation: do not say what the reader should do.`;

async function analyze(url: string, symbol: string, title: string): Promise<FilingAnalysis> {
    const prompt = `Here is an official filing by ${symbol} ("${title}").
Explain it in English to a retail investor who is new to finance, even if the document is in French. Answer with a JSON object:
- "summary": what was published, in 2 sentences, with the exact key figures from the document.
- "keyPoints": 3 to 5 factual points taken from the document (figures, dates, names).
- "whyItMatters": 2 sentences on why this kind of information can matter, in general terms.
- ${TONE_RULE}
${NO_ADVICE_RULE}
Use only the content of the document. If something is missing, do not make it up.
Answer only with the JSON object {"summary":"...","keyPoints":["..."],"whyItMatters":"...","tone":"...","toneReason":"..."}.`;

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
        return await unstable_cache(() => analyze(url, symbol, title), ['filing-analysis-v3-en', url], { revalidate: 30 * 86400 })();
    } catch (error) {
        console.error(`filing analysis failed for ${url}:`, error);
        if (error instanceof DocumentFetchError) return failed('document_unreachable');
        return failed(isAccountProblem(error) ? 'ai_unavailable' : 'error');
    }
}
