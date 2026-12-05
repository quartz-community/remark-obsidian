/** Whitespace to JavaScript's `\s` that is not ASCII. */
const WIDE_SPACE = /(?![\t-\r ])\s/gu;

/** Stands in for a destination's opening `<` while the default handler writes it. */
const SENTINEL = "";

/**
 * Write a link, image or definition whose destination opens with `<` with that `<` escaped.
 * `mdast-util-to-markdown` writes such a destination raw, and raw `<` opens an angle-bracket
 * destination: `[a]:\<>` (url `<>`) came back `[a]: <>`, an empty url, under both presets
 * (`pool` census seeds). `\<` reads as `<` in either form, raw or in angles.
 */
export function withEscapedAngle<T extends { url: string }>(
  node: T,
  write: (node: T) => string,
  legacy = false,
): string {
  // A destination holding whitespace outside ASCII (a no-break space, U+3000) goes in angles:
  // the writer uses them only for ASCII controls and spaces, and remark-parse 8 trims with
  // JavaScript's `\s`, so `[1]:<⍽>` came back `[1]:` and a space, text, and `[](<u⍽v>)` no link
  // (`legacy` census examples). Each such character stands in as U+0002 while it is written.
  // `legacy` only: to micromark such a character is no whitespace (spec example 507).
  const wide = legacy ? node.url.match(WIDE_SPACE) : null;
  if (wide) {
    let at = 0;
    const written = withEscapedAngle(
      { ...node, url: node.url.replace(WIDE_SPACE, "\u0002") },
      write,
      legacy,
    );
    return written.replace(/\u0002/gu, () => wide[at++] ?? "");
  }
  if (!node.url.startsWith("<")) return write(node);
  const written = write({ ...node, url: SENTINEL + node.url.slice(1) });
  return written.includes(SENTINEL)
    ? written.replace(SENTINEL, "\\<")
    : write(node);
}
