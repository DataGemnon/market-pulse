import type { AssetSpec } from './detect';

/**
 * The multi-asset basket watched for market-wide shocks.
 * US ETFs cover 4am-8pm ET, the Xetra ETF the European session, FX and gold
 * nearly 24/5, bitcoin the weekends.
 */
// Minimum sizes raised on 2026-12-14 after false alerts (S&P 500 -0.33% in 5 min
// on a quiet afternoon). Past real shocks all clear them: tariff pause, CPI 2022,
// Powell report (S&P -0.49%, EUR/USD +0.50%, USD/JPY -0.66%, gold +0.61%).
export const SHOCK_BASKET: AssetSpec[] = [
    { symbol: 'SPY.US', label: 'S&P 500', kind: 'equity', group: 'us-equity', minMovePct: 0.45, soloMovePct: 1.2 },
    { symbol: 'QQQ.US', label: 'Nasdaq 100', kind: 'equity', group: 'us-equity', minMovePct: 0.45, soloMovePct: 1.2 },
    { symbol: 'EXW1.XETRA', label: 'Euro Stoxx 50', kind: 'equity', group: 'eu-equity', minMovePct: 0.45, soloMovePct: 1.2 },
    { symbol: 'EURUSD.FOREX', label: 'EUR/USD', kind: 'fx', group: 'dollar', minMovePct: 0.3, soloMovePct: 0.7 },
    { symbol: 'USDJPY.FOREX', label: 'USD/JPY', kind: 'fx', group: 'dollar', minMovePct: 0.3, soloMovePct: 0.8 },
    { symbol: 'XAUUSD.FOREX', label: 'Gold', kind: 'commodity', group: 'gold', minMovePct: 0.4, soloMovePct: 1.2 },
    { symbol: 'BTC-USD.CC', label: 'Bitcoin', kind: 'crypto', group: 'crypto', minMovePct: 1.5, soloMovePct: 4 },
];

/** Benchmark used to measure a stock's sensitivity during a shock. */
export function benchmarkFor(appSymbol: string): { symbol: string; label: string } {
    const isUS = !/\.[A-Za-z]{1,5}$/.test(appSymbol);
    return isUS ? { symbol: 'SPY.US', label: 'S&P 500' } : { symbol: 'EXW1.XETRA', label: 'Euro Stoxx 50' };
}
