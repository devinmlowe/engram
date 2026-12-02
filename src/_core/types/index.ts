/**
 * Cross-domain types for the Engram cognitive memory system.
 *
 * These types are shared across multiple domains and live in _core.
 * Domain-specific types live in their respective domain directories.
 */

// ─── Semantic Layer (shared) ────────────────────────────────────
// MemoryType lives here because SearchOptions references it.

export type MemoryType =
  | "preference"
  | "decision"
  | "pattern"
  | "fact"
  | "solution"
  | "convention";

/**
 * How a memory entered the store. `smoke` marks the rows the `extraction
 * smoke` doctor check writes from the user's most recent conversation (#61):
 * real memories, but easy to find (`engram memories list`) and `forget`.
 */
export type MemorySource = "user" | "dream" | "rlm" | "import" | "hermes-mirror" | "smoke";

// ─── Search & Retrieval ─────────────────────────────────────────

export type SearchMode = "vector" | "text" | "hybrid";
export type SearchSource = "episodic" | "semantic" | "graph";

export interface SearchOptions {
  query: string;
  sources?: SearchSource[];
  mode?: SearchMode;
  limit?: number;
  budget?: number; // max tokens in response
  after?: string; // ISO date (YYYY-MM-DD), inclusive of that day's start
  before?: string; // ISO date (YYYY-MM-DD), start-of-day bound (that day excluded)
  types?: MemoryType[];
  depth?: "shallow" | "deep";
  /** Restrict semantic results to these tenant scopes; omit for all (ADR-010). */
  scopes?: string[];
  /**
   * Which timestamp after/before/anniversary apply to. "filed" (default) =
   * when the memory was recorded; "event" = when the described events
   * happened (semantic: earliest source exchange, falling back to created_at;
   * episodic: identical to "filed" since the exchange timestamp is the event).
   */
  dateBasis?: DateBasis;
  /** Match rows whose basis timestamp falls on this month/day in any year. */
  anniversary?: Anniversary;
  /** Semantic only: override the freshness weight in ranking (0 = legacy scoring). */
  freshnessWeight?: number;
}

export type DateBasis = "filed" | "event";

export interface Anniversary {
  month: number; // 1-12
  day: number; // 1-31
}

/** Temporal filter that was actually applied to a recall (transparency). */
export interface DateFilterMeta {
  basis: DateBasis;
  after?: string;
  before?: string;
  anniversary?: Anniversary;
  hint?: string;
  note?: string;
  overridden?: Array<"after" | "before">;
}

export interface SearchResult {
  id: string;
  source: SearchSource;
  score: number; // 0.0-1.0 unified relevance score
  content: string; // formatted content
  metadata: Record<string, unknown>;
  tokenEstimate: number;
}

export interface RecallResponse {
  results: SearchResult[];
  tokensUsed: number;
  totalResults: number;
  query: string;
  /** Present whenever a date filter (explicit, hinted, or anniversary) was requested. */
  dateFilter?: DateFilterMeta;
}

// ─── Reranking ──────────────────────────────────────────────────

export interface RerankerConfig {
  enabled: boolean;
  model: string; // e.g. 'Xenova/bge-reranker-base'
  topK: number; // final number of results after reranking
  blendWeight: number; // weight for reranker score: final = blend*reranker + (1-blend)*rrf
}

// ─── Configuration ──────────────────────────────────────────────

export interface EngramConfig {
  dataDir: string; // resolved by loadConfig(): ENGRAM_DATA_DIR, else the platform default
  dbPath: string; // {dataDir}/engram.db
  archiveDir: string; // {dataDir}/archive
  logsDir: string; // {dataDir}/logs
  claudeProjectsDir: string; // ~/.claude/projects
  /** resolved by loadConfig(): ENGRAM_MODEL_CACHE_DIR, else $HF_HOME/hub, else {dataDir}/models (#53) */
  modelCacheDir: string;
  /** which of those tiers won, for `engram doctor` / `engram migrate` output */
  modelCacheSource: "ENGRAM_MODEL_CACHE_DIR" | "override" | "HF_HOME" | "default";

  embedding: {
    model: string; // nomic-embed-text-v1.5
    dimensions: number; // 256 (MRL truncation)
    maxTokens: number; // 8192
  };

  search: {
    defaultLimit: number; // 10
    defaultBudget: number; // 1500 tokens
    rrfK: number; // 60 (RRF fusion constant)
    rerankEnabled: boolean;
    reranker: RerankerConfig;
  };

  dream: {
    localModel?: string; // Ollama model tag (ENGRAM_LOCAL_MODEL)
    localModelFallbacks?: string[]; // Ollama tags tried in order when localModel is not pulled (ENGRAM_LOCAL_MODEL_FALLBACKS)
    openrouterModel?: string; // OpenRouter model ID (e.g. google/gemini-2.5-flash-lite)
    apiModel: string; // claude haiku
    apiFallbackModel: string; // claude sonnet
    concurrency: number; // parallel work items
    scheduleHour: number; // 2 (2 AM)
  };

  decay: {
    preference: number; // 0.01
    decision: number; // 0.02
    fact: number; // 0.05
    pattern: number; // 0.005
    solution: number; // 0.03
    convention: number; // 0.015
  };

  forget: {
    /**
     * Days a forgotten (soft-deleted) memory is kept before dream prune
     * hard-deletes it (ENGRAM_FORGET_RETENTION_DAYS, default 30; 0 = purge
     * on the next prune). `forget --hard` / `engram memories purge` bypass it (#56).
     */
    retentionDays: number;
  };
}
