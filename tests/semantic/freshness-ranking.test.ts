import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { searchSemantic } from "../../src/semantic/search.js";
import { insertMemory } from "../../src/semantic/memory.js";
import { computeFreshness, computeRetrievability, computeRetrievalScore } from "../../src/semantic/decay.js";
import { FRESHNESS_WEIGHT, FRESHNESS_HALF_LIFE_DAYS } from "../../src/semantic/types.js";
import { createTestDb } from "../helpers.js";
import type { TestDb } from "../helpers.js";
import type { Memory } from "../../src/semantic/types.js";

vi.mock("../../src/_core/embeddings/index.js", () => ({
  embedQuery: vi.fn(),
}));
import { embedQuery } from "../../src/_core/embeddings/index.js";

const DAY = 86400;
const NOW = Math.floor(Date.now() / 1000);

function emb(seed: number, dims = 256): number[] {
  let state = seed;
  const vec = Array.from({ length: dims }, () => {
    state = (state * 1664525 + 1013904223) & 0xffffffff;
    return (state >>> 0) / 0xffffffff - 0.5;
  });
  const norm = Math.sqrt(vec.reduce((s, v) => s + v * v, 0));
  return vec.map((v) => v / norm);
}

function mem(id: string, content: string, ageDays: number, extra: Partial<Memory> = {}): Memory {
  return {
    id,
    type: "fact",
    content,
    confidence: 0.9,
    importance: 0.7,
    accessCount: 0,
    createdAt: NOW - ageDays * DAY,
    sourceExchanges: [],
    isActive: true,
    ...extra,
  } as Memory;
}

let t: TestDb;
beforeEach(() => {
  t = createTestDb();
});
afterEach(() => {
  t.cleanup();
  vi.clearAllMocks();
});

describe("freshness ranking (ENG-156)", () => {
  it("REQ-ENG-156.1: computeFreshness is 1 at age 0, 0.5 at one half-life, monotone, uses eventTs, ignores lastAccessed", () => {
    const fresh = mem("a", "x", 0);
    expect(computeFreshness(fresh, NOW)).toBe(1);
    const half = mem("b", "x", FRESHNESS_HALF_LIFE_DAYS);
    expect(computeFreshness(half, NOW)).toBeCloseTo(0.5, 10);
    expect(computeFreshness(mem("c", "x", 90), NOW)).toBeLessThan(computeFreshness(half, NOW));
    // eventTs wins over createdAt
    const ev = mem("d", "x", 0, { eventTs: NOW - FRESHNESS_HALF_LIFE_DAYS * DAY });
    expect(computeFreshness(ev, NOW)).toBeCloseTo(0.5, 10);
    // lastAccessed ignored
    const accessed = mem("e", "x", FRESHNESS_HALF_LIFE_DAYS, { lastAccessed: NOW });
    expect(computeFreshness(accessed, NOW)).toBeCloseTo(0.5, 10);
  });

  it("REQ-ENG-156.2: computeRetrievalScore with freshnessWeight 0 is bit-identical to the legacy formula", () => {
    for (const age of [0, 3, 40, 400]) {
      for (const rel of [0, 0.0163, 0.5, 1]) {
        const m = mem("m", "x", age, { importance: 0.37 });
        const legacy = 0.55 * rel + 0.25 * computeRetrievability(m, NOW) + 0.20 * m.importance;
        expect(computeRetrievalScore(rel, m, NOW, 0)).toBe(legacy);
        expect(computeRetrievalScore(rel, m, NOW, 0.2)).toBeGreaterThan(legacy - 1e-12);
      }
    }
  });

  async function seedConflict() {
    // old: better textual/vector match, but stale; new: survivor
    insertMemory(t.db, mem("old", "deploy target is heroku", 365, { lastAccessed: NOW }), emb(1));
    insertMemory(t.db, mem("new", "deploy target moved", 1, { lastAccessed: NOW }), emb(2));
    vi.mocked(embedQuery).mockResolvedValue(emb(1));
  }

  it("REQ-ENG-156.3: searchSemantic with freshnessWeight 0 keeps the legacy (similarity-led) order", async () => {
    await seedConflict();
    const legacy = await searchSemantic(t.db, { query: "deploy target heroku", freshnessWeight: 0 });
    expect(legacy.map((r) => r.id)).toEqual(["old", "new"]);
    expect(FRESHNESS_WEIGHT).toBeGreaterThan(0);
    const dflt = await searchSemantic(t.db, { query: "deploy target heroku" });
    expect(dflt.map((r) => r.id)).not.toEqual(legacy.map((r) => r.id));
  });

  it("REQ-ENG-156.4: a newer surviving memory outranks an older better-matching one at default weight", async () => {
    await seedConflict();
    const dflt = await searchSemantic(t.db, { query: "deploy target heroku" });
    expect(dflt[0].id).toBe("new");
    const off = await searchSemantic(t.db, { query: "deploy target heroku", freshnessWeight: 0 });
    expect(off[0].id).toBe("old");
  });

  it("REQ-ENG-156.6: FRESHNESS_WEIGHT is the default weight and a per-call override is honoured", () => {
    const m = mem("m", "x", 10);
    expect(computeRetrievalScore(0.5, m, NOW)).toBe(computeRetrievalScore(0.5, m, NOW, FRESHNESS_WEIGHT));
    expect(computeRetrievalScore(0.5, m, NOW, 0.5)).not.toBe(computeRetrievalScore(0.5, m, NOW));
  });
});
