import type { Node } from "unist";
import type { Options } from "mdast-util-to-markdown";
import { defaultHandlers } from "mdast-util-to-markdown";

/**
 * A formula over lines can read as it does only through layout the tree does not keep: which of
 * its lines were lazy, a tab's column, an ordered item's width, a last-line `$$` that closed it
 * with one `$` (`>[^3]$` / `$$$ |$` / `>     $$`, `strict`; `10.  $$` / `⇥.  $$` / `b` / `⇥$$`).
 * No spelling written from the tree alone reads back then. So the reader keeps, beside each
 * paragraph holding such a formula, the source lines it was read from, with a key of its content.
 * Obsidian's tree holds no such thing, so the record covers nothing it does. It is kept in a
 * `WeakMap` beside the tree, as `spelledLabels` is, not in `data`: there it changed every tree
 * holding a formula over lines (1,521 of 93,225 fingerprints), the `/legacy` entry's agreement with
 * the main one and `bomOffsets`' with the mark-less tree, for a record only the writer reads. A
 * tree a consumer clones loses it, and the writer's own spelling stands.
 *
 * The checked writer offers it as a candidate only (`checked-writing.ts`), where the plain output
 * does not read back, and only while the paragraph's content is the one read: a consumer's edit
 * makes the record stale, and the writer's own spelling stands.
 */
export interface ParagraphSpelling {
  /** The paragraph's content as read, positions and `data` aside. */
  readonly key: string;
  /** Its source lines, the first from the line's start: container prefixes, an item's marker. */
  readonly lines: readonly string[];
  /** A one-line callout title's own text, written in place rather than as whole lines. */
  readonly inline?: boolean;
}

/**
 * Written at the start of the paragraph's first line, and before each later one: the root removes
 * whatever the containers wrote before it on that line, since the line holds the source's own
 * (`placeVerbatim`).
 */
export const VERBATIM = "";

/** Paragraphs the checked writer asks to have written as spelled, for one write. */
export const spelledParagraphs = new Set<Node>();

const spellings = new WeakMap<Node, ParagraphSpelling>();

interface Placed {
  type: string;
  value?: unknown;
  position?: { start?: { offset?: number }; end?: { offset?: number } };
  children?: Placed[];
}

const contentKey = (node: Placed): string =>
  JSON.stringify(node.children ?? [], (key, value: unknown) =>
    key === "position" || key === "data" ? undefined : value,
  );

/** Whether a formula over lines is somewhere in `node`. */
function holdsFormulaOverLines(node: Placed): boolean {
  const pending: Placed[] = [];
  for (const child of node.children ?? []) pending.push(child);
  while (pending.length > 0) {
    const at = pending.pop()!;
    if (
      at.type === "inlineMath" &&
      typeof at.value === "string" &&
      /[\r\n]/u.test(at.value)
    ) {
      return true;
    }
    if (at.children) for (const child of at.children) pending.push(child);
  }
  return false;
}

/**
 * Whether a tag in `node` is followed straight by emphasis, strong, strikethrough or a highlight.
 * Under `strict` CommonMark's flanking rule decides whether that marker opens after the tag's last
 * letter, and the source's spelling did; the writer may respell the content so that it opens with
 * punctuation (`<a@e.test>`, `[www.e.test](http://www.e.test)`, an address in angles) and then
 * spends the tag's last letter as a reference to make it open (`#ta&#x67;*<a@e.test>*`, a tag
 * named `ta`). Found by enumerating tag, marker, content and context through the invariants:
 * 393 of 29,280 forms, all `strict`, after #325, #326 and #331 had fixed three of its spellings.
 */
function holdsTagBeforeAttention(node: Placed): boolean {
  const pending: Placed[] = [node];
  while (pending.length > 0) {
    const at = pending.pop()!;
    const children = at.children ?? [];
    for (let index = 0; index + 1 < children.length; index++) {
      const next = children[index + 1]!.type;
      if (
        children[index]!.type === "tag" &&
        (next === "emphasis" ||
          next === "strong" ||
          next === "delete" ||
          next === "highlight")
      )
        return true;
    }
    for (const child of children) pending.push(child);
  }
  return false;
}

/**
 * Records the source lines of every paragraph holding a formula over lines, or a tag before
 * attention (`holdsTagBeforeAttention`), that `source` places.
 */
export function recordFormulaSpellings(tree: Node, source: string): void {
  const pending: Placed[] = [tree as Placed];
  while (pending.length > 0) {
    const node = pending.pop()!;
    // A one-line callout title with a tag before attention, its own text as spelled.
    // A one-line ATX heading with a tag before attention, its text from its first child to its
    // last, written after its own `#` marks: `# #/b*http://e*;*` has no spelling of its own
    // that reads back (the bare address takes the writer's `\*`, in angles the tag loses its
    // last letter; the nightly sharded sweep, seed 9039699).
    if (node.type === "heading") {
      const children = node.children ?? [];
      const from = children[0]?.position?.start?.offset;
      const to = children.at(-1)?.position?.end?.offset;
      const start = node.position?.start?.offset;
      if (
        from !== undefined &&
        to !== undefined &&
        start !== undefined &&
        to > from &&
        /^[ \t]*#{1,6}[ \t]+$/u.test(source.slice(start, from)) &&
        !/[\r\n]/u.test(source.slice(from, to)) &&
        holdsTagBeforeAttention(node)
      )
        spellings.set(node as Node, {
          key: contentKey(node),
          lines: [source.slice(from, to)],
          inline: true,
        });
      continue;
    }
    if (node.type === "calloutTitle") {
      const start = node.position?.start?.offset;
      const end = node.position?.end?.offset;
      if (
        start !== undefined &&
        end !== undefined &&
        end > start &&
        !/[\r\n]/u.test(source.slice(start, end)) &&
        holdsTagBeforeAttention(node)
      )
        spellings.set(node as Node, {
          key: contentKey(node),
          lines: [source.slice(start, end)],
          inline: true,
        });
      continue;
    }
    if (node.type !== "paragraph") {
      if (node.children) for (const child of node.children) pending.push(child);
      continue;
    }
    const start = node.position?.start?.offset;
    const end = node.position?.end?.offset;
    if (start === undefined || end === undefined || end <= start) continue;
    const overLines = holdsFormulaOverLines(node);
    if (!overLines && !holdsTagBeforeAttention(node)) continue;
    // A one-line paragraph with a tag before attention, its own text alone, as a one-line title
    // is: the containers write their own prefix, so a list item's marker agrees with its
    // siblings'. Taken from the source, `- [ ] #a/b**https://e.test/p**.` + U+00A0 / `- [`
    // wrote `- [ ]` over a sibling's `* `, two lists (the nightly sharded sweep, 2026-12-17).
    // From its first child: under `strict` a task item's paragraph starts at its box, which the
    // item writes itself.
    const from = node.children?.[0]?.position?.start?.offset ?? start;
    if (
      !overLines &&
      from >= start &&
      from < end &&
      !/[\r\n]/u.test(source.slice(from, end))
    ) {
      spellings.set(node as Node, {
        key: contentKey(node),
        lines: [source.slice(from, end)],
        inline: true,
      });
      continue;
    }
    let lineStart = start;
    while (lineStart > 0 && !/[\r\n]/u.test(source[lineStart - 1]!)) {
      lineStart -= 1;
    }
    spellings.set(node as Node, {
      key: contentKey(node),
      lines: source.slice(lineStart, end).split(/\r\n|\r|\n/u),
    });
  }
}

/** The paragraph as the source spelled it, while its content is still the one read. */
export function spelledParagraph(node: Node): string | undefined {
  const spelled = spellings.get(node);
  if (!spelled || spelled.key !== contentKey(node as Placed)) return undefined;
  if (spelled.inline) return spelled.lines[0];
  return spelled.lines.map((line) => `${VERBATIM}${line}`).join("\n");
}

/** Whether `node` is a paragraph `spelledParagraph` can write. */
export function hasSpelling(node: Node): boolean {
  return (
    (node.type === "paragraph" ||
      node.type === "calloutTitle" ||
      node.type === "heading") &&
    spelledParagraph(node) !== undefined
  );
}

/**
 * The written document with each recorded line in place: what the containers wrote before it
 * on its line goes, the line holding the source's own.
 */
export function placeVerbatim(written: string): string {
  return written.replace(new RegExp(`^[^\\r\\n]*?${VERBATIM}`, "gmu"), "");
}

/**
 * A heading the checked writer chose as spelled, written after its own `#` marks, or nothing. The
 * break writer's heading handler asks first: registered after this module's, it would otherwise
 * win.
 */
export function spelledHeading(
  node: Node & { depth: number },
): string | undefined {
  if (!spelledParagraphs.has(node)) return undefined;
  const spelled = spelledParagraph(node);
  return spelled === undefined
    ? undefined
    : `${"#".repeat(node.depth)} ${spelled}`;
}

/** The paragraph handler, writing a paragraph the checked writer chose as spelled. */
export function spelledParagraphToMarkdown(): Options {
  return {
    handlers: {
      paragraph(node, parent, state, info) {
        if (spelledParagraphs.has(node)) {
          const spelled = spelledParagraph(node);
          if (spelled !== undefined) return spelled;
        }
        return defaultHandlers.paragraph(node, parent, state, info);
      },
    },
  };
}
