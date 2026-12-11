import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { generate } from "./parity/fuzz/generate.js";
import { GENERATORS, mutant, POOL } from "./parity/fuzz/mutate.js";
import { pool } from "./parity/fuzz/pool.js";
import { structure } from "./parity/fuzz/structure.js";
import { wide } from "./parity/fuzz/wide.js";

/**
 * The fuzz seed spaces are reproductions: a census baseline, the per-push gate's recorded seeds
 * and every nightly report name documents by seed. A change to `generate` or `mutant` makes every
 * one of them name a different document, silently, so each is pinned by a digest of its first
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

  it("keeps structure's documents, seed for seed", () => {
    expect(digest(structure)).toBe(
      "82e57b9b4fc99ce0a70c780c845d2cd0fe8fc089478a18d3c54d415876ddff85",
    );
  });

  // `pool.json` is part of this generator: regenerating it renames every seed too.
  it("keeps pool's documents, seed for seed", () => {
    expect(digest(pool)).toBe(
      "c118e93dacb4553979491fb1dda2f957fa704b3def93922f16107031b53d3536",
    );
  });

  it("keeps wide's documents, seed for seed", () => {
    expect(digest(wide)).toBe(
      "e74451ecf9a1e831789d1ce04548bb9e2fa5df9a03e6e54beaf2e286aac6004a",
    );
  });

  it("names every seed space for the census", () => {
    expect(GENERATORS.grammar).toBe(generate);
    expect(GENERATORS.mutant).toBe(mutant);
    expect(GENERATORS.structure).toBe(structure);
    expect(GENERATORS.pool).toBe(pool);
    expect(GENERATORS.wide).toBe(wide);
  });

  // Container shapes the grammar's one-prefix-per-block cannot write: a quote three deep inside
  // an item, a definition inside a quote (the grammar writes only the reverse), a fence inside an
  // item, a quote's blank `>` line between two children, a callout with a body line, and a `2)`
  // marker.
  it("writes structure the grammar cannot", () => {
    const shapes = [
      /^ +> > > /mu,
      /^> \[\^\d\]: /mu,
      /^ {2,}```/mu,
      /^>\n> \S/mu,
      /^> \[!\w+\][-+]?.*\n> (?!\[!)\S/mu,
      /^2\) /mu,
    ];
    const hit = (generator: (seed: number) => string) =>
      shapes.map((shape) => {
        for (let seed = 0; seed < 5_000; seed++) {
          if (shape.test(generator(seed))) return true;
        }
        return false;
      });
    expect(hit(generate)).toEqual(shapes.map(() => false));
    expect(hit(structure)).toEqual(shapes.map(() => true));
  });

  it("ends a structure document in one newline", () => {
    for (let seed = 0; seed < 1_000; seed++) {
      const text = structure(seed);
      expect(text.endsWith("\n") && !text.endsWith("\n\n"), String(seed)).toBe(
        true,
      );
    }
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
