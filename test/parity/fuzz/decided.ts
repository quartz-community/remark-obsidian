import type { RemarkObsidianOptions } from "../../../src/index.js";

/**
 * The census families left by decision, so a report can separate them from the open ones. Each
 * is recorded in AGENTS.md with its reason; a predicate here only names it. A form that matches
 * none is open, so a new spelling of a decided family shows as open until it is added on purpose.
 *
 * Measured on the forms corpus at its creation (`forms.ts`, 1,236 failing pairs): see AGENTS.md,
 * "Census tooling after round 13", for how many each takes.
 */

export interface DecidedFamily {
  name: string;
  /** Where it was decided and why, in one line. */
  why: string;
  test: (
    markdown: string,
    kinds: readonly string[],
    options: RemarkObsidianOptions,
  ) => boolean;
}

const strict = (options: RemarkObsidianOptions) => options.preset === "strict";

/** A callout's marker line, lazy lines, then a setext underline. */
const CALLOUT_LAZY_SETEXT =
  /^ {0,3}>[ \t>]*\[![^\n]*\n(?:[^>\n][^\n]*\n)+ {0,3}(?:=+|-+)[ \t]*(?:\n|$)/mu;

/** A link definition, a line under it, then a setext underline, at one quote depth. */
const DEFINITION_SETEXT =
  /^(>?) {0,3}\[[^\]^\n][^\]\n]*\]:[^\n]*\n[^\n]+\n\1 {0,3}(?:=+|-+)[ \t]*(?:\n|$)/mu;

/** Attention markers, letters, digits, whitespace and tag signs only. */
const ATTENTION_ONLY = /^[*_#\s\p{L}\p{N}]*$/u;

export const DECIDED: readonly DecidedFamily[] = [
  {
    name: "callout title over lazy setext",
    why: "CommonMark laziness: `> a` / `b` / `===` ends the quote in Obsidian too (seed 373, after 2.0.2)",
    test: (markdown, _kinds, options) =>
      strict(options) && CALLOUT_LAZY_SETEXT.test(markdown),
  },
  {
    name: "setext under a link definition (spec 215)",
    why: "stock micromark starts the heading at the definition's offset; moving it diverges from spec example 215 (round 9)",
    test: (markdown, kinds, options) =>
      strict(options) &&
      kinds.some((kind) => kind.includes("SIBLINGS OVERLAP")) &&
      DEFINITION_SETEXT.test(markdown),
  },
  {
    name: "legacy nested emphasis stacks",
    why: "remark-parse 8 pairs nested `*`/`_` runs in ways no marker choice spells back (round 2 on)",
    test: (markdown, _kinds, options) =>
      !strict(options) &&
      ATTENTION_ONLY.test(markdown) &&
      ((markdown.includes("*") && markdown.includes("_")) ||
        /\*{3}|_{3}/u.test(markdown)),
  },
  {
    name: "lazy comment in nested quotes, comments unparsed",
    why: "`quoteCommentLazy`'s bound has to move with the swallow; stopping it alone broke 8 structure seeds (round 9)",
    test: (markdown, _kinds, options) =>
      options.parseComments === false && /^>{2,}%%/mu.test(markdown),
  },
];

/** The decided family a failing form belongs to, if any. */
export function decidedFamily(
  markdown: string,
  kinds: readonly string[],
  options: RemarkObsidianOptions,
): string | undefined {
  return DECIDED.find((family) => family.test(markdown, kinds, options))?.name;
}
