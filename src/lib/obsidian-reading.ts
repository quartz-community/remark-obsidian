import { lazilyContinues } from "./definition-continuation.js";
import { lineStartOf } from "./line-map.js";
import type {
  Content,
  List,
  ListItem,
  Node,
  Paragraph,
  Parent,
  Root,
} from "mdast";
import type { Point } from "unist";
import {
  atMarkerColumn,
  leadMarker,
  MARKER as CALLOUT_MARKER,
  markerLine,
} from "./callout.js";

/**
 * Where a footnote definition starts and ends, as Obsidian reads it, for `strict`.
 *
 * Footnotes are in neither CommonMark nor GFM's spec, so `strict` follows Obsidian where its
 * reading departs from `remark-gfm`'s. Each rule below was settled against the live app (1.15.0,
 * 2026-10-27) one variable at a time, with `legacy` agreeing on every probe:
 *
 * 1. **A label cannot interrupt a paragraph.** Directly under a paragraph -- at root, in a list
 *    item or a quote, or lazily below one -- `[^1]: def` is more of that paragraph's text, as a
 *    link reference definition is in CommonMark. It can still follow another definition's text,
 *    which ends that definition, as GFM agrees.
 * 2. **What ends a definition's text:**
 *    - a `2.` or `2)` item does not -- it is more of the text, as it is under any paragraph --
 *      unless the definition sits in a list item;
 *    - a setext underline flush with the text (`---`, `===`, `-`, `=`) does: it makes the line
 *      above it a heading, so a label line directly above one is a heading and no definition;
 *    - a table or a link reference definition does, and becomes the definition's sibling.
 *
 * 3. **A `[^` label that is not a footnote's is text.** `[^a b]: x`, `[^]: x` and `[^a\]b]: d` are
 *    no footnote to Obsidian and no link reference definition either -- two plain paragraphs --
 *    where CommonMark, given the line once GFM's footnote reader declines it, defines a link.
 *
 * 5. **A `%%` opener is never a lazy line of a container** (their F4). A line that, after any
 *    spaces, opens a comment -- `%%` and nothing holding another `%` -- under a paragraph in a
 *    quote or list item, without the container's own prefix, ends the container: `> q` / `%%`
 *    is a quote and then a comment, and indented four or more it is root code (their F5), so
 *    `> x` / `····%%` / `[^1]: def` defines. Not under a definition, where `%%` is lazy text
 *    (their D5).
 *
 * 4. **A label can follow a task box.** `- [ ] [^1]: def` is a task item holding a definition,
 *    whatever the box holds and whether a space or a tab follows it -- where GFM, which finds the
 *    box inside the item's first paragraph, leaves the label as that paragraph's text.
 *
 * 6. **A callout's title line stands alone** (their A2). The line under it starts a fresh block,
 *    so `> [!note]` / `>     code[^2]` is quoted code and `> [!note]` / `> 2. [^1]: def` a list:
 *    a blank quote line goes in after the title, where the next line carries the quote's own
 *    prefix. A LAZY next line stays the body paragraph's, as Obsidian has it.
 *
 * 7. **An unclosed `%%` or bare `$$` keeps its container's lazy lines.** In a quote or list
 *    item the lines below it read as though they carried the container's prefix, up to a blank
 *    line or a line that would interrupt; a `%%` line directly under a definition's text is
 *    that text (their D5); and an unclosed `$$y` inside a container is no math.
 *
 * 8. **`[^x](u)` is a link** whenever an inline link forms there, defined label or not.
 *
 * 9. **A label line holding a `|` under a pipeless table is a row**, not a definition.
 *
 * Not followed, by decision: the 1,024-character window in which remark-footnotes looks for what
 * ends a definition (an implementation limit), and the column 0 Obsidian reports for an indented
 * root definition (a position, which `strict` does not promise).
 *
 * The rules are applied by re-parsing the document from an EDITED copy that has the same line
 * structure, then mapping positions back. Four edits suffice, and none touches what micromark
 * decides about anything else:
 *
 * - **neutralize** swaps one character for a private-use placeholder -- the `:` after a label,
 *   the `.` or `)` of an ordered marker, a `%`, a `$` or a label's `^` -- so it is ordinary
 *   text; the character is restored in every value afterwards;
 * - **split** inserts one blank line, carrying the container prefix (`>`) where there is one, so
 *   the definition ends before the line that follows it;
 * - **unbox** removes a task box and the space after it, so the label opens the item's content;
 *   the item's `checked` is restored afterwards, and the box's character read back from the
 *   source as for any other task;
 * - **prefix** gives a lazy line its container's prefix (rule 7).
 *
 * Repeats until nothing applies, since one edit can expose the next (`2.` then `3.`).
 */
export function obsidianReadingTransform(
  tree: Root,
  source: string,
  parse: (markdown: string) => Root,
  options: ReadingOptions,
): void {
  if (PLACEHOLDER_IN.test(source)) return;
  const lines = lineTable(source);
  const edits: Edit[] = [];
  const seen = new Set<string>();

  for (let round = 0; round < MAX_ROUNDS; round += 1) {
    // What detection reads: the source with this round's characters swapped, so a label already
    // turned into text reads as text. Same length, so every offset and line still holds.
    const view = lineTable(neutralized(source, edits));
    const detected = detect(tree, source, view, parse, options);
    const unseen = (list: readonly Edit[]): Edit[] =>
      list.filter((edit) => !seen.has(`${edit.kind}@${String(edit.offset)}`));
    // Edits that change which paragraphs are open go first and alone; then rules 1-3, read off
    // the tree they leave; then rule 7's lazy lines, which need that structure settled; and last
    // a `%%` under a definition's text, which is only that once no lazy line has taken the label.
    // Filtered before choosing, since an unbox or a prefix is read off the source and is found
    // again in every round after its own.
    let found = unseen(detected.alone);
    if (found.length === 0) found = unseen(detected.edits);
    if (found.length === 0) found = unseen(detected.late);
    if (found.length === 0) found = unseen(detected.tails);
    // ...and of those only the first: each one turns a `%%` into text, which re-pairs every `%%`
    // below it. `[^b]:a` / `%%` / `%%` / blank / `%%` / `[^a]:a` / `%%` reads its second `%%` as a
    // closer until the first is text, and the comment the last one opened then closed at a
    // `%%` already taken as `[^a]`'s text (739 `pool` census seeds).
    if (found.length === 0) {
      found = unseen(detected.settled)
        .sort((a, b) => a.offset - b.offset)
        .slice(0, 1);
    }
    if (found.length === 0) return;
    for (const edit of found) seen.add(`${edit.kind}@${String(edit.offset)}`);
    edits.push(...found);

    let edited = applyEdits(source, lines, edits);
    let fresh = parse(edited.text);
    // A round's splits are decided off one tree, and a split above can re-pair the fences below
    // it: under `> [!a]` / `> 2. ```` the item is title text until the title stands alone, so a
    // fence closes early and `> >[!a]` below reads as a nested callout whose split then lands
    // inside a code block. A blank line inside a literal block is never a split, so it goes.
    const stray = splitsInsideLiterals(fresh, edited, lines, found);
    for (const edit of neutralsInsideFormulas(fresh, source, edits, found)) {
      stray.add(edit);
    }
    if (stray.size > 0) {
      edits.splice(
        0,
        edits.length,
        ...edits.filter((edit) => !stray.has(edit)),
      );
      edited = applyEdits(source, lines, edits);
      fresh = parse(edited.text);
    }
    mapBack(fresh, edited, lines);
    tree.children = fresh.children;
    if (fresh.position) tree.position = fresh.position;
    if (fresh.data) tree.data = fresh.data;
  }
}

function neutralized(source: string, edits: readonly Edit[]): string {
  let text = source;
  for (const edit of edits) {
    if (edit.kind !== "neutralize") continue;
    const placeholder = edit.as ?? PLACEHOLDERS[source[edit.offset]!];
    if (placeholder === undefined) continue;
    text =
      text.slice(0, edit.offset) + placeholder + text.slice(edit.offset + 1);
  }
  return text;
}

/** Generous: each round fixes at least one shape, and real notes need one or two. */
const MAX_ROUNDS = 32;

const PLACEHOLDERS: Readonly<Record<string, string>> = {
  ":": "\uE000",
  ".": "\uE001",
  ")": "\uE002",
  "%": "\uE003",
  $: "\uE004",
  "^": "\uE005",
};
/**
 * A last-line `$$`'s dollars (`lastLineMathOpener`): no block, but still able to close an inline
 * formula opened above, which `math-text.ts` lets this placeholder do (never open one).
 */
export const CLOSING_DOLLAR = "\uE006";
const RESTORE = new Map([
  ...Object.entries(PLACEHOLDERS).map(
    ([char, placeholder]) => [placeholder, char] as const,
  ),
  [CLOSING_DOLLAR, "$"] as const,
]);
const PLACEHOLDER_IN = /[\uE000-\uE006]/u;

/** Restore the placeholders in the text of a node's `data.hChildren` hast hint. */
function restoreHints(nodes: readonly unknown[]): void {
  for (const node of nodes) {
    const hast = node as {
      type?: string;
      value?: unknown;
      children?: unknown[];
    };
    if (hast.type === "text" && typeof hast.value === "string") {
      hast.value = hast.value.replace(
        PLACEHOLDER_ALL,
        (c) => RESTORE.get(c) ?? c,
      );
    }
    if (Array.isArray(hast.children)) restoreHints(hast.children);
  }
}
const PLACEHOLDER_ALL = /[\uE000-\uE006]/gu;

interface ReadingOptions {
  readonly callouts: boolean;
  readonly comments: boolean;
  /** Whether a box holding any character is a task's, as `customTaskChars` reads it. */
  readonly tasks: boolean;
}

type Edit =
  | {
      readonly kind: "neutralize";
      readonly offset: number;
      /** A placeholder other than the character's own (`CLOSING_DOLLAR`). */
      readonly as?: string;
    }
  | { readonly kind: "split"; readonly offset: number; readonly text: string }
  /** A line break inside a line, then `text` (the line's container prefix) before the rest. */
  | { readonly kind: "break"; readonly offset: number; readonly text: string }
  | { readonly kind: "prefix"; readonly offset: number; readonly text: string }
  | {
      readonly kind: "unbox";
      readonly offset: number;
      readonly length: number;
      readonly checked: boolean;
    };

interface Lines {
  /** Offset of each line's first character; index 0 is line 1. */
  readonly starts: readonly number[];
  readonly text: readonly string[];
}

function lineTable(source: string): Lines {
  const starts: number[] = [0];
  const text: string[] = [];
  const pattern = /\r\n|\r|\n/gu;
  let last = 0;
  for (const match of source.matchAll(pattern)) {
    text.push(source.slice(last, match.index));
    last = match.index + match[0].length;
    starts.push(last);
  }
  text.push(source.slice(last));
  return { starts, text };
}

const SETEXT_UNDERLINE = /^(?:=+|-+)$/u;
/** Their F1: after any spaces `%%`, and no other `%` anywhere on the line. */
const COMMENT_OPENER = /^%%[^%]*$/u;
/**
 * The whitespace in front of a lazy opener that still makes it one: spaces alone, or a leading
 * tab. One to three spaces and THEN a tab is no opener -- the line stays lazy text, so
 * `> x` / `·⇥%%` / `[^1]: def` is one quote and defines nothing -- while `⇥%%`, `⇥·%%` and
 * `····%%` end the quote as root code (live, 1.15.0).
 */
const OPENER_INDENT = /^(?:\t[ \t]*| *)$/u;

/** Whether a line opens a comment once its container's `>` markers are read off. */
function opensComment(text: string): { lead: string } | undefined {
  const lead = /^[> \t]*/u.exec(text)![0];
  if (!COMMENT_OPENER.test(text.slice(lead.length))) return undefined;
  return OPENER_INDENT.test(lead.slice(lead.lastIndexOf(">") + 1))
    ? { lead }
    : undefined;
}
const CONTAINERS = new Set(["blockquote", "listItem", "footnoteDefinition"]);
const CONTAINER_PREFIX = /^[> \t]*$/u;
const LINK_DEFINITION_HINT = /^ {0,3}\[(?!\^)[^\]]+\]:/u;

/** Node types whose value is literal text, which an inserted blank line would change. */
const LITERAL_BLOCKS = new Set(["code", "math", "html", "comment"]);

/**
 * Of this round's neutralized `$$` lines, those whose dollars land inside a formula's value
 * rather than closing it. The stand-in for a last-line `$$`'s first `$` closes a single-dollar
 * formula only where a `$` may close; after whitespace it may not, and Obsidian reads such a
 * `$$` as a block (`>$` / `>··$$` / `⇥>`, round 6, live). CommonMark's narrower container leaves
 * a column of indent before it (`10.··$` / `⇥··$$` / `⇥$$`, an empty display block in
 * Obsidian), and a neutralized `$$` the re-parse no longer leaves on a last line (`>$$` /
 * `····$$` / `>$$` / `····$$`, joined lazily) ended up inside the formula too: a value holding
 * `$$`, which no spelling writes. Both stay blocks.
 */
function neutralsInsideFormulas(
  fresh: Root,
  source: string,
  edits: readonly Edit[],
  round: readonly Edit[],
): Set<Edit> {
  const stray = new Set<Edit>();
  const dollars = round.filter(
    (edit) => edit.kind === "neutralize" && source[edit.offset] === "$",
  );
  if (dollars.length === 0) return stray;
  const spans: Array<[number, number]> = [];
  const stack: Node[] = [fresh];
  while (stack.length > 0) {
    const node = stack.pop()!;
    if (node.type === "inlineMath") {
      const start = node.position?.start.offset;
      const end = node.position?.end.offset;
      if (start !== undefined && end !== undefined) spans.push([start, end]);
      continue;
    }
    const children = (node as Parent).children as Node[] | undefined;
    if (children) stack.push(...children);
  }
  if (spans.length === 0) return stray;
  // Where a source offset sits in the edited text: every edit before it moves it, and a split
  // or prefix at the same line start goes in ahead of it.
  const editedOffset = (offset: number): number => {
    let shift = 0;
    for (const edit of edits) {
      if (edit.offset > offset) continue;
      if (edit.kind === "split") shift += edit.text.length + 1;
      else if (edit.kind === "prefix") shift += edit.text.length;
      else if (edit.kind === "break" && edit.offset < offset) {
        shift += edit.text.length + 1;
      } else if (edit.kind === "unbox" && edit.offset < offset) {
        shift -= edit.length;
      }
    }
    return offset + shift;
  };
  // Inside the value: past the opener, before the closing `$`.
  const inside = (offset: number): boolean => {
    const at = editedOffset(offset);
    return spans.some(([start, end]) => start < at && at < end - 1);
  };
  // Only where neither dollar closes: at the root `$` / `··$$` holds `\n··$` (round 5, live),
  // its first `$` content after the spaces and its second the closer.
  for (const edit of dollars) {
    if (source[edit.offset + 1] !== "$") continue;
    const pair = dollars.filter(
      (other) =>
        other.offset === edit.offset || other.offset === edit.offset + 1,
    );
    if (pair.length === 2 && pair.every((other) => inside(other.offset))) {
      for (const other of pair) stray.add(other);
    }
  }
  return stray;
}

/** Of this round's splits, those whose inserted line sits inside a literal block. */
function splitsInsideLiterals(
  fresh: Root,
  edited: Edited,
  lines: Lines,
  round: readonly Edit[],
): Set<Edit> {
  const stray = new Set<Edit>();
  const splits = round.filter((edit) => edit.kind === "split");
  if (splits.length === 0) return stray;
  const spans: Array<[number, number]> = [];
  const stack: Node[] = [fresh];
  while (stack.length > 0) {
    const node = stack.pop()!;
    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    if (LITERAL_BLOCKS.has(node.type)) {
      if (start !== undefined && end !== undefined) spans.push([start, end]);
      continue;
    }
    const children = (node as Parent).children as Node[] | undefined;
    if (children) stack.push(...children);
  }
  if (spans.length === 0) return stray;
  for (const insertion of edited.insertions) {
    if (
      !spans.some(([start, end]) => start < insertion.at && insertion.at < end)
    ) {
      continue;
    }
    const offset = lines.starts[insertion.before - 1];
    for (const edit of splits) if (edit.offset === offset) stray.add(edit);
  }
  return stray;
}

function detect(
  tree: Root,
  source: string,
  lines: Lines,
  parse: (markdown: string) => Root,
  options: ReadingOptions,
): {
  readonly alone: Edit[];
  readonly edits: Edit[];
  readonly late: Edit[];
  readonly tails: Edit[];
  readonly settled: Edit[];
} {
  const edits: Edit[] = [];
  /** Rule 7's prefixes, read off the structure the edits above leave. */
  const late: Edit[] = [];
  /**
   * A comment opened in a closer's tail, read off the structure the prefixes leave: before rule
   * 7 gives a lazy line its prefix, a `%%` that closes a comment above can read as an opener,
   * and its line's `%%%%a` as a closer with an opening tail (`>%%` / `a` / `>>>>%%` /
   * `>>>>%%%%a`, structure census seed 59732).
   */
  const tails: Edit[] = [];
  /** D5's `%%` under a definition, read off the structure the prefixes leave. */
  const settled: Edit[] = [];
  /**
   * Edits applied alone, since each changes which paragraphs are open: rule 5's splits end a
   * container, and rule 4's unboxes take the task's paragraph away from under the next line.
   */
  const alone: Edit[] = [];
  /** Paragraphs with no definition among their ancestors, by the line they end on. */
  const openParagraphEnds = new Map<number, Paragraph[]>();
  /** The list item nearest each of those paragraphs. */
  const paragraphItems = new Map<Paragraph, Node>();
  /** The items of lists rule 2 dissolves into a definition's text this round. */
  const dissolving = new Set<Node>();
  /** Which of those open with a callout title, since callouts are built later. */
  const calloutTitles = new Set<Paragraph>();
  /** Ordered lists, by the line they start on, with the list item holding each. */
  const listStarts = new Map<number, Array<{ list: List; item?: Node }>>();
  const definitions: Array<{
    node: Parent;
    /** The nearest list item holding the definition. */
    item?: Node;
    /** The line the definition's container opened on; 0 for the root. */
    hostLine: number;
  }> = [];

  /** The `$$` openers and comments rule 7 continues over lazy lines. */
  const keepsLazyLines = new WeakSet<Node>();
  /** The line each list item's next sibling starts on, which ends the item at the latest. */
  const nextItemLine = new WeakMap<Node, number>();
  const walk = (
    node: Node,
    inDefinition: boolean,
    item: Node | undefined,
    hostLine: number,
    parent?: Parent,
    container?: string,
    /** The node's index in `parent`, which a scan of its siblings would cost each node. */
    index = -1,
  ): void => {
    if (
      options.comments &&
      !inDefinition &&
      (container === "blockquote" || container === "listItem")
    ) {
      // A paragraph that absorbed the opener as lazy text, or a comment micromark opened on the
      // lazy line itself, inside the container.
      const split =
        node.type === "paragraph"
          ? lazyCommentOpener(node as Paragraph, lines)
          : node.type === "comment" && parent && parent.children[0] !== node
            ? lazyCommentNode(node, parent, lines)
            : undefined;
      if (split) alone.push(split);
    }
    // A comment opened in a closer's tail runs on over the lines below it, as one opening a line
    // does: `%%` / `%%%%` / `secret` hides `secret`, through blank lines, until a closer or the
    // container's end (live, 1.15.0). micromark reads the tail inside the closing line's comment,
    // where the comment-tail pass then reads it alone, so `strict` showed what Obsidian hides.
    // A line break after the closer puts the tail's `%%` where micromark opens comments.
    if (
      options.comments &&
      node.type === "comment" &&
      (parent === undefined || FLOW_PARENTS.has(parent.type))
    ) {
      const edit = tailOpener(node, lines);
      if (edit) tails.push(edit);
    }
    // A callout title stands alone inside a definition too: `[^1]: > [!note]` forms a callout
    // there (as Obsidian renders it), and without its own line the lines under the title were
    // read into it, so formatting moved them (20 seeds of the million-seed census).
    if (
      node.type === "paragraph" &&
      inDefinition &&
      node.position &&
      options.callouts &&
      isCalloutTitle(node as Paragraph, parent) &&
      // Only where `calloutTransform` will build one, measured from the quote's own `>`: a quote
      // whose marker is no callout's (`[^1]:` / `····>  [!~]`) keeps its paragraph whole.
      atMarkerColumn(
        markerLine(
          source,
          parent?.position?.start?.offset,
          node.position.start.offset ?? 0,
        ),
      )
    ) {
      calloutTitles.add(node as Paragraph);
      const split = calloutBodySplit(
        node as Paragraph,
        lines,
        source,
        parent?.children[index + 1],
      );
      if (split) alone.push(split);
    }
    if (node.type === "paragraph" && !inDefinition && node.position) {
      // Read off the source line, as above: the paragraph's text is decoded, so `> \[!a]` and
      // `> &#91;!a]` passed for a marker, and `>  [!a]` (a plain quote) did too. Its title was
      // split from the line under it, so formatting a quote `[!a]` / `a` -- written `> \[!a]` /
      // `> a` -- made two paragraphs of one (a `structure` census family).
      if (
        options.callouts &&
        isCalloutTitle(node as Paragraph, parent) &&
        titleStandsAlone(node as Paragraph, source, parent)
      ) {
        calloutTitles.add(node as Paragraph);
        const split = calloutBodySplit(
          node as Paragraph,
          lines,
          source,
          parent?.children[index + 1],
        );
        if (split) alone.push(split);
      }
      // A paragraph an empty definition takes lazily (`[^a]: ` / `a`) is that definition's, so
      // a label under it is a definition of its own, as in Obsidian, not this paragraph's text.
      const previous =
        index === undefined ? undefined : parent?.children[index - 1];
      const end = node.position.end.line;
      if (previous && lazilyContinues(previous, node, source)) return;
      openParagraphEnds.set(end, [
        ...(openParagraphEnds.get(end) ?? []),
        node as Paragraph,
      ]);
      if (item) paragraphItems.set(node as Paragraph, item);
    }
    if (node.type === "listItem") {
      const unbox = taskBox(node as ListItem, source, options.tasks);
      if (unbox) alone.push(unbox);
    }
    if (
      !inDefinition &&
      (container === "blockquote" || container === "listItem") &&
      (node.type === "math" || (options.comments && node.type === "comment"))
    ) {
      if (!closesMidline(node, parent, index)) {
        const lazy = keptLazyLines(node, source, lines, parse);
        late.push(...lazy);
        if (lazy.length > 0) keepsLazyLines.add(node);
      }
    }
    // After rule 7, whose lazy lines give the opener a line after it (`> $$` / `lazy`). A `$$`
    // closing a span a paragraph line opened (`> tail $$` / `> x` / `> $$`) is a block only with
    // a line after it in its container; on the container's last line it is that paragraph's
    // text and closes the span as display math (`closing`). And for a definition's last line inside a list item: `1. [^a]: $` / `········$$` holds
    // `\n` and text `$`, as `legacy` reads it, where at root the definition's `$$` is a block
    // under both presets (11 `pool` census seeds).
    // Only a definition opening its item: one under a paragraph (`- a$$` / `  [^a]:$$`) is that
    // paragraph's text by rule 1, decided in the same round, and its `$$` closes the paragraph's
    // span (1 `pool` census seed).
    const itemDefinition =
      parent?.type === "footnoteDefinition" &&
      item !== undefined &&
      (item as Parent).children[0] === parent;
    if (
      (!inDefinition || itemDefinition) &&
      node.type === "math" &&
      parent &&
      (parent.type === "root" ||
        parent.type === "blockquote" ||
        parent.type === "listItem" ||
        itemDefinition) &&
      !keepsLazyLines.has(node)
    ) {
      edits.push(
        ...lastLineMathOpener(
          node,
          parent,
          lines,
          nextItemLine.get(itemDefinition ? item : parent),
          index,
          parse,
          itemDefinition ? (item as Parent) : parent,
          closesSpanAbove(node, parent, index, source),
        ),
      );
    }
    if (node.type === "list") {
      const items = (node as List).children;
      items.forEach((listItem, at) => {
        const next = items[at + 1]?.position?.start.line;
        if (next !== undefined) nextItemLine.set(listItem, next);
      });
    }
    if (node.type === "footnoteReference" && parent) {
      const caret = linkedReference(node, parent, index, source);
      if (caret !== undefined)
        edits.push({ kind: "neutralize", offset: caret });
    }
    if (node.type === "footnoteDefinition" && parent) {
      const colon = labelRowUnderTable(
        node as Parent,
        parent,
        index,
        source,
        lines,
      );
      if (colon !== undefined)
        edits.push({ kind: "neutralize", offset: colon });
    }
    if (node.type === "list" && (node as List).ordered && node.position) {
      const start = node.position.start.line;
      listStarts.set(start, [
        ...(listStarts.get(start) ?? []),
        { list: node as List, item },
      ]);
    }
    if (
      node.type === "definition" &&
      (node as { label?: string }).label?.startsWith("^")
    ) {
      const colon = linkLabelColon(node as Parent, source);
      if (colon !== undefined)
        edits.push({ kind: "neutralize", offset: colon });
    }
    if (node.type === "footnoteDefinition") {
      definitions.push({ node: node as Parent, item, hostLine });
    }
    const children = (node as Partial<Parent>).children;
    if (!children) return;
    if (options.comments && node.type === "footnoteDefinition") {
      settled.push(...lazyCommentUnderDefinition(node as Parent, lines));
    }
    // Children go on the stack last first, so they are visited in order, each after its parent
    // and its parent's earlier siblings' subtrees: the order of a recursive walk, without a
    // frame per level (a list nests about 1,400 deep).
    for (let at = children.length - 1; at >= 0; at--) {
      pending.push([
        children[at]!,
        inDefinition || node.type === "footnoteDefinition",
        node.type === "listItem" ? node : item,
        node.type === "root" ? 0 : (node.position?.start.line ?? 0),
        node as Parent,
        CONTAINERS.has(node.type) ? node.type : container,
        at,
      ]);
    }
  };
  const pending: Array<Parameters<typeof walk>> = [[tree, false, undefined, 0]];
  while (pending.length > 0) walk(...pending.pop()!);

  for (const { node: definition, item, hostLine } of definitions) {
    const position = definition.position;
    if (!position || position.start.offset === undefined) continue;
    const labelLine = position.start.line;
    const colon = labelColon(definition, source);
    const prefixLength =
      position.start.offset - (lines.starts[labelLine - 1] ?? 0);

    // Rule 1: directly under a paragraph that no definition holds. Not when the definition is the
    // first thing in a container that opened on its own line -- `para` / `- [^1]: def` is a list
    // item interrupting the paragraph, as CommonMark allows, and the label then interrupts
    // nothing.
    const above = (openParagraphEnds.get(labelLine - 1) ?? []).filter(
      (paragraph) =>
        (paragraph.position?.end.offset ?? Infinity) < position.start.offset! &&
        // Not a paragraph in a list rule 2 dissolves this round: `[^a]:a` / `2)⇥a` / `[^a]:`
        // makes `2)⇥a` the first definition's text, and the label under it a definition of its
        // own, as `legacy` reads it (833 `pool` census seeds, spans past their parent).
        !dissolving.has(paragraphItems.get(paragraph) as Node) &&
        !(
          calloutTitles.has(paragraph) &&
          titleLeavesLabel(paragraph, labelLine, lines, parse)
        ),
    );
    if (colon !== undefined && hostLine < labelLine && above.length > 0) {
      edits.push({ kind: "neutralize", offset: colon });
      continue;
    }

    const children = definition.children as Content[];
    const first = children[0];
    const last = children[children.length - 1];

    // Rule 2, setext: the first flush underline below the label line's text.
    if (
      first?.type === "paragraph" &&
      first.position?.start.line === labelLine
    ) {
      const textEnd = first.position.end.line;
      for (let line = labelLine + 1; line <= textEnd + 1; line += 1) {
        const rest = restOf(lines, line, prefixLength);
        if (rest === undefined || !SETEXT_UNDERLINE.test(rest)) continue;
        if (line === labelLine + 1) {
          if (colon !== undefined) {
            edits.push({ kind: "neutralize", offset: colon });
          }
        } else {
          const split = splitBefore(lines, line - 1, prefixLength);
          if (split) edits.push(split);
        }
        break;
      }
    }

    // Rule 2, `2.`: an ordered list starting right below the text continues it -- unless the
    // line has left the definition's list item, where it is a list of its own (`- [^1]: a` /
    // `2. x`); inside the item it continues (`- > [^1]: a` / `  2. x`).
    if (last?.type === "paragraph" && last.position) {
      for (const { list, item: listItem } of listStarts.get(
        last.position.end.line + 1,
      ) ?? []) {
        if (list.start === 1 || list.start === null) continue;
        if (item !== undefined && listItem !== item) continue;
        const delimiter = orderedDelimiter(list, source);
        if (delimiter !== undefined) {
          edits.push({ kind: "neutralize", offset: delimiter });
          for (const child of list.children) dissolving.add(child);
        }
      }
    }

    // Rule 2, a table or a link reference definition inside the text ends it.
    for (const child of children) {
      if (child.type !== "paragraph" || !child.position) continue;
      const { start, end } = child.position;
      for (let line = start.line + 1; line <= end.line; line += 1) {
        const rest = restOf(lines, line, prefixLength);
        if (rest === undefined) continue;
        const next =
          line < end.line ? restOf(lines, line + 1, prefixLength) : undefined;
        if (startsBlock(rest, next, parse)) {
          const split = splitBefore(lines, line, prefixLength);
          if (split) edits.push(split);
          break;
        }
      }
    }
  }

  return { alone, edits, late, tails, settled };
}

/**
 * A list marker, a task box and the space after it, then a footnote label -- or a `$$` ending
 * its line, which Obsidian and `legacy` read as display math inside the item (`- [x] $$` /
 * `··$$` holds an empty formula), where GFM's box leaves it paragraph text (census examples).
 */
const BOX_BEFORE_LABEL =
  /^(?:[*+-]|\d{1,9}[.)])[ \t]+(\[([^\]\r\n])\][ \t]+)(?:\[\^[^\]\s]+\]:|\$\$[ \t]*(?:[\r\n]|$))/u;

/** Rule 4: the box opening a task item whose content is a footnote label. */
function taskBox(
  item: ListItem,
  source: string,
  tasks: boolean,
): Edit | undefined {
  const start = item.position?.start.offset;
  if (start === undefined) return undefined;
  const match = BOX_BEFORE_LABEL.exec(source.slice(start, start + 1024));
  if (!match) return undefined;
  const [whole, box, char] = match as unknown as [string, string, string];
  // GFM's own boxes only where GFM found them, so a pipeline without its task reader gets no
  // task; any other character only where `customTaskChars` reads it as one.
  const gfm = char === " " || char === "x" || char === "X";
  if (gfm ? typeof item.checked !== "boolean" : !tasks) return undefined;
  const offset = start + whole.indexOf(box);
  return { kind: "unbox", offset, length: box.length, checked: char !== " " };
}

/** What a lazy line can be and still not end the container: Obsidian reads these as interrupting. */
const INTERRUPTERS = new Set([
  "heading",
  "code",
  "thematicBreak",
  "html",
  "math",
  "comment",
  "blockquote",
]);

/** Whether a lazy line ends a container rather than continuing it, as a block that interrupts. */
function interrupts(
  text: string,
  next: string | undefined,
  parse: (markdown: string) => Root,
): boolean {
  const first = parse(text).children[0];
  if (!first) return true;
  if (INTERRUPTERS.has(first.type)) return true;
  if (first.type === "list") {
    const list = first as List;
    return !list.ordered || list.start === 1;
  }
  if (next === undefined || next.trim() === "") return false;
  const pair = parse(`${text}\n${next}`).children[0];
  return pair?.type === "heading" && pair.position?.end.line === 2;
}

/** Quote markers alone, each within three spaces of the last: no list item's indent between. */
const QUOTES_ONLY = /^(?: {0,3}>)+[ \t]?$/u;

/** A container prefix made only of `>`, whitespace and list markers. */
const CONTAINER_LEAD = /^(?:[> \t]|[*+-](?=[ \t])|\d{1,9}[.)](?=[ \t]))*$/u;

/**
 * Rule 7: the lazy lines an UNCLOSED `%%` comment or bare `$$` block keeps in its quote or list
 * item. Each is read as though it carried the container's prefix, until a blank line or a line
 * that interrupts -- a heading, a setext pair, code, a thematic break, HTML, a bullet or `1.`
 * item, or another `%%` or `$$`. Labels, `2.` items and table rows stay.
 */
function keptLazyLines(
  node: Node,
  source: string,
  lines: Lines,
  parse: (markdown: string) => Root,
): Edit[] {
  const position = node.position;
  if (!position || position.start.offset === undefined) return [];
  if (position.end.offset === undefined) return [];
  const first = position.start.line;
  const lineStart = lines.starts[first - 1] ?? 0;
  const lead = (lines.text[first - 1] ?? "").slice(
    0,
    position.start.offset - lineStart,
  );
  if (!CONTAINER_LEAD.test(lead)) return [];
  const opener = (lines.text[first - 1] ?? "").slice(lead.length);
  const marker = node.type === "math" ? "$$" : "%%";
  if (
    node.type === "math"
      ? // Text after the `$$` too: `> $$a` / `lazy` is a block holding `a` and `lazy` (1.15.0,
        // live).
        !/^\$\$[^$\r\n]*$/u.test(opener.trim())
      : !COMMENT_OPENER.test(opener)
  ) {
    return [];
  }
  if (
    source
      .slice(position.start.offset + 2, position.end.offset)
      .includes(marker)
  ) {
    return [];
  }
  // A node ending at a line's start finished on the line before; one ending on a blank line
  // ended its container there, and nothing below is lazy.
  const last =
    position.end.column === 1 ? position.end.line - 1 : position.end.line;
  if ((lines.text[last - 1] ?? "").trim() === "") return [];
  const quotes = lead.split(">").length - 1;
  const width = columns(lead);
  const prefix = lead.replace(/[*+-]|\d{1,9}[.)]/gu, (m) =>
    " ".repeat(m.length),
  );
  const edits: Edit[] = [];
  for (let line = last + 1; line <= lines.text.length; line += 1) {
    const text = lines.text[line - 1] ?? "";
    if (text.trim() === "") break;
    const own = /^[> \t]*/u.exec(text)![0];
    const lazy = own.split(">").length - 1 < quotes || columns(own) < width;
    if (!lazy) continue;
    // Under a `$$` block, a line keeping some of a quote-only prefix takes only the markers it
    // lacks, and what interrupts is decided past them: `>$` under `>>$$` is `>>$`, the block's
    // line (1.15.0, live). Read whole, `>$` is a quote, which ended the scan; and the whole
    // prefix in front made `>>>$`, a nested quote that ended the block. Not under a comment,
    // unprobed, where it emptied the comment (two `structure` seeds read further from `legacy`).
    const kept = own.split(">").length - 1;
    const partial =
      node.type === "math" &&
      kept > 0 &&
      kept < quotes &&
      QUOTES_ONLY.test(lead) &&
      QUOTES_ONLY.test(own);
    const content = partial ? text.slice(own.length) : text;
    if (interrupts(content, lines.text[line], parse)) break;
    const offset = lines.starts[line - 1];
    if (offset === undefined) continue;
    edits.push({
      kind: "prefix",
      offset,
      text: partial ? ">".repeat(quotes - kept) : prefix,
    });
  }
  return edits;
}

/**
 * Whether a `math` node is the closing `$$` of a display span opened mid-paragraph above it
 * (`Hello $$` / `Math` / `$$`), which micromark reads as an opener before the midline pass runs.
 */
function closesMidline(
  node: Node,
  parent: Parent | undefined,
  index: number,
): boolean {
  if (node.type !== "math" || !parent) return false;
  const before = parent.children[index - 1];
  if (before?.type !== "paragraph") return false;
  if (before.position?.end.line !== (node.position?.start.line ?? 0) - 1) {
    return false;
  }
  let text = "";
  visitText(before, (value) => {
    text += value;
  });
  return (text.match(/\$\$/gu)?.length ?? 0) % 2 === 1;
}

function visitText(node: Node, onText: (value: string) => void): void {
  if (node.type === "text")
    onText((node as unknown as { value: string }).value);
  for (const child of (node as Partial<Parent>).children ?? []) {
    visitText(child, onText);
  }
}

/**
 * A bare `$$` on its container's last line opens no math, because LaTeX's block needs a line
 * after its opener: `>$$`, `> $$`, `- $$`, `> - $$`, a callout's `> $$` and `$$` ending a note
 * with no line ending are text, and `> a` / `> $$` and `- a` / `··$$` continue the paragraph
 * (recorded on 1.15.0). A line inside the container after it, even an empty `>`, makes the block:
 * `> $$` / `>` and root `$$` / blank are math. remark-math 3 asks the opener for a line feed in
 * the container's own content, whose last line has none. micromark opens an empty block there,
 * so the `$$` is neutralized and the line read as text. Two or three dollars: four (`> $$$$`)
 * are unprobed, and read as text they join the inline math above them (`> $x^2` / `> $$$$`),
 * which the writer could not keep (2 seeds of the million-seed census).
 */
function lastLineMathOpener(
  node: Node,
  parent: Parent,
  lines: Lines,
  nextItem: number | undefined,
  index: number,
  parse: (markdown: string) => Root,
  /** The container whose last line counts: the item holding a definition, else `parent`. */
  host: Parent = parent,
  /** It closes a `$$` span the paragraph straight above opened (`closesSpanAbove`). */
  closing = false,
): Edit[] {
  const position = node.position;
  if (!position || position.start.offset === undefined) return [];
  const line = position.start.line;
  // The block micromark opens runs on over blank lines after it, a quote's `>` included, which
  // are no line of its own.
  const spansBlank = endLine(position.end) !== line;
  for (let after = line + 1; after <= endLine(position.end); after += 1) {
    if (!/^[ \t>]*$/u.test(lines.text[after - 1] ?? "")) return [];
  }
  const start = position.start.offset - (lines.starts[line - 1] ?? 0);
  // Text after the `$$` too: `$` / `$$a` closes the formula on its first `$` and leaves `$a` as
  // text, as `legacy` reads it (1.15.0, live), where micromark opened a block holding `a`. Not
  // with another `$` on the line, which is unprobed. Three dollars with nothing after them are
  // text too, closing what is open and leaving the rest: `> x$$` / `> a` / `> $$$` holds `\na\n`
  // and then `$`, `> x$` / `> a` / `> $$$` `\na\n` and then `$$` (live, `legacy` agreeing). Not
  // four, unprobed: `$$$$` is an empty formula, which a stand-in cannot open.
  const rest = (lines.text[line - 1] ?? "").slice(start);
  const run =
    /^\$\$(?=[^$\r\n]*$)/u.exec(rest)?.[0] ??
    /^\$\$\$(?=[ \t]*$)/u.exec(rest)?.[0];
  if (run === undefined) return [];
  // The note's last line, past which no line ending stands, or the container's.
  let hostEnd =
    host.position === undefined
      ? 0
      : Math.min(endLine(host.position.end), (nextItem ?? Infinity) - 1);
  // A list item's blank lines after it are no part of it unless a sibling item follows: the
  // block micromark opens there runs on over a quote's blank `>` line, but `>2) $$` / `>    $$` /
  // `>    $$` / `>` holds one formula and then the text `$$` in Obsidian (live, 1.15.0; `legacy`
  // agrees), where `- $$` / `··$$` / `··$$` / blank / `- b` holds two formulas. A plain quote's
  // blank `>` line is its own content: `> $$` / `>` is math.
  if (host.type === "listItem" && nextItem === undefined) {
    while (hostEnd > line && /^[ \t>]*$/u.test(lines.text[hostEnd - 1] ?? "")) {
      hostEnd -= 1;
    }
  }
  const last =
    host.type === "root" ? line === lines.text.length : hostEnd === line;
  if (!last) return [];
  // Still able to close a formula opened above: `$` / `··$$` holds `\n··$` in Obsidian, and
  // `+ $` / `··$$` holds `\n` (1.15.0, live). Not where the block above holds an unpaired `$$`
  // in its source: Obsidian closes that display span on it (`2) * $$` / `···x $y$` / `···$$`),
  // which the stand-in would instead pair with a `$` inside.
  const before = parent.children[index - 1]?.position;
  const above = before
    ? lines.text.slice(before.start.line - 1, endLine(before.end)).join("\n")
    : "";
  // Over blank lines, only an opener: a `$$` after an unpaired one above closes that span
  // (`*··$$` / `······Text` / blank / `·······$$` is one formula in `legacy`, its first `$$`
  // neutralized a round earlier, so counted in its placeholders too).
  const fences = above.match(/[$\uE004\uE006]{2}/gu)?.length ?? 0;
  if (spansBlank && fences % 2 === 1) return [];
  // Nor where a lazy line above ends the container in Obsidian: one indented four columns or
  // by a tab, or any other line that interrupts (rule 7's list), leaves the formula's `$` in a
  // quote of its own, so nothing closes (`>$` / `····>` / `>$$` and `>$$` / `⇥$^` / `>··$$` are
  // text, live). A lazy line that continues the paragraph does not stop it: `>$` / `a` / `>$$`,
  // `>$` / `·$` / `>$$` and `- $` / `·a` / `··$$` close on the first `$` (live, `legacy`
  // agreeing; this was a rule against any lazy line until those probes).
  // Quote markers as CommonMark counts them, each within three columns of the last: `····>` is
  // a lazy line's text, no marker.
  const lead = (text: string) => {
    let rest = text;
    let markers = "";
    for (;;) {
      const marker = /^ {0,3}> ?/u.exec(rest);
      if (!marker) return markers;
      markers += ">";
      rest = rest.slice(marker[0].length);
    }
  };
  const own = lines.text[line - 1] ?? "";
  const ownLead = lead(own.slice(0, start));
  let lazyAbove = line < 2;
  /** The lines above up to the nearest blank one: a `$$` left open there pairs with this one. */
  const region: string[] = [];
  for (let up = line - 1; up >= 1; up -= 1) {
    const text = lines.text[up - 1] ?? "";
    // A blank line, or a quote line holding nothing at the `$$` line's own depth. One at
    // another depth is lazy (`>>>>$` / `····>` / `>>>>]` / `>>>>$$` / `$$`, a block in
    // Obsidian: a census seed of round 6).
    // A quote line holding only markers, fewer than this line's, is blank in the outer quote
    // and ends the inner one, so it bounds the region too: the writer's `> a` / `>` /
    // `> > 2\) ]$$ x` / `> > $$` reads as `>a` / `>>2) ]$$ x` / `>  $$` does (census seed
    // 83044, sourceFallback off). `····>` holds no marker, so it stays lazy.
    if (text.trim() === "") break;
    if (/^[ \t>]*$/u.test(text) && lead(text) === ownLead) break;
    const blankLead = lead(text);
    if (
      blankLead !== "" &&
      /^[ \t>]*$/u.test(text) &&
      text.replace(/^(?: {0,3}> ?)+/u, "").trim() === "" &&
      ownLead.startsWith(blankLead)
    ) {
      break;
    }
    region.push(text);
    // A deeper line above is not lazy: the `$$` line is the inner quote's lazy line, and
    // Obsidian closes on its first `$` (`>>$` / `>$$`, `>>>$` / `>$$`, `>>a $x` / `>$$`, live).
    const textLead = lead(text);
    if (textLead.length > ownLead.length && textLead.startsWith(ownLead)) {
      continue;
    }
    if (textLead === ownLead) continue;
    let bare = text;
    for (let count = 0; count < textLead.length; count += 1) {
      const marker = /^ {0,3}> ?/u.exec(bare);
      if (!marker) break;
      bare = bare.slice(marker[0].length);
    }
    if (/^(?: {4}|\t)/u.test(bare) || interrupts(bare, lines.text[up], parse)) {
      lazyAbove = true;
      break;
    }
  }
  const openAbove = (region.join("\n").match(/\$\$/gu)?.length ?? 0) % 2 === 1;
  const following = (lines.text[line] ?? "").trim() !== "";
  // Whether a `$$` above follows text on its line, its container markers aside: every probe's
  // span opened so. One opened by a `$$` alone on its line (`+····$$` / `·····Prose` /
  // `········$$`) is a block in `legacy`, which the stand-in made paragraph text
  // (`fuzz-20261003.json#1753`), micromark having read its first lines as a paragraph.
  const midline = region.some((text) =>
    /\S[ \t]*\$\$/u.test(
      text.replace(/^[ \t>]*(?:(?:[*+-]|\d{1,9}[.)])[ \t]+)?/u, ""),
    ),
  );
  // Closing a span the paragraph above opened midline, the stand-in closes it as two dollars
  // would, stepping over a `$` inside: `> x$$` / `> a$` / `> $$` holds `\na$\n` and
  // `> x$$$` / `> a` / `> $$` `$\na\n` (1.15.0, live, `legacy` agreeing on 720 probes), where the
  // block micromark opened left `x$` and a formula of `\na`. Unprobed with a lazy line above it
  // or a line after it, which keep the block.
  if (closing) {
    if (lazyAbove || following || !midline) return [];
    return [...run].map((_, at) => ({
      kind: "neutralize" as const,
      offset: position.start.offset! + at,
      as: CLOSING_DOLLAR,
    }));
  }
  // A `$$` left open above is closed by the stand-in too, now that it closes either width:
  // `> > 2$$` / `> > ]` / `> > [^1]:2$·` / `> >    $$` holds `\n]\n[^1]:2$·\n···` (1.15.0, live),
  // the label line being the paragraph's text only after a later round (rule 1). Not with a
  // line following, where only the first `$` would be the stand-in, and only a span opened
  // mid-line.
  const openSpan = (above.match(/\$\$/gu)?.length ?? 0) % 2 === 1 || openAbove;
  const as =
    lazyAbove || (openSpan && (following || !midline))
      ? undefined
      : CLOSING_DOLLAR;
  // With a line following, only the first `$` closes: `>$` / `>$$` / `····a$` holds `\n` and
  // leaves `$`, but `>$` / `>··$$` / `⇥>` (no closing straight after the spaces) is a block
  // there, never `\n··$` (round 6, live).
  // Only before a line that would end a lazy run, rule 7's interrupters: a heading, a setext
  // pair, code (`····a$`, `⇥$$`), a thematic break, HTML, a bullet or `1.` item, `%%` or `$$`.
  // Any other line is lazy text the block takes (`>$` / `>$$` / `a` holds `a`, and `2. a`,
  // `[^1]: x`, `| a |` and `=` likewise), live with `legacy` agreeing on 38 probes; `>$` / `>$$`
  // / `-` holds `\n`. The next line's own quote markers, up to this line's depth, come off
  // first: `> - $` / `>   $$` / `> -` ends the item inside the same quote.
  const next = lines.text[line] ?? "";
  const depth = (/^[ \t>]*/u.exec(own.slice(0, start))![0].match(/>/gu) ?? [])
    .length;
  let bare = next;
  for (let count = 0; count < depth; count += 1) {
    const marker = /^ {0,3}> ?/u.exec(bare);
    if (!marker) break;
    bare = bare.slice(marker[0].length);
  }
  // In a list item a `$$` there closes the block instead: `- $` / `··$$` / `$$` is one empty
  // display block (live), where after a quote it is a block of its own.
  const closesInItem =
    host.type === "listItem" && /^[ \t]*\$\$[ \t]*$/u.test(bare);
  const endsLazyRun =
    /^(?: {4}|\t)/u.test(next) ||
    (bare.trim() !== "" &&
      !closesInItem &&
      interrupts(bare, lines.text[line + 1], parse));
  const first = following && !endsLazyRun ? undefined : as;
  return [
    { kind: "neutralize", offset: position.start.offset, as: first },
    ...[...run.slice(1)].map((_, at) => ({
      kind: "neutralize" as const,
      offset: position.start.offset! + 1 + at,
      as: following ? undefined : first,
    })),
  ];
}

/**
 * Whether a `math` node is the `$$` closing a span the block straight above opened: a
 * paragraph's line (`closesMidline`), or one ending a definition (`> [^1]: def` / `> tail $$` /
 * `> math` / `> $$`, where the definition holds the paragraph).
 */
function closesSpanAbove(
  node: Node,
  parent: Parent,
  index: number,
  source: string,
): boolean {
  const before = parent.children[index - 1];
  if (
    !before ||
    before.position?.end.line !== (node.position?.start.line ?? 0) - 1
  ) {
    return false;
  }
  let text = "";
  visitText(before, (value) => {
    text += value;
  });
  if ((text.match(/\$\$/gu)?.length ?? 0) % 2 === 1) return true;
  // Or in its source, where micromark may already have paired the span's dollars into an inline
  // formula: `1. [ ] $$` / `···$` / `···$$` holds `$` and a formula of `\n` above the `$$`, no
  // `$$` in any text, and `legacy` reads one display formula of `$` (census examples, strict).
  // Runs of exactly two unescaped dollars, as the span's own fences are.
  // A quote or list item ending in that paragraph too, where the `$$` line is lazy: Obsidian
  // continues the paragraph over it when it is the note's last line, `> x$$` / `> a$` / `$$`
  // holding `\na$` (1.15.0, live, `legacy` agreeing), and micromark ended the container there.
  let last: Node | undefined = before;
  while (
    last &&
    (last.type === "blockquote" ||
      last.type === "list" ||
      last.type === "listItem")
  ) {
    last = (last as Parent).children.at(-1);
  }
  if (
    last?.type !== "paragraph" ||
    !last.position ||
    endLine(last.position.end) !== endLine(before.position!.end)
  ) {
    return false;
  }
  const { start, end } = last.position ?? {};
  if (start?.offset === undefined || end?.offset === undefined) return false;
  const raw = source.slice(start.offset, end.offset);
  const fences = raw.match(/(?<![\\$])\$\$(?!\$)/gu)?.length ?? 0;
  return fences % 2 === 1;
}

const FLOW_PARENTS = new Set([
  "root",
  "blockquote",
  "listItem",
  "footnoteDefinition",
]);

/**
 * A line break after a flow comment's closer, where the rest of the closing line opens a comment:
 * after any whitespace `%%` and no other `%`, their F1 for a line. `%%%%%`'s tail `%%%` is text,
 * and so is `a %%` (live, 1.15.0). The closer is the first `%%` on the comment's last line, as
 * `commentTailTransform` takes it. The line break carries the closing line's container prefix,
 * so the tail stays in the comment's containers.
 */
function tailOpener(node: Node, lines: Lines): Edit | undefined {
  const start = node.position?.start;
  const end = node.position?.end;
  if (start?.offset === undefined || end?.offset === undefined)
    return undefined;
  const last = endLine(end);
  const lineStart = lines.starts[last - 1];
  const text = lines.text[last - 1];
  if (
    lineStart === undefined ||
    text === undefined ||
    lineStart <= start.offset
  ) {
    return undefined;
  }
  const closing = text.slice(0, end.offset - lineStart);
  const closer = closing.indexOf("%%");
  if (closer < 0) return undefined;
  const tail = closing.slice(closer + 2).replace(/^[ \t]+/u, "");
  if (!COMMENT_OPENER.test(tail)) return undefined;
  const prefix =
    /^(?:[ \t]*>)*[ \t]*/u.exec(closing.slice(0, closer))?.[0] ?? "";
  return { kind: "break", offset: lineStart + closer + 2, text: prefix };
}

/**
 * The last line a span covers. In a list item micromark ends an unclosed `$$` block, and the
 * item, at the start of the next line, past the line ending (`- $$` ends at 2:1).
 */
function endLine(end: { line: number; column: number }): number {
  return end.column === 1 && end.line > 1 ? end.line - 1 : end.line;
}

/**
 * A `%%` line directly under a definition's text is more of that text (their D5), however it
 * is indented: `[^1]: one` / `%%` / `hidden` / `%%` / `[^2]: two` is two definitions. micromark
 * opens a comment there, as the definition's last child, and the comment ends with the line --
 * so `hidden` falls out to root and the second `%%` buries every block below it.
 */
function lazyCommentUnderDefinition(definition: Parent, lines: Lines): Edit[] {
  const comment = definition.children.at(-1);
  const paragraph = definition.children.at(-2);
  if (
    comment?.type !== ("comment" as string) ||
    paragraph?.type !== "paragraph"
  ) {
    return [];
  }
  const offset = comment.position?.start.offset;
  const line = paragraph.position?.end.line;
  if (offset === undefined || line === undefined) return [];
  if (comment.position?.start.line !== line + 1) return [];
  // Only where the line keeps the definition's containers: a `%%` on a LAZY line of a quote or
  // list item ends it instead (their F4), so `>[^1]: def` / `%%` is a quote, then a comment.
  const start = definition.position?.start;
  if (!start || start.offset === undefined) return [];
  const lead = (lines.text[start.line - 1] ?? "").slice(
    0,
    start.offset - (lines.starts[start.line - 1] ?? 0),
  );
  const own = /^[> \t]*/u.exec(lines.text[line] ?? "")![0];
  const lazy =
    own.split(">").length - 1 < lead.split(">").length - 1 ||
    columns(own) < columns(lead);
  return lazy ? [] : [{ kind: "neutralize", offset }];
}

/**
 * Rule 8: `[^x](u)` is a link to `u`, defined label or not. Obsidian reads the label and the
 * destination as an inline link wherever one forms -- an angle-bracket destination, a title
 * and an empty `()` too -- where GFM's footnote call claims a defined `[^x]` first. The `^` is
 * swapped so micromark sees CommonMark's link; where none forms (`[^1](x`, `[^1](a b)`) the
 * text stays, and the defined-label reference pass reads the reference back, as Obsidian has
 * it.
 */
function linkedReference(
  reference: Node,
  parent: Parent,
  index: number,
  source: string,
): number | undefined {
  const next = parent.children[index + 1];
  const start = reference.position?.start.offset;
  const end = reference.position?.end.offset;
  if (start === undefined || end === undefined) return undefined;
  if (next?.position?.start.offset !== end || source[end] !== "(") {
    return undefined;
  }
  return source.slice(start, start + 2) === "[^" ? start + 1 : undefined;
}

/**
 * Rule 9: a label line holding a `|`, directly under a table written without pipes at the ends
 * of its rows, is another row. GFM lets a footnote definition start there and cut the table
 * short; Obsidian keeps the line in the table -- in a quote and a list item too -- as it keeps
 * a label under a paragraph in the paragraph (rule 1). Under a table written WITH pipes the
 * line is a definition to both.
 */
function labelRowUnderTable(
  definition: Parent,
  parent: Parent,
  index: number,
  source: string,
  lines: Lines,
): number | undefined {
  const table = parent.children[index - 1];
  const at = table?.position?.start.offset;
  const line = definition.position?.start.line;
  if (table?.type !== "table" || at === undefined || line === undefined) {
    return undefined;
  }
  if (table.position?.end.line !== line - 1) return undefined;
  if (source[at] === "|") return undefined;
  const colon = labelColon(definition, source);
  if (colon === undefined) return undefined;
  const lineEnd =
    (lines.starts[line - 1] ?? 0) + (lines.text[line - 1] ?? "").length;
  return source.slice(colon, lineEnd).includes("|") ? colon : undefined;
}

/** A paragraph opening a quote with a callout marker: a callout's title, before callouts exist. */
/**
 * Whether a paragraph whose text opens with a callout marker has a line of its own in Obsidian.
 * The marker must be spelled so in the source (the text is decoded: `\[!a]` and `&#91;!a]` read
 * `[!a]`), and either sit at the callout column, or follow a tab after the `>`: Obsidian reads
 * `>⇥[!note]` as indented code, which ends at its line, so a label below it defines (strict
 * probe A1, `probes.json#582`). Two spaces make a plain quote, whose paragraph runs on.
 */
function titleStandsAlone(
  paragraph: Paragraph,
  source: string,
  container: Parent | undefined,
): boolean {
  // The lead text starts where its paragraph does; GFM's literal autolinks splice it without a
  // position (`>[!a]http://x.y`), so the paragraph's own start stands in.
  const lead = paragraph.children[0];
  const at = lead?.position?.start?.offset ?? paragraph.position?.start?.offset;
  if (typeof at !== "number" || !source.startsWith("[!", at)) return false;
  const line = markerLine(
    source,
    container?.position?.start?.offset,
    paragraph.position?.start?.offset ?? at,
  );
  if (atMarkerColumn(line)) return true;
  const before = source.slice(lineStartOf(source, at), at);
  const quote = before.lastIndexOf(">");
  return (
    quote !== -1 &&
    /^[ \t>]*$/u.test(before.slice(0, quote)) &&
    /^ ?\t[ \t]*$/u.test(before.slice(quote + 1))
  );
}

function isCalloutTitle(
  paragraph: Paragraph,
  parent: Parent | undefined,
): boolean {
  if (parent?.type !== "blockquote" || parent.children[0] !== paragraph) {
    return false;
  }
  return leadMarker(paragraph) !== null;
}

/**
 * Whether a callout's title leaves the label on `labelLine` to start a definition.
 *
 * Callouts are built later, so here the title is still a plain paragraph -- and CommonMark lets
 * it absorb the lines under it, since indented code cannot interrupt a paragraph. Obsidian ends
 * the title at its own line, and `calloutTransform` re-reads what follows as the callout's body. So the question is the body's:
 * read with the label line after it, does the label start a definition? `> [!note] Title` /
 * `> [^1]: def` defines, and so does a label under `> [!tip]` / `>     It`, whose body is code;
 * under `> <br>` it does not, since an HTML block runs to the next blank line, and under body
 * text it does not either, by rule 1.
 */
function titleLeavesLabel(
  paragraph: Paragraph,
  labelLine: number,
  lines: Lines,
  parse: (markdown: string) => Root,
): boolean {
  const position = paragraph.position;
  if (!position || position.start.offset === undefined) return false;
  const prefixLength =
    position.start.offset - (lines.starts[position.start.line - 1] ?? 0);
  const body: string[] = [];
  for (let line = position.start.line + 1; line <= labelLine; line += 1) {
    body.push(restOf(lines, line, prefixLength) ?? lines.text[line - 1] ?? "");
  }
  const blocks = parse(body.join("\n")).children;
  const label = blocks[blocks.length - 1];
  const before = blocks[blocks.length - 2];
  return (
    label?.type === "footnoteDefinition" &&
    label.position?.start.line === body.length &&
    !(
      before?.type === "paragraph" &&
      before.position?.end.line === body.length - 1
    )
  );
}

/** Columns, with a tab advancing to the next multiple of four. */
function columns(text: string): number {
  let column = 0;
  for (const character of text)
    column = character === "\t" ? column + 4 - (column % 4) : column + 1;
  return column;
}

/**
 * A blank line before the first `%%` opener that sits on a LAZY line of `paragraph`, which is in
 * a quote or list item: one carrying fewer `>` than the paragraph's own first line, or indented
 * short of where its content starts.
 */
function lazyCommentOpener(
  paragraph: Paragraph,
  lines: Lines,
): Edit | undefined {
  const position = paragraph.position;
  if (!position || position.start.offset === undefined) return undefined;
  const first = position.start.line;
  // A quote's marker takes one optional space or tab after it, which a line need not spell, as
  // in `containerPrefix`: `> x` / `>%%` / `a%%a` keeps the `>%%` line in the quote.
  const prefix = (lines.text[first - 1] ?? "")
    .slice(0, position.start.offset - (lines.starts[first - 1] ?? 0))
    .replace(/>[ \t]$/u, ">");
  const quotes = prefix.split(">").length - 1;
  const width = columns(prefix);
  for (let line = first + 1; line <= position.end.line; line += 1) {
    const opener = opensComment(lines.text[line - 1] ?? "");
    if (!opener) continue;
    const { lead } = opener;
    const lazy = lead.split(">").length - 1 < quotes || columns(lead) < width;
    if (!lazy) continue;
    const offset = lines.starts[line - 1];
    return offset === undefined
      ? undefined
      : { kind: "split", offset, text: "" };
  }
  return undefined;
}

/** The prefix a container's lines carry, read off its first child's line: `>` count and width. */
function containerPrefix(
  container: Parent,
  lines: Lines,
): { quotes: number; width: number } | undefined {
  const start = container.children[0]?.position?.start;
  if (!start || start.offset === undefined) return undefined;
  const prefix = (lines.text[start.line - 1] ?? "").slice(
    0,
    start.offset - (lines.starts[start.line - 1] ?? 0),
  );
  // A task item's paragraph starts past its box, which is no part of the container's width:
  // `> * [x] a` / `>   %%` read as a lazy opener, and its blank line split the quote in two (a
  // `structure` census family). The box is any one character, as Obsidian's.
  // A quote's own marker takes one optional space or tab after it, which a line need not spell:
  // `> x` / `>%%` / `>a%%` is one quote, but the `>%%` line, a column short of `> `, read as a
  // lazy opener and split the quote in two (`strict`; `legacy` keeps one quote).
  const own =
    container.type === "listItem" &&
    typeof (container as { checked?: unknown }).checked === "boolean"
      ? prefix.replace(/\[[^\]]\][ \t]*$/u, "")
      : prefix.replace(/>[ \t]$/u, ">");
  return { quotes: own.split(">").length - 1, width: columns(own) };
}

/**
 * Where a paragraph's text on its second line starts in the source, as micromark read it: the
 * first text, at any depth, holding a line ending, where what follows that ending runs to the
 * node's end and is spelled so in the source (no escape or reference to misplace it).
 */
function lineTwoStart(node: Node, source: string): number | undefined {
  const value = (node as { value?: unknown }).value;
  if (node.type === "text" && typeof value === "string") {
    const at = value.search(/[\r\n]/u);
    if (at === -1) return undefined;
    const rest = value.slice(at + (value.startsWith("\r\n", at) ? 2 : 1));
    const end = node.position?.end.offset;
    if (rest === "" || /[\r\n]/u.test(rest) || end === undefined)
      return undefined;
    return source.slice(end - rest.length, end) === rest
      ? end - rest.length
      : undefined;
  }
  for (const child of (node as Parent).children ?? []) {
    if (lineTwoStart(child, source) !== undefined) {
      return lineTwoStart(child, source);
    }
    if (holdsLineEnd(child)) return undefined;
  }
  return undefined;
}

/** The same text's value, for a text with no position (GFM's literal autolinks splice those). */
function textOnLineTwo(node: Node): string | undefined {
  const value = (node as { value?: unknown }).value;
  if (node.type === "text" && typeof value === "string") {
    const at = value.search(/[\r\n]/u);
    if (at === -1) return undefined;
    const rest = value.slice(at + (value.startsWith("\r\n", at) ? 2 : 1));
    const end = rest.search(/[\r\n]/u);
    return end === -1 ? rest : rest.slice(0, end);
  }
  for (const child of (node as Parent).children ?? []) {
    const found = textOnLineTwo(child);
    if (found !== undefined) return found;
  }
  return undefined;
}

/** Every value under `node`, in order: the text a paragraph's lines hold, near enough. */
function valueOf(node: Node): string {
  const value = (node as { value?: unknown }).value;
  if (typeof value === "string") return value;
  return ((node as Parent).children ?? []).map(valueOf).join("");
}

/** The second line of `text`, or nothing. */
function lineTwoOf(text: string): string {
  const at = text.search(/[\r\n]/u);
  if (at === -1) return "";
  const rest = text.slice(at + (text.startsWith("\r\n", at) ? 2 : 1));
  const end = rest.search(/[\r\n]/u);
  return end === -1 ? rest : rest.slice(0, end);
}

function holdsLineEnd(node: Node): boolean {
  const value = (node as { value?: unknown }).value;
  if (typeof value === "string" && /[\r\n]/u.test(value)) return true;
  return ((node as Parent).children ?? []).some(holdsLineEnd);
}

/** A blank quote line after a callout's title, when the line under it is quoted like it. */
function calloutBodySplit(
  title: Paragraph,
  lines: Lines,
  source: string,
  /** The block after the title, when it has one. */
  following?: Node,
): Edit | undefined {
  const position = title.position;
  if (!position || position.start.offset === undefined) return undefined;
  const first = position.start.line;
  // A footnote definition straight under a one-line title interrupted it, and micromark then
  // reads an empty item there as interrupting too: `> [!a]` / `> [^a]: 0.` defined `0.` as text,
  // where `legacy` and Obsidian hold a list (a `structure` census family). The title's own line
  // settles it, as for any title.
  const interruptedBy =
    following?.type === "footnoteDefinition" &&
    following.position?.start.line === first + 1;
  if (position.end.line === first && !interruptedBy) return undefined;
  const titlePrefix = (lines.text[first - 1] ?? "").slice(
    0,
    position.start.offset - (lines.starts[first - 1] ?? 0),
  );
  const next = lines.text[first] ?? "";
  // The prefix stops where the paragraph's own text for that line starts: a LAZY line's `>` is
  // text, and counted as markers `> [!a] x` / `····>>` read as quoted twice, so a blank line
  // went in spelled `····>`, which is more text (a `structure` census family).
  const contentAt = lineTwoStart(title, source);
  const lineStart = lines.starts[first];
  const shown = next.trimEnd();
  // The text alone first, then everything the paragraph holds on that line: a GFM literal
  // autolink ends the text node mid-line, so `>[!a] x` / `····>http://.p` found only `>`, read
  // the whole line as its prefix, and the blank line went in spelled `····>`, more text: the
  // title gained a `>` (a `structure` census family).
  const content = [
    textOnLineTwo(title)?.trimEnd() ?? "",
    lineTwoOf(valueOf(title)).trimEnd(),
  ].find((text) => text !== "" && shown.endsWith(text));
  const prefixPart =
    contentAt !== undefined &&
    lineStart !== undefined &&
    contentAt >= lineStart &&
    contentAt <= lineStart + next.length
      ? next.slice(0, contentAt - lineStart)
      : content !== undefined
        ? shown.slice(0, shown.length - content.length)
        : next;
  const lead = /^[> \t]*/u.exec(prefixPart)![0];
  // Quoted as deeply as the title, or the line is lazy and the body paragraph keeps it.
  const depth = titlePrefix.split(">").length - 1;
  if (lead.split(">").length - 1 < depth) return undefined;
  const offset = lines.starts[first];
  if (offset === undefined) return undefined;
  // The blank line carries the NEXT line's own spelling of the containers, up to the title's
  // `>`: `\t> >` and `·····> >` can name the same containers at different widths, and copying
  // the title's ended the list item around them.
  let cut = 0;
  for (let seen = 0; cut < lead.length && seen < depth; cut += 1) {
    if (lead[cut] === ">") seen += 1;
  }
  return { kind: "split", offset, text: lead.slice(0, cut) };
}

/** A blank line before a comment that opened on a LAZY line of its container. */
function lazyCommentNode(
  comment: Node,
  container: Parent,
  lines: Lines,
): Edit | undefined {
  const line = comment.position?.start.line;
  const expected = containerPrefix(container, lines);
  if (line === undefined || !expected) return undefined;
  const opener = opensComment(lines.text[line - 1] ?? "");
  if (!opener) return undefined;
  const { lead } = opener;
  const lazy =
    lead.split(">").length - 1 < expected.quotes ||
    columns(lead) < expected.width;
  const offset = lines.starts[line - 1];
  return lazy && offset !== undefined
    ? { kind: "split", offset, text: "" }
    : undefined;
}

/** The offset of the `:` after a definition's label, checked against the source. */
function labelColon(definition: Parent, source: string): number | undefined {
  const start = definition.position?.start.offset;
  const label = (definition as Parent & { label?: string }).label;
  if (start === undefined || label === undefined) return undefined;
  const close = start + 2 + label.length;
  return source.slice(start, start + 2) === "[^" &&
    source[close] === "]" &&
    source[close + 1] === ":"
    ? close + 1
    : undefined;
}

/**
 * The offset of the `:` after a link reference definition's label. Read from the source, since
 * the node's `label` is decoded: `[^a\]b]` reports `^a]b`. CommonMark's label ends at the first
 * unescaped `]`.
 */
function linkLabelColon(
  definition: Parent,
  source: string,
): number | undefined {
  const start = definition.position?.start.offset;
  const end = definition.position?.end.offset;
  if (start === undefined || end === undefined) return undefined;
  // The node can start at the line's indentation; the label opens at the first `[`.
  const open = source.indexOf("[", start);
  if (open === -1 || open >= end) return undefined;
  for (let at = open + 1; at < end; at += 1) {
    if (source[at] === "\\") {
      at += 1;
    } else if (source[at] === "]") {
      return source[at + 1] === ":" ? at + 1 : undefined;
    }
  }
  return undefined;
}

/** The offset of an ordered list's first `.` or `)`. */
function orderedDelimiter(list: List, source: string): number | undefined {
  let at = list.position?.start.offset;
  if (at === undefined) return undefined;
  while (at < source.length && /[0-9]/u.test(source[at]!)) at += 1;
  return source[at] === "." || source[at] === ")" ? at : undefined;
}

/**
 * A line's content past the container prefix the definition sits behind, or `undefined` when
 * the line does not carry that prefix -- a lazy line inside a container, which these rules were
 * not probed on and so do not touch.
 */
function restOf(
  lines: Lines,
  line: number,
  prefixLength: number,
): string | undefined {
  const text = lines.text[line - 1];
  if (text === undefined) return undefined;
  const prefix = text.slice(0, prefixLength);
  if (prefix.length < prefixLength || !CONTAINER_PREFIX.test(prefix)) {
    return undefined;
  }
  return text.slice(prefixLength);
}

/** A blank line before `line`, inside the same containers. */
function splitBefore(
  lines: Lines,
  line: number,
  prefixLength: number,
): Edit | undefined {
  const text = lines.text[line - 1];
  const offset = lines.starts[line - 1];
  if (text === undefined || offset === undefined) return undefined;
  const prefix = text.slice(0, prefixLength);
  if (!CONTAINER_PREFIX.test(prefix)) return undefined;
  return { kind: "split", offset, text: prefix.trimEnd() };
}

/** Whether `rest` opens a link reference definition, or with `next` a table. */
function startsBlock(
  rest: string,
  next: string | undefined,
  parse: (markdown: string) => Root,
): boolean {
  if (LINK_DEFINITION_HINT.test(rest)) {
    if (parse(rest).children[0]?.type === "definition") return true;
  }
  if (next !== undefined && rest.includes("|") && next.includes("-")) {
    if (parse(`${rest}\n${next}`).children[0]?.type === "table") return true;
  }
  return false;
}

interface Edited {
  readonly text: string;
  /**
   * Each change inside a line, in order: a removed task box (`removed`, with the item's
   * `checked`) or an inserted container prefix (`inserted`), at its offset in the edited text.
   */
  readonly inline: ReadonlyArray<{
    readonly at: number;
    readonly removed: number;
    readonly inserted: number;
    /** The edited line (1-based) it is on. */
    readonly line: number;
    readonly checked?: boolean;
  }>;
  /**
   * Each inserted line: where it sits in the edited text, how long it is, and the original line
   * (1-based) it was inserted before.
   */
  readonly insertions: ReadonlyArray<{
    readonly at: number;
    readonly length: number;
    readonly before: number;
  }>;
  /**
   * Each line break inserted inside a line: where it sits in the edited text, how long it is
   * with the prefix after it, the edited line (1-based) it ends, the prefix's length, and the
   * column (0-based) in the source line where the rest of that line, now on the next, began.
   */
  readonly breaks: ReadonlyArray<{
    readonly at: number;
    readonly length: number;
    readonly line: number;
    readonly prefix: number;
    readonly column: number;
  }>;
}

function applyEdits(
  source: string,
  lines: Lines,
  edits: readonly Edit[],
): Edited {
  // A split goes in before a prefix at the same line start: the blank line comes first.
  const order = {
    split: 0,
    prefix: 1,
    neutralize: 2,
    unbox: 2,
    break: 2,
  } as const;
  const sorted = [...edits].sort(
    (a, b) => a.offset - b.offset || order[a.kind] - order[b.kind],
  );
  let text = "";
  let cursor = 0;
  let line = 1;
  // Lines as micromark counts them, `\r` and `\r\n` too (one for the pair, even across parts).
  const append = (part: string): void => {
    for (let at = 0; at < part.length; at += 1) {
      const previous = at === 0 ? text.at(-1) : part[at - 1];
      if (part[at] === "\r" || (part[at] === "\n" && previous !== "\r")) {
        line += 1;
      }
    }
    text += part;
  };
  const insertions: Array<{ at: number; length: number; before: number }> = [];
  const breaks: Array<{
    at: number;
    length: number;
    line: number;
    prefix: number;
    column: number;
  }> = [];
  const inline: Array<{
    at: number;
    removed: number;
    inserted: number;
    line: number;
    checked?: boolean;
  }> = [];
  for (const edit of sorted) {
    append(source.slice(cursor, edit.offset));
    cursor = edit.offset;
    if (edit.kind === "unbox") {
      inline.push({
        at: text.length,
        removed: edit.length,
        inserted: 0,
        line,
        checked: edit.checked,
      });
      cursor += edit.length;
    } else if (edit.kind === "prefix") {
      inline.push({
        at: text.length,
        removed: 0,
        inserted: edit.text.length,
        line,
      });
      append(edit.text);
    } else if (edit.kind === "break") {
      // The line's own ending, so a `\r\n` or `\r` document stays one (round 7).
      let sourceLine = 0;
      while ((lines.starts[sourceLine + 1] ?? Infinity) <= edit.offset) {
        sourceLine += 1;
      }
      const next = lines.starts[sourceLine + 1];
      const ending =
        next === undefined
          ? "\n"
          : source.slice(
              (lines.starts[sourceLine] ?? 0) +
                (lines.text[sourceLine]?.length ?? 0),
              next,
            ) || "\n";
      breaks.push({
        at: text.length,
        length: ending.length + edit.text.length,
        line,
        prefix: edit.text.length,
        column: edit.offset - (lines.starts[sourceLine] ?? 0),
      });
      append(`${ending}${edit.text}`);
    } else if (edit.kind === "neutralize") {
      append(
        edit.as ?? PLACEHOLDERS[source[edit.offset]!] ?? source[edit.offset]!,
      );
      cursor += 1;
    } else {
      // After a lone `\r`, a `\n` would join it into one `\r\n`, and no blank line goes in.
      const blank = `${edit.text}${text.endsWith("\r") ? "\r" : "\n"}`;
      insertions.push({
        at: text.length,
        length: blank.length,
        before: lines.starts.indexOf(edit.offset) + 1,
      });
      append(blank);
    }
  }
  append(source.slice(cursor));
  return { text, insertions, inline, breaks };
}

/** Positions and values back into the source's own terms. */
function mapBack(tree: Root, edited: Edited, lines: Lines): void {
  const { insertions, inline, breaks } = edited;

  const point = (p: Point, end: boolean): void => {
    if (p.offset === undefined) return;
    // A line break inserted inside a line: what follows it is one line up in the source, and on
    // that line it continues the columns before the break. A point inside the insertion goes to
    // where it went in.
    let broken = 0;
    let lifted = 0;
    let column: number | undefined;
    for (const insertion of breaks) {
      if (p.offset < insertion.at) break;
      if (p.offset < insertion.at + insertion.length) {
        p.offset = insertion.at;
        p.line = insertion.line;
        p.column = insertion.column + 1;
        break;
      }
      if (p.line === insertion.line + 1) {
        column = p.column - insertion.prefix + insertion.column;
      }
      broken += insertion.length;
      lifted += 1;
    }

    // A removed box comes back before whatever starts where it was, and after whatever ends
    // there; an inserted prefix goes away, and a point inside it moves to where it went in.
    let restored = 0;
    let widened = 0;
    for (const edit of inline) {
      if (p.offset < edit.at) break;
      let change = edit.removed;
      if (edit.removed > 0 && end && p.offset === edit.at) break;
      if (edit.inserted > 0) {
        change = -Math.min(edit.inserted, p.offset - edit.at);
      }
      restored += change;
      if (p.line === edit.line) widened += change;
    }
    let shift = 0;
    let moved = 0;
    for (const insertion of insertions) {
      if (p.offset >= insertion.at + insertion.length) {
        shift += insertion.length;
        moved += 1;
        continue;
      }
      if (p.offset >= insertion.at) {
        // On an inserted line, which the source does not have. A container that the blank line
        // continued ends there, and it really ended with the line above; anything starting there
        // starts with the line below.
        const line = end ? insertion.before - 1 : insertion.before;
        const text = lines.text[line - 1] ?? "";
        const start = lines.starts[line - 1] ?? 0;
        p.line = line;
        p.column = end ? text.length + 1 : 1;
        p.offset = end ? start + text.length : start;
        return;
      }
      break;
    }
    p.offset += restored - shift - broken;
    p.column += widened;
    p.line -= moved + lifted;
    if (column !== undefined) p.column = column;
  };

  const visit = (node: Node): void => {
    if (node.type === "listItem") {
      // Still in edited terms: an item whose content starts where a box was removed held it.
      const at = (node as ListItem).children[0]?.position?.start.offset;
      const box = inline.find((edit) => edit.removed > 0 && edit.at === at);
      if (box?.checked !== undefined) (node as ListItem).checked = box.checked;
    }
    if (node.position) {
      point(node.position.start, false);
      point(node.position.end, true);
    }
    const record = node as unknown as Record<string, unknown>;
    for (const key of ["value", "url", "title", "alt", "label", "meta"]) {
      const value = record[key];
      if (typeof value === "string" && PLACEHOLDER_IN.test(value)) {
        record[key] = value.replace(
          PLACEHOLDER_ALL,
          (c) => RESTORE.get(c) ?? c,
        );
      }
    }
    // `mdast-util-math` copies a formula into `data.hChildren` at parse time, and HTML renders
    // from that copy, so it holds the placeholders too: `x $$ m` / `[^1]: def $$` rendered
    // `[^1] def`.
    const hints = (record.data as { hChildren?: unknown[] } | undefined)
      ?.hChildren;
    if (hints) restoreHints(hints);
    for (const child of (node as Partial<Parent>).children ?? []) visit(child);
  };
  visit(tree);

  const offsets = (
    tree.data as { lineOffsets?: Record<number, number> } | undefined
  )?.lineOffsets;
  // A line given a container prefix has that much less container in the source.
  for (const edit of inline) {
    const width = offsets?.[edit.line];
    if (edit.inserted > 0 && width !== undefined) {
      offsets![edit.line] = Math.max(0, width - edit.inserted);
    }
  }
  if (offsets && (insertions.length > 0 || breaks.length > 0)) {
    // Lines in the edited text: the inserted ones drop, the rest move up past them, and so does
    // the line a break inserted.
    const inserted = [
      ...insertions.map(
        (insertion) => lineOfOffset(edited.text, insertion.at) + 1,
      ),
      ...breaks.map((insertion) => insertion.line + 1),
    ];
    const remapped: Record<number, number> = {};
    for (const [key, value] of Object.entries(offsets)) {
      const line = Number(key);
      if (inserted.includes(line)) continue;
      remapped[line - inserted.filter((l) => l < line).length] = value;
    }
    (tree.data as { lineOffsets: Record<number, number> }).lineOffsets =
      remapped;
  }
}

/** Zero-based line of an offset, counting `\r`, `\n` and `\r\n` as micromark does. */
function lineOfOffset(text: string, offset: number): number {
  let line = 0;
  for (let at = 0; at < offset; at += 1) {
    if (text[at] === "\r" || (text[at] === "\n" && text[at - 1] !== "\r")) {
      line += 1;
    }
  }
  return line;
}
