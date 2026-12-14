import 'server-only';
import Anthropic from '@anthropic-ai/sdk';

function getClient() {
    const key = process.env.ANTHROPIC_API_KEY;
    if (!key) {
        throw new Error('ANTHROPIC_API_KEY is missing');
    }
    return new Anthropic({ apiKey: key });
}

export interface StockNewsSummary {
    symbol: string;
    summary: string;
    sentiment: 'POSITIVE' | 'NEUTRAL' | 'NEGATIVE';
}

export async function summarizeStockNews(symbol: string, articles: { title: string; source: string; publishedDate: string }[]): Promise<StockNewsSummary> {
    if (articles.length === 0) {
        return {
            symbol,
            summary: 'No recent news available.',
            sentiment: 'NEUTRAL',
        };
    }

    // Deduplicate articles by title similarity (simple check) or just pass top N
    // For now, let's pass the top 10 articles to Claude
    const recentArticles = articles.slice(0, 10);

    const articlesText = recentArticles.map(a => `- [${a.source}] ${a.title}`).join('\n');

    const prompt = `You are a financial news analyst. Summarize the key story for ${symbol} based on these headlines.

Headlines:
${articlesText}

Respond with ONLY a valid JSON object — no markdown, no code fences, no explanation:
{"summary":"One concise sentence (max 20 words) describing the main story.","sentiment":"POSITIVE"}

Rules:
- sentiment must be exactly one of: POSITIVE, NEUTRAL, NEGATIVE
- Do not mention ETF ticker symbols (QQQ, SPY, TLT, GLD, etc.) — say "Nasdaq", "S&P 500", "bond market", "gold" instead
- Write for a beginner investor, plain English only`;

    try {
        const msg = await getClient().messages.create({
            model: 'claude-haiku-4-5',
            max_tokens: 256,
            temperature: 0,
            messages: [{ role: 'user', content: prompt }],
        });

        const raw = msg.content[0].type === 'text' ? msg.content[0].text.trim() : '';

        // Strip markdown code fences if present
        const stripped = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
        const jsonMatch = stripped.match(/\{[\s\S]*\}/);
        if (!jsonMatch) throw new Error(`No JSON found: ${raw.slice(0, 100)}`);

        const result = JSON.parse(jsonMatch[0]);
        return { symbol, summary: result.summary, sentiment: result.sentiment };

    } catch (error) {
        console.error('Error calling Claude API for stock summary:', error);
        return { symbol, summary: 'Unable to analyze news at this time.', sentiment: 'NEUTRAL' };
    }
}
