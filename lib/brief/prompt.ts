/**
 * Prompts of the market brief (pure, testable). Two parts:
 * - "why": why the main indices move today, the same text for everyone;
 * - "forYou": what it means for the reader's watchlist, from measured moves only.
 */

export type IndexMove = { name: string; changePct: number };
export type NewsLine = { title: string; source: string; publishedAt: string; text: string };
export type StockMove = { symbol: string; name: string; changePct: number };

export type MarketBriefWhy = {
    status: 'ok' | 'ai_unavailable' | 'error';
    headline: string;      // one short line: direction and main cause
    explanation: string;   // 2 to 3 sentences in plain English
    watch: string;         // one thing worth following next, never an action to take
    generatedAt: string;
};

export type MarketBriefForYou = {
    status: 'ok' | 'ai_unavailable' | 'error';
    text: string;
    tone: 'positive' | 'negative' | 'mixed';
};

const signed = (value: number) => `${value >= 0 ? '+' : ''}${value.toFixed(2)}%`;

export function describeIndices(indices: IndexMove[]): string {
    return indices.map(i => `${i.name} ${signed(i.changePct)}`).join(' | ') || 'unavailable';
}

/** One unambiguous line the model must stay consistent with. */
export function marketDirection(us: IndexMove[], europe: IndexMove[]): string {
    const avg = (list: IndexMove[]) => (list.length ? list.reduce((s, i) => s + i.changePct, 0) / list.length : null);
    const label = (value: number | null, zone: string) =>
        value === null ? `${zone}: no data`
            : value > 0.4 ? `${zone}: UP (${signed(value)} on average)`
                : value < -0.4 ? `${zone}: DOWN (${signed(value)} on average)`
                    : `${zone}: ROUGHLY FLAT (${signed(value)} on average)`;
    return `${label(avg(us), 'United States')}; ${label(avg(europe), 'Europe')}`;
}

export function buildWhyPrompt(input: {
    nowParis: string;
    us: IndexMove[];
    europe: IndexMove[];
    asia: IndexMove[];
    sectors: IndexMove[];
    shocks: string[];
    macro: string[];
    news: NewsLine[];
    noAdviceRule: string;
}): string {
    const topSectors = [...input.sectors].sort((a, b) => Math.abs(b.changePct) - Math.abs(a.changePct)).slice(0, 4);
    const news = input.news.map((n, i) => `[${i + 1}] ${n.source}, ${n.publishedAt}\n${n.title}\n${n.text}`).join('\n\n');
    return `You write the market update of an app for beginner retail investors, in English.
It is ${input.nowParis} (Paris time).

LIVE NUMBERS (they are the ground truth; your text must be consistent with them):
${marketDirection(input.us, input.europe)}
United States: ${describeIndices(input.us)}
Europe: ${describeIndices(input.europe)}
Asia: ${describeIndices(input.asia)}
Biggest-moving US sectors: ${describeIndices(topSectors)}

MARKET SHOCKS DETECTED (last 24 h):
${input.shocks.length ? input.shocks.join('\n') : 'none'}

MACRO EVENTS (yesterday, today, tomorrow):
${input.macro.length ? input.macro.join('\n') : 'none'}

NEWS FROM THE LAST 24 H (to find WHY markets move):
${news || 'none'}

Write a JSON object:
- "headline": one sentence of at most 15 words saying which way markets are going and the main cause.
- "explanation": 2 to 3 simple sentences: what is pushing the indices up or down today (name the specific event: an inflation print, a central bank decision, a big company's earnings, a political statement...), and why it affects prices, explained to someone who has never invested. If Europe and the US diverge, say so.
- "watch": one sentence on the next thing to follow (a data release, a decision, an earnings report), without saying what to do.
Rules:
- If the news gives no clear cause, say so honestly ("no clear trigger") instead of making one up.
- No ETF tickers (say "the Nasdaq", "the S&P 500", not QQQ or SPY). No jargon without an explanation.
- ${input.noAdviceRule}
Answer only with the JSON object {"headline":"...","explanation":"...","watch":"..."}.`;
}

export function forYouTone(moves: StockMove[]): MarketBriefForYou['tone'] {
    const avg = moves.reduce((s, m) => s + m.changePct, 0) / Math.max(moves.length, 1);
    return avg > 0.5 ? 'positive' : avg < -0.5 ? 'negative' : 'mixed';
}

export function buildForYouPrompt(input: { why: MarketBriefWhy; moves: StockMove[]; indices: IndexMove[]; noAdviceRule: string }): string {
    const moves = [...input.moves]
        .sort((a, b) => Math.abs(b.changePct) - Math.abs(a.changePct))
        .map(m => `${m.name || m.symbol} (${m.symbol}) ${signed(m.changePct)}`)
        .join(', ');
    return `Today's market context, already explained to the reader: ${input.why.headline} ${input.why.explanation}
Indices: ${describeIndices(input.indices)}
Today's moves of the stocks the reader follows: ${moves}

Write 2 sentences in plain English, 45 words at most in total, telling them what today's session means for THEIR stocks:
1. How their stocks reacted compared with the market (cite the biggest gaps with their numbers).
2. If a link with today's cause is plausible (sector, country, currency, rates), explain it; otherwise say a company-specific move is possible.
Describe, do not steer: ${input.noAdviceRule}
Answer only with the 2 sentences.`;
}
