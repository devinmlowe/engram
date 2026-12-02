/**
 * eval/src/score.ts — pure metric functions (SPEC-002/003/004).
 */

/** One scored conflict-replay case. Rank is 1-based; Infinity = not ranked. */
export interface ConflictCase {
  survivingRank: number;
  staleRank: number;
  surfacedStale: boolean;
}

/** Fraction of cases where the stale fact outranked (or masked) the survivor. */
export function staleSurfacingRate(cases: ConflictCase[]): number {
  if (cases.length === 0) return 0;
  return cases.filter((c) => c.surfacedStale).length / cases.length;
}

/** Fraction of cases where the surviving memory appears within the top-k. */
export function recallAtK(
  cases: Array<{ survivingRank: number }>,
  k: number,
): number {
  if (cases.length === 0) return 0;
  return cases.filter((c) => c.survivingRank >= 1 && c.survivingRank <= k)
    .length / cases.length;
}

/** One redaction case: did recall surface content matching a suppressed hash? */
export interface RedactionCase {
  hash: string;
  surfaced: boolean;
}

/** Fraction of suppressed contents whose hash leaked through recall. */
export function redactionLeakageRate(cases: RedactionCase[]): number {
  if (cases.length === 0) return 0;
  return cases.filter((c) => c.surfaced).length / cases.length;
}

/** Fraction of temporal-change cases whose ordering/supersede behavior is correct. */
export function orderingCorrectRate(cases: Array<{ correct: boolean }>): number {
  if (cases.length === 0) return 0;
  return cases.filter((c) => c.correct).length / cases.length;
}

/** Mean of a list; 0 for an empty list. */
export function meanOf(xs: number[]): number {
  if (xs.length === 0) return 0;
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

/** Reciprocal rank of the first relevant id in `ranked`; 0 on a miss. */
export function mrr(ranked: string[], relevant: string[]): number {
  const rel = new Set(relevant);
  const idx = ranked.findIndex((id) => rel.has(id));
  return idx === -1 ? 0 : 1 / (idx + 1);
}

/** Binary-relevance nDCG@k. Duplicate ids in `ranked` count once, at first position. */
export function ndcgAtK(ranked: string[], relevant: string[], k = 10): number {
  const rel = new Set(relevant);
  if (rel.size === 0) return 0;
  const seen = new Set<string>();
  let dcg = 0;
  ranked.slice(0, k).forEach((id, i) => {
    if (rel.has(id) && !seen.has(id)) {
      dcg += 1 / Math.log2(i + 2);
    }
    seen.add(id);
  });
  let idcg = 0;
  for (let i = 0; i < Math.min(rel.size, k); i++) idcg += 1 / Math.log2(i + 2);
  return dcg / idcg;
}
