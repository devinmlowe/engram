/**
 * eval/src/report.ts — report assembly (SPEC-006).
 */

import type { ConflictSuiteResult, ConflictSlice, SliceSummary } from "./suites/conflicts.js";
import type { TemporalSuiteResult } from "./suites/temporal.js";
import type { RedactionSuiteResult } from "./suites/redaction.js";

export const MATERIALLY_WEAK_THRESHOLD = 0.3;

export interface EvalRun {
  mode: "hermetic" | "live";
  storePath: string;
  conflicts: ConflictSuiteResult;
  temporal: TemporalSuiteResult;
  redaction: RedactionSuiteResult;
  slice: ConflictSlice;
  startedAt: string;
  durationMs: number;
}

export interface EvalReport {
  generatedAt: string;
  store: { mode: "hermetic" | "live"; path: string };
  suites: {
    conflicts: {
      n: number;
      staleSurfacingRate: number;
      recallAtK: Array<{ k: number; value: number }>;
      mrr: number;
      ndcgAt10: number;
    };
    temporal: { n: number; orderingCorrectRate: number };
    redaction: { n: number; leakageRate: number };
  };
  conflictVerdict: {
    staleSurfacingRate: number;
    threshold: number;
    materiallyWeak: boolean;
  };
  queryConditionedSlice: {
    plain: SliceSummary;
    conditioned: SliceSummary;
    divergentCases?: number;
  };
  durationMs: number;
}

/** Build the JSON report object from a completed run. */
export function buildReport(run: EvalRun): EvalReport {
  return {
    generatedAt: new Date().toISOString(),
    store: { mode: run.mode, path: run.storePath },
    suites: {
      conflicts: {
        n: run.conflicts.n,
        staleSurfacingRate: run.conflicts.staleSurfacingRate,
        recallAtK: run.conflicts.recallAtK,
        mrr: run.conflicts.mrr,
        ndcgAt10: run.conflicts.ndcgAt10,
      },
      temporal: { n: run.temporal.n, orderingCorrectRate: run.temporal.orderingCorrectRate },
      redaction: { n: run.redaction.n, leakageRate: run.redaction.leakageRate },
    },
    conflictVerdict: {
      staleSurfacingRate: run.conflicts.staleSurfacingRate,
      threshold: MATERIALLY_WEAK_THRESHOLD,
      materiallyWeak: run.conflicts.staleSurfacingRate >= MATERIALLY_WEAK_THRESHOLD,
    },
    queryConditionedSlice: {
      plain: run.slice.plain,
      conditioned: run.slice.conditioned,
      divergentCases: run.slice.divergentCases,
    },
    durationMs: run.durationMs,
  };
}

/** Render the report as markdown (mirrors the JSON verdict). */
export function renderMarkdown(report: EvalReport): string {
  const lines: string[] = [];
  lines.push("# Engram recall eval report");
  lines.push("");
  lines.push(
    report.store.mode === "live"
      ? "**Store mode: live** — live smoke — read-only, not the gate"
      : "**Store mode: hermetic** — the default gate",
  );
  lines.push("");
  lines.push(`Generated: ${report.generatedAt} · store mode: ${report.store.mode} · path: \`${report.store.path}\``);
  lines.push("");
  lines.push("## Conflict verdict");
  lines.push("");
  lines.push(
    `Conflict-axis stale-surfacing rate: **${report.conflictVerdict.staleSurfacingRate.toFixed(4)}** ` +
      `(materially-weak threshold ≥ ${report.conflictVerdict.threshold}) → materiallyWeak: ` +
      `**${report.conflictVerdict.materiallyWeak}**. This number is the evidence, not a verdict on Engram.`,
  );
  lines.push("");
  lines.push("## Suites");
  lines.push("");
  lines.push("| suite | n | metric | value |");
  lines.push("| --- | --- | --- | --- |");
  lines.push(
    `| conflicts | ${report.suites.conflicts.n} | stale-surfacing rate | ${report.suites.conflicts.staleSurfacingRate.toFixed(4)} |`,
  );
  for (const r of report.suites.conflicts.recallAtK) {
    lines.push(`| conflicts | ${report.suites.conflicts.n} | recall@${r.k} | ${r.value.toFixed(4)} |`);
  }
  lines.push(`| conflicts | ${report.suites.conflicts.n} | MRR | ${report.suites.conflicts.mrr.toFixed(4)} |`);
  lines.push(`| conflicts | ${report.suites.conflicts.n} | nDCG@10 | ${report.suites.conflicts.ndcgAt10.toFixed(4)} |`);
  lines.push(
    `| temporal | ${report.suites.temporal.n} | ordering-correct rate | ${report.suites.temporal.orderingCorrectRate.toFixed(4)} |`,
  );
  lines.push(
    `| redaction | ${report.suites.redaction.n} | hash-leakage rate | ${report.suites.redaction.leakageRate.toFixed(4)} |`,
  );
  lines.push("");
  lines.push("## Query-conditioned vs plain-query slice");
  lines.push("");
  lines.push("| slice | n | stale-surfacing rate | recall@1 | recall@3 | recall@10 | MRR | nDCG@10 |");
  lines.push("| --- | --- | --- | --- | --- | --- | --- | --- |");
  const s = report.queryConditionedSlice;
  for (const [name, v] of [["plain", s.plain], ["conditioned", s.conditioned]] as const) {
    lines.push(
      `| ${name} | ${v.n} | ${v.staleSurfacingRate.toFixed(4)} | ${v.recallAt1.toFixed(4)} | ` +
        `${v.recallAt3.toFixed(4)} | ${v.recallAt10.toFixed(4)} | ${v.mrr.toFixed(4)} | ${v.ndcgAt10.toFixed(4)} |`,
    );
  }
  lines.push("");
  lines.push(
    `Run duration: ${report.durationMs} ms. Read-only: the store was opened with \`readonly: true\`.`,
  );
  lines.push("");
  return lines.join("\n");
}

export interface HistoryRecord {
  generatedAt: string;
  commit: string | null;
  mode: "hermetic" | "live";
  n: { conflicts: number; temporal: number; redaction: number };
  metrics: Record<string, number>;
  durationMs: number;
}

/** Flatten a report into one aggregate-only audit-trail record. */
export function toHistoryRecord(report: EvalReport, commit: string | null): HistoryRecord {
  const c = report.suites.conflicts;
  const recall = (k: number) => c.recallAtK.find((r) => r.k === k)?.value ?? 0;
  const sl = report.queryConditionedSlice;
  return {
    generatedAt: report.generatedAt,
    commit,
    mode: report.store.mode,
    n: {
      conflicts: c.n,
      temporal: report.suites.temporal.n,
      redaction: report.suites.redaction.n,
    },
    metrics: {
      "conflicts.staleSurfacingRate": c.staleSurfacingRate,
      "conflicts.recall@1": recall(1),
      "conflicts.recall@3": recall(3),
      "conflicts.recall@10": recall(10),
      "conflicts.mrr": c.mrr,
      "conflicts.ndcg@10": c.ndcgAt10,
      "slice.plain.mrr": sl.plain.mrr,
      "slice.plain.ndcg@10": sl.plain.ndcgAt10,
      "slice.conditioned.mrr": sl.conditioned.mrr,
      "slice.conditioned.ndcg@10": sl.conditioned.ndcgAt10,
      "temporal.orderingCorrectRate": report.suites.temporal.orderingCorrectRate,
      "redaction.leakageRate": report.suites.redaction.leakageRate,
    },
    durationMs: report.durationMs,
  };
}

/** Render per-metric drift (first vs last value) for one mode (default hermetic). */
export function renderDrift(
  records: HistoryRecord[],
  mode: "hermetic" | "live" = "hermetic",
): string {
  const recs = records.filter((r) => r.mode === mode);
  const lines: string[] = [`# Eval drift — ${mode} runs`, ""];
  if (recs.length === 0) {
    lines.push(`No ${mode} runs recorded.`, "");
    return lines.join("\n");
  }
  const first = recs[0];
  const last = recs[recs.length - 1];
  if (recs.length < 2) {
    lines.push(`Single run: ${first.generatedAt} (commit ${first.commit ?? "none"}).`);
    lines.push("");
    lines.push("| metric | value |");
    lines.push("| --- | --- |");
    for (const [k, v] of Object.entries(first.metrics)) lines.push(`| ${k} | ${v.toFixed(4)} |`);
    lines.push("", "need ≥2 runs for deltas", "");
    return lines.join("\n");
  }
  lines.push(`Runs: ${recs.length} (first ${first.generatedAt}, last ${last.generatedAt}).`, "");
  lines.push("| metric | first | last | delta | runs |");
  lines.push("| --- | --- | --- | --- | --- |");
  for (const [k, v] of Object.entries(last.metrics)) {
    const f = first.metrics[k];
    if (f === undefined) continue;
    const d = v - f;
    lines.push(
      `| ${k} | ${f.toFixed(4)} | ${v.toFixed(4)} | ${d >= 0 ? "+" : ""}${d.toFixed(4)} | ${recs.length} |`,
    );
  }
  lines.push("");
  return lines.join("\n");
}
