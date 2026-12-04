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
): string {
  if (!node.url.startsWith("<")) return write(node);
  const written = write({ ...node, url: SENTINEL + node.url.slice(1) });
  return written.includes(SENTINEL)
    ? written.replace(SENTINEL, "\\<")
    : write(node);
}
