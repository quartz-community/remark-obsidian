import { generate } from "./generate.js";
import { Rng } from "./random.js";
import { structure } from "./structure.js";

/**
 * The grammar's documents, each with one to three small character edits.
 *
 * `generate` composes a closed set of literal fragments, so what it can write is fixed by its
 * source: 62 characters, and a backslash only ever before a space or one of `` !$%*=[]^_`~``.
 * Three families the bounded enumeration found -- a line holding only `\`, a backslash before a
 * letter the writer encodes, `##` straight after an emphasis marker -- were therefore out of the
 * census's reach however many seeds it ran. Editing characters fills in the adjacencies the
 * grammar never produces, while the grammar still supplies realistic structure around them.
 *
 * Its own seed space: `mutant(seed)` edits `generate(seed)` from a separate random stream, and
 * its census holds its own baseline (`goldens/census-mutant-baseline.json`). `generate` itself
 * must not change, since every committed seed is a reproduction (`generate-frozen.test.ts`).
 */

/** What an edit inserts: every ASCII punctuation character, plus the characters around them. */
export const POOL: readonly string[] = [
  ..."!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~",
  "\\",
  "\\",
  "\n",
  "\n",
  "\t",
  " ",
  " ",
  "a",
  "b",
  "x",
  "1",
  "é",
  "日",
  " ",
  "\r\n",
];

/**
 * One edit at one position: insert, delete, replace, double a character, or swap two neighbours.
 * Every character the grammar and the pool write is one UTF-16 unit, so any index is a boundary.
 */
function edit(text: string, rng: Rng): string {
  const at = rng.int(text.length + 1);
  switch (rng.int(5)) {
    case 0:
      return text.slice(0, at) + rng.pick(POOL) + text.slice(at);
    case 1:
      return text.slice(0, at) + text.slice(at + 1);
    case 2:
      return text.slice(0, at) + rng.pick(POOL) + text.slice(at + 1);
    case 3:
      return text.slice(0, at + 1) + text.slice(at);
    default:
      return (
        text.slice(0, at) +
        text.slice(at + 1, at + 2) +
        text.slice(at, at + 1) +
        text.slice(at + 2)
      );
  }
}

/** `generate(seed)` with one to three edits; ends in one newline, as `generate` does. */
export function mutant(seed: number): string {
  const rng = new Rng((seed ^ 0x5bd1e995) >>> 0);
  let text = generate(seed);
  const edits = rng.between(1, 3);
  for (let index = 0; index < edits; index++) text = edit(text, rng);
  return text.replace(/\n+$/u, "") + "\n";
}

/** The seed spaces the census can sweep, by name. */
export const GENERATORS: Readonly<Record<string, (seed: number) => string>> = {
  grammar: generate,
  mutant,
  structure,
};
