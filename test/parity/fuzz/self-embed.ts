/**
 * What the sweep cannot record as generated, and how it records it instead.
 *
 * An embed with no target -- `![[ ]]`, `![[#heading]]`, and a Markdown image of a heading,
 * `![word](#h)` -- embeds the note into itself, and Obsidian then renders the note's links, tags,
 * math and tasks once per level of the recursion (six in every recorded case). That is vault
 * resolution, outside this package (`fuzz/embed/64` is triaged `out-of-scope` for it). The
 * recursion changes the answer only where the note renders something inside itself, so a
 * self-embedding document is compared as written first; 41 of 45 sampled agreed (2026-12-12),
 * where the sweep used to skip them all, about a fifth of `structure`'s seeds.
 *
 * Within one line, from the last `![[` before the `]]`: `![[#` / `\` / `![[#tag]]` embeds only
 * `#tag`, and matched from the first opener the second stayed a self-embed after renaming (the
 * fuzz chain, 2026-12-22).
 */
export const SELF_EMBED =
  /!\[\[[ \t]*(?:#[^\][\r\n]*)?\]\]|!\[[^\]]*\]\(\s*<?#/u;

/** A note the test vault does not hold, so an embed of it renders nothing. */
const MISSING = "fuzz-missing-note";

/**
 * The document with every self-embed naming a missing note instead. Where the document as
 * written differs, this one shows whether the recursion was the only difference.
 */
export function nameAnotherNote(markdown: string): string {
  return markdown.replace(new RegExp(SELF_EMBED.source, "gu"), (embed) =>
    embed.startsWith("![[")
      ? embed.replace(/^!\[\[\s*/u, (opener) => opener + MISSING)
      : embed.slice(0, -1) + MISSING + "#",
  );
}

/**
 * The document as a note file holds it: notes are UTF-8, so a lone UTF-16 surrogate is U+FFFD.
 * Character-level mutations make them (`pool` splits an emoji's pair), and one in a batch made
 * chromedriver refuse the whole recording ("missing command parameters").
 */
export function asNoteFile(markdown: string): string {
  return markdown.replace(
    /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/gu,
    "�",
  );
}
