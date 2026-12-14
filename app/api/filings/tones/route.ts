import { NextRequest, NextResponse } from 'next/server';
import { isAiEnabled } from '@/lib/ai';
import { guardAiRoute } from '@/lib/rate-limit';
import { getWatchlistEvents } from '@/lib/filings/service';
import { analyzeFiling } from '@/lib/filings/analyze';
import type { Tone } from '@/lib/filings/tone';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const SYMBOL_RE = /^[A-Z0-9.\-]{1,20}$/i;
// Caps the Claude spend of one call: only the important publications, at most this many
const MAX_DOCUMENTS = 10;
const CONCURRENCY = 4;

export type ToneEntry = { tone: Tone; toneReason: string };

async function mapLimited<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
    const results: R[] = new Array(items.length);
    let next = 0;
    const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
        while (next < items.length) {
            const index = next++;
            results[index] = await fn(items[index]);
        }
    });
    await Promise.all(workers);
    return results;
}

/**
 * Tone (positive / neutral / negative) of the important publications of the
 * watchlist. Events are rebuilt server-side from the symbols, so a caller
 * cannot make us read arbitrary documents. Each document is read once and
 * cached for everyone (see analyzeFiling).
 */
export async function POST(req: NextRequest) {
    if (!isAiEnabled()) return NextResponse.json({ tones: {} });
    const limited = await guardAiRoute(req, { route: 'filing-tones', anonPerHour: 30, userPerHour: 60 });
    if (limited) return limited;

    const body = (await req.json().catch(() => null)) as { symbols?: string[] } | null;
    const symbols = (body?.symbols ?? []).filter(s => typeof s === 'string' && SYMBOL_RE.test(s)).slice(0, 20);
    if (symbols.length === 0) return NextResponse.json({ tones: {} });

    const events = (await getWatchlistEvents(symbols)).filter(e => e.important).slice(0, MAX_DOCUMENTS);
    const analyses = await mapLimited(events, CONCURRENCY, e => analyzeFiling(e.docUrl, e.symbol, e.title));

    const tones: Record<string, ToneEntry> = {};
    events.forEach((event, i) => {
        const analysis = analyses[i];
        if (analysis.status === 'ok' && analysis.tone) tones[event.id] = { tone: analysis.tone, toneReason: analysis.toneReason };
    });
    return NextResponse.json({ tones });
}
