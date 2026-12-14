import { describe, expect, it } from 'vitest';
import { buildForYouPrompt, buildWhyPrompt, forYouTone, marketDirection } from '@/lib/brief/prompt';

describe('market brief prompts', () => {
    it('states the direction per zone so the text cannot contradict the numbers', () => {
        const line = marketDirection([{ name: 'S&P 500', changePct: -1.2 }], [{ name: 'CAC 40', changePct: 0.1 }]);
        expect(line).toContain('United States: DOWN');
        expect(line).toContain('Europe: ROUGHLY FLAT');
    });

    it('builds the why prompt with indices, shocks and the no-advice rule', () => {
        const prompt = buildWhyPrompt({
            nowParis: 'Monday 14 December 2026 at 21:00', us: [{ name: 'S&P 500', changePct: -1 }], europe: [{ name: 'CAC 40', changePct: -0.8 }],
            asia: [], sectors: [{ name: 'Financials', changePct: -2 }], shocks: ['strong shock'], macro: [], news: [], noAdviceRule: 'NO ADVICE',
        });
        expect(prompt).toContain('CAC 40 -0.80%');
        expect(prompt).toContain('strong shock');
        expect(prompt).toContain('NO ADVICE');
        expect(prompt).toContain('no clear trigger');
    });

    it('describes the watchlist from measured moves only', () => {
        const why = { status: 'ok' as const, headline: 'Markets are falling', cause: 'Hot inflation print', markets: '', next: '', explanation: 'x', glossary: [], generatedAt: '' };
        const moves = [{ symbol: 'AAPL', name: 'Apple', changePct: -3 }, { symbol: 'MSFT', name: 'Microsoft', changePct: 0.2 }];
        const prompt = buildForYouPrompt({ why, moves, indices: [], noAdviceRule: 'NO ADVICE' });
        expect(prompt.indexOf('Apple')).toBeLessThan(prompt.indexOf('Microsoft'));
        expect(forYouTone(moves)).toBe('negative');
    });
});
