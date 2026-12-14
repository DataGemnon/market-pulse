import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { detectShocks, detectFlags, meetsShockBar, type AssetFlag, type Bar } from '@/lib/shocks/detect';
import { englishOnly } from '@/lib/shocks/explain';
import { looksFrench } from '@/lib/language';
import { SHOCK_BASKET } from '@/lib/shocks/basket';

function loadFixture(name: string): Map<string, Bar[]> {
    const raw = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', `${name}.json`), 'utf8')) as Record<string, [number, number][]>;
    return new Map(Object.entries(raw).map(([symbol, rows]) => [symbol, rows.map(([t, close]) => ({ t, close }))]));
}

const iso = (t: number) => new Date(t * 1000).toISOString().slice(0, 16);

describe('shock detection on real EODHD 1-minute data', () => {
    it('catches the tariff-pause post (2025-04-09, posted 17:18 UTC) within minutes', () => {
        const shocks = detectShocks(loadFixture('tariff-pause-2025-04-09'), SHOCK_BASKET);
        const hit = shocks.find(s => s.startedAt >= Date.UTC(2025, 3, 9, 17, 18) / 1000);
        expect(hit?.severity).toBe('extreme');
        expect(hit).toBeDefined();
        expect(hit!.startedAt - Date.UTC(2025, 3, 9, 17, 18) / 1000).toBeLessThanOrEqual(5 * 60);
        expect(hit!.assets.some(a => a.symbol === 'QQQ.US' && a.movePct > 0)).toBe(true);
    });

    it('catches the hot CPI print (2022-09-13, 12:30 UTC) in the same minutes', () => {
        const shocks = detectShocks(loadFixture('cpi-2022-09-13'), SHOCK_BASKET);
        const hit = shocks.find(s => Math.abs(s.startedAt - Date.UTC(2022, 8, 13, 12, 30) / 1000) <= 5 * 60);
        expect(hit).toBeDefined();
    });

    it('catches the report that Trump might fire Powell (2025-07-16, mid-session)', () => {
        const shocks = detectShocks(loadFixture('powell-report-2025-07-16'), SHOCK_BASKET);
        const hit = shocks.find(s => s.severity !== 'moderate');
        expect(hit).toBeDefined();
        expect(iso(hit!.startedAt)).toBe('2025-07-16T15:16');
        // dollar down, gold up, stocks down: the classic "Fed independence" reaction
        expect(hit!.assets.find(a => a.symbol === 'XAUUSD.FOREX')!.movePct).toBeGreaterThan(0);
        expect(hit!.assets.find(a => a.symbol === 'SPY.US')!.movePct).toBeLessThan(0);
    });

    it('stays quiet on an ordinary session (2025-08-27, 08:00-20:00 UTC)', () => {
        expect(detectShocks(loadFixture('calm-2025-08-27'), SHOCK_BASKET)).toEqual([]);
    });
});

describe('detectFlags', () => {
    const spec = SHOCK_BASKET[0];
    const flat = (n: number, start = 0): Bar[] =>
        Array.from({ length: n }, (_, i) => ({ t: start + i * 60, close: 100 + Math.sin(i) * 0.01 }));

    it('ignores a series without enough history', () => {
        expect(detectFlags(flat(20), spec)).toEqual([]);
    });

    it('flags a sudden 1% drop after a quiet hour', () => {
        const bars = flat(70);
        const last = bars[bars.length - 1];
        bars.push({ t: last.t + 60, close: 99.5 }, { t: last.t + 120, close: 99 });
        const flags = detectFlags(bars, spec);
        expect(flags.length).toBeGreaterThan(0);
        expect(flags[0].movePct).toBeLessThan(-0.3);
    });

    it('does not compare across a data gap', () => {
        const bars = [...flat(70), { t: 70 * 60 + 3600, close: 90 }];
        expect(detectFlags(bars, spec)).toEqual([]);
    });
});

describe('meetsShockBar (the bar for showing a shock)', () => {
    const flag = (symbol: string, movePct: number): AssetFlag => ({ symbol, label: symbol, t: 0, movePct, zScore: 5 });

    it('rejects the false alert seen in production: S&P 500 -0.33% with the Nasdaq', () => {
        expect(meetsShockBar([flag('SPY.US', -0.33), flag('QQQ.US', -0.4)], SHOCK_BASKET)).toBe(false);
    });

    it('does not let S&P 500 and Nasdaq confirm each other', () => {
        expect(meetsShockBar([flag('SPY.US', -0.8), flag('QQQ.US', -1.0)], SHOCK_BASKET)).toBe(false);
    });

    it('does not let the two dollar pairs confirm each other', () => {
        expect(meetsShockBar([flag('EURUSD.FOREX', 0.4), flag('USDJPY.FOREX', -0.5)], SHOCK_BASKET)).toBe(false);
    });

    it('accepts two independent markets moving enough', () => {
        expect(meetsShockBar([flag('SPY.US', -0.5), flag('XAUUSD.FOREX', 0.6)], SHOCK_BASKET)).toBe(true);
    });

    it('accepts one asset beyond its solo size', () => {
        expect(meetsShockBar([flag('QQQ.US', 1.5)], SHOCK_BASKET)).toBe(true);
    });

    it('keeps the past real shocks and drops their small precursors', () => {
        for (const name of ['tariff-pause-2025-04-09', 'cpi-2022-09-13', 'powell-report-2025-07-16']) {
            expect(detectShocks(loadFixture(name), SHOCK_BASKET)).toHaveLength(1);
        }
    });
});

describe('English-only shock explanations', () => {
    const shock = { id: 's', startedAt: 0, endedAt: 0, severity: 'moderate' as const, assets: [] };
    const base = { status: 'ok' as const, confidence: 'probable' as const, channels: [], sources: [], pattern: '', generatedAt: '' };

    it('spots French text and leaves English alone', () => {
        expect(looksFrench('Cause pas encore identifiée')).toBe(true);
        expect(looksFrench('La Fed a surpris le marché avec une hausse')).toBe(true);
        expect(looksFrench('The Fed surprised the market with a hike in the afternoon')).toBe(false);
    });

    it('replaces a stored French explanation with the English fallback', () => {
        const stored = { ...base, cause: 'Cause pas encore identifiée', lesson: 'Les actions baissent.' };
        expect(englishOnly(shock, stored).cause).toBe('Cause not identified yet');
        const english = { ...base, cause: 'Hot CPI print at 8:30 ET', lesson: 'Rates up, stocks down.' };
        expect(englishOnly(shock, english)).toBe(english);
    });
});
