import { describe, expect, it } from 'vitest';
import { edgarFolder, htmlToText, pickPressReleaseExhibit } from '@/lib/filings/document-text';
import { normalizeTone } from '@/lib/filings/tone';

describe('htmlToText', () => {
    it('drops the hidden iXBRL header of SEC filings', () => {
        const html = '<html><body><div style="display:none"><ix:header><xbrli:context id="c1">0000320193 2026-09-27</xbrli:context></ix:header></div><p>Net sales were $94.9&nbsp;billion.</p></body></html>';
        expect(htmlToText(html)).toBe('Net sales were $94.9 billion.');
    });
});

describe('8-K exhibits', () => {
    it('finds the press release (Exhibit 99.1) among the filing files', () => {
        const index = { directory: { item: [
            { name: 'aapl-20261030.htm' }, { name: 'aapl-20261030xex991.htm' }, { name: 'aapl-20261030xex992.htm' }, { name: 'R1.htm' },
        ] } };
        expect(pickPressReleaseExhibit(index)).toBe('aapl-20261030xex991.htm');
        expect(pickPressReleaseExhibit({ directory: { item: [{ name: 'd123dex99.htm' }] } })).toBe('d123dex99.htm');
        expect(pickPressReleaseExhibit({ directory: { item: [{ name: 'form8-k.htm' }] } })).toBeNull();
    });

    it('derives the EDGAR folder from a document URL', () => {
        expect(edgarFolder('https://www.sec.gov/Archives/edgar/data/320193/000032019326000001/aapl-8k.htm'))
            .toBe('https://www.sec.gov/Archives/edgar/data/320193/000032019326000001');
        expect(edgarFolder('https://fr.ftp.opendatasoft.com/datadila/INFOFI/ACT/2026/11/x.pdf')).toBeNull();
    });
});

describe('normalizeTone', () => {
    it('maps model answers to the three labels, neutral by default', () => {
        expect(normalizeTone('positive')).toBe('positive');
        expect(normalizeTone('Négative')).toBe('negative');
        expect(normalizeTone('negative')).toBe('negative');
        expect(normalizeTone('mixed')).toBe('neutral');
        expect(normalizeTone(undefined)).toBe('neutral');
    });
});
