import { describe, it, expect } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { main } from "../src/cli.ts";
import { renderMarkdown } from "../src/report.ts";

describe("ENG-155 report", () => {
  // REQ-ENG-155.3
  it("REQ-ENG-155.3: report json and md contain MRR and nDCG@10 for both slices", async () => {
    const tmp = mkdtempSync(join(tmpdir(), "eng155-rep-"));
    try {
      expect(await main(["--out", tmp])).toBe(0);
      const r = JSON.parse(readFileSync(join(tmp, "report.json"), "utf8"));
      expect(typeof r.suites.conflicts.mrr).toBe("number");
      expect(typeof r.suites.conflicts.ndcgAt10).toBe("number");
      for (const s of ["plain", "conditioned"]) {
        expect(typeof r.queryConditionedSlice[s].mrr).toBe("number");
        expect(typeof r.queryConditionedSlice[s].ndcgAt10).toBe("number");
      }
      const md = readFileSync(join(tmp, "report.md"), "utf8");
      expect(md).toContain("MRR");
      expect(md).toContain("nDCG@10");
      // REQ-ENG-155.7
      expect(md).toContain("Store mode: hermetic");
      const live = renderMarkdown({ ...r, store: { mode: "live", path: "x" } });
      expect(live).toContain("live");
      expect(live).toContain("not the gate");
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }, 120_000);

  // REQ-ENG-155.7
  it("REQ-ENG-155.7: report.md labels the store mode", () => {
    const base: any = {
      generatedAt: "t",
      store: { mode: "live", path: "p" },
      suites: {
        conflicts: { n: 0, staleSurfacingRate: 0, recallAtK: [], mrr: 0, ndcgAt10: 0 },
        temporal: { n: 0, orderingCorrectRate: 0 },
        redaction: { n: 0, leakageRate: 0 },
      },
      conflictVerdict: { staleSurfacingRate: 0, threshold: 0.3, materiallyWeak: false },
      queryConditionedSlice: {
        plain: { n: 0, staleSurfacingRate: 0, recallAt1: 0, recallAt3: 0, recallAt10: 0, mrr: 0, ndcgAt10: 0 },
        conditioned: { n: 0, staleSurfacingRate: 0, recallAt1: 0, recallAt3: 0, recallAt10: 0, mrr: 0, ndcgAt10: 0 },
      },
      durationMs: 1,
    };
    expect(renderMarkdown(base)).toContain("Store mode: live");
    expect(renderMarkdown(base)).toContain("read-only, not the gate");
  });
});
