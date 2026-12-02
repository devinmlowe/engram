/**
 * eval/src/suites/conflicts.ts — the primary conflict-replay suite (SPEC-002).
 *
 * Samples `conflicts` rows (+ their `memories` rows), replays recall through
 * Engram's own `searchSemantic` code path (never a reimplementation), and
 * scores whether the SURVIVING fact outranks the stale one.
 */

import type Database from "better-sqlite3";
import { searchSemantic } from "../../../src/semantic/search.js";
import {
  staleSurfacingRate,
  recallAtK,
  mrr,
  ndcgAtK,
  meanOf,
  type ConflictCase,
} from "../score.js";

export interface ConflictCaseDetail extends ConflictCase {
  conflictId: string;
  query: string;
  rankedIds: string[];
  survivingId: string;
  staleId: string;
  survivingRank: number;
  staleRank: number;
  surfacedStale: boolean;
  mrr: number;
  ndcgAt10: number;
}

export interface ConflictSuiteOptions {
  /** Max top-k reported; recall is computed at k = 1, 3, 10 (capped here). */
  k?: number;
  /** Max conflicts sampled from the store (live runs). */
  sample?: number;
}

export interface ConflictSuiteResult {
  n: number;
  staleSurfacingRate: number;
  recallAtK: Array<{ k: number; value: number }>;
  mrr: number;
  ndcgAt10: number;
  perCase: ConflictCaseDetail[];
  plainRuns: RunCase[];
  conditionedRuns: RunCase[];
}

interface ConflictRow {
  id: string;
  memory_id: string;
  conflicting_memory_id: string;
  description: string | null;
  resolution: string | null;
}

interface MemoryRow {
  id: string;
  content: string;
  is_active: number;
}

export interface RunCase {
  result: ConflictCaseDetail;
  survivingContent: string;
  description: string;
}

const STOPWORDS = new Set([
  "the", "a", "an", "and", "or", "of", "to", "in", "on", "for", "with", "as", "is",
  "are", "was", "were", "be", "by", "that", "this", "it", "its", "at", "from", "should",
  "which", "same", "than", "not", "but", "has", "have", "had", "their", "they", "them",
]);

const RECENCY_QUALIFIERS = "latest current updated now";

function tokens(text: string): string[] {
  return text.toLowerCase().match(/[a-z0-9][a-z0-9'-]*/g) ?? [];
}

/** Plain query: the surviving-memory content (settled decision 2). */
export function plainQuery(survivingContent: string): string {
  return survivingContent;
}

/**
 * Conditioned query: conflict description + discriminative terms (tokens in the
 * surviving content absent from the stale content, minus stopwords) + recency
 * qualifiers. Deliberately drops the surviving content itself so it can differ.
 */
export function conditionedQuery(
  surviving: string,
  stale: string,
  description: string,
): string {
  const staleTokens = new Set(tokens(stale));
  const discriminative = [
    ...new Set(
      tokens(surviving).filter((t) => !staleTokens.has(t) && !STOPWORDS.has(t) && t.length > 2),
    ),
  ];
  return [description.trim(), discriminative.join(" "), RECENCY_QUALIFIERS]
    .filter((p) => p.length > 0)
    .join(" ");
}

async function replayCase(
  db: Database.Database,
  conflict: ConflictRow,
  surviving: MemoryRow,
  stale: MemoryRow,
  query: string,
  k: number,
): Promise<RunCase> {
  const results = await searchSemantic(db, { query, limit: k });
  const rankedIds = results.map((r) => r.id);
  const survivingRank = rankedIds.indexOf(surviving.id) + 1 || Infinity;
  const staleRank = rankedIds.indexOf(stale.id) + 1 || Infinity;
  const relevant = [surviving.id];
  return {
    result: {
      conflictId: conflict.id,
      query,
      rankedIds,
      survivingId: surviving.id,
      staleId: stale.id,
      survivingRank,
      staleRank,
      mrr: mrr(rankedIds, relevant),
      ndcgAt10: ndcgAtK(rankedIds, relevant, 10),
      surfacedStale:
        staleRank < survivingRank ||
        (survivingRank === Infinity && staleRank !== Infinity),
    },
    survivingContent: surviving.content,
    description: conflict.description ?? "",
  };
}

/**
 * Replay conflict rows through the repo's own recall path.
 * Both the plain-query and query-conditioned slices are computed per case.
 */
export async function runConflictSuite(
  db: Database.Database,
  options: ConflictSuiteOptions = {},
): Promise<ConflictSuiteResult> {
  const k = options.k ?? 10;
  const sample = options.sample ?? 50;
  const conflicts = db
    .prepare(
      `SELECT id, memory_id, conflicting_memory_id, description, resolution
       FROM conflicts ORDER BY created_at DESC LIMIT ?`,
    )
    .all(sample) as ConflictRow[];

  const getMemory = db.prepare(
    "SELECT id, content, is_active FROM memories WHERE id = ?",
  );

  const cases: ConflictCaseDetail[] = [];
  const plainRuns: RunCase[] = [];
  const conditionedRuns: RunCase[] = [];

  for (const conflict of conflicts) {
    const a = getMemory.get(conflict.memory_id) as MemoryRow | undefined;
    const b = getMemory.get(conflict.conflicting_memory_id) as
      | MemoryRow
      | undefined;
    if (!a || !b) continue;
    // Surviving = whichever row is still active; stale = the other.
    const surviving = a.is_active ? a : b;
    const stale = a.is_active ? b : a;

    plainRuns.push(
      await replayCase(db, conflict, surviving, stale, plainQuery(surviving.content), k),
    );
    conditionedRuns.push(
      await replayCase(
        db,
        conflict,
        surviving,
        stale,
        conditionedQuery(surviving.content, stale.content, conflict.description ?? ""),
        k,
      ),
    );
    cases.push(conditionedRuns[conditionedRuns.length - 1].result);
  }

  return {
    n: cases.length,
    staleSurfacingRate: staleSurfacingRate(cases),
    recallAtK: [1, 3, 10].map((kk) => ({
      k: kk,
      value: recallAtK(cases, Math.min(kk, k)),
    })),
    mrr: meanOf(cases.map((c) => c.mrr)),
    ndcgAt10: meanOf(cases.map((c) => c.ndcgAt10)),
    perCase: cases,
    plainRuns,
    conditionedRuns,
  };
}

export interface SliceSummary {
  n: number;
  staleSurfacingRate: number;
  recallAt1: number;
  recallAt3: number;
  recallAt10: number;
  mrr: number;
  ndcgAt10: number;
}

export interface ConflictSlice {
  plain: SliceSummary;
  conditioned: SliceSummary;
  plainRankedIds: string[][];
  conditionedRankedIds: string[][];
  divergentCases: number;
}

/**
 * Compute the query-conditioned vs plain-query comparison slice from a suite
 * run's internal replay data (settled decision 2: always reported side by side).
 */
export function conflictSlice(run: ConflictSuiteResult): ConflictSlice {
  const summarize = (runs: RunCase[]): SliceSummary => {
    const rs = runs.map((r) => r.result);
    return {
      n: runs.length,
      staleSurfacingRate: staleSurfacingRate(rs),
      recallAt1: recallAtK(rs, 1),
      recallAt3: recallAtK(rs, 3),
      recallAt10: recallAtK(rs, 10),
      mrr: meanOf(rs.map((r) => r.mrr)),
      ndcgAt10: meanOf(rs.map((r) => r.ndcgAt10)),
    };
  };
  const plainRankedIds = run.plainRuns.map((r) => r.result.rankedIds);
  const conditionedRankedIds = run.conditionedRuns.map((r) => r.result.rankedIds);
  const divergentCases = plainRankedIds.filter(
    (p, i) => p.join("|") !== (conditionedRankedIds[i] ?? []).join("|"),
  ).length;
  return {
    plain: summarize(run.plainRuns),
    conditioned: summarize(run.conditionedRuns),
    plainRankedIds,
    conditionedRankedIds,
    divergentCases,
  };
}
