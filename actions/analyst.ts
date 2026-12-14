'use server';

import { getRecentRatingChanges } from '@/lib/market-data';
import { RatingChange } from '@/types';

export async function getRecentRatingChangesAction(): Promise<RatingChange[]> {
    return getRecentRatingChanges();
}

export async function getWatchlistRatingChangesAction(watchlist: string[]): Promise<RatingChange[]> {
    return getRecentRatingChanges(watchlist);
}
