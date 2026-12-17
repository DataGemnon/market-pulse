import { describe, expect, it } from 'vitest';
import { cpiActual, nfpActual, parseFredUpdated } from '@/lib/macro/actuals';

describe('macro actual figures from FRED', () => {
    it('computes year-on-year CPI from the latest month and skips missing values', () => {
        const obs = [
            { date: '2026-12-01', value: '.' },
            { date: '2026-11-01', value: '327.0' },
            ...Array.from({ length: 11 }, (_, i) => ({ date: `2026-${String(10 - i).padStart(2, '0')}-01`, value: '320' })).filter(o => !o.date.startsWith('2026-00')),
            { date: '2025-11-01', value: '318.0' },
        ];
        expect(cpiActual(obs)).toEqual({ label: 'Inflation 2.8% over one year', period: 'November 2026' });
    });

    it('returns null when the year-ago month is missing', () => {
        expect(cpiActual([{ date: '2026-11-01', value: '327' }])).toBeNull();
    });

    it('computes the monthly payrolls change in thousands', () => {
        expect(nfpActual([{ date: '2026-11-01', value: '160250' }, { date: '2026-10-01', value: '160100' }]))
            .toEqual({ label: '+150k jobs', period: 'November 2026' });
        expect(nfpActual([{ date: '2026-11-01', value: '160000' }, { date: '2026-10-01', value: '160020' }])?.label).toBe('-20k jobs');
    });

    it('parses FRED last_updated with its hour-only offset', () => {
        expect(parseFredUpdated('2026-12-10 07:41:02-06')).toBe(Date.parse('2026-12-10T13:41:02Z'));
    });
});
