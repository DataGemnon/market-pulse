import 'server-only';
import type { MacroEvent } from './calendar';

/**
 * Actual figures for released US data (CPI, NFP) from FRED (St. Louis Fed,
 * free, official). Rate decisions (Fed, ECB) are left out on purpose: the
 * rate series are dated at the effective date, so on decision day they still
 * show the old rate.
 */

export type FredObservation = { date: string; value: string };
export type MacroActual = { label: string; period: string };

const FRED_URL = 'https://api.stlouisfed.org/fred';
const CACHE_SECONDS = 600;

const monthLabel = (date: string): string =>
    new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' });

const numeric = (observations: FredObservation[]) =>
    observations.filter(o => o.value !== '.' && Number.isFinite(Number(o.value)));

/** Year-on-year CPI from a monthly index, observations sorted newest first. */
export function cpiActual(observations: FredObservation[]): MacroActual | null {
    const rows = numeric(observations);
    const latest = rows[0];
    if (!latest) return null;
    const [y, m] = latest.date.split('-');
    const yearAgo = rows.find(o => o.date === `${Number(y) - 1}-${m}-01`);
    if (!yearAgo) return null;
    const yoy = (Number(latest.value) / Number(yearAgo.value) - 1) * 100;
    return { label: `Inflation ${yoy.toFixed(1)}% over one year`, period: monthLabel(latest.date) };
}

/** Monthly change in nonfarm payrolls (FRED unit: thousands), newest first. */
export function nfpActual(observations: FredObservation[]): MacroActual | null {
    const [latest, previous] = numeric(observations);
    if (!latest || !previous) return null;
    const change = Math.round(Number(latest.value) - Number(previous.value));
    return { label: `${change >= 0 ? '+' : ''}${change.toLocaleString('en-US')}k jobs`, period: monthLabel(latest.date) };
}

/** FRED's last_updated ("2026-12-10 07:41:02-06") as epoch ms. */
export function parseFredUpdated(value: string): number {
    return Date.parse(value.replace(' ', 'T').replace(/([+-]\d{2})$/, '$1:00'));
}

async function fred<T>(path: string, params: Record<string, string>): Promise<T | null> {
    const key = process.env.FRED_API_KEY;
    if (!key) return null;
    const query = new URLSearchParams({ ...params, api_key: key, file_type: 'json' });
    try {
        const res = await fetch(`${FRED_URL}/${path}?${query}`, { next: { revalidate: CACHE_SECONDS } });
        return res.ok ? ((await res.json()) as T) : null;
    } catch {
        return null;
    }
}

const SERIES = {
    CPI: { id: 'CPIAUCNS', limit: '13', read: cpiActual }, // not seasonally adjusted, as in the BLS headline
    NFP: { id: 'PAYEMS', limit: '2', read: nfpActual },
} as const;

/** The figure published at `event`, or null if FRED does not have it yet (or no key). */
export async function fetchActual(event: MacroEvent): Promise<MacroActual | null> {
    if (event.type !== 'CPI' && event.type !== 'NFP') return null;
    const series = SERIES[event.type];
    const [meta, data] = await Promise.all([
        fred<{ seriess?: { last_updated: string }[] }>('series', { series_id: series.id }),
        fred<{ observations?: FredObservation[] }>('series/observations', { series_id: series.id, sort_order: 'desc', limit: series.limit }),
    ]);
    const updated = meta?.seriess?.[0]?.last_updated;
    // Only trust the latest observation if FRED refreshed the series after the release
    if (!updated || parseFredUpdated(updated) < Date.parse(event.at)) return null;
    return series.read(data?.observations ?? []);
}
