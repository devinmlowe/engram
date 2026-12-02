/**
 * FSRS-inspired confidence decay model for semantic memories.
 *
 * Memories decay in retrievability over time, modulated by:
 * - Type-specific initial stability (pattern > preference > fact)
 * - Access history (corroboration factor)
 * - Successful retrievals (stability growth)
 * - Contradictions (stability penalty)
 *
 * Key formulas:
 *   retrievability(t) = 0.9 ^ (days_since_access / stability)
 *   corroboration     = min(1.0, 0.5 + 0.1 * access_count)
 *   confidence        = base_confidence * corroboration * retrievability
 *   freshness         = 0.5 ^ (age_days / FRESHNESS_HALF_LIFE_DAYS)
 *   retrieval_score   = 0.55 * relevance + 0.25 * retrievability + 0.20 * importance
<<<<<<< HEAD
 *                       + freshness_weight * freshness
=======
 *                       + conflict adjustment (+WIN_BOOST survivor / -LOSS_PENALTY loser)
>>>>>>> 438c5bd (Add conflict-aware term to searchSemantic ranking (#157))
 */

import type { Memory } from "./types.js";
import type { MemoryHealth } from "./types.js";
import {
  INITIAL_STABILITY,
  STABILITY_GROWTH_RATE,
  CONTRADICTION_PENALTY,
  PRUNE_THRESHOLD,
  FRESHNESS_WEIGHT,
  FRESHNESS_HALF_LIFE_DAYS,
} from "./types.js";

// ─── Core Decay Functions ───────────────────────────────────────

/**
 * Compute the current retrievability of a memory.
 *
 * Uses the FSRS power-law decay formula:
 *   R(t) = 0.9 ^ (days_since_last_access / stability)
 *
 * If the memory has never been accessed, days since creation is used.
 * Returns a value in [0, 1] where 1 means perfectly retrievable.
 */
export function computeRetrievability(
  memory: Memory,
  now?: number,
): number {
  const currentTime = now ?? Math.floor(Date.now() / 1000);
  const lastAccess = memory.lastAccessed ?? memory.createdAt;
  const daysSinceAccess = (currentTime - lastAccess) / 86400;

  if (daysSinceAccess <= 0) return 1.0;

  const stability = getEffectiveStability(memory);
  return Math.pow(0.9, daysSinceAccess / stability);
}

/**
 * Compute the composite confidence score for a memory.
 *
 *   confidence = base_confidence * corroboration_factor * retrievability
 *
 * Where:
 *   corroboration_factor = min(1.0, 0.5 + 0.1 * access_count)
 *
 * This models the idea that memories accessed more often are more
 * corroborated (independently confirmed), while memories that haven't
 * been accessed recently are less reliable.
 */
export function computeConfidence(
  memory: Memory,
  now?: number,
): number {
  const retrievability = computeRetrievability(memory, now);
  const corroboration = computeCorroborationFactor(memory.accessCount);
  return memory.confidence * corroboration * retrievability;
}

/** Score boost for a memory that survived a conflict (winner only). */
export const CONFLICT_WIN_BOOST = 0.1;
/** Score penalty for a memory recorded as a conflict loser (loser only). */
export const CONFLICT_LOSS_PENALTY = 0.2;

/**
 * Compute a unified retrieval score combining semantic relevance,
 * temporal retrievability, and importance.
 *
 *   score = 0.55 * relevance + 0.25 * retrievability + 0.20 * importance
 *
 * @param relevance - semantic similarity score [0, 1]
 * @param memory - the memory being scored
 * @param now - optional unix timestamp override
 * @param freshnessWeight - weight of the freshness term; 0 reproduces the legacy score exactly
 */
export function computeRetrievalScore(
  relevance: number,
  memory: Memory,
  now?: number,
  freshnessWeight: number = FRESHNESS_WEIGHT,
  conflict?: { wins: number; losses: number },
): number {
  const retrievability = computeRetrievability(memory, now);
  const base = 0.55 * relevance + 0.25 * retrievability + 0.20 * memory.importance;
  // Additive composition: freshness term (REQ-ENG-156.x) + conflict term (REQ-ENG-157.x).
  // weight 0 with no conflict => bit-identical legacy base; no conflict => identical to
  // the post-#182 formula; conflict adds boost/penalty on top of both.
  let score = base;
  if (freshnessWeight !== 0) score += freshnessWeight * computeFreshness(memory, now);
  if (conflict) {
    if (conflict.wins > 0 && conflict.losses === 0) score += CONFLICT_WIN_BOOST;
    else if (conflict.losses > 0 && conflict.wins === 0) score -= CONFLICT_LOSS_PENALTY;
  }
  return score;
}

/**
 * Freshness in [0, 1]: 0.5 ^ (age_days / half-life), where age is measured
 * from eventTs (falling back to createdAt). lastAccessed is deliberately
 * ignored so access never makes a stale fact look fresh.
 */
export function computeFreshness(memory: Memory, now?: number): number {
  const currentTime = now ?? Math.floor(Date.now() / 1000);
  const ageDays = Math.max(0, (currentTime - (memory.eventTs ?? memory.createdAt)) / 86400);
  return Math.pow(0.5, ageDays / FRESHNESS_HALF_LIFE_DAYS);
}

// ─── State Transitions ──────────────────────────────────────────

/**
 * Compute new stability and importance after a successful access.
 *
 * The FSRS insight: harder retrievals (low R) produce more stability growth.
 *   new_stability = stability * (1 + STABILITY_GROWTH_RATE * (1 - R))
 *   new_importance = min(1.0, importance + 0.02)
 *
 * Returns the new stability and importance values (caller persists them).
 */
export function onSuccessfulAccess(
  memory: Memory,
  now?: number,
): { stability: number; importance: number } {
  const R = computeRetrievability(memory, now);
  const currentStability = getEffectiveStability(memory);
  const newStability = currentStability * (1 + STABILITY_GROWTH_RATE * (1 - R));
  const newImportance = Math.min(1.0, memory.importance + 0.02);

  return {
    stability: newStability,
    importance: newImportance,
  };
}

/**
 * Compute new stability after a contradiction is detected.
 *
 *   new_stability = stability * CONTRADICTION_PENALTY (0.8)
 *
 * This reduces the memory's perceived reliability, making it decay faster.
 */
export function onContradiction(
  memory: Memory,
): { stability: number } {
  const currentStability = getEffectiveStability(memory);
  return {
    stability: currentStability * CONTRADICTION_PENALTY,
  };
}

// ─── Pruning & Health ───────────────────────────────────────────

/**
 * Determine if a memory is eligible for pruning.
 *
 * A memory is prune-eligible when its composite confidence
 * drops below PRUNE_THRESHOLD (0.1).
 */
export function isPruneEligible(
  memory: Memory,
  now?: number,
): boolean {
  return computeConfidence(memory, now) < PRUNE_THRESHOLD;
}

/**
 * Get a comprehensive health assessment for a memory.
 */
export function getMemoryHealth(
  memory: Memory,
  now?: number,
): MemoryHealth {
  const retrievability = computeRetrievability(memory, now);
  const stability = getEffectiveStability(memory);
  const confidence = computeConfidence(memory, now);

  return {
    memoryId: memory.id,
    retrievability,
    stability,
    confidence,
    pruneEligible: confidence < PRUNE_THRESHOLD,
  };
}

// ─── Internal Helpers ───────────────────────────────────────────

/**
 * Compute the corroboration factor from access count.
 *
 *   factor = min(1.0, 0.5 + 0.1 * access_count)
 *
 * Starts at 0.5 (unconfirmed), grows by 0.1 per access, caps at 1.0.
 */
function computeCorroborationFactor(accessCount: number): number {
  return Math.min(1.0, 0.5 + 0.1 * accessCount);
}

/**
 * Get the effective stability for a memory.
 *
 * Prefers the persisted per-memory stability (memories.stability, written by
 * recordAccess/applyContradiction); falls back to the type's initial constant
 * for memories that have never been reinforced or penalized.
 */
function getEffectiveStability(memory: Memory): number {
  return memory.stability ?? INITIAL_STABILITY[memory.type];
}
