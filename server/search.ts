// Utilitários de busca textual tolerante a erros de digitação.
// Funções puras (sem dependências) para permitir testes isolados.

export const SEARCH_CANDIDATE_LIMIT = 1000;
// Casamento parcial (token/substring) e tolerante a erros só é ativado a partir de 2 caracteres,
// e o casamento por substring bruto (mais amplo) só a partir de 3,
// evitando que consultas curtas retornem resultados excessivamente amplos.
const SEARCH_MIN_PARTIAL_LENGTH = 2;
const SEARCH_MIN_SUBSTRING_LENGTH = 3;
const SEARCH_MIN_SIMILARITY = 0.6;

type SearchMatch = { tier: number; score: number };

// Normaliza texto para comparação: remove acentos/cedilha, caixa, pontuação e espaços excedentes.
export function foldForSearch(value: unknown): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Distância de Damerau-Levenshtein (OSA) limitada: conta inserção, remoção,
// substituição e transposição de caracteres adjacentes como 1 edição (ex.: "padraia" ~ "padaria").
// Aborta cedo quando o custo da linha excede `max`.
function boundedDamerauLevenshtein(a: string, b: string, max: number): number {
  if (a === b) return 0;
  const lenA = a.length;
  const lenB = b.length;
  if (Math.abs(lenA - lenB) > max) return max + 1;
  if (lenA === 0) return lenB;
  if (lenB === 0) return lenA;

  let prev2 = new Array<number>(lenB + 1).fill(0);
  let prev = new Array<number>(lenB + 1);
  let curr = new Array<number>(lenB + 1);
  for (let j = 0; j <= lenB; j += 1) prev[j] = j;

  for (let i = 1; i <= lenA; i += 1) {
    curr[0] = i;
    let rowMin = curr[0];
    const codeA = a.charCodeAt(i - 1);
    const codeAPrev = i > 1 ? a.charCodeAt(i - 2) : -1;
    for (let j = 1; j <= lenB; j += 1) {
      const codeB = b.charCodeAt(j - 1);
      const cost = codeA === codeB ? 0 : 1;
      const deletion = prev[j] + 1;
      const insertion = curr[j - 1] + 1;
      const substitution = prev[j - 1] + cost;
      let best = deletion < insertion ? deletion : insertion;
      if (substitution < best) best = substitution;
      if (i > 1 && j > 1 && codeA === b.charCodeAt(j - 2) && codeAPrev === codeB) {
        const transposition = prev2[j - 2] + 1;
        if (transposition < best) best = transposition;
      }
      curr[j] = best;
      if (best < rowMin) rowMin = best;
    }
    if (rowMin > max) return max + 1;
    const swap = prev2;
    prev2 = prev;
    prev = curr;
    curr = swap;
  }
  return prev[lenB];
}

// Tolerância proporcional ao tamanho do token: palavras curtas quase não toleram erro;
// limites maiores só entram em palavras longas, onde coincidências são improváveis.
function maxEditDistanceForToken(length: number): number {
  if (length <= 3) return 0;
  if (length <= 8) return 1;
  if (length <= 12) return 2;
  return 3;
}

function tokenMatchScore(queryToken: string, valueToken: string): number {
  if (!queryToken || !valueToken) return 0;
  if (valueToken === queryToken) return 1;
  if (valueToken.startsWith(queryToken)) return 0.92;

  const max = maxEditDistanceForToken(queryToken.length);
  if (max === 0) return 0;

  const distance = boundedDamerauLevenshtein(queryToken, valueToken, max);
  if (distance > max) return 0;

  const longest = Math.max(queryToken.length, valueToken.length);
  const similarity = longest > 0 ? 1 - distance / longest : 0;
  if (similarity < SEARCH_MIN_SIMILARITY) return 0;
  return 0.6 + 0.35 * similarity;
}

// Classifica o quão bem um valor normalizado corresponde à consulta.
// tier 4 = exato | tier 3 = parcial (prefixo/substring/token exato) | tier 2 = aproximado (erros de digitação)
function fieldMatchScore(foldedQuery: string, foldedValue: string, allowPartial: boolean): SearchMatch | null {
  if (!foldedValue) return null;
  if (foldedValue === foldedQuery) return { tier: 4, score: 1 };
  if (foldedValue.startsWith(foldedQuery)) return { tier: 3, score: 0.95 };

  if (!allowPartial) return null;

  const valueTokens = foldedValue.split(' ').filter(Boolean);
  if (valueTokens.some((token) => token.startsWith(foldedQuery))) return { tier: 3, score: 0.9 };
  if (foldedQuery.length >= SEARCH_MIN_SUBSTRING_LENGTH && foldedValue.includes(foldedQuery)) {
    return { tier: 3, score: 0.8 };
  }

  const queryTokens = foldedQuery.split(' ').filter(Boolean);
  let total = 0;
  let fuzzy = false;
  for (const queryToken of queryTokens) {
    let best = 0;
    for (const valueToken of valueTokens) {
      const score = tokenMatchScore(queryToken, valueToken);
      if (score > best) best = score;
    }
    if (best === 0) return null;
    if (best < 1) fuzzy = true;
    total += best;
  }
  const average = total / queryTokens.length;
  return { tier: fuzzy ? 2 : 3, score: average };
}

// Pesos dos campos secundários: categoria/subcategoria/produto intermediários;
// bairro, endereço e descrição com peso menor. O nome é tratado à parte (prioridade máxima).
const SEARCH_SECONDARY_FIELD_WEIGHTS: Array<{ key: string; weight: number }> = [
  { key: 'category', weight: 3 },
  { key: 'subcategory', weight: 3 },
  { key: 'main_product', weight: 3 },
  { key: 'neighborhood', weight: 2 },
  { key: 'address', weight: 1 },
  { key: 'description', weight: 1 },
];

function readFieldValue(business: Record<string, unknown>, key: string): unknown {
  if (key === 'category') return (business.category as { name?: unknown } | undefined)?.name;
  if (key === 'subcategory') return (business.subcategory as { name?: unknown } | undefined)?.name;
  return business[key];
}

type BusinessSearchScore = {
  name: SearchMatch | null;
  secondary: SearchMatch | null;
};

// Calcula a melhor correspondência do negócio, separando o nome (prioritário)
// dos demais campos (endereço, descrição, bairro, categoria, etc.).
function scoreBusinessForSearch(business: Record<string, unknown>, foldedQuery: string, allowPartial: boolean): BusinessSearchScore | null {
  const name = fieldMatchScore(foldedQuery, foldForSearch(business.name), allowPartial);

  let secondary: SearchMatch | null = null;
  for (const field of SEARCH_SECONDARY_FIELD_WEIGHTS) {
    const foldedValue = foldForSearch(readFieldValue(business, field.key));
    if (!foldedValue) continue;
    const match = fieldMatchScore(foldedQuery, foldedValue, allowPartial);
    if (!match) continue;
    const weighted = match.score * field.weight;
    if (!secondary || match.tier > secondary.tier || (match.tier === secondary.tier && weighted > secondary.score)) {
      secondary = { tier: match.tier, score: weighted };
    }
  }

  if (!name && !secondary) return null;
  return { name, secondary };
}

// Filtra e ordena negócios por relevância.
// O nome do estabelecimento tem prioridade: qualquer correspondência no nome
// (exata, normalizada, parcial ou aproximada) supera correspondências encontradas
// apenas em campos secundários (endereço, descrição, bairro, categoria...).
// Dentro de cada grupo preserva-se a ordem exata > normalizada/parcial > aproximada;
// os desempates são determinísticos (pontuação e, por fim, avaliação).
export function rankBusinessesBySearch<T extends Record<string, unknown>>(businesses: T[], rawQuery: string): T[] {
  const list = Array.isArray(businesses) ? businesses : [];
  const foldedQuery = foldForSearch(rawQuery);
  if (!foldedQuery) return list;

  const allowPartial = foldedQuery.length >= SEARCH_MIN_PARTIAL_LENGTH;
  const ranked: Array<{ business: T; nameTier: number; nameScore: number; secondaryTier: number; secondaryScore: number }> = [];

  for (const business of list) {
    const match = scoreBusinessForSearch(business, foldedQuery, allowPartial);
    if (!match) continue;
    ranked.push({
      business,
      nameTier: match.name ? match.name.tier : 0,
      nameScore: match.name ? match.name.score : 0,
      secondaryTier: match.secondary ? match.secondary.tier : 0,
      secondaryScore: match.secondary ? match.secondary.score : 0,
    });
  }

  ranked.sort((a, b) => {
    if (b.nameTier !== a.nameTier) return b.nameTier - a.nameTier;
    if (b.nameScore !== a.nameScore) return b.nameScore - a.nameScore;
    if (b.secondaryTier !== a.secondaryTier) return b.secondaryTier - a.secondaryTier;
    if (b.secondaryScore !== a.secondaryScore) return b.secondaryScore - a.secondaryScore;
    const aRating = typeof a.business.rating_score === 'number' ? a.business.rating_score : 0;
    const bRating = typeof b.business.rating_score === 'number' ? b.business.rating_score : 0;
    return bRating - aRating;
  });

  return ranked.map((entry) => entry.business);
}
