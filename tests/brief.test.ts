import { describe, expect, it } from 'vitest';
import { buildForYouPrompt, buildWhyPrompt, forYouTone, marketDirection } from '@/lib/brief/prompt';

describe('market brief prompts', () => {
    it('states the direction per zone so the text cannot contradict the numbers', () => {
        const line = marketDirection([{ name: 'S&P 500', changePct: -1.2 }], [{ name: 'CAC 40', changePct: 0.1 }]);
        expect(line).toContain('États-Unis : EN BAISSE');
        expect(line).toContain('Europe : QUASI STABLE');
    });

    it('builds the why prompt with indices, shocks and the no-advice rule', () => {
        const prompt = buildWhyPrompt({
            nowParis: 'lundi 14 décembre 2026 à 21:00', us: [{ name: 'S&P 500', changePct: -1 }], europe: [{ name: 'CAC 40', changePct: -0.8 }],
            asia: [], sectors: [{ name: 'Financials', changePct: -2 }], shocks: ['Choc fort'], macro: [], news: [], noAdviceRule: 'PAS DE CONSEIL',
        });
        expect(prompt).toContain('CAC 40 -0.80 %');
        expect(prompt).toContain('Choc fort');
        expect(prompt).toContain('PAS DE CONSEIL');
        expect(prompt).toContain('sans déclencheur net');
    });

    it('describes the watchlist from measured moves only', () => {
        const why = { status: 'ok' as const, headline: 'Les marchés baissent', explanation: 'x', watch: '', generatedAt: '' };
        const moves = [{ symbol: 'AAPL', name: 'Apple', changePct: -3 }, { symbol: 'MSFT', name: 'Microsoft', changePct: 0.2 }];
        const prompt = buildForYouPrompt({ why, moves, indices: [], noAdviceRule: 'PAS DE CONSEIL' });
        expect(prompt.indexOf('Apple')).toBeLessThan(prompt.indexOf('Microsoft'));
        expect(forYouTone(moves)).toBe('negative');
    });
});
