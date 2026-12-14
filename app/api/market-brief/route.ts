import { NextRequest, NextResponse } from 'next/server';
import { guardAiRoute } from '@/lib/rate-limit';
import { getMarketForYou, getMarketWhy } from '@/lib/brief/service';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const SYMBOL_RE = /^[A-Z0-9^.\-]{1,20}$/i;

/** Why the indices move today, then what it means for the caller's watchlist. */
export async function POST(req: NextRequest) {
    // Both parts are cached per 30-minute slot, so this only limits abuse
    const limited = await guardAiRoute(req, { route: 'market-brief', anonPerHour: 60, userPerHour: 120 });
    if (limited) return limited;

    const body = (await req.json().catch(() => null)) as { watchlist?: string[] } | null;
    const symbols = (body?.watchlist ?? []).filter(s => typeof s === 'string' && SYMBOL_RE.test(s)).slice(0, 30);

    const why = await getMarketWhy();
    const forYou = await getMarketForYou(symbols, why);
    return NextResponse.json({ why, forYou });
}
