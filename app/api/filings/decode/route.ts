import { NextRequest, NextResponse } from 'next/server';
import { isAiEnabled } from '@/lib/ai';
import { guardAiRoute } from '@/lib/rate-limit';
import { isOfficialDocUrl } from '@/lib/filings/service';
import { analyzeFiling } from '@/lib/filings/analyze';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** Plain-English reading of one official document (SEC or AMF), cached per document. */
export async function POST(req: NextRequest) {
    const body = (await req.json().catch(() => null)) as { url?: string; symbol?: string; title?: string } | null;
    const url = body?.url ?? '';
    if (!isOfficialDocUrl(url)) return NextResponse.json({ error: 'Document not allowed' }, { status: 400 });
    if (!isAiEnabled()) return NextResponse.json(await analyzeFiling(url, '', ''));

    const limited = await guardAiRoute(req, { route: 'filing-decode', anonPerHour: 20, userPerHour: 60 });
    if (limited) return limited;

    const symbol = String(body?.symbol ?? '').slice(0, 20);
    const title = String(body?.title ?? '').slice(0, 200);
    return NextResponse.json(await analyzeFiling(url, symbol, title));
}
