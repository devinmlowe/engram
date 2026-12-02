import { describe, it, expect } from "vitest";
import { mrr, ndcgAtK } from "../src/score.ts";

describe("ENG-155 ranking metrics", () => {
  // REQ-ENG-155.1
  it("REQ-ENG-155.1: mrr hand-computed values", () => {
    expect(mrr(["a", "b"], ["a"])).toBe(1);
    expect(mrr(["x", "y", "a"], ["a"])).toBeCloseTo(1 / 3, 10);
    expect(mrr(["x", "y"], ["a"])).toBe(0);
    expect(mrr(["x", "y"], [])).toBe(0);
  });

  // REQ-ENG-155.2
  it("REQ-ENG-155.2: ndcgAtK hand-computed values", () => {
    expect(ndcgAtK(["a"], ["a"], 10)).toBe(1);
    expect(ndcgAtK(["x", "y", "a"], ["a"], 10)).toBeCloseTo(0.5, 10);
    const eleven = [...Array(10).fill(0).map((_, i) => `x${i}`), "a"];
    expect(ndcgAtK(eleven, ["a"], 10)).toBe(0);
    expect(ndcgAtK(["a", "x", "b"], ["a", "b"], 10)).toBeCloseTo(
      (1 + 0.5) / (1 + 1 / Math.log2(3)),
      10,
    );
    expect(ndcgAtK(["a"], [], 10)).toBe(0);
  });
});
