import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { searchSemantic } from "../../src/semantic/search.js";
import { insertMemory } from "../../src/semantic/memory.js";
import {
  computeRetrievalScore,
  computeRetrievability,
  computeFreshness,
  CONFLICT_WIN_BOOST,
} from "../../src/semantic/decay.js";
import { FRESHNESS_WEIGHT } from "../../src/semantic/types.js";
import { createTestDb } from "../helpers.js";
import type { TestDb } from "../helpers.js";
import type { Memory } from "../../src/semantic/types.js";

vi.mock("../../src/_core/embeddings/index.js", () => ({
  embedQuery: vi.fn(),
}));
import { embedQuery } from "../../src/_core/embeddings/index.js";

let t: TestDb;
const NOW = Math.floor(Date.now() / 1000);

function vec(seed: number, dims = 256): number[] {
  let s = seed;
  const v = Array.from({ length: dims }, () => {
    s = (s * 1664525 + 1013904223) & 0xffffffff;
    return (s >>> 0) / 0xffffffff - 0.5;
  });
  const n = Math.sqrt(v.reduce((a, b) => a + b * b, 0));
  return v.map((x) => x / n);
}

function mem(id: string, content: string): Memory {
  return {
    id, type: "fact", content, confidence: 0.9, importance: 0.7, accessCount: 0,
    createdAt: NOW, sourceExchanges: [], isActive: true,
  } as Memory;
}

function seed() {
  // Same content and embedding: an exact tie on relevance.
  insertMemory(t.db, mem("a-other", "deploy target is staging cluster"), vec(7));
  insertMemory(t.db, mem("b-survivor", "deploy target is staging cluster"), vec(7));
  insertMemory(t.db, mem("c-loser", "deploy target is staging cluster"), vec(7));
}

function addConflict(winner: string, loser: string) {
  t.db
    .prepare(
      "INSERT INTO conflicts (id, memory_id, conflicting_memory_id, resolution, resolved_at) VALUES (?,?,?,?,?)",
    )
    .run(`c-${winner}-${loser}`, winner, loser, "newer wins", NOW);
}

async function ids(): Promise<string[]> {
  const r = await searchSemantic(t.db, { query: "deploy target staging cluster", limit: 10 });
  // searchSemantic returns SearchResult[]: the id is at the top level (src/semantic/search.ts step 9-10).
  return r.map((x) => x.id);
}

beforeEach(() => {
  t = createTestDb();
  vi.mocked(embedQuery).mockResolvedValue(vec(7));
});
afterEach(() => {
  t.cleanup();
  vi.clearAllMocks();
});

describe("conflict-aware ranking", () => {
  it("REQ-ENG-157.1: conflict survivor outranks a near-tied non-survivor at rank 1", async () => {
    seed();
    addConflict("b-survivor", "c-loser");
    expect((await ids())[0]).toBe("b-survivor");
  });

  it("REQ-ENG-157.2: an active conflict-loser is demoted below the survivor", async () => {
    seed();
    addConflict("b-survivor", "c-loser");
    const order = await ids();
    expect(order.indexOf("b-survivor")).toBeLessThan(order.indexOf("c-loser"));
    expect(order.indexOf("a-other")).toBeLessThan(order.indexOf("c-loser"));
  });

  it("REQ-ENG-157.3: computeRetrievalScore is unchanged without conflict status", () => {
    const m = mem("x", "y");
    // "Unchanged" = identical to the current no-conflict formula (post-freshness #182):
    // base + FRESHNESS_WEIGHT * computeFreshness, with no conflict adjustment.
    const old =
      0.55 * 0.5 + 0.25 * computeRetrievability(m, NOW) + 0.2 * m.importance +
      FRESHNESS_WEIGHT * computeFreshness(m, NOW);
    expect(computeRetrievalScore(0.5, m, NOW)).toBe(old);
    expect(computeRetrievalScore(0.5, m, NOW, undefined, { wins: 0, losses: 0 })).toBe(old);
    expect(computeRetrievalScore(0.5, m, NOW, undefined, { wins: 1, losses: 1 })).toBe(old);
  });

  it("REQ-ENG-157.4: conflict lookup failure degrades to plain scoring", async () => {
    seed();
    t.db.exec("DROP TABLE conflicts");
    const order = await ids();
    expect(order.length).toBe(3);
  });
});

describe("stronger conflict weighting (#183)", () => {
  const old = (id: string): Memory => ({ ...mem(id, "x"), createdAt: NOW - 90 * 86400 });

  it("REQ-ENG-183.1: no conflict status yields bit-identical freshness scores at custom weights", () => {
    const m = mem("x", "y");
    for (const w of [FRESHNESS_WEIGHT, 0.3]) {
      const expected =
        0.55 * 0.03 + 0.25 * computeRetrievability(m, NOW) + 0.2 * m.importance +
        w * computeFreshness(m, NOW);
      expect(computeRetrievalScore(0.03, m, NOW, w)).toBe(expected);
    }
  });

  it("REQ-ENG-183.2: freshnessWeight 0 with no conflict status equals the legacy formula exactly", () => {
    const m = mem("x", "y");
    const legacy = 0.55 * 0.03 + 0.25 * computeRetrievability(m, NOW) + 0.2 * m.importance;
    expect(computeRetrievalScore(0.03, m, NOW, 0)).toBe(legacy);
  });

  it("REQ-ENG-183.3: a stale-dated winner outranks a more-relevant fresh non-conflict memory", () => {
    const winner = computeRetrievalScore(0.01, old("w"), NOW, undefined, { wins: 1, losses: 0 });
    const other = computeRetrievalScore(0.033, mem("o", "y"), NOW);
    expect(CONFLICT_WIN_BOOST).toBeGreaterThanOrEqual(0.4);
    expect(winner).toBeGreaterThan(other);
  });

  it("REQ-ENG-183.4: an active conflict-loser ranks far below a comparable non-conflict memory", () => {
    const loser = computeRetrievalScore(0.03, mem("l", "y"), NOW, undefined, { wins: 0, losses: 1 });
    const other = computeRetrievalScore(0.03, mem("o", "y"), NOW);
    expect(other - loser).toBeGreaterThanOrEqual(0.9);
  });

  it("REQ-ENG-183.5: searchSemantic ranks an old survivor above a fresher, more relevant distractor", async () => {
    insertMemory(t.db, { ...mem("a-distractor", "deploy target staging cluster"), createdAt: NOW }, vec(7));
    insertMemory(
      t.db,
      { ...mem("b-survivor", "deploy target is staging"), createdAt: NOW - 90 * 86400 },
      vec(8),
    );
    insertMemory(
      t.db,
      { ...mem("c-loser", "deploy target is production"), createdAt: NOW - 90 * 86400 },
      vec(9),
    );
    addConflict("b-survivor", "c-loser");
    const order = await ids();
    expect(order[0]).toBe("b-survivor");
    expect(order.indexOf("c-loser")).toBe(order.length - 1);
  });
});
