import type { Root, RootContent } from "mdast";
import type { Node } from "unist";
import { visit } from "./visit.js";
import { pointAt } from "./normalize-points.js";

import {
  paragraphSlice,
  shiftByMap,
  splitLines,
  type LineMap,
} from "./line-map.js";

/** A definition line ending at its colon, with nothing after it at all. */
const BARE_COLON = /^[ \t]*\[\^[^\]\n]*\]:$/u;

/** An HTML block CommonMark ends only at its own end condition, never a blank line (types 1-5). */
const SWALLOWING_HTML =
  /^[ \t]*(?:<(?:script|pre|style|textarea)(?:[\s>]|$)|<!--|<\?|<![A-Za-z]|<!\[CDATA\[)/iu;

/**
 * Where an HTML block of types 1-5 meets its end condition, as the offset after it, or -1
 * (`<!-->`, `<?>`, `<!a>` close where they open, as micromark reads them).
 */
function htmlBlockEnd(value: string): number {
  const start = Math.max(0, value.indexOf("<"));
  const rest = value.slice(start).toLowerCase();
  const after = (needle: string, from: number): number => {
    const at = rest.indexOf(needle, from);
    return at === -1 ? -1 : start + at + needle.length;
  };
  if (rest.startsWith("<!--")) return after("-->", 2);
  if (rest.startsWith("<?")) return after("?>", 1);
  if (rest.startsWith("<![cdata[")) return after("]]>", 9);
  if (rest.startsWith("<!")) return after(">", 2);
  const closer = /<\/(?:script|pre|style|textarea)>/u.exec(rest);
  return closer ? start + closer.index + closer[0].length : -1;
}

/** The continuation indent a footnote definition's later blocks sit at. */
const CONTINUATION_INDENT = /^ {0,4}/u;

/**
 * Absorb an indented block into the footnote definition above it.
 *
 * `micromark-extension-gfm-footnote` takes a definition's indented
 * continuation while parsing, so `[^1]: a` / blank / `    more` is a single
 * definition holding two blocks. A definition that another transform produced
 * was never seen by that parser -- splitting `%% [^1]: body` off a comment
 * closer is the case -- so its continuation is left behind as a sibling, and
 * an indented one surfaces as a root-level code block Obsidian never shows.
 *
 * Only a block separated by exactly one blank line is taken, which is the gap
 * the parser itself requires. The four-space indent is stripped before
 * re-parsing so the result is what the parser would have built: four spaces
 * is a paragraph, eight is still code.
 */
export function definitionContinuationTransform(
  tree: Root,
  source: string,
  reparse: (markdown: string) => Root,
): void {
  if (source === "") return;

  visit(tree, (node: Node) => {
    const parent = node as Partial<{ children: RootContent[] }>;
    if (!Array.isArray(parent.children)) return;

    for (let index = parent.children.length - 1; index > 0; index--) {
      const block = parent.children[index];
      const definition = parent.children[index - 1];
      if (block?.type !== "code" || definition?.type !== "footnoteDefinition") {
        continue;
      }
      const from = block.position?.start?.offset;
      const to = block.position?.end?.offset;
      const startLine = block.position?.start?.line;
      const definitionEnd = definition.position?.end?.offset;
      if (from === undefined || to === undefined) continue;
      if (startLine === undefined || definitionEnd === undefined) continue;
      // Exactly one blank line, whatever ends the lines (`\r\n\r\n`, `\r\r`: 727 `pool` census
      // seeds, the line-ending invariant).
      if (
        !/^(?:\r\n|\r(?!\n)|\n)(?:\r\n|\r(?!\n)|\n)$/u.test(
          source.slice(definitionEnd, from),
        )
      ) {
        continue;
      }
      // Indented, not fenced. Both are `code` in mdast and an unclosed fence
      // has no language either, so the opening delimiter is the only thing
      // that tells them apart -- and swallowing a fence hides content
      // Obsidian renders.
      if (!/^ {4}/u.test(source.slice(from, from + 4))) continue;

      const map = dedent(source, from, to, startLine);
      const parsed = reparse(map.text);
      for (const child of parsed.children) shiftByMap(child, map, 0);

      definition.children.push(
        ...(parsed.children as typeof definition.children),
      );
      if (definition.position && block.position) {
        definition.position.end = { ...block.position.end };
      }
      parent.children.splice(index, 1);
    }
  });
}

/**
 * Whether `block`, the paragraph straight after `definition`, is that definition's lazy
 * continuation (`definitionLazyTransform`, which moves it there). The reading pass asks too:
 * a label under such a paragraph is no paragraph's text but a definition of its own, since the
 * paragraph is the first definition's (`[^a]: ` / `a` / `[^a]:`, 3,503 `pool` census seeds).
 */
export function lazilyContinues(
  definition: Node,
  block: Node,
  source: string,
): boolean {
  if (block.type !== "paragraph" || definition.type !== "footnoteDefinition")
    return false;
  // A definition ending in a paragraph continues it lazily by itself, so a paragraph beside it
  // was set apart on purpose: under a callout title (`>[!a] [^a]:a` / `[`) the lazy line is the
  // callout's, as in `legacy`, where absorbing it wrote a second paragraph the writer could only
  // spell as code (1,786 `pool` census seeds).
  const children = (definition as { children?: Node[] }).children ?? [];
  if (children[children.length - 1]?.type === "paragraph") return false;
  const definitionEnd = definition.position?.end?.offset;
  const from = block.position?.start?.offset;
  const definitionStart = definition.position?.start?.offset;
  if (definitionEnd === undefined || from === undefined) return false;
  if (definitionStart === undefined) return false;
  // One line ending, whichever: with `\r\n` the gap is two characters, and `[^2]:---` /
  // `b` kept `b` out of the definition (a line-ending metamorphic check, 8 of 300
  // `structure` seeds).
  if (!/^(?:\r\n|\r|\n)$/u.test(source.slice(definitionEnd, from)))
    return false;

  // ...and the definition's OWN END LINE must not be blank, which the gap test above
  // cannot see. A definition holding an indented block runs THROUGH the blank line that
  // follows it -- `[^a]: def` / `⟨4sp⟩```  ` / blank / `after` arrives as
  // `footnoteDefinition@0..2` where line 2 is the blank -- so the gap to the next block
  // really is one newline and the "no blank line before it" rule the docstring states
  // was satisfied by a blank line that had been absorbed rather than by its absence.
  //
  // Obsidian ends the definition at its content: `broad-20261004.json#13` has `ch2*`
  // spanning 15..16 where we ran to 18, taking a paragraph and its reference with it.
  const endLineStart =
    Math.max(
      source.lastIndexOf("\n", definitionEnd - 1),
      source.lastIndexOf("\r", definitionEnd - 1),
    ) + 1;
  if (source.slice(endLineStart, definitionEnd).trim() === "") return false;

  // Something has to follow the colon, even if only a space. A **bare**
  // `[^1]:` absorbs nothing -- `[^1]:` over `x` is a definition and a separate
  // paragraph, where `[^1]: ` over `x` is one definition. The arbiter agrees on
  // both, so this is `remark-footnotes@2`'s own boundary rather than an
  // inference from rendered output, and it is why the docstring's examples all
  // carry that trailing space.
  const firstLine = source.slice(
    definitionStart,
    definitionEnd === definitionStart
      ? definitionEnd
      : lineEndFrom(source, definitionStart, definitionEnd),
  );
  if (BARE_COLON.test(firstLine)) return false;
  return true;
}

/**
 * Take the line immediately below a footnote definition into it.
 *
 * A definition whose first line carries content already absorbs what follows, by
 * ordinary lazy continuation: `[^1]: one` / `b` is one definition and needs nothing
 * here. But lazy continuation needs an open paragraph to continue, and there is none
 * when the first line is empty or is a bare container opener, so micromark ends the
 * definition and leaves a sibling:
 *
 *     [^1]: ⏎b          definition, then a paragraph -- Obsidian has one definition
 *     [^1]: >⏎b         the blockquote opens nothing to continue
 *     [^1]: -⏎b         the same for a list
 *     [^1]: > >⏎b       and for a nested one
 *
 * Only a block with no blank line before it, because a blank line ends a definition
 * -- `[^1]: one` / blank / `b` really is two blocks, and
 * `comment-definition-extent.ts` relies on that same boundary.
 *
 * Restricted to a paragraph, and measured rather than assumed: widening it to any
 * block gains nothing and breaks **16** cases, among them
 * `hunt/interrupting-block-keeps-definition-open` and
 * `hunt/lazy-continuation-paragraph-lines`. An interrupting block really does end a
 * definition; only a paragraph continues one. The absorbed block goes INSIDE a trailing
 * list item when there is one, and beside the definition otherwise.
 *
 * That used to read the other way, and the reasoning was sound for the evidence of its
 * time: an unreferenced definition renders as nothing, so `html` and `text` cannot tell
 * a nested block from a sibling, and nesting looked like inventing structure nothing
 * measured. The `listItems` counter measures it. `[^1]: -` / `y^2$` reports the item
 * spanning `0:6-1:4`, which only holds if the paragraph is inside the empty item.
 */
export function definitionLazyTransform(tree: Root, source: string): void {
  if (source === "") return;

  visit(tree, (node: Node) => {
    const parent = node as Partial<{ children: RootContent[] }>;
    if (!Array.isArray(parent.children)) return;

    for (let index = parent.children.length - 1; index > 0; index--) {
      const block = parent.children[index];
      const definition = parent.children[index - 1];
      if (block?.type !== "paragraph") continue;
      if (definition?.type !== "footnoteDefinition") continue;

      if (!lazilyContinues(definition, block, source)) continue;
      // Not a definition on a callout's title line: the lazy line is the callout's, as in
      // `legacy` (`>[!a] [^a]: ` / `a` / `[`), and so it is under one holding text already. Taken,
      // the writer could not spell the definition's later lines (`pool` census seeds).
      const holder = node as Partial<{
        type: string;
        position: Node["position"];
      }>;
      if (
        holder.type === "callout" &&
        parent.children[index - 2]?.type === ("calloutTitle" as string) &&
        definition.position?.start.line === holder.position?.start.line
      ) {
        continue;
      }

      // Into an HTML block the definition ends with, as text of it, where the block is one
      // CommonMark ends only at its end condition (types 1-5: `<!a` at `>`, `<!--` at `-->`):
      // written under it, a separate paragraph went into the block (397 + 395 `pool` census
      // seeds). Obsidian (`legacy`) reads `[^a]: <!a` / `a` as one block too. Not a block a blank
      // line ends (`<span>`, `<div>`), which the writer spells apart: absorbed, the paragraph's
      // references were HTML (`pins.json#44`, a strict referee reference lost).
      const last = definition.children[definition.children.length - 1];
      const from = block.position?.start?.offset;
      const to = block.position?.end?.offset;
      if (
        last?.type === "html" &&
        SWALLOWING_HTML.test(last.value) &&
        last.position?.end?.offset !== undefined &&
        from !== undefined &&
        to !== undefined
      ) {
        // ...only while it is still open, and only where it stays open to the paragraph's last
        // line: `[^1]:<!-->` / `o` holds a closed comment and a paragraph, and `[^1]: one` /
        // `····<!--` / `-->` / `-->` a comment closing on its second line and a paragraph after
        // it; absorbed, both went into the comment (63 `pool` census seeds).
        const value =
          last.value +
          paragraphSlice(source.slice(last.position.end.offset, to));
        const end = htmlBlockEnd(value);
        if (
          htmlBlockEnd(last.value) === -1 &&
          (end === -1 || !/[\r\n]/u.test(value.slice(end)))
        ) {
          last.value = value;
          last.position.end = { ...block.position!.end };
          definition.position!.end = { ...block.position!.end };
          parent.children.splice(index, 1);
          continue;
        }
        // Closing on an earlier line of the paragraph, the block takes the lines up to its
        // closer and the rest stays a paragraph of the definition, as Obsidian (`legacy`) reads
        // `[^1]:<!--` / `-->` / `->`; whole, the paragraph was written under the comment and
        // read back inside it (about 90 `pool` census seeds, on `main` too).
        const closing =
          htmlBlockEnd(last.value) === -1
            ? closingLineEnd(source, last.position.end.offset, last.value, to)
            : -1;
        const rest =
          closing === -1 ? undefined : paragraphAfter(block, source, closing);
        if (rest) {
          last.value += paragraphSlice(
            source.slice(last.position.end.offset, closing),
          );
          last.position.end = pointAt(source, closing);
          definition.children.push(rest as never);
          definition.position!.end = { ...block.position!.end };
          parent.children.splice(index, 1);
          continue;
        }
      }

      // Into the trailing LIST ITEM when there is one, not beside it. The docstring
      // above used to say nesting would be inventing structure nothing measures, and
      // that was true of the evidence available then -- an unreferenced definition
      // renders as nothing, so `html` and `text` cannot tell the two apart. The
      // `listItems` counter does: `[^1]: -` / `y^2$` reports the item spanning
      // `0:6-1:4`, which requires the paragraph to sit INSIDE the empty item.
      const tail = definition.children[definition.children.length - 1];
      const host =
        tail?.type === "list"
          ? tail.children[tail.children.length - 1]
          : undefined;
      if (host) {
        (host.children as RootContent[]).push(block as never);
        for (const node of [host, tail, definition]) {
          if (node.position && block.position) {
            node.position.end = { ...block.position.end };
          }
        }
      } else {
        definition.children.push(block as never);
        if (definition.position && block.position) {
          definition.position.end = { ...block.position.end };
        }
      }
      parent.children.splice(index, 1);
    }
  });
}

/**
 * The end of the first line, from `from` to before `to`, at which an open HTML block holding
 * `value` meets its end condition, or -1.
 */
function closingLineEnd(
  source: string,
  from: number,
  value: string,
  to: number,
): number {
  const ending = /\r\n|\r|\n/gu;
  ending.lastIndex = from + 1;
  for (let match = ending.exec(source); match; match = ending.exec(source)) {
    if (match.index >= to) return -1;
    const read = value + paragraphSlice(source.slice(from, match.index));
    if (htmlBlockEnd(read) !== -1) return match.index;
  }
  return -1;
}

/**
 * The part of `paragraph` on the lines after the line ending at `cut`, as a paragraph of its own,
 * or nothing where a node other than text or a break crosses that line ending, or nothing is left.
 */
function paragraphAfter(
  paragraph: RootContent,
  source: string,
  cut: number,
): RootContent | undefined {
  const lead = /^(?:\r\n|\r|\n)[ \t]*(?:>[ \t]?)*[ \t]*/u.exec(
    source.slice(cut),
  );
  const end = paragraph.position?.end;
  if (!lead || !end || !("children" in paragraph)) return undefined;
  const restStart = cut + lead[0].length;
  const kept: RootContent[] = [];
  for (const child of paragraph.children as RootContent[]) {
    const from = child.position?.start?.offset;
    const to = child.position?.end?.offset;
    if (from === undefined || to === undefined) return undefined;
    if (to <= cut) continue;
    if (from >= restStart) {
      kept.push(child);
      continue;
    }
    if (child.type !== "text" && child.type !== "break") return undefined;
    if (to <= restStart) continue;
    if (child.type !== "text") return undefined;
    // A text crossing the cut keeps what follows its line ending there.
    const lines = (source.slice(from, cut).match(/\r\n|\r|\n/gu) ?? []).length;
    const parts = child.value.split(/(\r\n|\r|\n)/u);
    const value = parts.slice((lines + 1) * 2).join("");
    if (value === "") return undefined;
    kept.push({
      type: "text",
      value,
      position: { start: pointAt(source, restStart), end: child.position!.end },
    });
  }
  if (kept.length === 0) return undefined;
  return {
    type: "paragraph",
    children: kept,
    position: { start: pointAt(source, restStart), end: { ...end } },
  } as RootContent;
}

/** Strip the continuation indent, remembering where each line really began. */
function dedent(
  source: string,
  start: number,
  end: number,
  startLine: number,
): LineMap {
  const { lines: raw, endings } = splitLines(source.slice(start, end));
  const text: string[] = [];
  const starts: number[] = [];
  const lines: number[] = [];
  let offset = start;

  for (let index = 0; index < raw.length; index++) {
    const line = raw[index]!;
    const indent = CONTINUATION_INDENT.exec(line)?.[0] ?? "";
    starts.push(offset + indent.length);
    lines.push(startLine + index);
    text.push(line.slice(indent.length));
    offset += line.length + (endings[index]?.length ?? 0);
  }

  return { text: text.join("\n"), starts, lines };
}

/** Where the line holding `from` ends, at any line ending, or `fallback`. */
function lineEndFrom(source: string, from: number, fallback: number): number {
  const match = /\r\n|\r|\n/u.exec(source.slice(from));
  return match ? from + match.index : fallback;
}
