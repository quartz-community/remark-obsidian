import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { edit } from "./edit.js";
import { Rng } from "./random.js";

/**
 * The fourth seed space: documents from a coverage-guided pool, each mutated by its seed.
 *
 * The other three generate from fixed fragments, so what they reach is fixed by their source.
 * `pool.json` is the output of `evolve.ts`: the recorded cases, the referee's documents and the
 * spec examples that each ran a block of `src/` no smaller document had, then mutations of those
 * that ran new blocks again, as V8's block coverage counts them. `pool(seed)` takes entry
 * `seed % size` and applies zero to three mutations from `seed`'s own stream (`mutation` below,
 * the operator the search used), so the census explores the neighbourhood the search found.
 *
 * The pool is committed and FROZEN: every census seed names a document through it, so
 * regenerating it renames every seed, exactly as changing `generate` would. A better pool goes in
 * as a new file and a new generator name, with its own baseline. `fuzz-generators.test.ts` pins
 * the first 10,000 documents.
 */

const POOL_FILE = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "pool.json",
);

let loaded: readonly string[] | undefined;
export function poolDocuments(): readonly string[] {
  loaded ??= JSON.parse(fs.readFileSync(POOL_FILE, "utf8")) as string[];
  return loaded;
}

/**
 * One mutation: a character edit (`mutate.ts`'s, from the same character pool), or a line
 * operation -- delete a line, double one, or splice in a line from another document, which is
 * what moves a construct into a container it was never written in.
 */
export function mutation(
  text: string,
  rng: Rng,
  donors: readonly string[],
): string {
  const lines = text.split("\n");
  switch (rng.int(5)) {
    case 0: {
      lines.splice(rng.int(lines.length), 1);
      return lines.join("\n");
    }
    case 1: {
      const at = rng.int(lines.length);
      lines.splice(at, 0, lines[at]!);
      return lines.join("\n");
    }
    case 2: {
      const donor = rng.pick(donors).split("\n");
      lines.splice(rng.int(lines.length + 1), 0, rng.pick(donor));
      return lines.join("\n");
    }
    default:
      return edit(text, rng);
  }
}

/** Entry `seed % size` of the pool with zero to three mutations; ends in one newline. */
export function pool(seed: number): string {
  const documents = poolDocuments();
  const rng = new Rng((seed ^ 0x27d4eb2f) >>> 0);
  let text = documents[seed % documents.length]!;
  const count = rng.between(0, 3);
  for (let index = 0; index < count; index++)
    text = mutation(text, rng, documents);
  return text.replace(/\n+$/u, "") + "\n";
}
