import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { generate } from "./parity/fuzz/generate.js";
import { GENERATORS, mutant, POOL } from "./parity/fuzz/mutate.js";

/**
 * The fuzz seed spaces are reproductions: a census baseline, the per-push gate's recorded seeds
 * and every nightly report name documents by seed. A change to `generate` or `mutant` makes every
 * one of them name a different document, silently, so both are pinned by a digest of their first
 * 10,000 documents. Coverage belongs in a NEW generator with its own baseline, not in these.
 */

function digest(generator: (seed: number) => string): string {
  const hash = createHash("sha256");
  for (let seed = 0; seed < 10_000; seed++)
    hash.update(`${generator(seed)}\u0000`);
  return hash.digest("hex");
}

describe("fuzz generators", () => {
  it("keeps generate's documents, seed for seed", () => {
    expect(digest(generate)).toBe(
      "6e27a36c3b9299e2913888bb6bdf3dba3cca37cacfacea58283fe0f862405bba",
    );
  });

  it("keeps mutant's documents, seed for seed", () => {
    expect(digest(mutant)).toBe(
      "8d420889aec8d443e9a031b6cbeece5c7e82009a27548b9722cbc2e140f6d829",
    );
  });

  it("names both seed spaces for the census", () => {
    expect(GENERATORS.grammar).toBe(generate);
    expect(GENERATORS.mutant).toBe(mutant);
  });

  // The adjacencies the grammar cannot write, and the three enumeration families they hid: a
  // backslash before a line ending, before a letter, and `##` after an emphasis marker.
  it("writes what the grammar cannot", () => {
    const shapes = [/\\\n/u, /\\[a-z]/u, /[*_]##/u];
    const hit = (generator: (seed: number) => string) =>
      shapes.map((shape) => {
        for (let seed = 0; seed < 20_000; seed++) {
          if (shape.test(generator(seed))) return true;
        }
        return false;
      });
    expect(hit(generate)).toEqual([false, false, false]);
    expect(hit(mutant)).toEqual([true, true, true]);
  });

  it("edits a grammar document and ends it in one newline", () => {
    let edited = 0;
    for (let seed = 0; seed < 1_000; seed++) {
      const text = mutant(seed);
      expect(text.endsWith("\n") && !text.endsWith("\n\n"), String(seed)).toBe(
        true,
      );
      if (text !== generate(seed)) edited++;
    }
    // An edit can undo itself (a swap of equal characters, a doubled newline at the end).
    expect(edited).toBeGreaterThan(950);
    expect(POOL).toContain("\\");
  });
});
