'use client';

import { useEffect, useState } from 'react';
import { Sparkles, UserRound, RefreshCw, ChevronDown, ChevronUp } from 'lucide-react';
import type { MarketBriefForYou, MarketBriefWhy } from '@/lib/brief/prompt';
import { useSharedWatchlist } from '@/hooks/useSharedWatchlist';
import { useMorningBriefPreference } from '@/hooks/useMorningBriefPreference';

type BriefResponse = { why: MarketBriefWhy; forYou: MarketBriefForYou | null };

const REFRESH_MS = 30 * 60 * 1000; // the server regenerates at most every 30 minutes

const FOR_YOU_STYLE: Record<MarketBriefForYou['tone'], string> = {
    positive: 'border-emerald-500/20 bg-emerald-500/[0.05]',
    negative: 'border-red-500/20 bg-red-500/[0.05]',
    mixed: 'border-cyan-500/15 bg-cyan-500/[0.04]',
};

const BULLETS: { key: 'cause' | 'markets' | 'next'; label: string }[] = [
    { key: 'cause', label: 'Cause' },
    { key: 'markets', label: 'Markets' },
    { key: 'next', label: 'Next' },
];

/** The lesson behind the bullets, folded by default so the block reads in seconds. */
function LearnMore({ why }: { why: MarketBriefWhy }) {
    const [open, setOpen] = useState(false);
    if (!why.explanation && why.glossary.length === 0) return null;
    return (
        <div>
            <button
                onClick={() => setOpen(!open)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-purple-300 hover:text-purple-200 transition-colors"
            >
                Why? Learn more {open ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
            </button>
            {open && (
                <div className="mt-2 space-y-2 rounded-xl bg-white/[0.03] p-3">
                    {why.explanation && <p className="text-sm text-slate-300 leading-relaxed">{why.explanation}</p>}
                    {why.glossary.length > 0 && (
                        <dl className="space-y-1">
                            {why.glossary.map(entry => (
                                <div key={entry.term} className="text-xs text-slate-400">
                                    <dt className="inline font-semibold text-slate-200">{entry.term}: </dt>
                                    <dd className="inline">{entry.meaning}</dd>
                                </div>
                            ))}
                        </dl>
                    )}
                </div>
            )}
        </div>
    );
}

function Skeleton() {
    return (
        <div className="space-y-2">
            <div className="h-4 w-2/3 rounded bg-white/[0.06] animate-pulse" />
            <div className="h-3 w-full rounded bg-white/[0.04] animate-pulse" />
            <div className="h-3 w-5/6 rounded bg-white/[0.04] animate-pulse" />
        </div>
    );
}

/**
 * One block under the index cards: why the markets move today, then what it
 * means for the user's watchlist. Replaces Morning Brief, AI Market Briefing
 * and "What this means for you".
 */
export default function MarketBrief() {
    const watchlist = useSharedWatchlist();
    const { enabled } = useMorningBriefPreference();
    const [data, setData] = useState<BriefResponse | null>(null);
    const [loading, setLoading] = useState(true);
    const [tick, setTick] = useState(0);

    useEffect(() => {
        if (!enabled) return;
        let cancelled = false;
        // Refreshes keep the previous text on screen until the new one arrives
        fetch('/api/market-brief', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ watchlist }),
        })
            .then(res => (res.ok ? res.json() : null))
            .then(json => { if (!cancelled) setData(json); })
            .catch(() => { if (!cancelled) setData(null); })
            .finally(() => { if (!cancelled) setLoading(false); });
        return () => { cancelled = true; };
    }, [enabled, watchlist, tick]);

    useEffect(() => {
        const id = setInterval(() => setTick(t => t + 1), REFRESH_MS);
        return () => clearInterval(id);
    }, []);

    if (!enabled) return null;
    const why = data?.why;
    const forYou = data?.forYou;

    return (
        <div className="relative overflow-hidden rounded-2xl border border-purple-500/[0.15] bg-gradient-to-br from-purple-500/[0.07] via-cyan-500/[0.03] to-transparent">
            <div className="absolute top-0 right-0 w-40 h-40 bg-purple-500/10 rounded-full blur-[70px] pointer-events-none" />
            <div className="relative p-5 sm:p-6 space-y-4">
                <div className="flex items-center gap-2">
                    <div className="p-1.5 rounded-lg bg-gradient-to-br from-purple-500 to-cyan-500 text-white">
                        <Sparkles size={14} />
                    </div>
                    <span className="text-xs font-bold uppercase tracking-widest text-purple-300">Why markets are moving</span>
                    {why?.status === 'ok' && (
                        <span className="text-[10px] text-slate-500">
                            · updated at {new Date(why.generatedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
                        </span>
                    )}
                    {!loading && (
                        <button
                            onClick={() => setTick(t => t + 1)}
                            className="ml-auto p-1 rounded-md text-slate-500 hover:text-purple-300 hover:bg-purple-500/10 transition-colors"
                            title="Refresh"
                        >
                            <RefreshCw size={12} />
                        </button>
                    )}
                </div>

                {loading && !why ? <Skeleton /> : why?.status === 'ok' ? (
                    <div className="space-y-3">
                        <p className="text-base sm:text-lg font-bold text-white leading-snug">{why.headline}</p>
                        <ul className="space-y-1">
                            {BULLETS.filter(b => why[b.key]).map(b => (
                                <li key={b.key} className="flex gap-2 text-sm text-slate-300">
                                    <span className="w-16 flex-shrink-0 text-[11px] font-bold uppercase tracking-wider text-slate-500 pt-0.5">{b.label}</span>
                                    <span>{why[b.key]}</span>
                                </li>
                            ))}
                        </ul>
                        <LearnMore why={why} />
                    </div>
                ) : (
                    <p className="text-sm text-slate-500">
                        {why?.status === 'ai_unavailable' ? 'Automatic explanation unavailable right now.' : 'Explanation unavailable, try again in a moment.'}
                    </p>
                )}

                {forYou && (
                    <div className={`flex items-start gap-2 rounded-xl border px-4 py-3 ${FOR_YOU_STYLE[forYou.tone]}`}>
                        <UserRound size={14} className="text-slate-400 mt-0.5 flex-shrink-0" />
                        <p className="text-sm text-slate-200 leading-relaxed">
                            <span className="font-semibold text-white">Your stocks: </span>{forYou.text}
                        </p>
                    </div>
                )}

                <p className="text-[10px] text-slate-600 leading-relaxed">
                    AI-generated from today&apos;s prices and news. Information only, not investment advice.
                </p>
            </div>
        </div>
    );
}
