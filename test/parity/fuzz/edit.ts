import type { Rng } from "./random.js";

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
export function edit(text: string, rng: Rng): string {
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
