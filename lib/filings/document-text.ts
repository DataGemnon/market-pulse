/**
 * Pure helpers that turn an official filing into text Claude can read.
 * No network here, so the rules can be tested on fixtures.
 */

/** HTML or XML to plain text. Drops scripts, styles and the hidden iXBRL header of SEC filings. */
export function htmlToText(html: string): string {
    return html
        // Inline XBRL puts thousands of machine-readable tags in a hidden header
        .replace(/<ix:header[\s\S]*?<\/ix:header>/gi, ' ')
        .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;|&#160;|&#xa0;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&#8217;|&rsquo;/gi, "'")
        .replace(/&#\d+;|&#x[0-9a-f]+;/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

/** Below this, an 8-K main document is only a cover page that points to its exhibits. */
export const COVER_PAGE_MAX_CHARS = 6_000;

type EdgarIndex = { directory?: { item?: { name: string; type?: string }[] } };

/**
 * The press release or letter attached to an 8-K (Exhibit 99.x), where the
 * actual news is. EDGAR names it freely, e.g. "aapl-20261030xex991.htm".
 */
export function pickPressReleaseExhibit(index: EdgarIndex): string | null {
    const names = (index.directory?.item ?? []).map(item => item.name).filter(name => /\.html?$/i.test(name));
    return names.find(name => /ex-?99[._-]?1\b|ex991|ex-991/i.test(name))
        ?? names.find(name => /ex-?99/i.test(name))
        ?? null;
}

/** The archive folder of an EDGAR document URL (where index.json lives). */
export function edgarFolder(docUrl: string): string | null {
    const match = docUrl.match(/^(https:\/\/www\.sec\.gov\/Archives\/edgar\/data\/\d+\/\d+)\//);
    return match ? match[1] : null;
}
