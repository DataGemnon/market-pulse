/**
 * How a market shock lands on one stock: its usual sensitivity (beta) to the
 * matching benchmark, applied to the benchmark's move during the shock.
 * Pure functions; the route feeds them EODHD daily closes and live quotes.
 */

export type DailyClose = { date: string; close: number };

export type ImpactRow = {
    symbol: string;
    benchmark: string;
    beta: number | null;
    benchmarkMovePct: number | null;
    expectedMovePct: number | null;
    dayChangePct: number | null;
    benchmarkDayChangePct: number | null;
    reading: string;
    /** False when the stock simply followed the market as its beta implies: nothing to tell the user. */
    notable: boolean;
};

type ImpactInput = Omit<ImpactRow, 'reading' | 'notable'>;

/** Gap, in points, between the stock's day and what its beta implies, above which a move is unusual. */
export const ABNORMAL_GAP_PTS = 1;
/** Expected move during the shock, in %, above which the exposure itself is worth showing. */
export const MATERIAL_EXPECTED_MOVE_PCT = 1;

/** The stock's day minus what its beta implies for the benchmark's day, when both are known. */
export function dayGap(row: ImpactInput): number | null {
    if (row.beta === null || row.dayChangePct === null || row.benchmarkDayChangePct === null) return null;
    return row.dayChangePct - row.beta * row.benchmarkDayChangePct;
}

/**
 * Only two things deserve a line: a stock that moves unlike its usual
 * sensitivity (a reason of its own may be at play), or a shock large enough
 * to move the stock by 1 % or more through its beta alone.
 */
export function isNotableImpact(row: ImpactInput): boolean {
    const gap = dayGap(row);
    if (gap !== null && Math.abs(gap) >= ABNORMAL_GAP_PTS) return true;
    if (gap !== null) return false;
    return row.expectedMovePct !== null && Math.abs(row.expectedMovePct) >= MATERIAL_EXPECTED_MOVE_PCT;
}

const MIN_OBSERVATIONS = 40;

function logReturnsByDate(closes: DailyClose[]): Map<string, number> {
    const sorted = [...closes].filter(c => c.close > 0).sort((a, b) => a.date.localeCompare(b.date));
    const returns = new Map<string, number>();
    for (let i = 1; i < sorted.length; i++) {
        returns.set(sorted[i].date, Math.log(sorted[i].close / sorted[i - 1].close));
    }
    return returns;
}

/** OLS beta of the stock's daily returns on the benchmark's, on shared dates. */
export function computeBeta(stock: DailyClose[], benchmark: DailyClose[]): number | null {
    const stockReturns = logReturnsByDate(stock);
    const benchReturns = logReturnsByDate(benchmark);
    const pairs: [number, number][] = [];
    for (const [date, r] of stockReturns) {
        const b = benchReturns.get(date);
        if (b !== undefined) pairs.push([r, b]);
    }
    if (pairs.length < MIN_OBSERVATIONS) return null;
    const meanS = pairs.reduce((sum, [s]) => sum + s, 0) / pairs.length;
    const meanB = pairs.reduce((sum, [, b]) => sum + b, 0) / pairs.length;
    let cov = 0;
    let varB = 0;
    for (const [s, b] of pairs) {
        cov += (s - meanS) * (b - meanB);
        varB += (b - meanB) ** 2;
    }
    return varB > 0 ? cov / varB : null;
}

const pct = (value: number) => `${value >= 0 ? '+' : ''}${value.toFixed(1).replace('.', ',')} %`;
const times = (value: number) => value.toFixed(1).replace('.', ',');
const startsWithVowel = (name: string) => /^[AEIOUY]/i.test(name);
const theName = (name: string) => (startsWithVowel(name) ? `l'${name}` : `le ${name}`);
const toName = (name: string) => (startsWithVowel(name) ? `à l'${name}` : `au ${name}`);

/** One plain-French sentence; describes, never recommends. */
export function readImpact(row: ImpactInput): string {
    if (row.beta === null) return "Pas assez d'historique pour mesurer la sensibilité de ce titre.";
    const sensitivity = Math.abs(row.beta) < 0.5
        ? `réagit peu ${toName(row.benchmark)} (bêta ${times(row.beta)})`
        : `bouge en moyenne ${times(row.beta)} fois ${theName(row.benchmark)}`;
    if (row.expectedMovePct === null || row.benchmarkMovePct === null) {
        return `Ce titre ${sensitivity}. Pas de mesure de ${theName(row.benchmark)} pendant ce choc (marché fermé ou cotation pas encore disponible).`;
    }
    const base = `Ce titre ${sensitivity}. Pendant le choc, ${theName(row.benchmark)} a fait ${pct(row.benchmarkMovePct)} : mouvement attendu d'environ ${pct(row.expectedMovePct)}.`;
    // Compare like with like: the stock's day against what its beta implies for the benchmark's day
    const gap = dayGap(row);
    if (gap === null || Math.abs(gap) < ABNORMAL_GAP_PTS) return base;
    const day = pct(row.dayChangePct ?? 0); // known whenever gap is
    const verdict = gap < 0
        ? `Il fait nettement moins bien (${day} sur la journée) : une raison propre au titre peut s'ajouter au choc.`
        : `Il résiste mieux (${day} sur la journée) : une raison propre au titre peut compenser le choc.`;
    return `${base} ${verdict}`;
}
