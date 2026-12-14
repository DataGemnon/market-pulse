/**
 * Prompts of the market brief (pure, testable). Two parts:
 * - "why": why the main indices move today, the same text for everyone;
 * - "forYou": what it means for the reader's watchlist, from measured moves only.
 */

export type IndexMove = { name: string; changePct: number };
export type NewsLine = { title: string; source: string; publishedAt: string; text: string };
export type StockMove = { symbol: string; name: string; changePct: number };

export type MarketBriefWhy = {
    status: 'ok' | 'ai_unavailable' | 'error';
    headline: string;      // one short line: direction and main cause
    explanation: string;   // 2 to 3 sentences in plain French
    watch: string;         // one thing worth following next, never an action to take
    generatedAt: string;
};

export type MarketBriefForYou = {
    status: 'ok' | 'ai_unavailable' | 'error';
    text: string;
    tone: 'positive' | 'negative' | 'mixed';
};

const signed = (value: number) => `${value >= 0 ? '+' : ''}${value.toFixed(2)} %`;

export function describeIndices(indices: IndexMove[]): string {
    return indices.map(i => `${i.name} ${signed(i.changePct)}`).join(' | ') || 'indisponible';
}

/** One unambiguous line the model must stay consistent with. */
export function marketDirection(us: IndexMove[], europe: IndexMove[]): string {
    const avg = (list: IndexMove[]) => (list.length ? list.reduce((s, i) => s + i.changePct, 0) / list.length : null);
    const label = (value: number | null, zone: string) =>
        value === null ? `${zone} : pas de données`
            : value > 0.4 ? `${zone} : EN HAUSSE (${signed(value)} en moyenne)`
                : value < -0.4 ? `${zone} : EN BAISSE (${signed(value)} en moyenne)`
                    : `${zone} : QUASI STABLE (${signed(value)} en moyenne)`;
    return `${label(avg(us), 'États-Unis')} ; ${label(avg(europe), 'Europe')}`;
}

export function buildWhyPrompt(input: {
    nowParis: string;
    us: IndexMove[];
    europe: IndexMove[];
    asia: IndexMove[];
    sectors: IndexMove[];
    shocks: string[];
    macro: string[];
    news: NewsLine[];
    noAdviceRule: string;
}): string {
    const topSectors = [...input.sectors].sort((a, b) => Math.abs(b.changePct) - Math.abs(a.changePct)).slice(0, 4);
    const news = input.news.map((n, i) => `[${i + 1}] ${n.source}, ${n.publishedAt}\n${n.title}\n${n.text}`).join('\n\n');
    return `Tu écris le point marché d'une application pour investisseurs particuliers débutants, en français.
Nous sommes le ${input.nowParis} (heure de Paris).

CHIFFRES EN DIRECT (ils font foi, ton texte doit être cohérent avec eux) :
${marketDirection(input.us, input.europe)}
États-Unis : ${describeIndices(input.us)}
Europe : ${describeIndices(input.europe)}
Asie : ${describeIndices(input.asia)}
Secteurs américains les plus en mouvement : ${describeIndices(topSectors)}

CHOCS DE MARCHÉ DÉTECTÉS (dernières 24 h) :
${input.shocks.length ? input.shocks.join('\n') : 'aucun'}

RENDEZ-VOUS MACRO (hier, aujourd'hui, demain) :
${input.macro.length ? input.macro.join('\n') : 'aucun'}

ACTUALITÉS DES DERNIÈRES 24 H (pour trouver POURQUOI ça bouge) :
${news || 'aucune'}

Écris un objet JSON :
- "headline" : une phrase de 15 mots maximum qui dit dans quel sens vont les marchés et la cause principale.
- "explanation" : 2 à 3 phrases simples : ce qui fait monter ou baisser les indices aujourd'hui (nomme l'événement précis : chiffre d'inflation, décision de banque centrale, résultats d'une grande entreprise, déclaration politique…), et pourquoi cela joue sur les cours, expliqué à quelqu'un qui n'a jamais investi. Si l'Europe et les États-Unis divergent, dis-le.
- "watch" : une phrase sur le prochain élément à suivre (un chiffre, une décision, une publication), sans dire quoi faire.
Règles :
- Si les actualités ne donnent pas de cause claire, dis-le honnêtement (« sans déclencheur net ») au lieu d'en inventer une.
- Pas de ticker d'ETF (dis « le Nasdaq », « le S&P 500 », pas QQQ ou SPY). Pas de jargon sans explication.
- ${input.noAdviceRule}
Réponds uniquement avec l'objet JSON {"headline":"...","explanation":"...","watch":"..."}.`;
}

export function forYouTone(moves: StockMove[]): MarketBriefForYou['tone'] {
    const avg = moves.reduce((s, m) => s + m.changePct, 0) / Math.max(moves.length, 1);
    return avg > 0.5 ? 'positive' : avg < -0.5 ? 'negative' : 'mixed';
}

export function buildForYouPrompt(input: { why: MarketBriefWhy; moves: StockMove[]; indices: IndexMove[]; noAdviceRule: string }): string {
    const moves = [...input.moves]
        .sort((a, b) => Math.abs(b.changePct) - Math.abs(a.changePct))
        .map(m => `${m.name || m.symbol} (${m.symbol}) ${signed(m.changePct)}`)
        .join(', ');
    return `Contexte de marché du jour, déjà expliqué au lecteur : ${input.why.headline} ${input.why.explanation}
Indices : ${describeIndices(input.indices)}
Variations du jour des titres que suit le lecteur : ${moves}

Écris 2 phrases en français simple, 45 mots maximum au total, pour lui dire ce que la séance change pour SES titres :
1. Comment ses titres ont réagi par rapport au marché (cite les plus gros écarts avec leurs chiffres).
2. Si un lien avec la cause du jour est plausible (secteur, pays, devise, taux), explique-le ; sinon dis qu'un mouvement propre à l'entreprise est possible.
Décris, n'oriente pas : ${input.noAdviceRule}
Réponds uniquement avec les 2 phrases.`;
}
