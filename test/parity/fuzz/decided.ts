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

/**
 * Empty: the last family, a setext heading under a link definition (spec example 215), was a
 * position stock micromark gets wrong and is fixed (`setext-start.ts`). A family goes here only
 * on purpose, with its reason and a control in `census-forms.test.ts`.
 */
export const DECIDED: readonly DecidedFamily[] = [];

/** The decided family a failing form belongs to, if any. */
export function decidedFamily(
  markdown: string,
  kinds: readonly string[],
  options: RemarkObsidianOptions,
): string | undefined {
  return DECIDED.find((family) => family.test(markdown, kinds, options))?.name;
}
