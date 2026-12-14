import type { EventKind, WatchlistEvent } from './types';
import { looksFrench } from '@/lib/language';

/**
 * Pure parsing of the DILA / AMF regulated-information feed
 * (info-financiere.gouv.fr, Opendatasoft dataset "flux-amf-new-prod").
 */

export type AmfRecord = {
    uin_idt_uin: string;
    uin_dat_amf: string;
    identificationsociete_iso_nom_soc: string | null;
    identificationsociete_iso_cd_isi: string | null;
    type_d_information: string | null;
    sous_type_d_information: string | null;
    informationdeposee_inf_tit_inf: string | null;
    url_de_recuperation: string | null;
};

export const AMF_FIELDS: (keyof AmfRecord)[] = [
    'uin_idt_uin', 'uin_dat_amf', 'identificationsociete_iso_nom_soc', 'identificationsociete_iso_cd_isi',
    'type_d_information', 'sous_type_d_information', 'informationdeposee_inf_tit_inf', 'url_de_recuperation',
];

// Share buyback declarations are excluded on purpose (product decision).
const EXCLUDED_SUBTYPES = [/acquisition ou cession des actions de l'émetteur/i, /rachat/i];

const SUBTYPES: { match: RegExp; kind: EventKind; important: boolean; label: string }[] = [
    { match: /informations? privilégiée/i, kind: 'inside_info', important: true, label: 'Inside information' },
    { match: /rapport financier annuel/i, kind: 'results', important: true, label: 'Annual financial report' },
    { match: /rapport financier semestriel/i, kind: 'results', important: true, label: 'Half-year financial report' },
    { match: /trimestrielle/i, kind: 'results', important: true, label: 'Quarterly financial information' },
    { match: /droits de vote et du capital/i, kind: 'capital', important: false, label: 'Number of shares and voting rights' },
    { match: /assemblée|honoraires|gouvernement d'entreprise/i, kind: 'governance', important: false, label: 'Governance' },
];

const LESSONS: Partial<Record<EventKind, string>> = {
    inside_info: '"Inside information" is news likely to move the share price (results, a contract, a profit warning, an acquisition). The law requires the company to publish it as soon as possible: it is often the original source of what the press reports.',
    results: 'Published accounts are the official reference. The market reacts mostly to the gap with what it expected and to the outlook.',
    capital: 'Routine monthly filing: it is used to compute shareholders crossing disclosure thresholds.',
};

const clean = (text: string | null) => (text ?? '').replace(/\s+/g, ' ').trim();

export function parseAmfRecords(records: AmfRecord[], symbolByIsin: Map<string, string>): WatchlistEvent[] {
    const events: WatchlistEvent[] = [];
    for (const record of records) {
        const isin = clean(record.identificationsociete_iso_cd_isi).toUpperCase();
        const symbol = symbolByIsin.get(isin);
        const subtype = clean(record.sous_type_d_information);
        const url = clean(record.url_de_recuperation);
        if (!symbol || !url || EXCLUDED_SUBTYPES.some(re => re.test(subtype))) continue;

        const category = SUBTYPES.find(s => s.match.test(subtype));
        const kind = category?.kind ?? 'other';
        // The feed is in French: the English category is the title; the issuer's own title
        // is kept as detail only when it is not French (the app is English-only)
        const originalTitle = clean(record.informationdeposee_inf_tit_inf);
        const title = category?.label ?? 'Regulated disclosure';
        events.push({
            id: `amf-${record.uin_idt_uin}`,
            symbol,
            source: 'AMF',
            kind,
            important: category?.important ?? false,
            title,
            detail: originalTitle && !looksFrench(originalTitle) ? `Document title: "${originalTitle}"` : undefined,
            lesson: LESSONS[kind],
            publishedAt: record.uin_dat_amf,
            url,
            docUrl: url,
        });
    }
    return events;
}

/** ODSQL filter for a set of ISINs since a date. ISINs are validated, so no injection. */
export function buildAmfWhere(isins: string[], since: Date): string {
    const valid = isins.filter(isin => /^[A-Z]{2}[A-Z0-9]{9}\d$/.test(isin));
    const list = valid.map(isin => `"${isin}"`).join(', ');
    return `identificationsociete_iso_cd_isi in (${list}) and uin_dat_amf >= date'${since.toISOString()}'`;
}
