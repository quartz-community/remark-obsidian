import type { Blockquote, Paragraph, Root, RootContent, Text } from "mdast";
import type { Node } from "unist";
import { visit } from "./visit.js";
import type { Callout } from "./types.js";
import { calloutTypeParts } from "./callout-type.js";
import { type LineMap, mapLines, shiftByMap, splitLines } from "./line-map.js";

/**
 * `[!type]`, an optional fold marker, then the end of the marker.
 *
 * Three details are measured rather than assumed, each against a recorded
 * case. The type may hold inner whitespace -- `> [! note]` is a callout and
 * reads "Note" -- but may not be empty, so `> [!]` is not one. The fold
 * marker must touch the bracket. And the marker must end the line or be
 * followed by a space or tab -- a titleless callout puts a newline there,
 * since the whole quote arrives as one text value: `> [!note]x` and `> [!note]-x` are both
 * ordinary quotes, which is why the title cannot simply start after `]`.
 */
// `[^\]\n]` rather than `[^\]]`: the type may not span a line ending. Allowing it
// made `> [!n` / `note]` a callout of type `n\nnote`, where Obsidian reads an
// unclosed `[!` as ordinary prose and reports the text `[!n note]`.
// `\r` too: under `strict` a title-less `> [!note]` over a `\r\n` line ending formed no callout.
export const MARKER = /^\[!([^\]\r\n]+)\]([-+]?)(?=[ \t\r\n]|$)[ \t]?/;

/** Sets a callout's type and metadata from its marker's raw type. */
export function setCalloutType(callout: Callout, raw: string): void {
  const parts = calloutTypeParts(raw);
  callout.calloutType = parts.calloutType;
  if (parts.calloutMetadata !== undefined)
    callout.calloutMetadata = parts.calloutMetadata;
  else delete callout.calloutMetadata;
}

/**
 * A marker binds to `>` plus at most one space. `>  [!note]` is a quote, not
 * a callout, and by the time the tree exists that second space is gone --
 * the blockquote tokenizer ate one and the paragraph begins at the other --
 * so this has to be read off the source line.
 *
 * List markers count as container prefix too: `- > [!note] ...` is a callout
 * inside a list item, and anchoring on `>` alone missed it.
 */
const QUOTE_MARKER = /^[ \t]{0,3}>/u;

/**
 * The callout marker opening a paragraph, or `null`. `MARKER`'s lookahead also matches the END of
 * the lead text, which is where a construct straight after the marker begins: `>[!a]^[x]`,
 * `>[!a]**b**`, `>[!a][[w]]` and `>[!a]$x$` made callouts under `strict`, where `legacy` --
 * Obsidian's reader -- keeps a plain quote, as for `>[!a]x`. So a marker ending its text must be
 * followed by a break or nothing.
 */
export function leadMarker(paragraph: Paragraph): RegExpExecArray | null {
  const lead = paragraph.children[0];
  if (lead?.type !== "text") return null;
  const match = MARKER.exec(lead.value);
  if (!match) return null;
  const next = paragraph.children[1];
  if (
    match[0].length === lead.value.length &&
    !/[ \t]$/u.test(match[0]) &&
    next &&
    next.type !== "break"
  ) {
    return null;
  }
  return match;
}
const LIST_MARKER = /^[ \t]{0,3}(?:[-*+]|\d{1,9}[.)])[ \t]+/u;
/**
 * A footnote label too: `[^1]: > [!note] T` is a callout inside the definition, which Obsidian
 * renders in the footnote list (recorded, 1.15.0, 2026-11-08) and `legacy` builds. Under `strict`
 * the label's prefix failed this check and the callout stayed a plain quote.
 */
const LABEL_MARKER = /^[ \t]{0,3}\[\^[^\]\s]+\]:[ \t]*/u;
const AT_MARKER = /^ ?\[!/u;

/**
 * Strip container markers one at a time rather than matching them all with a
 * single pattern. One alternation of "whitespace then marker", repeated, is
 * ambiguous about where each repetition begins, and the ReDoS gate rightly
 * called the first attempt exponential. Each pattern here is anchored and
 * bounded, and the loop is linear in the prefix.
 */
export function atMarkerColumn(line: string): boolean {
  let rest = line;
  for (;;) {
    const quote = QUOTE_MARKER.exec(rest);
    if (quote) {
      rest = rest.slice(quote[0].length);
      continue;
    }
    const list = LIST_MARKER.exec(rest) ?? LABEL_MARKER.exec(rest);
    if (!list) break;
    rest = rest.slice(list[0].length);
  }
  return AT_MARKER.test(rest);
}

/**
 * The text `atMarkerColumn` reads for a quote: from the quote's own `>` to the end of its line,
 * where its position is known. Read from the line's start, a quote in a list item or a definition
 * sits past their indentation, and four columns of it read as indented code: `10. a` / `····> [!a]`
 * and `[^1]:` / `····> [!note]` were plain quotes under `strict`, where `legacy` -- Obsidian's
 * reader -- builds callouts. The `⇥>[!a]` spelling passed, its tab counting as one character, so
 * formatting it lost the callout (a `structure` census family).
 */
export function markerLine(
  source: string,
  quoteOffset: number | undefined,
  offset: number,
): string {
  // Lines end at `\r` too, as micromark ends them (CommonMark 2.1).
  const start = lineStartAt(source, offset);
  const end = lineEndFrom(source, offset);
  const from =
    quoteOffset !== undefined &&
    quoteOffset >= start &&
    quoteOffset <= offset &&
    source[quoteOffset] === ">"
      ? quoteOffset
      : start;
  return source.slice(from, end === -1 ? undefined : end);
}

/** A line map with each line's leading whitespace removed, its starts moved past it. */
function unindented(map: LineMap): LineMap {
  const { lines, endings } = splitLines(map.text);
  const starts: number[] = [];
  const text = lines.map((line, index) => {
    const indent = /^[ \t]*/u.exec(line)![0].length;
    starts.push((map.starts[index] ?? 0) + indent);
    return line.slice(indent) + endings[index]!;
  });
  return { text: text.join(""), starts, lines: map.lines };
}

interface ParentNode extends Node {
  children: Node[];
}

interface Point {
  line: number;
  column: number;
  offset?: number;
}

interface Positioned extends Node {
  position?: { start: Point; end: Point };
}

/** The container prefix a callout's continuation lines carry. */
const LINE_PREFIX = /^[ \t]*(?:>[ \t]?)*/u;

/**
 * Consuming text off the front of a node without moving its start leaves the
 * node claiming a span it no longer reproduces, which is what lets a formatter
 * splice by position and delete the part that was consumed. The marker sits on
 * one line, so the column moves with the offset.
 */
/**
 * Place a block reparsed from the title line onto the document.
 *
 * `titleLineIsBlock` reparses that line on its own, so what comes back is numbered
 * from the line rather than from the note. An offset that is merely wrong still looks
 * usable, which is how `> [!note] # h` came to be indexed as `1:> [` -- the heading
 * kept offset 0 and its name was sliced from the top of the document.
 *
 * Offsets are what matter; `normalizePointsTransform` rebuilds every line and column
 * from them afterwards.
 */
function shiftOnto(node: unknown, offset: number, line: number): void {
  const candidate = node as {
    position?: {
      start: { line: number; column: number; offset?: number };
      end: { line: number; column: number; offset?: number };
    };
    children?: unknown[];
  };
  if (candidate.position) {
    for (const point of [candidate.position.start, candidate.position.end]) {
      point.offset = offset + (point.offset ?? 0);
      point.line = line + point.line - 1;
    }
  }
  for (const child of candidate.children ?? []) shiftOnto(child, offset, line);
}

/**
 * How many source characters from `at` spell the decoded `value`: a backslash escape or a
 * character reference is one decoded character. `> [!\[]` (type `[`, the writer's spelling)
 * placed its title one character early, on the `]`, and grew an empty `calloutTitle` that
 * `> [![]` never had (about 240 census seeds).
 */
function spelledLength(source: string, at: number, value: string): number {
  let index = at;
  for (const character of value) {
    if (
      source[index] === "\\" &&
      source[index + 1] === character &&
      /[!-/:-@[-`{-~]/u.test(character)
    ) {
      index += 2;
      continue;
    }
    if (source.startsWith(character, index)) {
      index += character.length;
      continue;
    }
    const reference =
      /^&(?:#[0-9]{1,7}|#[xX][0-9a-fA-F]{1,6}|[A-Za-z][A-Za-z0-9]{0,31});/u.exec(
        source.slice(index, index + 40),
      );
    if (!reference) return value.length;
    index += reference[0].length;
  }
  return index - at;
}

function advanceStart(node: Node, by: number): void {
  const start = (node as Positioned).position?.start;
  if (!start || start.offset === undefined) return;
  start.offset += by;
  start.column += by;
}

/** Where the line holding `offset` begins, so a column can be counted from it. */
function columnAt(source: string, offset: number): number {
  return offset - lineStartAt(source, offset) + 1;
}

// Lines end at `\r\n`, `\r` or `\n`, as micromark ends them (CommonMark 2.1). Split on `\n`
// alone, a callout over `\r` lines took its whole body into the title, or read the body twice.

/** Where the line holding `offset` begins. */
function lineStartAt(source: string, offset: number): number {
  return (
    Math.max(
      source.lastIndexOf("\n", offset - 1),
      source.lastIndexOf("\r", offset - 1),
    ) + 1
  );
}

/** The first line ending at or after `from`, or -1. */
function lineEndFrom(text: string, from: number): number {
  const at = text.slice(from).search(/[\r\n]/u);
  return at === -1 ? -1 : from + at;
}

/** Where the line after the line ending at `at` begins. */
function pastLineEnd(text: string, at: number): number {
  return at + (text.startsWith("\r\n", at) ? 2 : 1);
}

/** The 1-based line number of `offset`. */
function lineNumberAt(source: string, offset: number): number {
  return source.slice(0, offset).split(/\r\n|\r|\n/u).length;
}

function moveStartTo(node: Node, source: string, offset: number, line: number) {
  const position = (node as Positioned).position;
  if (!position) return;
  position.start = { line, column: columnAt(source, offset), offset };
}

/**
 * Promote a blockquote whose first line opens with `[!type]` into a `callout`.
 *
 * A transform rather than a flow construct because the blockquote is already
 * parsed by the time the marker can be recognised, and because the marker lives in
 * the first paragraph's inline content. Obsidian accepts any `[!word]`, so no type
 * list is checked — `callout/unknown-type` confirms `[!custom]` is a callout.
 *
 * The title is stored exactly as written, empty when absent. Obsidian *displays*
 * the capitalised type in that case (`> [!warning]` reads "Warning"), but that is
 * the view defaulting a missing value, so it is left to whatever renders this.
 */
/**
 * The remainder of the marker's line is block content, not a title.
 *
 * `> [!note] Title` reads as a title because a bare run of words is a
 * paragraph, and `> [!note] [^1]: x` does not: measured, that renders no text
 * at all, because the remainder is a footnote definition and a definition is
 * relocated out of the callout rather than shown as its heading. So the test
 * is what the remainder parses as, and only a lone paragraph becomes a title.
 *
 * A `$$` there is the title's text too: `> [!note] $$y` and `> [!note] $$` render no math,
 * where the remainder alone parses as a display block.
 */
function titleLineIsBlock(
  remainder: string,
  reparse: (markdown: string) => Root,
): RootContent[] | undefined {
  if (remainder.trim() === "") return undefined;
  const parsed = reparse(remainder);
  const only = parsed.children[0];
  if (
    parsed.children.length === 1 &&
    (only?.type === "paragraph" || only?.type === ("math" as string))
  ) {
    return undefined;
  }
  return parsed.children as RootContent[];
}

export function calloutTransform(
  tree: Root,
  source = "",
  reparse: (markdown: string) => Root = () => ({
    type: "root",
    children: [],
  }),
): void {
  visit(tree, "blockquote", (node: Node) => {
    const quote = node as Blockquote;
    // A `heading` as well as a `paragraph`. A setext underline written INSIDE the quote makes
    // micromark read the marker line and the underline as one setext heading, so
    // `> [!note] title` / `> ---` arrived as `blockquote { heading }` and was declined here --
    // degrading the callout to a plain blockquote, where Obsidian reports `callout@0-1`.
    // `compose.mts --inside` found both forms, `---` and `===`, and they were its only two
    // divergences of 64.
    //
    // The underline is consumed either way: six controls against live 1.14.4 report an EMPTY
    // `headings` for every setext inside a container, column-zero or prefixed, while a root
    // `title` / `===` reports one -- so Obsidian paints a heading there and indexes none,
    // which is the asymmetry `normalize.ts` and `container-setext.ts` both already record.
    const first = quote.children[0];
    if (!first || (first.type !== "paragraph" && first.type !== "heading")) {
      return;
    }

    const paragraph = first as Paragraph;
    // On the blockquote's own first line, not merely in its first child. An empty `>`
    // line produces no node, so `>` over `> [!note]` leaves the marker's paragraph as
    // `children[0]` and read as a callout -- where Obsidian reports a plain blockquote
    // rendering `[!note]` as text. The line still counts even though it holds nothing.
    //
    // `> x` over `> [!note]` was already declined, but by the lead text not matching
    // rather than by position, which is why the empty-line form slipped through.
    if (
      paragraph.position?.start?.line !== undefined &&
      quote.position?.start?.line !== undefined &&
      paragraph.position.start.line !== quote.position.start.line
    ) {
      return;
    }
    const lead = paragraph.children[0];
    if (!lead || lead.type !== "text") return;

    const match = leadMarker(paragraph);
    if (!match) return;
    if (match[1]!.trim() === "") return;

    const from = paragraph.position?.start?.offset;
    if (source !== "" && from !== undefined) {
      const line = markerLine(source, quote.position?.start?.offset, from);
      if (!atMarkerColumn(line)) return;
    }

    const [consumed, calloutType, fold] = match;
    (lead as Text).value = (lead as Text).value.slice(consumed.length);
    const leadAt =
      (lead as unknown as Positioned).position?.start?.offset ??
      paragraph.position?.start?.offset;
    const spelled =
      source !== "" && leadAt !== undefined
        ? spelledLength(source, leadAt, consumed)
        : consumed.length;
    advanceStart(lead, spelled);

    // The title keeps its own nodes under a `calloutTitle` child rather than
    // being flattened to a string: `> [!note] **a**` renders a bold title, and
    // discarding the `strong` node would lose it from the tree entirely.
    const collect = (nodes: readonly Node[]): string =>
      nodes
        .map((c) =>
          "value" in c
            ? String((c as { value: unknown }).value)
            : collect(((c as ParentNode).children ?? []) as readonly Node[]),
        )
        .join("");

    // The marker's line can end two ways. `remark-breaks` usually turns the
    // newline into a `break` node, but inside a list item it stays inside the text
    // value, which is where a break-only rule swallowed the body as the title.
    const leadText = lead as Text;
    const newlineAt = lineEndFrom(leadText.value, 0);
    // Where the title's text starts. An unplaced lead (GFM's literal autolinks, run again over
    // rebuilt text, splice in unplaced nodes: `>[!a] %%a\@a.a`) starts where its paragraph does,
    // past the marker: the marker is spelled in the source as matched. Without it a block read
    // off the title line kept its offsets from 0, before the callout (`pool` census seeds).
    const paragraphStart = paragraph.position?.start;
    const leadStart =
      (leadText as unknown as Positioned).position?.start ??
      (paragraphStart?.offset === undefined
        ? undefined
        : {
            line: paragraphStart.line,
            column: paragraphStart.column + spelled,
            offset: paragraphStart.offset + spelled,
          });

    // Before splitting title from body: if the rest of this line is a block
    // rather than prose, the callout has no title and that block is its
    // content.
    // Judged on the source line, not on the lead node's value. The inline
    // tokenizer may already have taken part of the title into a sibling, and what
    // is left can read as something it is not: `> [!note] ****strong**` leaves a
    // lone `*` here, `*` alone parses as a list, so the title was declared a block
    // and the `strong` holding the rest of it was dropped. Obsidian shows
    // `**strong`, and our own emphasis had it right before this threw it away.
    const titleFrom = leadStart?.offset;
    let firstLine =
      newlineAt === -1 ? leadText.value : leadText.value.slice(0, newlineAt);
    if (source !== "" && titleFrom !== undefined) {
      const breakAt = lineEndFrom(source, titleFrom);
      firstLine = source.slice(titleFrom, breakAt === -1 ? undefined : breakAt);
    }
    // A `\r\n` line ending is no title: `> [!note]\r\n` displays the type, as `> [!note]` does.
    if (firstLine.endsWith("\r")) firstLine = firstLine.slice(0, -1);
    /**
     * Whatever the title line's own paragraph holds after it.
     *
     * Reparsed with the quote prefixes stripped, through `mapLines`, so a body
     * inside the callout is placed back on the lines it came from.
     */
    /**
     * The paragraph's text on the line after the one ending at `lineEnd`, as micromark read it:
     * container prefixes and a continuation line's indent already gone.
     */
    function textAfterLineEnd(
      lineEnd: number,
    ): { value: string; end: number; crosses: boolean } | undefined {
      for (const child of paragraph.children as Node[]) {
        const span = (child as Positioned).position;
        if (child.type !== "text" || span?.end.offset === undefined) continue;
        if (span.end.offset <= lineEnd) continue;
        const value = (child as Text).value;
        if ((span.start.offset ?? 0) > lineEnd)
          return { value, end: span.end.offset, crosses: false };
        const cut = lineEndFrom(value, 0);
        return cut === -1
          ? undefined
          : {
              value: value.slice(pastLineEnd(value, cut)),
              end: span.end.offset,
              crosses: true,
            };
      }
      return undefined;
    }

    /**
     * Where the body starts on the line beginning at `next`: past its container prefix, unless
     * stripping `>` markers ate the paragraph's own text. A LAZY line holds no markers, so its
     * `>` is text: the title of `>[!a]^[]` / `····>` kept the line, its body empty once
     * `····>` was stripped (a `structure` census family). The text micromark read for that line
     * ends the line, so it says where the body starts.
     */
    function bodyStartOn(next: number, lineEnd: number): number {
      const prefixed =
        next + (LINE_PREFIX.exec(source.slice(next))?.[0].length ?? 0);
      const found = textAfterLineEnd(lineEnd);
      if (found === undefined) return prefixed;
      const text = found.value;
      const textEnd = lineEndFrom(text, 0);
      const firstRaw = textEnd === -1 ? text : text.slice(0, textEnd);
      const first = firstRaw.trimEnd();
      if (first === "") return prefixed;
      // Where the trimmed text ends in the source: a lazy `> ` before a block (`>[^1]:>[!a] ^[]` /
      // `····> $$`, `structure` seed 26740) ends in the space, and compared up to the text's own
      // end it never matched, so the body started at the `$$`, past the paragraph, and the title
      // kept the lazy line.
      const firstEnd = found.end - (firstRaw.length - first.length);
      const end = lineEndFrom(source, next);
      const line = source.slice(next, end === -1 ? undefined : end).trimEnd();
      // The rest of a text holding the line ending, on one line that something else follows there
      // (a literal autolink after `····>`), ends where it says, so it starts its own length before
      // that. Not a text after another node crossing the line end, which starts mid-line.
      if (
        found.crosses &&
        textEnd === -1 &&
        firstEnd - first.length >= next &&
        firstEnd <= next + line.length &&
        source.slice(firstEnd - first.length, firstEnd) === first
      ) {
        const start = firstEnd - first.length;
        // Past the stripped prefix only over indentation the paragraph dropped (`>·····>` before
        // a lazy `>`); over anything else, an escape the text decoded (`\==mark==`), the prefix
        // stands.
        return start > prefixed &&
          !/^[ \t]*$/u.test(source.slice(prefixed, start))
          ? prefixed
          : start;
      }
      if (!line.endsWith(first)) return prefixed;
      return Math.min(prefixed, next + line.length - first.length);
    }

    function bodyUnderTitleLine(): Node[] {
      const from = leadStart?.offset;
      const to = (paragraph as unknown as Positioned).position?.end?.offset;
      if (from === undefined || to === undefined || source === "") return [];
      const breakAt = lineEndFrom(source, from);
      if (breakAt === -1 || breakAt >= to) return [];

      const bodyFrom = bodyStartOn(pastLineEnd(source, breakAt), breakAt);
      if (bodyFrom >= to) return [];

      const map = mapLines(
        source,
        bodyFrom,
        to,
        lineNumberAt(source, bodyFrom),
      );
      const parsed = reparse(map.text);
      for (const child of parsed.children) shiftByMap(child, map, 0);
      return parsed.children as unknown as Node[];
    }

    const asBlock = titleLineIsBlock(firstLine, reparse);
    if (asBlock) {
      const titleStart = leadStart;
      if (titleStart?.offset !== undefined) {
        for (const block of asBlock) {
          shiftOnto(block, titleStart.offset, titleStart.line);
        }
      }
      // The lines under the title line are the callout's body, and they were
      // being thrown away: `titleLineIsBlock` reparses the *first line only*, and
      // whatever followed it inside the same paragraph went with the paragraph it
      // replaced. `> [!note] # h` / `> body` lost `body` outright, as did the lazy,
      // list, comment and definition forms -- eight recorded cases, all content
      // loss on input anyone might write.
      //
      // `slice(1)` is also unconditional now. It was guarded on the lead text
      // carrying the newline, which is false whenever the body sits in a *separate*
      // paragraph -- so `> [!note] # h` / `>` / `> body` dropped that paragraph too.
      const body = bodyUnderTitleLine();
      const rest = quote.children.slice(1);
      // An empty `calloutTitle` rather than none. A callout with no title node
      // displays the capitalised type -- `> [!note]` alone reads "Note" --
      // but this one renders nothing at all, so the empty node is what says
      // "it has a title, and the title is nowhere to be seen".
      quote.children = [
        {
          type: "calloutTitle",
          children: [],
          // Zero width at the title's own offset. The title is empty, not absent --
          // it has nowhere to span, but it does have a place, and an unplaced node
          // is one a formatter cannot edit around. Nine of these arrived with the
          // block-title cases alone.
          ...(titleStart?.offset === undefined
            ? {}
            : {
                position: {
                  start: { ...titleStart },
                  end: { ...titleStart },
                },
              }),
        } as unknown as (typeof quote.children)[number],
        ...(asBlock as typeof quote.children),
        ...(body as typeof quote.children),
        ...rest,
      ];
      const callout = node as unknown as Callout;
      callout.type = "callout";
      setCalloutType(callout, calloutType ?? "");
      callout.title = "";
      callout.collapsed = fold === "-" ? true : fold === "+" ? false : null;
      return;
    }

    /**
     * Split a title from a body when the boundary falls *inside* an inline
     * construct.
     *
     * The `break` the branch below looks for is a direct child of the paragraph,
     * but a construct that spans the title's line ending swallows it:
     * `> [!note] *em` / `em*` arrives as one `emphasis` holding the break, so no
     * top-level break exists and the whole construct was taken as the title.
     *
     * Obsidian forms no such construct -- it reports the text `*em em*` with no
     * emphasis at all -- because the title ends at the line ending and the two
     * markers are then in different blocks. So each side is reparsed on its own,
     * which is the mirror of `setext-underline.ts`: there a demoted heading's lines
     * had to be parsed *together*, and here a title and its body have to be parsed
     * *apart*. Both bugs were one reparse boundary in the wrong place.
     *
     * Only when the paragraph really does span lines. A single-line title has no
     * boundary to fall inside and keeps its own children untouched.
     */
    function splitAcrossConstruct():
      { title: Node[]; body: Node[] } | undefined {
      const from = (leadText as Positioned).position?.start?.offset;
      const to = (paragraph as Positioned).position?.end?.offset;
      if (from === undefined || to === undefined) return undefined;
      const breakAtSource = lineEndFrom(source, from);
      if (breakAtSource === -1 || breakAtSource >= to) return undefined;

      const titleLine = source.slice(from, breakAtSource);
      const bodyFrom = bodyStartOn(
        pastLineEnd(source, breakAtSource),
        breakAtSource,
      );
      if (bodyFrom >= to) return undefined;

      const titleBlock = reparse(titleLine).children[0];
      const bodyMap = mapLines(
        source,
        bodyFrom,
        to,
        lineNumberAt(source, bodyFrom),
      );
      const bodyBlock = reparse(bodyMap.text).children[0];
      if (titleBlock?.type !== "paragraph" || bodyBlock?.type !== "paragraph") {
        let reread: Node[] | undefined;
        if (bodyBlock?.type === "paragraph") {
          for (const child of bodyBlock.children) shiftByMap(child, bodyMap, 0);
          reread = bodyBlock.children as Node[];
        }
        return splitAtLineEnd(breakAtSource, bodyFrom, reread);
      }

      for (const child of titleBlock.children) shiftOnto(child, from, 1);
      for (const child of bodyBlock.children) shiftByMap(child, bodyMap, 0);
      return { title: titleBlock.children, body: bodyBlock.children };
    }

    /**
     * The paragraph's own children, cut where the title line ends.
     *
     * For when a half read alone is no paragraph: lazy lines `<x` / `===` under
     * the title parse alone as a setext heading, though as lazy lines they
     * cannot be one, and the whole paragraph stayed the title (found by
     * `fuzz/invariant-sweep.ts`). The children were read as one paragraph,
     * which is how those lines read in place. A text node across the line end
     * is cut at its first newline. Any other node across it -- a formula
     * opened by a `$$` in the title, `> [!note] $$a` / `b$$` -- is the title's
     * text up to the line end, as the title's `$$` is in Obsidian. The body is
     * then `reread`, the body read alone, when that is a paragraph. When it is
     * not, the node's rest below is read inline on its own and joins the body
     * ahead of the children after it, so a formula over `===` (fuzz seed 373)
     * reads as `b` / `===` does.
     */
    const nonEmpty = (node: Node): boolean =>
      node.type !== "text" || (node as Text).value !== "";
    function splitAtLineEnd(
      lineEnd: number,
      bodyFrom: number,
      reread: Node[] | undefined,
    ): { title: Node[]; body: Node[] } | undefined {
      const title: Node[] = [];
      const body: Node[] = [];
      for (const child of paragraph.children as Node[]) {
        const span = (child as Positioned).position;
        if (span?.start.offset === undefined || span.end.offset === undefined) {
          // An unplaced node after the body has begun is the body's: GFM's literal autolinks,
          // run again over rebuilt text, leave their runs unplaced, and giving up there kept a
          // lazy line and a highlight across it in the title (`>[!a] $` / `⇥-` / `]$a\@a.e`).
          // Obsidian ends the title at its line (a `==` there pairs with no `==` below).
          if (body.length > 0) {
            body.push(child);
            continue;
          }
          return undefined;
        }
        if (span.end.offset <= lineEnd) title.push(child);
        else if (span.start.offset > lineEnd) body.push(child);
        else if (child.type === "text") {
          const value = (child as Text).value;
          const cut = lineEndFrom(value, 0);
          if (cut === -1) return undefined;
          if (cut > 0) {
            title.push({
              type: "text",
              value: value.slice(0, cut),
              position: {
                start: { ...span.start },
                end: {
                  line: span.start.line,
                  column: span.start.column + cut,
                  offset: span.start.offset + cut,
                },
              },
            } as Text);
          }
          const rest = {
            ...(child as Text),
            value: value.slice(pastLineEnd(value, cut)),
          };
          rest.position = { start: { ...span.start }, end: { ...span.end } };
          moveStartTo(rest, source, bodyFrom, span.start.line + 1);
          if (rest.value !== "") body.push(rest);
        } else {
          const titleText = {
            type: "text",
            value: source.slice(span.start.offset, lineEnd),
            position: {
              start: { ...span.start },
              end: {
                line: span.start.line,
                column: span.start.column + lineEnd - span.start.offset,
                offset: lineEnd,
              },
            },
          } as Text;
          if (reread) {
            return {
              title: [...title, titleText].filter(nonEmpty),
              body: reread,
            };
          }
          // The body alone read as no paragraph: lazy `===` under it made a setext
          // heading. Then the rest of the node, on the lines below, is read inline on
          // its own -- the formula's closing half, once its opener is title text --
          // ahead of the children after it.
          // Each line's leading whitespace goes first: these are paragraph lines, whose
          // indent micromark drops, and read alone `····]` was indented code, so the title of
          // `> >[!a] ^[` / `··>·····]` kept the formula-like node over its lazy line.
          const map = unindented(
            mapLines(
              source,
              bodyFrom,
              span.end.offset,
              lineNumberAt(source, bodyFrom),
            ),
          );
          const tail = inlineTail(map);
          if (!tail) return undefined;
          title.push(titleText);
          body.push(...(tail.children as Node[]));
        }
      }
      return body.length > 0
        ? { title: title.filter(nonEmpty), body }
        : undefined;
    }

    /**
     * The children cut at the first line ending in a text, for a title with no positions to cut
     * by: GFM's literal autolinks, run again over rebuilt text, splice in unplaced nodes, and the
     * title of `> >[!a] a*http://.a` / `>  a` kept its lazy line (a `structure` census family).
     * Only where nothing but text holds a line ending before it.
     */
    function splitByValue(): { title: Node[]; body: Node[] } | undefined {
      if ((leadText as Positioned).position) return undefined;
      const children = paragraph.children as Node[];
      for (let index = 0; index < children.length; index++) {
        const child = children[index]!;
        if (child.type !== "text") {
          if (/[\r\n]/u.test(collect([child]))) return undefined;
          continue;
        }
        const value = (child as Text).value;
        const cut = lineEndFrom(value, 0);
        if (cut === -1) continue;
        const title = children.slice(0, index);
        if (cut > 0)
          title.push({ type: "text", value: value.slice(0, cut) } as Text);
        const rest = value.slice(pastLineEnd(value, cut));
        const body = [
          ...(rest === "" ? [] : [{ type: "text", value: rest } as Text]),
          ...children.slice(index + 1),
        ];
        return body.length > 0 ? { title, body } : undefined;
      }
      return undefined;
    }

    /**
     * The tail read inline: a node's rest on its own lines, which no block start may claim. Read
     * as written, `>]` (`> >[!a] ^[` / `··>·····>]`) was a quote and the split gave up, so the
     * title kept the line. A character ahead of it makes a paragraph, removed afterwards.
     */
    function inlineTail(map: LineMap): Paragraph | undefined {
      const plain = reparse(map.text).children[0];
      if (plain?.type === "paragraph") {
        for (const node of plain.children) shiftByMap(node, map, 0);
        return plain;
      }
      const read = reparse(`a${map.text}`).children[0];
      if (read?.type !== "paragraph") return lazyTail(map);
      const lead = read.children[0];
      if (lead?.type !== "text" || !lead.value.startsWith("a"))
        return undefined;
      // Offsets from the character's own, one before the tail's first line.
      const shifted: LineMap = {
        ...map,
        starts: [(map.starts[0] ?? 0) - 1, ...map.starts.slice(1)],
      };
      for (const node of read.children) shiftByMap(node, shifted, 0);
      lead.value = lead.value.slice(1);
      const start = lead.position?.start;
      if (start?.offset !== undefined) {
        start.offset += 1;
        start.column += 1;
      }
      if (lead.value === "") read.children.shift();
      return read;
    }

    /**
     * The tail read as the lazy lines it is, behind a quote line: a lazy line underlines nothing,
     * where read on their own `^` / `===` is a setext heading, with a character ahead too, so the
     * split gave up and the title kept a highlight across both lazy lines (`>[!a] ==.` / `^` /
     * `===`, all 96 forms pairs that fail with the source fallback off). Obsidian ends the title
     * at its line.
     */
    function lazyTail(map: LineMap): Paragraph | undefined {
      const quote = reparse(`>a\n${map.text}`).children[0];
      if (quote?.type !== "blockquote" || quote.children.length !== 1) {
        return undefined;
      }
      const read = quote.children[0];
      if (read?.type !== "paragraph") return undefined;
      const lead = read.children[0];
      const opener =
        lead?.type === "text" ? /^a(?:\r\n|\r|\n)/u.exec(lead.value) : null;
      if (!lead || lead.type !== "text" || !opener) return undefined;
      // The quote's own line first, one before the tail's first.
      const shifted: LineMap = {
        ...map,
        starts: [(map.starts[0] ?? 0) - 3, ...map.starts],
        lines: [(map.lines[0] ?? 1) - 1, ...map.lines],
      };
      for (const node of read.children) shiftByMap(node, shifted, 0);
      lead.value = lead.value.slice(opener[0].length);
      if (lead.position?.start) {
        lead.position.start = {
          line: map.lines[0] ?? lead.position.start.line,
          column: 1,
          offset: map.starts[0],
        };
      }
      if (lead.value === "") read.children.shift();
      return read;
    }

    let titleNodes: Node[];

    if (newlineAt !== -1) {
      // Up to the newline the value and the source still run together, since
      // the first line carries no prefix of its own. Past it they diverge, so
      // the body's start is found in the source rather than counted in the
      // value: a continuation line spends characters on `> ` that the value
      // never held.
      const titleStart = (leadText as Positioned).position?.start;
      const titleEnd =
        titleStart?.offset === undefined
          ? undefined
          : titleStart.offset + newlineAt;
      // Past the next line's prefix, unless what the strip eats is the text itself (a lazy
      // `····>` before a literal autolink).
      let bodyStart =
        titleEnd === undefined
          ? undefined
          : bodyStartOn(pastLineEnd(source, titleEnd), titleEnd);

      titleNodes =
        leadText.value.slice(0, newlineAt).trim() === ""
          ? []
          : [
              {
                type: "text",
                value: leadText.value.slice(0, newlineAt),
                ...(titleStart && titleEnd !== undefined
                  ? {
                      position: {
                        start: { ...titleStart },
                        end: {
                          line: titleStart.line,
                          column: titleStart.column + newlineAt,
                          offset: titleEnd,
                        },
                      },
                    }
                  : {}),
              } as Text,
            ];
      leadText.value = leadText.value.slice(
        pastLineEnd(leadText.value, newlineAt),
      );
      // A LAZY line holds no markers, so a `>` on it is text and the prefix strip above ate it
      // (`>[!a]` / `····> ` placed the body's `>` at 12-11; 41 forms-corpus pairs). Where the
      // text left ends the source line, the body starts where that text does, as `bodyStartOn`
      // finds it for the title split below.
      if (bodyStart !== undefined && titleEnd !== undefined) {
        const next = pastLineEnd(source, titleEnd);
        const end = lineEndFrom(source, next);
        const line = source.slice(next, end === -1 ? undefined : end).trimEnd();
        const textEnd = lineEndFrom(leadText.value, 0);
        const first = (
          textEnd === -1 ? leadText.value : leadText.value.slice(0, textEnd)
        ).trim();
        const candidate = next + line.length - first.length;
        // Only where what the strip ate is the start of the text itself. Three referee
        // documents move with it, each a tab-indented `\t> ` line micromark reads lazily
        // (`broad-20261004.json#152`, `#184`, `#387`): their text, `> ipsum…`, started two
        // characters after its own `>`.
        if (
          first !== "" &&
          line.endsWith(first) &&
          candidate < bodyStart &&
          first.startsWith(source.slice(candidate, bodyStart).trimEnd())
        ) {
          bodyStart = candidate;
        }
      }
      if (leadText.value === "") paragraph.children.shift();
      else if (bodyStart !== undefined && titleStart) {
        moveStartTo(leadText, source, bodyStart, titleStart.line + 1);
      }
      // The block starts on the body's line whatever opens it. Moved only with the text above,
      // a body line opening with emphasis or a wikilink (`> [!a] a` / `*a*` / `>=`) left the
      // block -- a setext heading there -- starting inside the title (a `structure` census family).
      if (
        bodyStart !== undefined &&
        titleStart &&
        paragraph.children.length > 0
      ) {
        moveStartTo(paragraph, source, bodyStart, titleStart.line + 1);
      }
    } else {
      // A break ends the title only when it is on the title's line. One further down, after a
      // lazy line held in a text (`>[!a] [^1]` / `a··` / `a`), left that line in the title.
      const firstBreak = paragraph.children.findIndex(
        (c) => c.type === "break",
      );
      const breakOffset = (
        paragraph.children[firstBreak] as Positioned | undefined
      )?.position?.start?.offset;
      const titleLineEnd =
        titleFrom === undefined ? -1 : lineEndFrom(source, titleFrom);
      const breakAt =
        firstBreak !== -1 &&
        breakOffset !== undefined &&
        titleLineEnd !== -1 &&
        breakOffset > titleLineEnd
          ? -1
          : firstBreak;
      const split =
        breakAt === -1 ? (splitAcrossConstruct() ?? splitByValue()) : undefined;
      titleNodes =
        split?.title ??
        (breakAt === -1
          ? paragraph.children.slice()
          : paragraph.children.slice(0, breakAt));
      if (split) paragraph.children = split.body as typeof paragraph.children;
      if (!split) {
        paragraph.children =
          breakAt === -1 ? [] : paragraph.children.slice(breakAt + 1);
      }
      // The kept children carry their own spans, so the paragraph follows the
      // first of them rather than still beginning at the marker.
      const first = paragraph.children[0] as Positioned | undefined;
      const start = first?.position?.start;
      if (start?.offset !== undefined && paragraph.position) {
        paragraph.position.start = { ...start };
      } else if (first && paragraph.position && titleFrom !== undefined) {
        // A first child with no span -- an autolink literal's run, which the GFM transform
        // splices without one -- leaves the body's own line to say where it starts. Kept at the
        // marker, the paragraph overlapped the title (found by the million-seed census).
        const lineEnd = lineEndFrom(source, titleFrom);
        if (lineEnd !== -1) {
          const next = pastLineEnd(source, lineEnd);
          const bodyStart =
            next + (LINE_PREFIX.exec(source.slice(next))?.[0].length ?? 0);
          moveStartTo(
            paragraph,
            source,
            bodyStart,
            lineNumberAt(source, bodyStart),
          );
        }
      }
    }

    const title = collect(titleNodes).trim();

    // A title-only callout leaves an empty paragraph, which would project as a
    // block Obsidian does not report.
    if (
      paragraph.children.length === 0 ||
      (paragraph.children.length === 1 &&
        paragraph.children[0]!.type === "text" &&
        (paragraph.children[0] as Text).value.trim() === "")
    ) {
      quote.children.shift();
    }

    // Gate on the collected text, not on the node count: stripping the marker
    // can leave an empty text node behind, and a `calloutTitle` holding nothing
    // still reads as "this callout has a title", which suppresses the type name
    // Obsidian displays in its place.
    // Whitespace after the `]` is a title that was *written*, even though it collects
    // to nothing. `> [!note]` alone displays `Note`, the capitalised type, and all
    // seventeen recorded title-less callouts agree; `> [!note]  ` displays nothing at
    // all. The trailing run is the entire difference between them, so gating on the
    // trimmed text made the two indistinguishable. Same rule as a wikilink's
    // written-but-empty alias: an explicit empty beats an absent one.
    //
    // Read off `firstLine`, which by here is the title line with the marker and any
    // fold character already stripped: `> [!note]  ` leaves `"  "` and a bare
    // `> [!note]` leaves `""`. That is the whole test. (It is emphatically not the
    // marker-bearing source line it reads like -- a first attempt matched a `]` that
    // is long gone, and only printing the value alongside a known-non-empty control
    // said so.)
    // Not only whitespace as written: a character reference that decodes to it,
    // `> [!note] &#x20;`, displays nothing too (asked of 1.15.0), and it is the spelling the
    // writer uses for an empty title over a block it cannot put on the title line.
    const blankTitle = title === "" && firstLine !== "";

    // A node that is not an empty text node is a title, whatever it collects to.
    // `> [!note] ^[]` is an empty *inline footnote*, which Obsidian shows as the
    // title -- and `^[]` collects to nothing, so the text gate alone cannot see it
    // while the same footnote carrying content, `^[x]`, sails through. Testing the
    // node *count* instead was rejected earlier for a reason that still holds:
    // stripping the marker can leave an empty text node behind, and that is not a
    // title. So the test is on the node's kind, not on how many there are.
    const hasTitleNode = titleNodes.some(
      (node) =>
        node.type !== "text" || ((node as Text).value ?? "").trim() !== "",
    );

    if (title !== "" || blankTitle || hasTitleNode) {
      const head = (titleNodes[0] as Positioned | undefined)?.position?.start;
      const tail = (titleNodes[titleNodes.length - 1] as Positioned | undefined)
        ?.position?.end;
      quote.children.unshift({
        type: "calloutTitle",
        children: titleNodes,
        // Copies, not the children's own points: a pass that moves every node's position (a
        // comment body's re-parse, placed back by `shiftByMap`) moved a shared point twice, so the
        // title ran past the source (`%%note` / blank / `[^1]: > [!note] $$y^2`).
        ...(head && tail
          ? { position: { start: { ...head }, end: { ...tail } } }
          : {}),
      } as unknown as (typeof quote.children)[number]);
    }

    // The body paragraph's own start, once the title nodes have been lifted out of it.
    //
    // It kept the start it had before the split, which is the `>` marker's content column,
    // so `> [!note] Title` / `> [[target]]` left `paragraph[2..28]` beside
    // `calloutTitle[10..15]` -- two siblings overlapping by the title's whole width. 26 of
    // the span checker's violations were this, and a consumer splicing by offset cannot
    // order an edit in the title against one in the body while they do.
    //
    // Only the start moves, and only forward to a child the paragraph still holds. The
    // paragraph is dropped entirely a few lines above when the title took everything, so
    // this only ever runs on one with content left.
    for (const child of quote.children) {
      if (child.type !== "paragraph") continue;
      const first = (child.children as Positioned[])[0]?.position?.start;
      const start = child.position?.start;
      if (!first || !start) break;
      if (start.offset === undefined || first.offset === undefined) break;
      if (first.offset > start.offset) child.position!.start = { ...first };
      break;
    }

    const callout = node as unknown as Callout;
    callout.type = "callout";
    setCalloutType(callout, calloutType ?? "");
    callout.title = title;
    callout.collapsed = fold === "-" ? true : fold === "+" ? false : null;
  });
}

/**
 * Each callout's `title`, derived again from its title node once every pass has run.
 *
 * It is collected when the callout is built, and `strict` passes after that rewrite the title's
 * children: an undefined `[^…` becomes text again, an inline footnote goes inert. So
 * `> [!note] [^[[a|b]]] | w` held the title text `[^[[a|b]]] | w` while `title` still read
 * `[[a|b]] | w` (found by "formatting keeps the tree"). Collected as the callout reader collects
 * it: every node value in order, trimmed.
 */
export function syncCalloutTitlesTransform(tree: Root): void {
  const collect = (nodes: readonly Node[]): string =>
    nodes
      .map((child) =>
        "value" in child
          ? String((child as { value: unknown }).value)
          : collect(((child as ParentNode).children ?? []) as readonly Node[]),
      )
      .join("");
  visit(tree, (node: Node) => {
    if ((node as { type: string }).type !== "callout") return;
    const titleNode = ((node as ParentNode).children ?? []).find(
      (child) => (child as Node).type === "calloutTitle",
    ) as ParentNode | undefined;
    if (titleNode) {
      (node as unknown as Callout).title = collect(
        (titleNode.children ?? []) as readonly Node[],
      ).trim();
    }
  });
}
