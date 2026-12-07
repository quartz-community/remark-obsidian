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

/** A link definition, a line under it, then a setext underline, at one quote depth. */
const DEFINITION_SETEXT =
  /^(>?) {0,3}\[[^\]^\n][^\]\n]*\]:[^\n]*\n[^\n]+\n\1 {0,3}(?:=+|-+)[ \t]*(?:\n|$)/mu;

export const DECIDED: readonly DecidedFamily[] = [
  {
    name: "setext under a link definition (spec 215)",
    why: "stock micromark starts the heading at the definition's offset; moving it diverges from spec example 215 (round 9)",
    test: (markdown, kinds, options) =>
      strict(options) &&
      kinds.some((kind) => kind.includes("SIBLINGS OVERLAP")) &&
      DEFINITION_SETEXT.test(markdown),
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
