/** The app is English-only; these helpers keep French text out of what users see. */

const FRENCH_MARKERS = /[éèêàùç]|\b(le|la|les|des|du|une|est|pas|sur|dans|avec|pour|cours|marché|hausse|baisse)\b/gi;

/** True for text written in French (two or more French markers). */
export function looksFrench(text: string): boolean {
    return (text.match(FRENCH_MARKERS) ?? []).length >= 2;
}
