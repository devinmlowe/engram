/**
 * eval/src/history.ts — append-only run audit trail (JSONL, aggregate metrics only).
 */

import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import type { HistoryRecord } from "./report.js";

/** git HEAD of `cwd`, or null outside a repo / on any error. */
export function gitHead(cwd: string): string | null {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim() || null;
  } catch {
    return null;
  }
}

/** Append one record as one line. Never rewrites prior content. */
export function appendHistory(file: string, rec: HistoryRecord): void {
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, JSON.stringify(rec) + "\n");
}

/** Read records, skipping blank/malformed lines; [] when the file is missing. */
export function readHistory(file: string): HistoryRecord[] {
  if (!existsSync(file)) return [];
  const out: HistoryRecord[] = [];
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      out.push(JSON.parse(line) as HistoryRecord);
    } catch {
      /* skip malformed */
    }
  }
  return out;
}
