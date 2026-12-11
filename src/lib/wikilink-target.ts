import type { WikilinkData } from "./types.js";

/**
 * A wikilink target as Obsidian resolves it: a no-break space as an ordinary one
 * (`![[*\u00a0*]]` embeds the note `* *`), and NFC (`[[cafe\u0301]]` links to `caf\u00e9`;
 * both found by `fuzz/charclass-sweep.ts`).
 */
export function resolveTarget(target: string): string {
  return target.replace(/\u00a0/gu, " ").normalize("NFC");
}

/**
 * Whether a wikilink's target is only whitespace before its alias, which Obsidian does not split
 * there: `[[ |y]]`, `[[\u00a0|y]]` and `![[ |100]]` link to `|y` and `|100`, the body trimmed, as
 * `[[|y]]` does (recorded, 1.15.0). `[[#|a]]` and `[[\|a]]` hold an empty target and an alias.
 */
export function whitespaceTarget(path: string, heading: boolean): boolean {
  return !heading && path.trim() === "" && path !== "";
}

/**
 * The part a wikilink's alias follows, without the whitespace that ends it: Obsidian links
 * `[[a |b]]` to `a`, `[[a#h |b]]` to `a#h` and `[[a # h | b]]` to `a ` and ` h` (recorded,
 * 1.15.0), the characters JavaScript trims included (U+3000, U+2003, a no-break space). It
 * displays the alias as written.
 */
export function beforeAlias(part: string): string {
  return part.trimEnd();
}

/** A wikilink's parts as the author spelled them, where resolving changed them. */
export type SpelledTarget = Pick<
  WikilinkData,
  "spelledPath" | "spelledHeading"
>;

/**
 * The spelling to keep beside the resolved parts, or `undefined` when resolving changed
 * nothing. The writer builds a wikilink from its parts, so without it formatting rewrote
 * `[[*\u00a0*]]` as `[[* *]]`: the same target, but another node `value` (about 970 seeds of the
 * million-seed census, under "formatting keeps the tree").
 */
export function spelledTarget(
  path: string,
  heading: string,
  resolved: { readonly path: string; readonly heading: string },
): SpelledTarget | undefined {
  const spelled: SpelledTarget = {};
  if (path !== resolved.path) spelled.spelledPath = path;
  if (heading !== resolved.heading) spelled.spelledHeading = heading;
  return Object.keys(spelled).length > 0 ? spelled : undefined;
}

/**
 * A resolved part without the backslash before `]]`, and without the whitespace that then
 * ends it: Obsidian links `[[a \]]` and `[[ a \|b]]` to `a`, and embeds `![[ p.png \]]` as
 * `p.png` (recorded on 1.15.0, as `[[a\]]` linking to `a` was). It displays them as written.
 */
export function dropClosingBackslash(part: string): string {
  return part.slice(0, -1).trimEnd();
}

/**
 * The text to write for a part: the author's spelling while it still resolves to the part
 * (an edited target wins), else the part, with the backslash resolving dropped put back.
 */
export function writtenPart(
  part: string,
  spelled: string | undefined,
  strippedBackslash: boolean,
  /** Whether the alias follows this part, whose trailing whitespace reading drops. */
  aliased = false,
): string {
  if (spelled !== undefined) {
    const resolved = aliased
      ? beforeAlias(resolveTarget(spelled))
      : resolveTarget(spelled);
    if (
      strippedBackslash
        ? resolved.endsWith("\\") && dropClosingBackslash(resolved) === part
        : resolved === part
    ) {
      return spelled;
    }
  }
  return strippedBackslash ? `${part}\\` : part;
}
