import { describe, it, expect } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildMiniStore, cleanupMiniStore } from "../src/fixtures/mini-store.ts";
import {
  runConflictSuite,
  conflictSlice,
  plainQuery,
  conditionedQuery,
} from "../src/suites/conflicts.ts";

const fx = JSON.parse(
  readFileSync(join(import.meta.dirname, "fixtures", "divergence-pairs.json"), "utf8"),
);

describe("ENG-155 query-conditioned divergence", () => {
  // REQ-ENG-155.8
  it("REQ-ENG-155.8: conditionedQuery differs from plainQuery", () => {
    const p = fx.pairs[0];
    const c = conditionedQuery(p.surviving.content, p.stale.content, p.conflict.description);
    expect(c).not.toBe(plainQuery(p.surviving.content));
    expect(c).toContain("latest");
    expect(c).toContain("canary");
  });

  // REQ-ENG-155.8
  it("REQ-ENG-155.8: plain and conditioned slices diverge on the crafted fixture", async () => {
    const dir = mkdtempSync(join(tmpdir(), "eng155-div-"));
    let dbPath: string | null = null;
    try {
      const mini = await buildMiniStore(dir, {
        conflictPairs: fx.pairs,
        distractors: fx.distractors,
        changes: [],
        suppressions: [],
      });
      dbPath = mini.dbPath;
      const result = await runConflictSuite(mini.db, { k: 10 });
      const slice = conflictSlice(result);
      mini.db.close();
      const p = fx.pairs[0];
      expect(
        conditionedQuery(p.surviving.content, p.stale.content, p.conflict.description),
      ).not.toBe(plainQuery(p.surviving.content));
      expect(result.plainRuns[0].result.rankedIds).not.toEqual(
        result.conditionedRuns[0].result.rankedIds,
      );
      expect(slice.divergentCases).toBeGreaterThanOrEqual(1);
    } finally {
      if (dbPath) cleanupMiniStore(dbPath);
      rmSync(dir, { recursive: true, force: true });
    }
  }, 120_000);
});
