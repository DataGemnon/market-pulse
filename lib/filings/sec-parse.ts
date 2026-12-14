import type { EventKind, WatchlistEvent } from './types';

/** Pure parsing of SEC EDGAR data (submissions JSON, Form 4 XML) into French events. */

export type SecSubmissions = {
    cik: string;
    name?: string;
    filings: {
        recent: {
            accessionNumber: string[];
            filingDate: string[];
            acceptanceDateTime?: string[];
            form: string[];
            items?: string[];
            primaryDocument: string[];
            primaryDocDescription?: string[];
        };
    };
};

const ITEMS_8K: Record<string, { label: string; important: boolean; kind: EventKind }> = {
    '1.01': { label: 'Material agreement signed', important: false, kind: 'other' },
    '1.02': { label: 'Material agreement terminated', important: false, kind: 'other' },
    '1.03': { label: 'Bankruptcy proceedings', important: true, kind: 'other' },
    '1.05': { label: 'Cybersecurity incident', important: true, kind: 'other' },
    '2.01': { label: 'Acquisition or disposal of assets completed', important: false, kind: 'other' },
    '2.02': { label: 'Results released', important: true, kind: 'results' },
    '2.03': { label: 'Significant new debt', important: false, kind: 'capital' },
    '2.05': { label: 'Restructuring plan', important: true, kind: 'other' },
    '2.06': { label: 'Material impairment', important: true, kind: 'results' },
    '3.01': { label: 'Delisting risk', important: true, kind: 'other' },
    '3.02': { label: 'Unregistered sale of shares', important: false, kind: 'capital' },
    '3.03': { label: 'Change to shareholder rights', important: false, kind: 'governance' },
    '4.01': { label: 'Change of auditor', important: false, kind: 'governance' },
    '4.02': { label: 'Past financial statements no longer reliable (restatement)', important: true, kind: 'results' },
    '5.01': { label: 'Change in control', important: true, kind: 'stake' },
    '5.02': { label: 'Executive departure or appointment', important: true, kind: 'management' },
    '5.03': { label: 'Amendment to articles or bylaws', important: false, kind: 'governance' },
    '5.07': { label: 'Shareholder meeting votes', important: false, kind: 'governance' },
    '7.01': { label: 'Regulation FD disclosure', important: false, kind: 'other' },
    '8.01': { label: 'Other event', important: false, kind: 'other' },
};

const LESSONS: Partial<Record<EventKind, string>> = {
    results: 'Results move a stock mostly through the gap with what the market expected and through the outlook (guidance), more than through the number itself.',
    management: 'A sudden departure of the CEO or CFO is often read as a sign of uncertainty; an expected appointment much less so.',
    insider: 'Insider sales are frequent (taxes, diversification, pre-scheduled plans) and say little. Purchases with their own money are rarer and more closely watched by the market.',
    stake: 'An investor who crosses 5% of the capital must disclose it. A 13D means they intend to influence strategy (activist investor); a 13G means they stay passive.',
};

type FormInfo = { title: string; kind: EventKind; important: boolean };

function formInfo(form: string): FormInfo | null {
    const f = form.toUpperCase();
    if (f === '10-Q') return { title: 'Quarterly report (10-Q)', kind: 'results', important: true };
    if (f === '10-K') return { title: 'Annual report (10-K)', kind: 'results', important: true };
    if (f === '20-F') return { title: 'Annual report, foreign issuer (20-F)', kind: 'results', important: true };
    if (f === '6-K') return { title: 'Foreign issuer report (6-K)', kind: 'other', important: false };
    if (f === '4') return { title: 'Insider transaction (Form 4)', kind: 'insider', important: false };
    if (/^(SC |SCHEDULE )13D/.test(f)) return { title: 'Stake above 5%, active investor (13D)', kind: 'stake', important: true };
    if (/^(SC |SCHEDULE )13G/.test(f)) return { title: 'Stake above 5%, passive investor (13G)', kind: 'stake', important: false };
    return null;
}

const archiveBase = (cik: string, accession: string) =>
    `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${accession.replace(/-/g, '')}`;

/** The raw XML of a Form 4 (EDGAR lists the XSL-rendered path as primary document). */
export function form4XmlUrl(cik: string, accession: string, primaryDocument: string): string {
    return `${archiveBase(cik, accession)}/${primaryDocument.replace(/^xsl[^/]*\//i, '')}`;
}

export function parseSubmissions(data: SecSubmissions, symbol: string, sinceDate: string): WatchlistEvent[] {
    const recent = data.filings.recent;
    const events: WatchlistEvent[] = [];
    for (let i = 0; i < recent.form.length; i++) {
        if (recent.filingDate[i] < sinceDate) continue;
        const form = recent.form[i];
        const accession = recent.accessionNumber[i];
        const docUrl = `${archiveBase(data.cik, accession)}/${recent.primaryDocument[i]}`;
        const indexUrl = `${archiveBase(data.cik, accession)}/${accession}-index.htm`;
        const publishedAt = recent.acceptanceDateTime?.[i] || `${recent.filingDate[i]}T00:00:00Z`;
        const base = { id: `sec-${accession}`, symbol, source: 'SEC' as const, publishedAt, url: indexUrl, docUrl };

        if (form === '8-K' || form === '8-K/A') {
            const items = (recent.items?.[i] ?? '').split(',').map(s => s.trim()).filter(code => ITEMS_8K[code]);
            if (items.length === 0) continue; // 9.01 exhibits only
            const main = items.find(code => ITEMS_8K[code].important) ?? items[0];
            const info = ITEMS_8K[main];
            events.push({
                ...base,
                kind: info.kind,
                important: items.some(code => ITEMS_8K[code].important),
                title: items.map(code => ITEMS_8K[code].label).join(' · '),
                lesson: LESSONS[info.kind],
            });
            continue;
        }
        const info = formInfo(form);
        if (!info) continue;
        events.push({
            ...base,
            kind: info.kind,
            important: info.important,
            title: info.title,
            lesson: LESSONS[info.kind],
            docUrl: info.kind === 'insider' ? form4XmlUrl(data.cik, accession, recent.primaryDocument[i]) : docUrl,
        });
    }
    return events;
}

// ── Form 4 ────────────────────────────────────────────────────────────────

export type InsiderTrade = {
    owner: string;
    role: string;
    code: string;
    shares: number;
    price: number | null;
    acquired: boolean;
};

const CODE_LABELS: Record<string, string> = {
    P: 'open-market purchase',
    S: 'open-market sale',
    M: 'option exercise',
    A: 'stock award',
    F: 'shares withheld for taxes',
    G: 'gift',
};

/** Text of <name>, or of its <value> child (EDGAR wraps most numbers, sometimes with footnotes). */
const tag = (xml: string, name: string): string | null => {
    const block = xml.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`, 'i'));
    if (!block) return null;
    const value = block[1].match(/<value>([^<]*)<\/value>/i);
    return (value ? value[1] : block[1].replace(/<[^>]+>/g, '')).trim();
};

export function parseForm4(xml: string): InsiderTrade[] {
    const owner = tag(xml, 'rptOwnerName') ?? 'An insider';
    const role = tag(xml, 'officerTitle') || (tag(xml, 'isDirector') === '1' || tag(xml, 'isDirector') === 'true' ? 'director' : '')
        || (/<isTenPercentOwner>\s*(1|true)/i.test(xml) ? '10% shareholder' : '');
    const blocks = xml.match(/<nonDerivativeTransaction>[\s\S]*?<\/nonDerivativeTransaction>/gi) ?? [];
    return blocks.map(block => {
        const price = Number(tag(block, 'transactionPricePerShare'));
        return {
            owner,
            role,
            code: tag(block, 'transactionCode') ?? '?',
            shares: Number(tag(block, 'transactionShares')) || 0,
            price: Number.isFinite(price) && price > 0 ? price : null,
            acquired: tag(block, 'transactionAcquiredDisposedCode') === 'A',
        };
    });
}

const fmt = (n: number, digits = 0) => n.toLocaleString('en-US', { maximumFractionDigits: digits });

/** One factual sentence summarising a Form 4. */
export function describeForm4(trades: InsiderTrade[]): string | null {
    if (trades.length === 0) return null;
    const { owner, role } = trades[0];
    const byCode = new Map<string, { shares: number; value: number }>();
    for (const trade of trades) {
        const entry = byCode.get(trade.code) ?? { shares: 0, value: 0 };
        entry.shares += trade.shares;
        entry.value += trade.price ? trade.shares * trade.price : 0;
        byCode.set(trade.code, entry);
    }
    const parts = [...byCode.entries()].map(([code, { shares, value }]) => {
        const label = CODE_LABELS[code] ?? `transaction (code ${code})`;
        const amount = value > 0 ? ` for about $${fmt(value / 1e6, 1)}M` : '';
        return `${label} of ${fmt(shares)} shares${amount}`;
    });
    return `${owner}${role ? ` (${role})` : ''}: ${parts.join(', ')}.`;
}
