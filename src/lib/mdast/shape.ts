import type { Node } from "unist";
import { SKIP, visit } from "../visit.js";

/**
 * What formatting must keep: the census's two format checks, here so the writer can hold its own
 * output to them (`checked-writing.ts`) and the census reads the same definition
 * (`test/parity/fuzz/invariants.ts` re-exports both).
 */

/**
 * The tree as formatting must keep it, with what renders the same set aside: positions and
 * `data`; a list's or an item's looseness; an HTML block's trailing blank lines; a comment's
 * parsed body, and whitespace at its ends (the writer closes an unclosed one); empty cells the
 * writer adds to pad a short row, and a table's alignment; a line break as a node or as a line ending, and any run of
 * whitespace in text, which renders as one space; a line ending inside inline code, which
 * renders as a space, as does whitespace inside a formula; whitespace at a paragraph's or a
 * heading's edges, through any emphasis there; and empty text. Measured on the 6,844 referee documents, these set aside
 * 410 of legacy's 441 differences and 498 of strict's 545; what remained were defects.
 */
export function shapeOf(node: Node): unknown {
  const {
    position: _position,
    data: _data,
    spread: _spread,
    ...rest
  } = node as Node & Record<string, unknown>;
  if (rest.type === "comment") {
    // And a line of whitespace alone is empty: hidden, it renders nothing, and the writer
    // writes it so, since a container's indent grew on it every format.
    return {
      type: "comment",
      value: String(rest.value ?? "")
        .split(/\r\n|\r|\n/u)
        .map((line, index, lines) =>
          index > 0 && index < lines.length - 1 && /^[ \t]+$/u.test(line)
            ? ""
            : line,
        )
        .join("\n")
        .trim(),
    };
  }
  // Both ends: remark-parse 8 keeps a space of a definition's indent before `<br>`, which the
  // writer drops, and whitespace around raw HTML renders as nothing.
  if (rest.type === "html") {
    return { type: "html", value: String(rest.value).trim() };
  }
  if (rest.type === "inlineMath" || rest.type === "math") {
    return { ...rest, value: String(rest.value).replace(/\s+/gu, " ").trim() };
  }
  if (rest.type === "inlineCode") {
    // A line ending is one space, and the spaces around it stay: Obsidian renders `x` / `··y`
    // as `x···y` (asked of 1.15.0), which is what the writer writes. Collapsing the run made the
    // two differ (about 180 seeds).
    return { ...rest, value: String(rest.value).replace(/\r\n|\r|\n/gu, " ") };
  }
  if (rest.type === "break") return { type: "text", value: " " };
  const children = (rest.children as Node[] | undefined)?.slice();
  if (!children) {
    return rest.type === "text"
      ? { type: "text", value: String(rest.value).replace(/\s+/gu, " ") }
      : rest;
  }
  if (rest.type === "table") {
    // No alignment: the upstream table writer widens the header to the longest row, so the
    // array grows with it. The cells themselves are kept either way -- mdast holds a row's
    // excess cells -- but the widened header then RENDERS the cells past the source's header,
    // which GFM and Obsidian hid. A known upstream behaviour, recorded in AGENTS.md.
    delete rest.align;
  }
  if (rest.type === "tableRow") {
    while (
      children.length > 0 &&
      ((children.at(-1) as { children?: Node[] }).children ?? []).length === 0
    ) {
      children.pop();
    }
  }
  const kids: Array<Record<string, unknown>> = [];
  for (const child of children.map(shapeOf) as Array<Record<string, unknown>>) {
    const last = kids.at(-1);
    if (child.type === "text" && last?.type === "text") {
      last.value = String(last.value) + String(child.value);
    } else kids.push({ ...child });
  }
  for (const kid of kids) {
    if (kid.type === "text")
      kid.value = String(kid.value).replace(/\s+/gu, " ");
  }
  // A paragraph's or a heading's leading and trailing whitespace renders nothing.
  // Through an opening or closing emphasis, strong or strikethrough too.
  // A callout title too: `> [!note] &#x20;` and `> [!note] ~~~` both display no title at all
  // (asked of 1.15.0), and the writer spells the second's empty title as the first.
  // A table cell's too: remark-parse 8 keeps the space of a cell `|\ |` (`\ ` escapes nothing),
  // and the writer's `\\` reads back without it (about 270 mutant census seeds).
  if (
    rest.type === "paragraph" ||
    rest.type === "heading" ||
    rest.type === "calloutTitle" ||
    rest.type === "tableCell"
  ) {
    const edge = (
      list: Array<Record<string, unknown>>,
      at: "start" | "end",
    ): void => {
      const kid = at === "start" ? list[0] : list.at(-1);
      if (kid?.type === "text") {
        kid.value =
          at === "start"
            ? String(kid.value).trimStart()
            : String(kid.value).trimEnd();
        if (kid.value === "") {
          list.splice(at === "start" ? 0 : list.length - 1, 1);
          edge(list, at);
        }
      } else if (
        kid &&
        (kid.type === "emphasis" ||
          kid.type === "strong" ||
          kid.type === "delete") &&
        Array.isArray(kid.children)
      ) {
        edge(kid.children as Array<Record<string, unknown>>, at);
      }
    };
    edge(kids, "start");
    edge(kids, "end");
  }
  return {
    ...rest,
    children: kids.filter((kid) => kid.type !== "text" || kid.value !== ""),
  };
}

/**
 * The tree's literal text as words: every node `value` in order (a `break` as a line ending),
 * joined with nothing so node boundaries do not count, then split on whitespace -- which still
 * tells `a b` from `ab`.
 */
/** Block nodes, whose contents never run into a neighbour's. */
const BLOCKS = new Set([
  "paragraph",
  "heading",
  "code",
  "math",
  "html",
  "blockquote",
  "callout",
  "calloutTitle",
  "list",
  "listItem",
  "table",
  "tableCell",
  "footnoteDefinition",
  "thematicBreak",
]);

/** Nodes whose children are blocks. */
const FLOW_PARENTS = new Set([
  "root",
  "blockquote",
  "callout",
  "listItem",
  "footnoteDefinition",
]);

export function wordsOf(tree: Node): string[] {
  const parts: string[] = [];
  visit(tree, (node: Node, _index, parent: Node | undefined) => {
    const value = (node as { value?: unknown }).value;
    // Blocks are separate words: a fence's `<htt` then a paragraph's `a/` read as `<htta/` once
    // the whitespace text between them (a leading space formatting drops) was gone. A comment
    // is one when its parent holds blocks: `> > %%note` / `%%note` read `notenote`.
    if (
      BLOCKS.has(node.type) ||
      (node.type === "comment" &&
        parent !== undefined &&
        FLOW_PARENTS.has(parent.type))
    ) {
      parts.push("\n");
    }
    // A comment's words are its value, as written. Its parsed children say the same words twice
    // and are a reading `shapeOf` sets aside: the same body read once as a definition and once
    // as indented code (`- p` / `····%%` / `[^1]: def`) changed no word of the document.
    if (node.type === "comment") {
      parts.push(String(value ?? ""));
      return SKIP;
    }
    // A formula is a word of its own: it renders as one box, whose edge whitespace never shows.
    // `strict` strips a formula's edge line endings once written (`>$` / `>I` / `>⇥$$` holds
    // `\nI\n` and then `$`; its output reads `I`), which joined `I` and `$` into one word while
    // the tree check, which collapses a formula's whitespace, saw no change (about 50 forms).
    if (node.type === "inlineMath" || node.type === "math") {
      parts.push(" ", String(value ?? ""), " ");
    } else if (typeof value === "string" && node.type !== "yaml")
      parts.push(value);
    // A line break is whitespace: without this `s`, a break and `[l` read as one word, so a
    // break written back as a line ending (`&#xA;` at an emphasis edge) changed "the words".
    else if (node.type === "break") parts.push("\n");
  });
  return parts.join("").split(/\s+/u).filter(Boolean);
}
