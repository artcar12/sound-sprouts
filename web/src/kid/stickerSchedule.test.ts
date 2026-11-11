import { describe, expect, it } from "vitest";

import { stickerSchedule } from "./stickerSchedule";

/** A small seeded generator (mulberry32), so every run draws the same numbers. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The tries (1-based) that get a sticker over `tries` scored tries. */
function stickerTries(every: number, tries: number, random: () => number): number[] {
  const due = stickerSchedule(every, random);
  const out: number[] = [];
  for (let n = 1; n <= tries; n++) if (due(n)) out.push(n);
  return out;
}

/** Gaps between stickers, counting the first from the session start (try 0). */
function gapsOf(at: number[]): number[] {
  return at.map((n, i) => n - (i === 0 ? 0 : (at[i - 1] ?? 0)));
}

describe("stickerSchedule", () => {
  it("keeps every gap between 1 try and twice reward_every", () => {
    for (const every of [1, 2, 3, 5, 8]) {
      for (const seed of [1, 2, 3, 42, 1234]) {
        const gaps = gapsOf(stickerTries(every, 400, seeded(seed)));
        expect(Math.min(...gaps)).toBeGreaterThanOrEqual(1);
        expect(Math.max(...gaps)).toBeLessThanOrEqual(2 * every);
      }
    }
  });

  it("varies the gap instead of landing on every Nth try", () => {
    for (const every of [2, 3, 5, 8]) {
      const gaps = gapsOf(stickerTries(every, 200, seeded(every)));
      expect(new Set(gaps).size).toBeGreaterThan(1);
      expect(stickerTries(every, 200, seeded(every))).not.toEqual(stickerTries(every, 200, () => 0.999));
    }
  });

  it("gives tries / reward_every stickers, give or take one, at every point in a session", () => {
    for (const every of [1, 2, 3, 5, 8]) {
      for (const seed of [7, 99, 2024]) {
        const due = stickerSchedule(every, seeded(seed));
        let count = 0;
        for (let n = 1; n <= 300; n++) {
          if (due(n)) count++;
          expect(count - Math.floor(n / every)).toBeGreaterThanOrEqual(0);
          expect(count - Math.floor(n / every)).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it("averages reward_every tries between stickers over a long run", () => {
    for (const every of [2, 3, 5, 8]) {
      const at = stickerTries(every, 10_000 * every, seeded(every * 31));
      const gaps = gapsOf(at);
      const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
      expect(mean).toBeCloseTo(every, 1);
    }
  });

  it("uses the full range of positions in a block, first try to last", () => {
    expect(stickerTries(3, 9, () => 0)).toEqual([1, 4, 7]);
    expect(stickerTries(3, 9, () => 0.5)).toEqual([2, 5, 8]);
    expect(stickerTries(3, 9, () => 0.999)).toEqual([3, 6, 9]);
    // Last of one block then first of the next: back-to-back stickers, a gap of 1.
    const draws = [0.999, 0];
    expect(stickerTries(3, 6, () => draws.shift() ?? 0)).toEqual([3, 4]);
  });

  it("draws once per block, so asking about a try twice gives the same answer", () => {
    let draws = 0;
    const due = stickerSchedule(4, () => {
      draws++;
      return 0.3;
    });
    expect([1, 2, 3, 4].map(due)).toEqual([false, true, false, false]);
    expect(due(2)).toBe(true);
    expect(draws).toBe(1);
  });

  it("shows no stickers when they are off (reward_every 0)", () => {
    expect(stickerTries(0, 100, seeded(5))).toEqual([]);
    expect(stickerTries(-1, 100, seeded(5))).toEqual([]);
  });

  it("puts a sticker on every try when reward_every is 1", () => {
    expect(stickerTries(1, 5, seeded(9))).toEqual([1, 2, 3, 4, 5]);
  });
});
