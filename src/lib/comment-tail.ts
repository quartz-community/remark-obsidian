import type { Parent, Root, RootContent, Text } from "mdast";
import { visit } from "./visit.js";
import type { Comment } from "./types.js";
import { span } from "./normalize-points.js";

/**
 * Re-parse whatever follows a block comment's closing `%%` on the same line.
 *
 * Obsidian ends a comment at its closer wherever that falls and reads the rest of
 * the line as a new block, so `%%\nhidden\n%% [^1]: def` is a comment plus a
 * footnote definition. A flow construct in micromark owns whole lines and cannot
 * stop mid-line, so the tokenizer absorbs that tail into the comment instead —
 * deliberately, because rejecting there used to drop every later line of the note.
 *
 * This puts the block structure back without rewriting the source: the comment is
 * trimmed to its closer and the tail is parsed on its own and spliced in after it.
 * Positions therefore stay true to the document the author wrote.
 *
 * Inside a quote, list item or footnote definition too: `> %%` / `> hidden` / `> %% [^1]: freed` defines `1`.
 */
export function commentTailTransform(
  tree: Root,
  source: string,
  reparse: (markdown: string) => Root,
): void {
  const parents: Parent[] = [tree];
  visit(tree, (node) => {
    // And a footnote definition: `[^1]:%%` / `····%%%%` closed at the first `%%` of its
    // second line in `legacy` and Obsidian, and kept `%%` in the comment's value under `strict`
    // (a `structure` census family).
    if (
      node.type === "blockquote" ||
      node.type === "listItem" ||
      node.type === "footnoteDefinition"
    ) {
      parents.push(node as Parent);
    }
  });
  for (const parent of parents) splitTails(parent, source, reparse);
}

function splitTails(
  parent: Parent,
  source: string,
  reparse: (markdown: string) => Root,
): void {
  const children = parent.children as RootContent[];
  for (let index = children.length - 1; index >= 0; index--) {
    const node = children[index];
    if (!node || node.type !== "comment") continue;
    // In a footnote definition only a comment ending it: a tail paragraph followed by another
    // comment is a definition's text with a `%%` line under it, which `strict` reads as more of
    // that text (D5), taking the lines below too (`[^1]:%%` / `····%%a` / `····%%` / blank /
    // `#b` lost the tag from the root, census seeds).
    if (
      parent.type === "footnoteDefinition" &&
      children.slice(index + 1).some((child) => child.type === "comment")
    ) {
      continue;
    }

    const start = node.position?.start?.offset;
    const end = node.position?.end?.offset;
    if (start === undefined || end === undefined) continue;

    const raw = source.slice(start, end);
    // THE FIRST `%%` ON THE CLOSING LINE, which is the rule rather than the last one on it:
    // "the closer is the first `%%` anywhere in a later line... text after the closer starts a
    // paragraph that takes lazy lines". `lastIndexOf` over the whole comment agrees whenever the
    // closing line holds ONE `%%` and silently declines when it holds two, because the tail is
    // then empty and the split never happens:
    //
    //     "%%" / "x" / "%% culpa ex %%" / "[^1]: def"   obs no definition, ours one
    //
    // Searching from the last line ending keeps the opener out of reach, so a SINGLE-line
    // comment still lands on offset 0 and is still declined by the guard below.
    // The last line ending of any kind, `\r` too (a line-ending invariant, round 7).
    const closingLine = lastLineStart(raw);
    const onClosingLine = raw.indexOf("%%", closingLine);
    const closer = onClosingLine >= 0 ? onClosingLine : raw.lastIndexOf("%%");
    if (closer <= 0) continue;

    const tail = raw.slice(closer + 2);
    // Spaces and tabs only, as the comment construct's own test: a no-break space is text to
    // CommonMark, so `>%%` / `>%%` and U+00A0 holds a paragraph after the closer, as `legacy`
    // reads it. `trim` dropped it and the comment kept it.
    if (/^[ \t]*$/u.test(tail)) continue;
    // A tail spanning lines means the comment never closed where we think it did.
    if (/[\r\n]/u.test(tail)) continue;

    // Parsed with its leading whitespace intact: Obsidian's section for the tail
    // starts immediately after the `%%`, so stripping it would shift the span.
    const parsed = reparse(tail);
    if (parsed.children.length === 0) continue;

    // The tail was parsed on its own, so its positions start from zero. Shift
    // them onto the document or `sections` slices the wrong range — the tail is
    // single-line by the guard above, so only one line is involved.
    const baseOffset = start + closer + 2;
    const baseLine = node.position?.end?.line ?? 1;
    const baseColumn = (node.position?.end?.column ?? 1) - tail.length;
    const shift = (candidate: unknown): void => {
      const n = candidate as {
        position?: {
          start: { line: number; column: number; offset?: number };
          end: { line: number; column: number; offset?: number };
        };
        children?: unknown[];
      };
      if (n.position) {
        for (const point of [n.position.start, n.position.end]) {
          point.offset = baseOffset + (point.offset ?? 0);
          point.column = baseColumn + point.column - 1;
          point.line = baseLine;
        }
      }
      for (const child of n.children ?? []) shift(child);
    };
    for (const child of parsed.children) shift(child);

    // remark starts a node after any leading whitespace, but Obsidian's section
    // for the tail begins immediately after the `%%`, space included.
    const firstPosition = parsed.children[0]?.position;
    if (firstPosition) {
      firstPosition.start = {
        line: baseLine,
        column: baseColumn,
        offset: baseOffset,
      };
    }

    const comment = node as Comment;
    // Cut the value at the same closer. It is the comment's own text, without the `>` or the
    // indent a container's lines carry, so its closing line is its last.
    const value = comment.value;
    const last = lastLineStart(value);
    const cut = value.indexOf("%%", last);
    comment.value = cut >= 0 ? value.slice(0, cut) : raw.slice(2, closer);
    if (comment.position?.end) {
      comment.position.end = {
        ...comment.position.end,
        offset: start + closer + 2,
        column: comment.position.end.column - tail.length,
      };
    }

    children.splice(index + 1, 0, ...(parsed.children as RootContent[]));
    absorbLazyLine(children, index + parsed.children.length, source);
  }
}

/**
 * A tail keeps reading the line below it, as text written normally would.
 *
 * The tail is parsed on its own, so it ends where the line does, but Obsidian
 * treats it as ordinary Markdown: `%%\nhidden\n%%[^1]: def` followed by `text` is
 * one definition holding both lines, and `%%` / `x` / `%% after` / `lazy` one
 * paragraph -- "text after the closer starts a paragraph that takes lazy lines"
 * (their F2). Without this the line below stays a paragraph of its own.
 */
function absorbLazyLine(
  children: RootContent[],
  index: number,
  source: string,
): void {
  const definition = children[index];
  if (
    definition?.type !== "footnoteDefinition" &&
    definition?.type !== "paragraph"
  ) {
    return;
  }

  const next = children[index + 1];
  if (next?.type !== "paragraph") return;
  // A line opening a comment or a `$$` span interrupts the tail, as Obsidian reads it: `> %%` /
  // `> %%note%%` / `> %%` opens a second comment on its last line rather than joining `note%%`.
  const lead = next.children[0];
  if (lead?.type === "text" && /^[ \t]*(?:%%|\$\$)/u.test(lead.value)) return;

  const end = definition.position?.end?.offset;
  const start = next.position?.start?.offset;
  if (end === undefined || start === undefined) return;
  // One line ending, then a container's own prefix: inside a quote or a footnote definition the
  // next line opens with `>` markers or the definition's indent (`> %%` / `> %%a` / `> b` is one
  // paragraph `a` / `b` in `legacy`, as at the root).
  const gap = /^(\r\n|\r|\n)[ \t>]*$/u.exec(source.slice(end, start));
  if (!gap) return;

  const host =
    definition.type === "paragraph"
      ? definition
      : definition.children[definition.children.length - 1];
  if (host?.type !== "paragraph") return;

  // The gap is one line ending and the prefix after it, so the text spans `end` to `start`,
  // prefix included as a paragraph's own line endings do, and `breakPositionsTransform` can
  // turn it into a placed `break`.
  host.children.push(
    span<Text>({ type: "text", value: gap[1]! } as Text, source, end, start),
    ...next.children,
  );
  for (const node of new Set([host, definition])) {
    if (node.position && next.position?.end) {
      node.position.end = { ...next.position.end };
    }
  }
  children.splice(index + 1, 1);
}

/** Where the last line of `text` starts, after any of the three line endings. */
function lastLineStart(text: string): number {
  return Math.max(text.lastIndexOf("\n"), text.lastIndexOf("\r")) + 1;
}
