'use client';

import { useEffect, useState } from 'react';
import { Sparkles, UserRound, RefreshCw } from 'lucide-react';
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
                    <span className="text-xs font-bold uppercase tracking-widest text-purple-300">Pourquoi les marchés bougent</span>
                    {why?.status === 'ok' && (
                        <span className="text-[10px] text-slate-500">
                            · mis à jour à {new Date(why.generatedAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}
                        </span>
                    )}
                    {!loading && (
                        <button
                            onClick={() => setTick(t => t + 1)}
                            className="ml-auto p-1 rounded-md text-slate-500 hover:text-purple-300 hover:bg-purple-500/10 transition-colors"
                            title="Actualiser"
                        >
                            <RefreshCw size={12} />
                        </button>
                    )}
                </div>

                {loading && !why ? <Skeleton /> : why?.status === 'ok' ? (
                    <div className="space-y-2">
                        <p className="text-base sm:text-lg font-semibold text-white leading-snug">{why.headline}</p>
                        <p className="text-sm text-slate-300 leading-relaxed">{why.explanation}</p>
                        {why.watch && (
                            <p className="text-sm text-slate-400 leading-relaxed"><span className="text-slate-300">À suivre : </span>{why.watch}</p>
                        )}
                    </div>
                ) : (
                    <p className="text-sm text-slate-500">
                        {why?.status === 'ai_unavailable' ? 'Explication automatique indisponible pour le moment.' : 'Explication indisponible, réessaie dans un instant.'}
                    </p>
                )}

                {forYou && (
                    <div className={`rounded-xl border p-4 ${FOR_YOU_STYLE[forYou.tone]}`}>
                        <div className="flex items-center gap-2 mb-1.5">
                            <UserRound size={13} className="text-slate-400" />
                            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Ce que ça change pour tes titres</span>
                        </div>
                        <p className="text-sm text-slate-200 leading-relaxed">{forYou.text}</p>
                    </div>
                )}

                <p className="text-[11px] text-slate-500 leading-relaxed">
                    Explication générée par IA à partir des cours et de l&apos;actualité du jour. Information et pédagogie uniquement, pas un conseil en investissement.
                </p>
            </div>
        </div>
    );
}
