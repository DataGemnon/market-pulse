import type Anthropic from '@anthropic-ai/sdk';
import { looksFrench } from '@/lib/language';
import type { AssetFlag, Shock } from './detect';

/**
 * Turning a detected shock into an explanation: Claude searches the web for
 * the cause, and a deterministic reading of the cross-asset pattern is always
 * available, even without AI.
 */

export type ShockSource = { title: string; url: string };

export type ShockExplanation = {
    status: 'ok' | 'ai_unavailable' | 'error';
    cause: string;
    confidence: 'confirmed' | 'probable' | 'uncertain';
    lesson: string; // why this kind of event moves these assets
    channels: { segment: string; effect: string }[];
    sources: ShockSource[];
    pattern: string;
    generatedAt: string;
};

const parisTime = (t: number) =>
    new Date(t * 1000).toLocaleString('en-GB', { timeZone: 'Europe/Paris', dateStyle: 'long', timeStyle: 'short' });

const signed = (pct: number) => `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%`;

/** Shocks stored before the app switched to English carry French confidence labels. */
export function normalizeConfidence(value: unknown): ShockExplanation['confidence'] {
    if (value === 'confirmed' || value === 'confirmée') return 'confirmed';
    if (value === 'probable') return 'probable';
    return 'uncertain';
}

/** Old French explanations are replaced by the English fallback rather than shown. */
export function englishOnly(shock: Shock, explanation: ShockExplanation): ShockExplanation {
    const text = [explanation.cause, explanation.lesson, ...explanation.channels.map(c => `${c.segment} ${c.effect}`)].join(' ');
    return looksFrench(text) ? fallbackExplanation(shock, explanation.status === 'ok' ? 'error' : explanation.status) : explanation;
}

function moveOf(assets: AssetFlag[], symbol: string): number | null {
    return assets.find(asset => asset.symbol === symbol)?.movePct ?? null;
}

/** Reads the cross-asset signature of a shock, the way a desk would at first glance. */
export function describePattern(assets: AssetFlag[]): string {
    const equities = ['SPY.US', 'QQQ.US', 'EXW1.XETRA']
        .map(symbol => moveOf(assets, symbol))
        .filter((m): m is number => m !== null);
    const equity = equities.length > 0 ? equities.reduce((a, b) => a + b, 0) / equities.length : null;
    const gold = moveOf(assets, 'XAUUSD.FOREX');
    const usdJpy = moveOf(assets, 'USDJPY.FOREX');
    const eurUsd = moveOf(assets, 'EURUSD.FOREX');
    const dollarDown = (eurUsd !== null && eurUsd > 0) || (usdJpy !== null && usdJpy < 0);
    const dollarUp = (eurUsd !== null && eurUsd < 0) || (usdJpy !== null && usdJpy > 0);

    if (equity !== null && equity < 0 && gold !== null && gold > 0 && dollarDown) {
        return "Stocks down, gold up, dollar down: investors are doubting US assets themselves (politics, the Fed, debt), not just growth.";
    }
    if (equity !== null && equity < 0 && (gold ?? 0) >= 0 && usdJpy !== null && usdJpy < 0) {
        return 'Stocks down, yen and gold in demand: a classic flight to safe havens ("risk-off").';
    }
    if (equity !== null && equity < 0 && dollarUp) {
        return "Stocks down and dollar up: the market expects US rates to be higher or to stay high for longer, which weighs on stock valuations.";
    }
    if (equity !== null && equity > 0 && dollarDown) {
        return "Stocks up and dollar down: the market expects easing (rate cuts, de-escalation), which favors risky assets.";
    }
    if (equity !== null && equity > 0 && usdJpy !== null && usdJpy > 0) {
        return "Stocks up, yen down: risk appetite is back ('risk-on') and safe havens are being sold.";
    }
    const onlyEquities = equity !== null && gold === null && eurUsd === null && usdJpy === null;
    if (onlyEquities) {
        return equity > 0
            ? "Sharp rise in stocks with no reaction in currencies or gold: more likely stock-specific news (a heavyweight's earnings, hopes for a sector) than a macro shock."
            : "Sharp drop in stocks with no reaction in currencies or gold: more likely stock-specific news (a heavyweight's earnings, worries about a sector) than a macro shock.";
    }
    if (equity === null && gold !== null) {
        return "Move concentrated in gold and currencies: a macro or geopolitical shock that stocks have not priced in yet (markets closed or delayed data).";
    }
    return 'Simultaneous move across several asset classes: the market is pricing in a single event.';
}

export function fallbackExplanation(shock: Shock, status: ShockExplanation['status']): ShockExplanation {
    return {
        status,
        cause: 'Cause not identified yet',
        confidence: 'uncertain',
        lesson: describePattern(shock.assets),
        channels: [],
        sources: [],
        pattern: describePattern(shock.assets),
        generatedAt: new Date().toISOString(),
    };
}

export function buildShockPrompt(shock: Shock, noAdviceRule: string): string {
    const moves = shock.assets
        .map(asset => `- ${asset.label}: ${signed(asset.movePct)} in 5 minutes (${Math.abs(asset.zScore).toFixed(1)} times the usual volatility of the previous hour)`)
        .join('\n');
    return `A market shock was just detected on ${parisTime(shock.startedAt)} (Paris time), i.e. ${new Date(shock.startedAt * 1000).toISOString()} UTC.
Measured moves:
${moves}

Your task, for retail investors, in English:
1. Use web search to find the event that triggered this move in the preceding minutes (statement, official post, macro data release, central bank decision, newswire). Prefer primary sources (official website, central bank, statistics office, official account) and major news agencies. If nothing matches the timing, say so.
2. Explain simply why this kind of event moves these assets in this direction.
3. Say which market segments are typically affected and how (e.g. "European exporters", "banks", "tech stocks").

${noAdviceRule}

Answer only with a JSON object, no text around it:
{"cause":"one factual sentence, with the time if known","confidence":"confirmed|probable|uncertain","lesson":"2 to 3 educational sentences","channels":[{"segment":"...","effect":"..."}],"sources":[{"title":"...","url":"..."}]}
Rules: "confirmed" only if a dated source places the event at the time of the shock. At most 4 channels, 3 sources. Never invent a URL.`;
}

/** URLs Claude actually saw in search results; any other URL in its answer is dropped. */
export function searchResultUrls(content: Anthropic.ContentBlock[]): Set<string> {
    const urls = new Set<string>();
    for (const block of content) {
        if (block.type === 'web_search_tool_result' && Array.isArray(block.content)) {
            for (const result of block.content) urls.add(result.url);
        }
    }
    return urls;
}

type RawExplanation = Partial<Pick<ShockExplanation, 'cause' | 'confidence' | 'lesson' | 'channels' | 'sources'>>;

export function sanitizeExplanation(shock: Shock, raw: RawExplanation | null, seenUrls: Set<string>): ShockExplanation {
    if (!raw || typeof raw.cause !== 'string') return fallbackExplanation(shock, 'error');
    const confidence = normalizeConfidence(raw.confidence);
    const sources = (Array.isArray(raw.sources) ? raw.sources : [])
        .filter(source => typeof source?.url === 'string' && seenUrls.has(source.url))
        .slice(0, 3)
        .map(source => ({ title: String(source.title || source.url), url: source.url }));
    return {
        status: 'ok',
        cause: raw.cause.slice(0, 400),
        // Without a verifiable source, "confirmed" is not earned
        confidence: confidence === 'confirmed' && sources.length === 0 ? 'probable' : confidence,
        lesson: String(raw.lesson ?? '').slice(0, 800),
        channels: (Array.isArray(raw.channels) ? raw.channels : [])
            .filter(channel => channel && typeof channel.segment === 'string' && typeof channel.effect === 'string')
            .slice(0, 4),
        sources,
        pattern: describePattern(shock.assets),
        generatedAt: new Date().toISOString(),
    };
}
