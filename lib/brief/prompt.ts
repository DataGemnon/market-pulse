/**
 * Prompts of the market brief (pure, testable). Two parts:
 * - "why": why the main indices move today, the same text for everyone;
 * - "forYou": what it means for the reader's watchlist, from measured moves only.
 */

export type IndexMove = { name: string; changePct: number };
export type NewsLine = { title: string; source: string; publishedAt: string; text: string };
export type StockMove = { symbol: string; name: string; changePct: number };

export type GlossaryEntry = { term: string; meaning: string };

/** Built to be skimmed: a headline and three short bullets; the lesson sits behind "Learn more". */
export type MarketBriefWhy = {
    status: 'ok' | 'ai_unavailable' | 'error';
    headline: string;      // one short line: direction and main cause
    cause: string;         // bullet, at most ~12 words
    markets: string;       // bullet: which markets / sectors are hit, at most ~12 words
    next: string;          // bullet: the next thing to follow, never an action to take
    explanation: string;   // "Learn more": 2 to 3 sentences in plain English
    glossary: GlossaryEntry[]; // "Learn more": jargon used above, explained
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

Readers skim: most will read only the headline and three bullets. Write a JSON object:
- "headline": at most 10 words: which way markets are going and the main cause (e.g. "Wall Street dips, no clear trigger").
- "cause": at most 12 words: the specific event pushing indices today (an inflation print, a central bank decision, a big company's earnings, a political statement...).
- "markets": at most 12 words: which markets or sectors move most, with a number (e.g. "Tech leads the drop, Nasdaq -1.2%; Europe flat").
- "next": at most 12 words: the next thing to follow (a data release, a decision, an earnings report), without saying what to do.
- "explanation": for readers who click "Learn more": 2 to 3 simple sentences on why this event moves prices, for someone who has never invested. If Europe and the US diverge, say so.
- "glossary": 0 to 3 market terms used above that a beginner may not know, each {"term":"...","meaning":"one short sentence"}.
Bullets are fragments, not full sentences: no "Today,", no filler.
Rules:
- If the news gives no clear cause, say so honestly ("no clear trigger") instead of making one up.
- No ETF tickers (say "the Nasdaq", "the S&P 500", not QQQ or SPY). No jargon without an explanation.
- ${input.noAdviceRule}
Answer only with the JSON object {"headline":"...","cause":"...","markets":"...","next":"...","explanation":"...","glossary":[{"term":"...","meaning":"..."}]}.`;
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
    return `Today's market context, already explained to the reader: ${input.why.headline}. ${input.why.cause}.
Indices: ${describeIndices(input.indices)}
Today's moves of the stocks the reader follows: ${moves}

Write ONE line of at most 20 words for a reader who skims, about THEIR stocks: name the one or two biggest moves with their numbers, and compare them with their index: "in line" only within 0.5 point of it, otherwise say they held up better or fell more; link to today's cause (sector, country, currency, rates) only if plausible. Example: "NVDA -2.1%, AAPL +0.4%: in line with the tech-led dip."
Do not start with "Your watchlist". Describe, do not steer: ${input.noAdviceRule}
Answer only with the line.`;
}
