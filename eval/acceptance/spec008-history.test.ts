import { describe, it, expect } from "vitest";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { main } from "../src/cli.ts";
import { gitHead } from "../src/history.ts";
import { renderDrift, type HistoryRecord } from "../src/report.ts";

const rec = (v: number, mode: "hermetic" | "live" = "hermetic"): HistoryRecord => ({
  generatedAt: `2026-01-0${v + 1}T00:00:00Z`,
  commit: null,
  mode,
  n: { conflicts: 1, temporal: 1, redaction: 0 },
  metrics: { "conflicts.mrr": v / 10 },
  durationMs: 1,
});

describe("ENG-155 history", () => {
  // REQ-ENG-155.4
  it("REQ-ENG-155.4: each run appends exactly one line and never rewrites", async () => {
    const tmp = mkdtempSync(join(tmpdir(), "eng155-hist-"));
    try {
      const file = join(tmp, "runs.jsonl");
      const sentinel = '{"sentinel":1}\nnot json at all\n';
      writeFileSync(file, sentinel);
      expect(await main(["--out", tmp, "--history", file])).toBe(0);
      let lines = readFileSync(file, "utf8").split("\n").filter(Boolean);
      expect(lines.length).toBe(3);
      expect(await main(["--out", tmp, "--history", file])).toBe(0);
      const text = readFileSync(file, "utf8");
      expect(text.startsWith(sentinel)).toBe(true);
      lines = text.split("\n").filter(Boolean);
      expect(lines.length).toBe(4);
      const last = JSON.parse(lines[3]);
      for (const k of ["generatedAt", "commit", "mode", "n", "metrics", "durationMs"]) {
        expect(last).toHaveProperty(k);
      }
      expect(last.mode).toBe("hermetic");
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }, 180_000);

  // REQ-ENG-155.5
  it("REQ-ENG-155.5: gitHead returns null outside a repo", () => {
    const tmp = mkdtempSync(join(tmpdir(), "eng155-git-"));
    const prev = process.env.GIT_CEILING_DIRECTORIES;
    // tmpdir may itself sit inside a repo; stop git's upward search at tmpdir
    process.env.GIT_CEILING_DIRECTORIES = tmpdir();
    try {
      expect(gitHead(tmp)).toBeNull();
    } finally {
      if (prev === undefined) delete process.env.GIT_CEILING_DIRECTORIES;
      else process.env.GIT_CEILING_DIRECTORIES = prev;
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  // REQ-ENG-155.6
  it("REQ-ENG-155.6: drift render shows first, last and delta", async () => {
    const out = renderDrift([rec(1), rec(4)]);
    expect(out).toContain("0.1000");
    expect(out).toContain("0.4000");
    expect(out).toContain("+0.3000");
    expect(renderDrift([rec(1)])).toContain("need ≥2 runs for deltas");

    const tmp = mkdtempSync(join(tmpdir(), "eng155-drift-"));
    try {
      const file = join(tmp, "runs.jsonl");
      writeFileSync(file, JSON.stringify(rec(1)) + "\n");
      expect(await main(["--drift", "--history", file])).toBe(0);
      expect(readFileSync(file, "utf8").split("\n").filter(Boolean).length).toBe(1);
      expect(existsSync(join(tmp, "report.json"))).toBe(false);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
