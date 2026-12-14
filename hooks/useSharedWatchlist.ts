'use client';

import { useSyncExternalStore } from 'react';

/**
 * The dashboard owns the watchlist (localStorage or Supabase). Components
 * outside it, like the market brief at the top of the page, read it here.
 */

let current: string[] = [];
const listeners = new Set<() => void>();

export function publishWatchlist(symbols: string[]): void {
    if (symbols.join(',') === current.join(',')) return;
    current = symbols;
    listeners.forEach(listener => listener());
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

const EMPTY: string[] = [];

export function useSharedWatchlist(): string[] {
    return useSyncExternalStore(subscribe, () => current, () => EMPTY);
}
