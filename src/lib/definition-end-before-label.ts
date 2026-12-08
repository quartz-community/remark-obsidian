import type { Root } from "mdast";
import type { Node } from "unist";
import { visitParents } from "./visit.js";
import { visit } from "./visit.js";
import { splitLines } from "./line-map.js";

/**
 * A footnote or link label starting a line, which is what E1 calls "another label". The label
 * holds something other than whitespace: `[]:`, `[ ]:` and `[^]:` label nothing, and Obsidian
 * (`legacy`) carries a definition over them as text. Matching them ended the definition on the
 * line above while its lazy text ran on (`[^a]: x` / `[]:`, a `structure` census family).
 * A link label ends one only as a link definition, with a destination: `[^a]: x` / `[a]:`
 * holds `[a]:` as text in `legacy`, where `[a]: u` ends it (623 `pool` census seeds).
 */
const LABEL =
  /^\[(?:\^(?=[^\]\s])[^\]]*\]:|(?!\^)(?=[^\]]*[^\]\s])[^\]]*\]:[ \t]*\S)/u;
/**
 * A run of quote markers, each consuming at most one following SPACE -- never a tab.
 *
 * A tab after the marker puts the line's content four columns in, where it is indented code,
 * so whatever follows is not a block opener. 30 probes, six separators by five openers:
 *
 *     sep      marker     label      deeper     heading    fence
 *     `⟨1sp⟩`  0..0|0..0  0..0|0..0  0..0|0..0  0..0|0..0  0..0|0..0
 *     `⇥`      0..1|0..0  0..1|0..0  0..1|0..0  0..1|0..1  0..1|0..1
 *     `⟨2sp⟩`  0..0|0..0  ... every space separator agrees ...
 *
 * Obsidian EXTENDS the definition over a tab-separated marker or label where this pass ended
 * it, and the heading and fence columns agreeing are the controls. Consuming `[ \t]?` here
 * made `>⇥- item` strip to `- item`, which the opener test then matched -- so the shipped rule
 * was ending a definition that Obsidian carries on. Found as the largest cluster of the
 * `def-span-shorter` shrink, 34 forms over 36 documents.
 */
const QUOTE_PREFIX = /^[ \t]*(?:> ?)+/u;

/**
 * The line past its whole run of quote markers, as `QUOTE_PREFIX` strips it, with a nested marker
 * up to three spaces in counted as one, as CommonMark has it: `>    >$a$` (two quotes, the second
 * under an item's indent) is `$a$`, where the regex stopped at the second `>` and read it as a
 * quoted opener.
 */
function stripQuotes(line: string): string {
  let rest = line.replace(QUOTE_PREFIX, "");
  if (rest === line) return line;
  for (
    let gap = /^ {1,3}(?=>)/u.exec(rest);
    gap;
    gap = /^ {1,3}(?=>)/u.exec(rest)
  ) {
    rest = rest.slice(gap[0].length).replace(QUOTE_PREFIX, "");
  }
  return rest;
}

/** How many quote markers a line opens with, each consuming at most one following space. */
function quoteDepth(line: string): number {
  let rest = line.replace(/^[ \t]+/u, "");
  let depth = 0;
  while (rest.startsWith(">")) {
    depth += 1;
    rest = rest.slice(1);
    if (rest.startsWith(" ") || rest.startsWith("\t")) rest = rest.slice(1);
    // A nested marker may sit up to three spaces in, as CommonMark has it: `>>  >[^a]:` is three
    // deep. Counted as two, a line below at its real depth read as DEEPER and ended the
    // definition on its first line (a `structure` census seed).
    const gap = /^ {1,3}(?=>)/u.exec(rest);
    if (gap) rest = rest.slice(gap[0].length);
  }
  return depth;
}
/**
 * A quoted line whose content opens a new block: a list marker, a footnote label, or a `>`.
 *
 * Scored `better 5 / worse 0` on top of the marker-and-label rule and worth +7 referee
 * documents, so the same rule reaching one more opener rather than a new one.
 *
 * NOTE that this does NOT catch a nested quote, and making it do so was measured and refused.
 * The prefix strip above consumes the whole marker run, so `> > deep` becomes `deep` and opens
 * nothing -- the probe that suggested the `>` never fires. Comparing at the definition's own
 * quote DEPTH instead, so a deeper line ends it, gains that one probe and costs 62 referee
 * documents and a corpus case. The `>` earns its place on other shapes entirely.
 */
const QUOTED_BLOCK_OPENER =
  /^ {0,3}(?:(?:[-*+]|\d{1,9}[.)])[ \t]|\[\^[^\]\s][^\]]*\]:|>)/u;

/**
 * An ordered marker that CANNOT interrupt, so it opens nothing and the definition carries on.
 *
 * CommonMark lets an ordered item interrupt a paragraph only at 1, which `container-lazy.ts`
 * already records for a callout -- `2.` could not have opened a list there either. The same
 * principle, reaching a definition inside a quote, and a 24-cell grid says it is ONLY that
 * host: three hosts against eight followers, with the definition's end line as the cell.
 *
 *              1. item   2. item  10. item   1) item   2) item   - item   * item   plain
 *     root           0         1         1         0         1        0        0       1
 *     quote          0      X1/0      X1/0         0      X1/0        0        0       1
 *     item           0         1         1         0         1        0        0       1
 *
 * Root and item agree on all eight; the quote diverges on exactly the three markers that
 * cannot interrupt. `1.` and `1)` can, and both bullets can, and all five of those already
 * agree -- which is what makes this the interrupt rule rather than a fact about ordered
 * markers.
 */
const CANNOT_INTERRUPT = /^ {0,3}(\d{1,9})[.)][ \t]/u;

/**
 * What follows a line's first `depth` quote markers (each with up to three spaces before it and
 * one space after), or `undefined` when the line holds fewer.
 */
function pastQuotes(line: string, depth: number): string | undefined {
  let rest = line;
  for (let level = 0; level < depth; level++) {
    const marker = /^ {0,3}> ?/u.exec(rest);
    if (!marker) return undefined;
    rest = rest.slice(marker[0].length);
  }
  return rest;
}

/** Nodes whose lines are their own text. */
const VERBATIM = new Set(["comment", "code", "math"]);

/** Whether `markdown` opens with a CommonMark link reference definition, read by `parse`. */
function isLinkDefinition(
  markdown: string,
  parse: (markdown: string) => Root,
): boolean {
  return parse(markdown).children[0]?.type === "definition";
}

/** Four columns of indentation: the definition's own content, never a block at its level. */
const INDENTED = /^(?: {4}| {0,3}\t)/u;

interface Point {
  line: number;
  column: number;
  offset?: number;
}

/**
 * A definition ends before a column-0 label line.
 *
 * E1 lists what ends a definition's text and "another label" is on it. Classifying the SURPLUS
 * line over all 113 `def-end+1` entries -- the line we absorb and Obsidian does not -- shows
 * how much of that family it accounts for:
 *
 *     39  text          lazy continuation, correct to absorb per E1
 *     38  definition    E1: another label ENDS a definition
 *     30  bullet        E1: list items end it
 *     10  heading       E1: ATX headings end it
 *      7  comment       D5: `%%` is lazy text, correct to absorb
 *      7  fence         E1: fences end it
 *
 * COLUMN 0 ONLY, which keeps it clear of the indentation argument: an indented label is the
 * definition's own content, and E1's enders are stated for a line that starts a block of its
 * own.
 *
 * THE ORPHANED CHILD IS THE REASON THIS WAS REFUSED TWICE, and it is solvable. In
 * `probes.json#388`, `[^9]: orphan` / `⟨4sp⟩<!--` / `[^1]: one` / `-->`, the first definition
 * ends on the label's own line and its indented `<!--` child extends into that line too, so
 * pulling the parent's end back alone leaves `child ENDS AFTER parent` for
 * `invariants.test.ts`. A guard that simply declined on that measured 0 gained and 0 lost --
 * the pass went inert. Clamping every descendant instead is the same descent discipline
 * `definition-math-absorb.ts` applies upward: a span is not corrected until every node on the
 * path is.
 *
 * AND THE TRADE IS SMALL AND REAL: referee 2 gained, 1 lost, agreement +1. The loss is
 * `broad-20261004.json#330`, where `["3",9,0,11]` matched the oracle and becomes
 * `["3",9,0,10]` -- an agreeing document, carried rather than hidden. It ships because
 * AGREEMENT RISES, which is the standard `definition-math-absorb.ts` set at 21 gained against
 * 10 lost; an earlier refusal here read `better/worse` instead and got the sign of the
 * decision wrong.
 */
export function definitionEndBeforeLabelTransform(
  tree: Root,
  source: string,
  // The processor's own parser: importing `mdast-util-from-markdown` bundled micromark into
  // `dist` a second time.
  parse: (markdown: string) => Root,
): void {
  if (source === "") return;

  // Lines and their endings as micromark counts them, `\r` and `\r\n` too.
  const { lines, endings } = splitLines(source);
  const lineOffsets: number[] = [];
  for (let at = 0, offset = 0; at < lines.length; at++) {
    lineOffsets.push(offset);
    offset += (lines[at] ?? "").length + (endings[at]?.length ?? 1);
  }
  visitParents(tree, "footnoteDefinition", (node: Node, ancestors: Node[]) => {
    const start = node.position?.start;
    const end = node.position?.end;
    if (!start || !end) return;

    // Its quotes, from the tree as well as its line: the line's count stops at a list marker, so
    // a definition in a quote in an item in a quote (`>2) >[^a]:a`) counted one, and its next
    // line (`>    >$a$`), two, read as DEEPER and ended it (a `structure` census seed).
    const quotes = ancestors.filter(
      (ancestor) =>
        ancestor.type === "blockquote" ||
        (ancestor.type as string) === "callout",
    ).length;
    // Only where the line counts a quote of its own: a line opening with a list marker or a label
    // counts none, which keeps the "deeper" rule below off, as it always was there (`0. >[^a]:a` /
    // `·······>>`; the ancestors alone ended four `structure` seeds' definitions that way).
    const lineDepth = quoteDepth(lines[start.line - 1] ?? "");
    const ownDepth = lineDepth > 0 ? Math.max(lineDepth, quotes) : 0;
    // Spans a line inside of which is that node's own text, never a block of the definition's:
    // `[^a]:- a` / `%%` / `[^a]:-` holds the label in an unclosed comment, and ending the
    // definition there left the comment's parsed body past its end (`pool` census seeds).
    const verbatim: Array<[number, number]> = [];
    visit(node, (inner: Node) => {
      if (!VERBATIM.has(inner.type)) return;
      const from = inner.position?.start?.offset;
      const to = inner.position?.end?.offset;
      if (from !== undefined && to !== undefined) verbatim.push([from, to]);
    });
    for (let line = start.line; line < end.line; line++) {
      const text = lines[line] ?? "";
      const lineStart = lineOffsets[line] ?? 0;
      if (verbatim.some(([from, to]) => from < lineStart && lineStart < to)) {
        continue;
      }
      // A QUOTED line ends it too, and on a WIDER set of openers.
      //
      // Fourteen probes on quoted-definition extent, eleven agreeing. We already end a quoted
      // definition at a quoted heading and a quoted fence; the gap is the other two block
      // openers, and the agreeing probes are what make this one rule rather than two
      // exceptions:
      //
      //     "> [^1]: def" / "> # head"      obs 0..0   ours 0..0   already right
      //     "> [^1]: def" / "> ```"         obs 0..0   ours 0..0   already right
      //     "> [^1]: def" / "> - item"      obs 0..0   ours 0..1   this
      //     "> [^1]: def" / "> [^2]: two"   obs 0..0   ours 0..1   this
      //
      // Scored `better 34 / worse 10` for +22 referee documents. Excluding callouts is a
      // derived narrowing -- a callout is a distinct node type with its own extent rules --
      // and it was MEASURED AND REFUSED at 21/5 for +15: the exclusion halves the losses and
      // costs thirteen gains, so the callout cases belong in the rule.
      const inner = stripQuotes(text);
      // Indented four columns past the definition's own quote markers, the line is the
      // definition's content -- a quote INSIDE it (`[^1]:` / `····> - x`), which the strip above
      // read as a quoted opener at the definition's level, ending it on its first line while its
      // children ran on: `strict` spans past their parent, 83% of the `structure` census.
      // And a LAZY line -- one without the definition's quote markers -- indented four columns is
      // paragraph text, which opens no quote however many `>` follow (`>[^a]:a` / `····>>`).
      const own = pastQuotes(text, ownDepth);
      if (INDENTED.test(own ?? text)) continue;
      if (inner !== text) {
        // A line DEEPER than the definition's own quote ends it, ADDITIVELY -- every other
        // line keeps the behaviour below unchanged.
        //
        // The prefix strip consumes the whole marker run, so `> > quoted` becomes `quoted` and
        // opens nothing: the biggest cluster of the `def-span-longer` shrink, 43 forms over 44
        // documents, is exactly these depth transitions. REPLACING the strip with a depth
        // comparison -- deeper ends, shallower continues, equal tests the opener -- costs 62
        // referee documents and a corpus case. Adding only the deeper branch scores
        // `better 20 / worse 1` for +12, which isolates the damage to the other two branches.
        // `ownDepth > 0` is load-bearing and was omitted once. A ROOT definition has depth 0,
        // so without it every quoted line below one counts as "deeper" and ends it -- which is
        // not the rule and costs the same 62 documents the replacement version did. The
        // candidate carried the guard; the first transcription of it into this pass did not,
        // and the two measured identically wrong.
        const deeper = ownDepth > 0 && quoteDepth(text) > ownDepth;
        // An ordered marker that cannot interrupt opens nothing, so it is not an ender --
        // see `CANNOT_INTERRUPT` above for the grid.
        const start = CANNOT_INTERRUPT.exec(inner);
        if (start && Number(start[1]) !== 1) continue;
        if (!deeper && !QUOTED_BLOCK_OPENER.test(inner)) continue;
      } else {
        // An INDENTED label is content, not an ender.
        if (/^[ \t]/u.test(text)) continue;
        if (!LABEL.test(text)) continue;
        // A link label ends it only as a link definition, which CommonMark decides: `[a]:a⇥#a`
        // is text, since no title opens with `#` (its tag then lay past the clamped end, 5 `pool`
        // census seeds once this pass counted lines at `\r`).
        if (
          !text.startsWith("[^") &&
          !isLinkDefinition(lines.slice(line, end.line).join("\n"), parse)
        ) {
          continue;
        }
      }

      const offset = lineOffsets[line - 1] ?? 0;
      const previous = lines[line - 1] ?? "";
      const reach: Point = {
        line,
        column: previous.length + 1,
        offset: offset + previous.length,
      };
      if ((end.offset ?? 0) <= (reach.offset ?? 0)) break;
      // A text node starting past the reach is the label line read as the definition's own text
      // (`[^a]:- a` / `[==a==]:a`, a lazy line of the item's paragraph): no clamp can place it.
      // Nor an empty container: `>>[^a]:a` / `[1]:a` / `>>⇥⇥>` holds a quote with no children
      // at 19, which stayed past the clamped end at 8 (`structure` census seeds, strict).
      let orphans = false;
      visit(node, (inner: Node) => {
        if (
          (inner.position?.start?.offset ?? 0) > (reach.offset ?? 0) &&
          (!("children" in inner) ||
            (inner as { children: unknown[] }).children.length === 0)
        ) {
          orphans = true;
        }
      });
      if (orphans) break;

      node.position!.end = { ...reach };
      visit(node, (inner: Node) => {
        const at = inner.position?.end;
        if (!at) return;
        // A descendant that STARTS past the new reach cannot be clamped to it: pulling its end
        // back to a point before its own start makes `start > end`, which is impossible rather
        // than merely wrong, and `legacy` promises offsets consumers splice by. Such a node lies
        // wholly outside the definition's new extent, so its own span is still the honest one --
        // leaving it trades an impossible position for a child-escaping-parent, which
        // `invariants.test.ts` records as a ceiling rather than asserting away.
        const from = inner.position?.start?.offset ?? 0;
        if (from > (reach.offset ?? 0)) return;
        if ((at.offset ?? 0) > (reach.offset ?? 0)) {
          inner.position!.end = { ...reach };
        }
      });
      break;
    }
  });
}
