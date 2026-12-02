import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { searchSemantic } from "../../src/semantic/search.js";
import { insertMemory } from "../../src/semantic/memory.js";
import {
  computeRetrievalScore,
  computeRetrievability,
  computeFreshness,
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
