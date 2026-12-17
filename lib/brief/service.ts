import 'server-only';
import { unstable_cache } from 'next/cache';
import { AI_MODEL, NO_ADVICE_RULE, getAiClient, isAccountProblem, isAiEnabled, parseJsonObject, responseText } from '@/lib/ai';
import { getBatchQuotes, getInternationalIndices, getMarketIndices, getMarketNews, getSectorPerformance } from '@/lib/market-data';
import { MACRO_CALENDAR, MACRO_INFO, isReleased } from '@/lib/macro/calendar';
import { listRecentShocks } from '@/lib/shocks/service';
import {
    buildForYouPrompt, buildWhyPrompt, forYouTone,
    type IndexMove, type MarketBriefForYou, type MarketBriefWhy, type NewsLine,
} from './prompt';

/**
 * The merged market brief (formerly "Morning Brief" + "AI Market Briefing" +
 * "What this means for you").
 * Cost control: the "why" part is generated at most once per 30-minute slot
 * for all users; the "for you" part once per slot per distinct watchlist.
 */

const SLOT_SEC = 30 * 60;
const NEWS_MAX_AGE_MS = 24 * 3600 * 1000;
const BROAD_US = ['SPY', 'QQQ', 'DIA', 'IWM'];
// EODHD has almost no index-level news for Europe; large caps carry the macro stories
const EU_BELLWETHERS = ['MC.PA', 'ASML.AS', 'SAP.XETRA', 'TTE.PA', 'SIE.XETRA'];
const EUROPE = new Set(['^FCHI', '^GDAXI', '^FTSE']);

const currentSlot = () => Math.floor(Date.now() / 1000 / SLOT_SEC);

const nowParis = () =>
    new Date().toLocaleString('en-GB', { timeZone: 'Europe/Paris', dateStyle: 'full', timeStyle: 'short' });

const toMove = (i: { name: string; changesPercentage: number }): IndexMove => ({ name: i.name, changePct: i.changesPercentage });

async function recentNews(): Promise<NewsLine[]> {
    const [us, eu] = await Promise.all([
        getMarketNews(20, BROAD_US).catch(() => []),
        getMarketNews(10, EU_BELLWETHERS).catch(() => []),
    ]);
    const cutoff = Date.now() - NEWS_MAX_AGE_MS;
    return [...us, ...eu]
        .filter(n => new Date(n.publishedDate).getTime() >= cutoff && n.title)
        .slice(0, 24)
        .map(n => ({
            title: n.title.replace(/&amp;/g, '&'),
            source: n.site,
            publishedAt: n.publishedDate.slice(0, 16),
            text: (n.text ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300),
        }));
}

async function recentShockLines(): Promise<string[]> {
    try {
        const since = Date.now() / 1000 - 24 * 3600;
        return (await listRecentShocks())
            .filter(s => s.startedAt >= since)
            .slice(0, 3)
            .map(s => {
                const moves = s.assets.map(a => `${a.label} ${a.movePct >= 0 ? '+' : ''}${a.movePct.toFixed(2)}%`).join(', ');
                const cause = s.explanation.status === 'ok' ? ` Cause: ${s.explanation.cause} (${s.explanation.confidence}).` : '';
                return `${s.severity} shock at ${new Date(s.startedAt * 1000).toISOString().slice(0, 16)} UTC: ${moves}.${cause}`;
            });
    } catch {
        return [];
    }
}

function nearbyMacro(): string[] {
    const now = Date.now();
    return MACRO_CALENDAR
        .filter(e => Math.abs(new Date(e.at).getTime() - now) <= 36 * 3600 * 1000)
        .map(e => `${MACRO_INFO[e.type].name}: ${new Date(e.at).toLocaleString('en-GB', { timeZone: 'Europe/Paris', dateStyle: 'medium', timeStyle: 'short' })} (Paris time), ${isReleased(e.at, now) ? 'ALREADY RELEASED: talk about the outcome, never as still expected' : 'not released yet'}`);
}

async function snapshot() {
    const [us, intl, sectors] = await Promise.all([
        getMarketIndices().catch(() => []),
        getInternationalIndices().catch(() => []),
        getSectorPerformance().catch(() => []),
    ]);
    return {
        // Bitcoin sits in the US index strip of the page but is not an equity index
        us: us.filter(i => i.symbol.startsWith('^')).map(toMove),
        europe: intl.filter(i => EUROPE.has(i.symbol)).map(toMove),
        asia: intl.filter(i => !EUROPE.has(i.symbol)).map(toMove),
        sectors: sectors.map(s => ({ name: s.sector, changePct: s.changesPercentage })),
    };
}

async function generateWhy(): Promise<MarketBriefWhy> {
    const [market, news, shocks] = await Promise.all([snapshot(), recentNews(), recentShockLines()]);
    const prompt = buildWhyPrompt({ nowParis: nowParis(), ...market, shocks, macro: nearbyMacro(), news, noAdviceRule: NO_ADVICE_RULE });
    const response = await getAiClient().messages.create({
        model: AI_MODEL,
        max_tokens: 3000,
        output_config: { effort: 'low' },
        messages: [{ role: 'user', content: prompt }],
    });
    const parsed = parseJsonObject<Partial<MarketBriefWhy>>(responseText(response.content));
    // Throwing keeps a failed generation out of the cache
    if (!parsed?.headline || !parsed.cause) throw new Error(`unparseable brief (stop_reason=${response.stop_reason})`);
    const glossary = (Array.isArray(parsed.glossary) ? parsed.glossary : [])
        .filter(g => g && typeof g.term === 'string' && typeof g.meaning === 'string')
        .slice(0, 3);
    return {
        status: 'ok',
        headline: String(parsed.headline),
        cause: String(parsed.cause),
        markets: String(parsed.markets ?? ''),
        next: String(parsed.next ?? ''),
        explanation: String(parsed.explanation ?? ''),
        glossary,
        generatedAt: new Date().toISOString(),
    };
}

const emptyWhy = (status: MarketBriefWhy['status']): MarketBriefWhy =>
    ({ status, headline: '', cause: '', markets: '', next: '', explanation: '', glossary: [], generatedAt: new Date().toISOString() });

export async function getMarketWhy(): Promise<MarketBriefWhy> {
    if (!isAiEnabled()) return emptyWhy('ai_unavailable');
    try {
        return await unstable_cache(generateWhy, ['market-brief-why-v3-skim', String(currentSlot())], { revalidate: SLOT_SEC })();
    } catch (error) {
        console.error('market brief (why) failed:', error);
        return emptyWhy(isAccountProblem(error) ? 'ai_unavailable' : 'error');
    }
}

async function generateForYou(symbols: string[], why: MarketBriefWhy): Promise<MarketBriefForYou | null> {
    const [quotes, us, intl] = await Promise.all([getBatchQuotes(symbols), getMarketIndices().catch(() => []), getInternationalIndices().catch(() => [])]);
    const moves = quotes.map(q => ({ symbol: q.symbol, name: q.name, changePct: q.changesPercentage }));
    if (moves.length === 0) return null;
    const indices = [...us, ...intl].filter(i => i.symbol.startsWith('^')).map(toMove);
    const response = await getAiClient().messages.create({
        model: AI_MODEL,
        max_tokens: 1200,
        output_config: { effort: 'low' },
        messages: [{ role: 'user', content: buildForYouPrompt({ why, moves, indices, noAdviceRule: NO_ADVICE_RULE }) }],
    });
    const text = responseText(response.content);
    if (!text) throw new Error(`empty for-you brief (stop_reason=${response.stop_reason})`);
    return { status: 'ok', text, tone: forYouTone(moves) };
}

export async function getMarketForYou(symbols: string[], why: MarketBriefWhy): Promise<MarketBriefForYou | null> {
    if (symbols.length === 0 || why.status !== 'ok') return null;
    const key = [...symbols].map(s => s.toUpperCase()).sort().join(',');
    try {
        return await unstable_cache(() => generateForYou(symbols, why), ['market-brief-for-you-v3b-skim', String(currentSlot()), key], { revalidate: SLOT_SEC })();
    } catch (error) {
        console.error('market brief (for you) failed:', error);
        return null;
    }
}
