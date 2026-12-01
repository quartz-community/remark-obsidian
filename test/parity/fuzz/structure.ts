import { line } from "./generate.js";
import { Rng } from "./random.js";

/**
 * Documents built as container trees, with the grammar's inline lines at the leaves.
 *
 * `generate` puts one prefix on every line of a block and wraps it in at most one shape, so its
 * reach in structure is fixed: containers about two deep, the same prefix on each line, one item
 * per list, no blank line inside a quote, no callout body, nothing but text in a definition.
 * `mutant` edits characters in those documents and inherits that structure. This writes what
 * neither can: quotes, items, callouts and definitions nested to six levels, several children
 * per container with blank lines between them (written with or without the container's own
 * prefix), lazy continuation lines, tab-indented continuations, every list marker, and fences,
 * `$$`, `%%`, tables, headings and breaks INSIDE containers.
 *
 * Its own seed space and baseline (`goldens/census-structure-baseline.json`), pinned by digest
 * like the others (`fuzz-generators.test.ts`).
 */

/** A container: the prefix of its first line, and of every line after it. */
interface Frame {
  readonly first: string;
  readonly rest: string;
  /** Optional line of its own before the children (a callout's title). */
  readonly head?: string;
}

const MARKERS: readonly string[] = ["- ", "* ", "+ ", "1. ", "2) ", "10. "];
const BOXES: readonly string[] = ["[ ] ", "[x] ", "[?] "];
const CALLOUTS: readonly string[] = ["note", "warning", "tip"];

function frame(rng: Rng): Frame {
  switch (rng.int(5)) {
    case 0:
    case 1:
      return { first: "> ", rest: "> " };
    case 2: {
      const marker = rng.pick(MARKERS);
      const box = rng.chance(0.25) ? rng.pick(BOXES) : "";
      // A tab continuation is the shape tab arithmetic decides; spaces otherwise, at the width
      // the marker needs.
      const rest = rng.chance(0.1) ? "\t" : " ".repeat(marker.length);
      return { first: marker + box, rest };
    }
    case 3: {
      const fold = rng.pick(["", "-", "+"]);
      const title = rng.chance(0.5) ? ` ${line(rng).split("\n")[0]}` : "";
      return {
        first: "> ",
        rest: "> ",
        head: `[!${rng.pick(CALLOUTS)}]${fold}${title}`,
      };
    }
    default:
      return { first: `[^${rng.between(1, 3)}]: `, rest: "    " };
  }
}

/** A leaf block, as lines without any container prefix. */
function leaf(rng: Rng): string[] {
  switch (rng.int(12)) {
    case 0:
      return ["```", line(rng), "```"];
    case 1:
      return ["$$", line(rng).replace(/\n/gu, " "), "$$"];
    case 2:
      return ["%%", line(rng), "%%"];
    case 3:
      return [`${"#".repeat(rng.between(1, 3))} ${line(rng).split("\n")[0]}`];
    case 4:
      return [rng.pick(["---", "***", "___"])];
    case 5:
      return [
        "| a | b |",
        "| --- | --- |",
        `| ${line(rng).replace(/\n/gu, " ")} | c |`,
      ];
    case 6:
      return [line(rng).split("\n")[0]!, rng.pick(["===", "---"])];
    default: {
      const count = rng.between(1, 2);
      return Array.from({ length: count }, () => line(rng))
        .join("\n")
        .split("\n");
    }
  }
}

/**
 * A block at `depth` containers below the root, as lines. Deep and narrow: one child continues
 * the stack (`spine`), its siblings are mostly leaves, so a document holds stacks up to six deep
 * without growing exponentially -- a first version recursing in every child averaged 1,832
 * characters, thirteen times the grammar's.
 */
function block(rng: Rng, depth: number, spine: boolean): string[] {
  const deeper = depth < 6 && rng.chance(spine ? 0.75 : 0.12);
  if (!deeper) return leaf(rng);
  const container = frame(rng);
  const children = rng.between(1, 3);
  const continues = rng.int(children);
  const body: string[] = container.head ? [container.head] : [];
  for (let index = 0; index < children; index++) {
    if (index > 0 || (container.head && rng.chance(0.3))) {
      // Blank between children, or none (the next child then continues or interrupts).
      if (rng.chance(0.7)) body.push("");
    }
    body.push(...block(rng, depth + 1, index === continues));
  }
  return body.map((text, index) => {
    if (index === 0) return container.first + text;
    // A blank line inside the container keeps a bare prefix half the time (`>`), and is
    // empty otherwise; a non-blank line is lazy now and then.
    if (text === "") return rng.chance(0.5) ? container.rest.trimEnd() : "";
    if (rng.chance(0.05)) return text;
    return container.rest + text;
  });
}

/** One document per seed: one to four top-level blocks; ends in one newline. */
export function structure(seed: number): string {
  const rng = new Rng((seed ^ 0x2545f491) >>> 0);
  const blocks = Array.from({ length: rng.between(1, 4) }, (_, index) =>
    block(rng, 0, index === 0 || rng.chance(0.3)).join("\n"),
  );
  return blocks.join("\n\n").replace(/\n+$/u, "") + "\n";
}
