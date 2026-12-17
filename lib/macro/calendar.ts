/**
 * Scheduled macro events, with official times. Sources: federalreserve.gov
 * (FOMC calendar), ecb.europa.eu (monetary policy meetings), bls.gov (CPI and
 * Employment Situation schedules). Checked 2026-11-17; the 2025 US releases
 * moved by the federal funding lapse are listed at their actual dates.
 * `confirmed: false` = date not found on the official calendar yet.
 * Update once a year when the institutions publish the next calendar.
 */

export type MacroType = 'FOMC' | 'BCE' | 'CPI' | 'NFP';

export type MacroEvent = { type: MacroType; at: string; confirmed: boolean };

/** An event counts as released from its scheduled time: the calendar holds no actual figures. */
export function isReleased(at: string, now: number = Date.now()): boolean {
    return Date.parse(at) <= now;
}

export const MACRO_INFO: Record<MacroType, { name: string; official: string; results: string; lesson: string }> = {
    FOMC: {
        name: 'Fed rate decision',
        official: 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm',
        results: 'https://www.federalreserve.gov/newsevents/pressreleases.htm',
        lesson: 'The market has already priced in the expected decision: what moves it is a surprise and the tone of the statement and press conference about the next cuts or hikes.',
    },
    BCE: {
        name: 'ECB rate decision',
        official: 'https://www.ecb.europa.eu/press/calendars/mgcgc/html/index.en.html',
        results: 'https://www.ecb.europa.eu/press/pr/html/index.en.html',
        lesson: 'A more hawkish ECB than expected supports the euro and banks but weighs on real estate and growth stocks; the reverse if it surprises on the dovish side.',
    },
    CPI: {
        name: 'US inflation (CPI)',
        official: 'https://www.bls.gov/schedule/news_release/cpi.htm',
        results: 'https://www.bls.gov/news.release/cpi.nr0.htm',
        lesson: 'Higher-than-expected inflation raises fears of high rates for longer: bonds and growth stocks are the most sensitive.',
    },
    NFP: {
        name: 'US jobs report (NFP)',
        official: 'https://www.bls.gov/schedule/news_release/empSit.htm',
        results: 'https://www.bls.gov/news.release/empsit.nr0.htm',
        lesson: 'The jobs report shows the health of the US economy. Too strong, it pushes rate cuts further away; too weak, it raises recession fears.',
    },
};

const fomc = (date: string, offset: string): MacroEvent => ({ type: 'FOMC', at: `${date}T14:00:00${offset}`, confirmed: true });
const ecb = (date: string, offset: string, confirmed = true): MacroEvent => ({ type: 'BCE', at: `${date}T14:15:00${offset}`, confirmed });
const bls = (type: 'CPI' | 'NFP', date: string, offset: string): MacroEvent => ({ type, at: `${date}T08:30:00${offset}`, confirmed: true });

const EST = '-05:00';
const EDT = '-04:00';
const CET = '+01:00';
const CEST = '+02:00';

export const MACRO_CALENDAR: MacroEvent[] = [
    // FOMC (decision 2:00 pm ET)
    fomc('2025-01-29', EST), fomc('2025-03-19', EDT), fomc('2025-05-07', EDT), fomc('2025-06-18', EDT),
    fomc('2025-07-30', EDT), fomc('2025-09-17', EDT), fomc('2025-10-29', EDT), fomc('2025-12-10', EST),
    fomc('2026-01-28', EST), fomc('2026-03-18', EDT), fomc('2026-04-29', EDT), fomc('2026-06-17', EDT),
    fomc('2026-07-29', EDT), fomc('2026-09-16', EDT), fomc('2026-10-28', EDT), fomc('2026-12-09', EST),
    // ECB (decision 14:15 Frankfurt time)
    ecb('2025-01-30', CET), ecb('2025-03-06', CET), ecb('2025-04-17', CEST), ecb('2025-06-05', CEST),
    ecb('2025-07-24', CEST), ecb('2025-09-11', CEST), ecb('2025-10-30', CET), ecb('2025-12-18', CET),
    ecb('2026-02-05', CET), ecb('2026-03-19', CET), ecb('2026-04-30', CEST), ecb('2026-06-11', CEST),
    ecb('2026-07-23', CEST), ecb('2026-09-10', CEST), ecb('2026-10-29', CET), ecb('2026-12-17', CET),
    // US CPI (8:30 am ET); 2026 May-September releases not listed yet
    bls('CPI', '2025-01-15', EST), bls('CPI', '2025-02-12', EST), bls('CPI', '2025-03-12', EDT), bls('CPI', '2025-04-10', EDT),
    bls('CPI', '2025-05-13', EDT), bls('CPI', '2025-06-11', EDT), bls('CPI', '2025-07-15', EDT), bls('CPI', '2025-08-12', EDT),
    bls('CPI', '2025-09-11', EDT), bls('CPI', '2025-10-24', EDT), bls('CPI', '2025-12-18', EST),
    bls('CPI', '2026-01-13', EST), bls('CPI', '2026-03-11', EDT), bls('CPI', '2026-04-10', EDT),
    bls('CPI', '2026-10-14', EDT), bls('CPI', '2026-11-10', EST), bls('CPI', '2026-12-10', EST),
    // US Employment Situation (8:30 am ET)
    bls('NFP', '2025-01-10', EST), bls('NFP', '2025-02-07', EST), bls('NFP', '2025-03-07', EST), bls('NFP', '2025-04-04', EDT),
    bls('NFP', '2025-05-02', EDT), bls('NFP', '2025-06-06', EDT), bls('NFP', '2025-07-03', EDT), bls('NFP', '2025-08-01', EDT),
    bls('NFP', '2025-09-05', EDT), bls('NFP', '2025-11-20', EST), bls('NFP', '2025-12-16', EST),
    bls('NFP', '2026-01-09', EST), bls('NFP', '2026-02-11', EST), bls('NFP', '2026-03-06', EST), bls('NFP', '2026-04-03', EDT),
    bls('NFP', '2026-05-08', EDT), bls('NFP', '2026-06-05', EDT), bls('NFP', '2026-07-02', EDT), bls('NFP', '2026-08-07', EDT),
    bls('NFP', '2026-09-04', EDT), bls('NFP', '2026-10-02', EDT), bls('NFP', '2026-11-06', EST), bls('NFP', '2026-12-04', EST),
];
