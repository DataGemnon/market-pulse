/** Shared by the server (analysis) and the client (labels). No server imports here. */

export type Tone = 'positive' | 'neutral' | 'negative';

export type FilingAnalysis = {
    status: 'ok' | 'ai_unavailable' | 'document_unreachable' | 'error';
    summary: string;
    keyPoints: string[];
    whyItMatters: string;
    tone: Tone | null;
    toneReason: string;
};

export function normalizeTone(value: unknown): Tone {
    const text = String(value ?? '').toLowerCase();
    if (text.startsWith('pos')) return 'positive';
    if (text.startsWith('neg') || text.startsWith('nég')) return 'negative';
    return 'neutral';
}

export const TONE_LABEL: Record<Tone, string> = { positive: 'Positive', neutral: 'Neutral', negative: 'Negative' };
