/// <reference types="remark-parse" />
/// <reference types="remark-stringify" />

import { decodeString } from "micromark-util-decode-string";
import type { Options as ToMarkdownOptions } from "mdast-util-to-markdown";
import { legacyDefaults, parseLegacy8 } from "./rp8/adapt.js";
import type { Node, Position } from "unist";
import type { Root, RootContent } from "mdast";
import type { Processor } from "unified";
import { SKIP, visit } from "./lib/visit.js";
import { commentHoistTransform } from "./lib/comment-hoist.js";
import { commentDefinitionExtentTransform } from "./lib/comment-definition-extent.js";
import { commentInDefinitionTransform } from "./lib/comment-in-definition.js";
import { definitionLazySplitTransform } from "./lib/definition-lazy-split.js";
import { quoteCommentLazyTransform } from "./lib/quote-comment-lazy.js";
import { itemCommentLazyTransform } from "./lib/item-comment-lazy.js";
import { doubledFootnoteOpenerTransform } from "./lib/doubled-footnote-opener.js";
import { definitionNestedLabelTransform } from "./lib/definition-nested-label.js";
import { definitionMathAbsorbTransform } from "./lib/definition-math-absorb.js";
import { definitionEndBeforeLabelTransform } from "./lib/definition-end-before-label.js";
import {
  recordReferenceForms,
  spelledLabelTransform,
} from "./lib/spelled-label.js";
import { tagAgainstTextTransform } from "./lib/tag-against-text.js";
import { colourMarkerTagTransform } from "./lib/colour-marker.js";
import { wikilinkAfterLabelTransform } from "./lib/wikilink-after-label.js";
import { footnoteAfterLabelTransform } from "./lib/footnote-after-label.js";
import {
  inlineFootnoteInertKeepTransform,
  inlineFootnoteInertTransform,
} from "./lib/inline-footnote-inert.js";

import "./lib/types.js";

import { wikilinkSyntax } from "./lib/syntax/wikilink.js";
import { highlightSyntax } from "./lib/syntax/highlight.js";
import { commentSyntax } from "./lib/syntax/comment.js";
import { tagSyntax } from "./lib/syntax/tag.js";
import { inlineFootnoteSyntax } from "./lib/syntax/inline-footnote.js";
import { obsidianFootnoteSyntax } from "./lib/syntax/footnote.js";

import { wikilinkFromMarkdown } from "./lib/mdast/wikilink.js";
import { highlightFromMarkdown } from "./lib/mdast/highlight.js";
import { commentFromMarkdown } from "./lib/mdast/comment.js";
import { tagFromMarkdown } from "./lib/mdast/tag.js";
import { inlineFootnoteFromMarkdown } from "./lib/mdast/inline-footnote.js";
import { wikilinkToMarkdown } from "./lib/mdast/wikilink-to-markdown.js";
import { breakToMarkdown } from "./lib/mdast/break-to-markdown.js";
import {
  FORMULA_CLOSE,
  FORMULA_OPEN,
  highlightToMarkdown,
} from "./lib/mdast/highlight-to-markdown.js";
import { calloutToMarkdown } from "./lib/mdast/callout-to-markdown.js";
import { commentToMarkdown } from "./lib/mdast/comment-to-markdown.js";
import { footnoteIdentifierTransform } from "./lib/footnote-identifier.js";
import { tagToMarkdown } from "./lib/mdast/tag-to-markdown.js";
import { inlineFootnoteToMarkdown } from "./lib/mdast/inline-footnote-to-markdown.js";
import {
  footnoteDefinitionToMarkdown,
  footnoteReferenceToMarkdown,
} from "./lib/mdast/footnote-reference-to-markdown.js";
import {
  customTaskCharTransform,
  taskBoxLineEndingTransform,
} from "./lib/task-char.js";
import { obsidianReadingTransform } from "./lib/obsidian-reading.js";
import { mathDisplayTransform } from "./lib/math-display.js";
import { mathFenceTransform } from "./lib/math-fence.js";
import { bareFootnoteRefTransform } from "./lib/footnote-bare.js";
import { setextStartTransform } from "./lib/setext-start.js";
import { listItemExtentTransform } from "./lib/list-item-extent.js";
import { normalizePointsTransform } from "./lib/normalize-points.js";
import { mergeAdjacentTextTransform } from "./lib/merge-adjacent-text.js";
import { breakPositionsTransform } from "./lib/break-positions.js";
import { commentParseTransform } from "./lib/comment-parse.js";
import { footnoteCodeBlankLinesTransform } from "./lib/footnote-code-blank-lines.js";
import {
  ensureLineOffsets,
  lineOffsetsFromMarkdown,
} from "./lib/mdast/line-offsets.js";
import { mathMidlineTransform } from "./lib/math-midline.js";
import { countByteOrderMark } from "./lib/byte-order-mark.js";
import { calloutMarkerTransform } from "./lib/callout-marker.js";
import { restoreInlinePositionsTransform } from "./lib/restore-inline-positions.js";
import { checkWritten, ended } from "./lib/mdast/checked-writing.js";
import { codeFenceToMarkdown } from "./lib/mdast/code-fence-to-markdown.js";
import {
  attentionToMarkdown,
  flippedAttention,
} from "./lib/mdast/attention-to-markdown.js";
import {
  placeVerbatim,
  recordFormulaSpellings,
  spelledParagraphs,
  spelledParagraphToMarkdown,
} from "./lib/mdast/formula-spelling.js";
import { emptyDeleteToMarkdown } from "./lib/mdast/empty-delete-to-markdown.js";
import { autolinkLiteralToMarkdown } from "./lib/mdast/autolink-literal-to-markdown.js";
import { quoteBeforeLazyToMarkdown } from "./lib/mdast/quote-before-lazy-to-markdown.js";
import { htmlTailToMarkdown } from "./lib/mdast/html-tail-to-markdown.js";
import { respelledToMarkdown } from "./lib/mdast/respelled-to-markdown.js";
import { linkReferenceToMarkdown } from "./lib/mdast/link-reference-to-markdown.js";
import { frontmatterTailTransform } from "./lib/frontmatter-tail.js";
import { frontmatterUnclosedTransform } from "./lib/frontmatter-unclosed.js";
import { frontmatterExactOpenerTransform } from "./lib/frontmatter-exact-opener.js";
import { calloutTransform, syncCalloutTitlesTransform } from "./lib/callout.js";
import { edgeRun } from "./lib/edge-run.js";
import { adjacentIndentedCodeTransform } from "./lib/adjacent-indented-code.js";
import { commentTailTransform } from "./lib/comment-tail.js";
import {
  definitionContinuationTransform,
  definitionLazyTransform,
} from "./lib/definition-continuation.js";
import { taskCharToMarkdown } from "./lib/mdast/task-char-to-markdown.js";
import { taskCheckOutsideItemFromMarkdown } from "./lib/mdast/task-check-outside-item.js";
import { textToMarkdown } from "./lib/mdast/text-to-markdown.js";

import { math as mathSyntax } from "micromark-extension-math";
import { mathTextSyntax } from "./lib/syntax/math-text.js";
import { mathFromMarkdown, mathToMarkdown } from "mdast-util-math";
import { frontmatter as frontmatterSyntax } from "micromark-extension-frontmatter";
import {
  frontmatterFromMarkdown,
  frontmatterToMarkdown,
} from "mdast-util-frontmatter";

/**
 * How deep the transform chain may re-enter itself through `reparse`.
 *
 * Genuine nesting shrinks the fragment each time, so a handful of levels is more
 * than real documents reach; the bound exists only to stop a pass that hands back
 * the text it was given from recursing forever.
 */
const MAX_REPARSE_DEPTH = 8;

/** Marker element a kept comment renders as, which `rehype-obsidian` removes. */
export const COMMENT_ELEMENT = "obsidian-comment";

export interface RemarkObsidianOptions {
  /** Defaults to `legacy`. See {@link RemarkObsidianPreset}. */
  preset?: RemarkObsidianPreset;
  wikilinks?: boolean;
  highlights?: boolean;
  comments?: boolean;
  tags?: boolean;
  /**
   * Read any one character between a task's brackets as a checkbox, completed unless it is a
   * space: `- [-]`, `- [?]` and `- [>]` are tasks, with the character kept as `data.taskChar`.
   * Obsidian documents this ("You can use any character inside the brackets to mark it as
   * complete"), so it is on under both presets; off, only GFM's `[ ]` and `[x]` are boxes.
   */
  customTaskChars?: boolean;
  math?: boolean;
  /**
   * Parse a leading `---` block as YAML frontmatter. On by default because
   * Obsidian always does, and leaving it off is not neutral: the `---` becomes a
   * thematic break or setext heading and the YAML body leaks into the document as
   * a list, so everything downstream sees blocks that are not there. Turn it off
   * only when something earlier in the pipeline has already consumed it.
   */
  frontmatter?: boolean;
  /**
   * Keep `comment` nodes in the tree instead of deleting them, so a consumer can
   * see where `%%` comments are. A linter needs that, and it is what lets a
   * block-level view report a comment at all.
   *
   * The body is still never rendered: each kept node carries `data.hChildren: []`,
   * which makes `mdast-util-to-hast` emit an empty `<obsidian-comment>` element
   * instead of its default for an unknown node with a `value` — a text node
   * holding the comment body. `rehype-obsidian` removes the empty element; a chain
   * without it shows a stray empty tag, never the comment text.
   */
  keepComments?: boolean;

  /**
   * Parse a kept comment's body into `children`, beside the `value` it already
   * carries. Obsidian indexes what a comment contains without rendering it, so
   * a reference written inside one is live to `metadataCache` while nothing in
   * the document shows it; this is what lets a consumer find and place an edit
   * on such a node instead of re-scanning a string.
   *
   * Additive: `value` is untouched and the serialiser still writes from it, so
   * round-tripping is unchanged. Needs `keepComments`, since there is no node
   * to parse into otherwise.
   */
  parseComments?: boolean;

  /**
   * Record `remark-parse@8`'s `offset` table on the root as
   * `data.lineOffsets`: how many characters each line's containers consume,
   * keyed by one-based line number, with a line no container owns absent.
   *
   * It is what converts a column inside a stripped line back into a column in
   * the file, and no node position carries it for a continuation line -- `> b`
   * below `> a` re-states the prefix without starting a node. Obsidian's own
   * parser keeps the same table, so reproducing its reported columns needs it.
   */
  lineOffsets?: boolean;
  /**
   * Record on the root as `data.readsPastEnd` whether a top-level link definition would read
   * differently with more lines after the end of this text, for a caller parsing a note in parts.
   * remark-parse 8 reads a definition past blank lines, so `[foo]: /url` alone is a definition
   * and above `'tit` and a blank line is a paragraph.
   *
   * `false` is a promise only for a part cut at one of the whole note's block boundaries and read
   * with its next line attached, ending where that line starts a top-level block: then the part
   * reads as that stretch of the note does (held over the corpus and generated documents in
   * `reads-past-end.test.ts`). Read without its next line, a part can differ with the signal
   * `false` (`> [!note] t` over `2) b` or `---`).
   *
   * It speaks for link definitions at a part's end, nothing else. Frontmatter reads to its closer
   * too, an `<a>` opened above a part's start changes what the part reads, and a part's references
   * depend on definitions outside it: those stay with the caller.
   *
   * `legacy` only, and absent under `strict`. A CommonMark definition stops at a blank line, but
   * `strict` reads other blocks differently when cut, so a constant `false` would promise too much.
   */
  readsPastEnd?: boolean;
  /**
   * Strip the delimiters from a footnote reference nothing defines, so `see [^x]`
   * reads `see x` as Obsidian renders it. GFM keeps an unmatched reference literal,
   * so this is a deliberate divergence from the spec in favour of matching the app.
   */
  bareFootnoteRefs?: boolean;
  /**
   * Keep a link or image reference whose label this parse found no definition for as a
   * `linkReference` or `imageReference` with `data: { defined: false }`, rather than the text
   * it reads as by default: `[a] b` holds a reference to `a`, not the text `[a] b`.
   *
   * For a consumer parsing part of a note, or a table cell alone, where the definition may be
   * somewhere this parse never saw. Whether one is really a link is for the consumer to decide
   * against the labels it knows, by `label` with case and runs of whitespace folded: Obsidian does
   * not trim a label, so `[ a ]` is not `[a]`, where `identifier` trims.
   *
   * A chain that renders should leave it off. `mdast-util-to-hast` resolves by `identifier`, so
   * `[ a ]` over `[a]: /url` becomes a link. An unclosed `[` the reader takes into a shortcut
   * reference (`[a][ b`) is given back as a text sibling, so it still renders.
   *
   * Link and image references only: an undefined `[^x]` stays text unless `bareFootnoteRefs` is
   * on, as without this option.
   *
   * `legacy` only, and does nothing under `strict`. remark-parse 8 reads a reference whatever
   * defines it. micromark reads none, and read back from the text, some are references the note
   * with that label defined does not hold (`x ^[^[note] y`).
   */
  keepUndefinedReferences?: boolean;
  /** Parse Obsidian's `^[body]` inline footnote, which GFM has no form for. */
  inlineFootnotes?: boolean;
  /**
   * Keep a footnote reference inside an inline footnote as a `footnoteReference` with
   * `data: { inert: true }`, rather than the text it reads as by default. Obsidian reads no
   * reference there, so the node refers to nothing; it is for a consumer that needs to see one,
   * a linter reserving a name, say, without re-scanning the text. Like `parseComments`, which
   * does this for `%%`. Needs `inlineFootnotes`.
   *
   * For a chain that reads the tree. `mdast-util-to-hast` renders every `footnoteReference` as a
   * live call, so a chain that renders should leave this off.
   */
  inertFootnoteRefs?: boolean;
  /**
   * Promote `> [!type] Title` blockquotes into `callout` nodes. Obsidian reports
   * these as their own block type, so a blockquote here is a divergence rather
   * than a neutral choice.
   */
  callouts?: boolean;

  /**
   * Convert a soft line ending into a positioned `break`, so `remark-breaks` has
   * nothing left to do.
   *
   * That package is four lines which throw positions away: `newlineToBreak` is
   * `findAndReplace(tree, [/\r?\n|\r/g, replace])`, `replace` returns a bare
   * `{type: "break"}`, and `findAndReplace` rebuilds the surrounding text without
   * positions either. Doing the same conversion first leaves its regular expression
   * nothing to match, so the tree is identical and every node keeps its place.
   *
   * On by default, because this package is built for a chain that includes
   * `remark-breaks` and is ordered before it. Turn it off for a chain that has no
   * `remark-breaks`, where a soft line ending is not a `break` at all.
   */
  positionedBreaks?: boolean;
  /**
   * Write a line break as a trailing backslash rather than a newline.
   *
   * Off by default, because this package is built for a chain that includes
   * `remark-breaks`, where every soft line ending becomes a `break` and a
   * newline writes it back unchanged. Turn it on when your chain has no
   * `remark-breaks` and a `break` really is a hard break.
   */
  escapedLineBreaks?: boolean;
  /**
   * Count a leading byte order mark in every position and in `data.lineOffsets`, so an offset
   * indexes the string that was parsed, and read the rest as if the mark were not there.
   *
   * Off by default, because Obsidian's `metadataCache` leaves the mark out: its offsets and
   * first-line columns are one short of the editor's, and off is what the parity gates measure.
   * Turn it on to edit the string by position.
   */
  bomOffsets?: boolean;
  /**
   * When formatting, read the written text back and, where it does not read as the tree that was
   * written, respell one or two punctuation characters until it does.
   *
   * On by default. Output that already reads back right is unchanged, so this only ever replaces
   * a formatting that would have changed the document's words or structure; the cost is one extra
   * parse per format, and a search only where the plain output fails. Turn it off to get the
   * plain writer's output.
   */
  checkedWriting?: boolean;
}

/**
 * Which body of behaviour to follow where Obsidian and CommonMark disagree.
 *
 * `legacy` reproduces Obsidian, which is what an Obsidian plugin or a Quartz site
 * rendering a vault needs: the whole point is that the output matches what the
 * author saw in the app. It is the default, and it is every option at the value the
 * parity corpus is measured against.
 *
 * `strict` keeps Obsidian's *syntax* -- wikilinks, embeds, callouts, tags, `%%`
 * comments, `==highlights==`, `$math$`, frontmatter -- while parsing everything
 * CommonMark and GFM already define the way they define it. That is what a consumer
 * outside Obsidian usually wants: Obsidian's extensions are the reason to use this
 * package, but its emphasis, list, entity, autolink, code-span, html-block and
 * link-label divergences are bugs it inherited from `remark-parse@8` and has not
 * fixed, and reproducing them off-platform helps nobody.
 *
 * In short, `strict` is what Obsidian INTENDS -- the CommonMark, GFM and LaTeX it says it
 * supports, plus the syntax it documents adding -- and `legacy` is what it DELIVERS. `legacy`
 * parses with remark-parse 8, the parser Obsidian forks; `strict` parses with micromark, as
 * `remark-parse` does. The feature options below work under both, and an explicit one always
 * wins over the preset's value for it.
 */
export type RemarkObsidianPreset = "legacy" | "strict";

/** Every behaviour flag, with the preset selector itself excluded. */
export type RemarkObsidianFlags = Required<
  Omit<RemarkObsidianOptions, "preset">
>;

/**
 * Where `strict` differs from `legacy` in a feature option: behaviour Obsidian DELIVERS that the
 * standards it claims -- CommonMark, GFM and LaTeX -- do not describe. Obsidian's documented
 * syntax (task boxes with any character, wikilinks, callouts, ...) stays on.
 */
const STRICT_OVERRIDES: Partial<RemarkObsidianFlags> = {
  // GFM leaves an undefined `[^x]` literal; stripping its delimiters is Obsidian
  // rendering, not parsing.
  bareFootnoteRefs: false,
  // A soft line ending is not a break in CommonMark.
  positionedBreaks: false,
};

const PRESETS: Record<RemarkObsidianPreset, Partial<RemarkObsidianFlags>> = {
  legacy: {},
  strict: STRICT_OVERRIDES,
};

const defaultOptions: RemarkObsidianFlags = {
  ...legacyDefaults,
  readsPastEnd: false,
  escapedLineBreaks: false,
  bomOffsets: false,
  checkedWriting: true,
};

/**
 * `mdast-util-math`'s writer, with display inline math kept display.
 *
 * It writes every `inlineMath` with a single-dollar fence, so `$$x$$` came back as `$x$` and
 * stopped being display math -- and under remark-parse 8 a padded `$ \nx\n $` is no math at
 * all, so the formula became text on the first format. A node `mathDisplayTransform` marked
 * display is written with the double-dollar writer instead.
 */
function displayAwareMathToMarkdown(
  strict: boolean,
  parse: (markdown: string) => Root,
): ToMarkdownOptions {
  const single = mathToMarkdown();
  const double = mathToMarkdown({ singleDollarTextMath: false });
  const inline = single.handlers!.inlineMath!;
  const display = double.handlers!.inlineMath!;
  // A line of a formula's value that would open a block once written: a setext underline, a
  // thematic break, a quote, a comment or a `$$` block, within three columns. Four make none and
  // continue the paragraph, under both presets.
  const blockSafeLines = (value: string) =>
    value.replace(
      /(\r\n?|\n)[ \t]{0,3}(?=(?:(?:=+[ \t]*|-+[ \t]*|[*_-](?:[ \t]*[*_-]){2,}[ \t]*)(?:[\r\n]|$)|>|%%|\$\$))/gu,
      "$1    ",
    );
  const write = ((node, parent, state, info) => {
    const isDisplay =
      (node as { data?: { display?: boolean } }).data?.display === true;
    const fence = isDisplay ? "$$" : "$";
    // Empty, a formula is only ever read from `$$$$`: `$$` alone is text under both presets.
    if (node.value === "") return "$$$$";
    // A single `$` before or after whitespace neither opens nor closes, so a formula padded with
    // whitespace -- read from `$$⇥x$$` -- needs the double fence back. Not one holding a line
    // ending, which `$` delimits (below): `$$` and a line ending open a display block.
    if (
      fence === "$" &&
      /^\s|\s$/u.test(node.value) &&
      !/[$\r\n]/u.test(node.value)
    ) {
      return `$$${node.value}$$`;
    }
    // A line inside the formula that would read as a setext underline or a thematic break once
    // written under a quote's prefix: the lazy `====` in `> $x` / `====` / `> $[l` became one
    // (found by `fuzz/invariant-sweep.ts`). That line is joined to the one above with a space,
    // as the upstream writer writes every line ending; the rest keep theirs.
    // And a line whose `$` follows a tab: the line did not open a math block, so its
    // indent was four columns at least, but a tab written after a container's prefix reaches only
    // the next tab stop: `>$` / `⇥·$$` (lazy, five columns) was written `> ⇥·$$`, three, where
    // `$$` opens a block (a `structure` census family). Four spaces hold four columns anywhere.
    // Indented four columns rather than joined to the line above: joined, a line opening the
    // formula (`$` / `=$`, value `\n=`) came back `$ =$`, and a `$` before a space opens nothing.
    // Four columns make no underline or break, and continue the paragraph, under both presets.
    // Nor a last line of `$` alone, which the closing `$` joins into a `$$` (`>$` / `·$$2$$` /
    // `>$$`, value `\n·$`, came back a math block: census examples).
    // Nor a table's delimiter row: `>$||` / `-|-` / `$` (the row lazy, so no table) was written
    // with the row behind `> `, a table (`strict` census examples).
    // A tab anywhere in a line's indent is written as four spaces, not only before a `$`: a lazy
    // `⇥>` in `>$` / `⇥>$` was written `> ⇥>`, where `>` opened a quote (a `structure` census
    // family). So is a line opening a quote, a comment or a `$$` block within three columns:
    // its formula lost the columns of a tab an item's indent split, which the value no longer
    // holds (`+ $` / `⇥··>$` holds `\n··>`; about 10 `structure` census seeds).
    const quoted = state.stack.includes("blockquote");
    const value = blockSafeLines(node.value)
      // `strict` only: remark-parse 8 reads a delimiter row four columns in as one still, so
      // `$|` / `|-` / `$` written with the row indented came back a table (census seeds).
      .replace(
        /(\r\n?|\n)([^\r\n]*)/gu,
        (match: string, ending: string, line: string) =>
          strict &&
          line.includes("|") &&
          line.includes("-") &&
          /^[ \t]{0,3}[|:-][|: \t-]*$/u.test(line)
            ? `${ending}    ${line.trimStart()}`
            : match,
      )
      .replace(/(\r\n?|\n)[ \t]{0,3}(?=\$$)/u, "$1    ")
      .replace(
        /(\r\n?|\n)([ \t]+)/gu,
        (
          match: string,
          ending: string,
          indent: string,
          offset: number,
          whole: string,
        ) =>
          // Not in a formula of whitespace alone, whose spaces both presets trim a column of
          // each format where its tabs settled (structure seed 2211): left by decision. Nor on
          // a last line of whitespace alone, the closer's indent: `strict` closes `$a` / `⇥$`
          // after a tab and not after spaces (mutant and structure census seeds).
          // That is the `$` fence's: a `$$` closer after a tab is written four columns in like
          // any line, since after `> ` the tab reaches three and `$$` opened a block there
          // (`>a$$a` / `⇥$$`, `pool` census seeds).
          // Only an indent of tabs alone: spaces before it lose a column each format inside a
          // definition in a list item, where a tab settles (structure seed 2211).
          // And only under a quote: elsewhere the tab is what `strict` reads, and four spaces lost
          // the formula's opening line ending (`a$$` / `a` / `⇥$$`, `pool` census seeds).
          offset + match.length === whole.length
            ? fence === "$" || !quoted || !/^\t+$/u.test(indent)
              ? ending + indent
              : ending + indent.replaceAll("\t", "    ")
            : node.value.trim() === ""
              ? ending + indent
              : ending + indent.replaceAll("\t", "    "),
      );
    // Padded where both ends hold whitespace, as below, for a formula holding a `$` too: the
    // default handler wrote `a$$ $ $$` for ` $ `, which reads back `$` (a `structure` census
    // family; `a$$   a$a   $$` lost a space each end every format). Not where a `$$` inside
    // would close it early.
    if (
      fence === "$$" &&
      value.trim() !== "" &&
      /^[ \t]/u.test(value) &&
      /[ \t]$/u.test(value) &&
      !value.includes("$$")
    ) {
      return `$$ ${value} $$`;
    }
    // Padded where its last line holds one to three columns of whitespace, as one holding no `$`
    // is below, for a `strict` formula holding a `$` but no `$$`, which a single `$` cannot
    // close: unpadded, `2$$]` / `[^2]: $ c` / `   $$` / `.` put the closer three columns in with
    // a line after it, a block fence in Obsidian and `strict` alike (1.15.0, live; the source's
    // closer was a lazy line four columns in, paragraph text). Structure seed 92504.
    if (
      strict &&
      fence === "$$" &&
      /[\r\n]/u.test(value) &&
      value.includes("$") &&
      !value.includes("$$") &&
      value.trim() !== "" &&
      /(?:\r\n?|\n)[ \t]{1,3}$/u.test(value)
    ) {
      return `$$ ${value} $$`;
    }
    if (escapedFenceOnly(value, fence)) return fence + value + fence;
    // A formula ending in a backslash would escape its own closer: `$$ \ $$` holds `\`, and
    // written `$$\$$` it read back as `$` and text (about 60 seeds of the million-seed
    // census). Padded, as the source was, it reads the same: both presets drop the padding.
    if (fence === "$$" && /(?<!\\)(?:\\\\)*\\$/u.test(value)) {
      return `$$ ${value} $$`;
    }
    // A line ending inside the formula is written as one, not as the space the upstream writer
    // turns it into: a formula opening on a line ending (`$` / `x$`) came back padded, `$ x$`,
    // which remark-parse 8 reads as no math at all (found by `fuzz/invariant-sweep.ts`).
    // `strict` strips one line ending at each end of a formula whose ends both hold whitespace,
    // as from a code span, so one over lines whose value opens or closes with a space or tab was
    // read from `$` / ` a` / `a` / `$`, and written `$ a` / `a$` it was text: a `$` before a space
    // opens nothing (a `structure` census family). The line endings go back, where neither end
    // is one already (a line ending after `$` opens fine). Only where an edge needs it: a value
    // opening with whitespace, or a last line of text ending in whitespace (`a\n⇥` closes as it
    // is). And only where the wrapped lines read as the formula: a whitespace-only last line
    // would be a blank line, a first line now opening its own (`* a`, `$$`, a fence) a block,
    // and a `$` against either fence a `$$` (each a mutant or grammar census seed).
    const lines = value.split(/\r\n?|\n/u);
    // A `$` that text before wrote joins no fence, since text writes it escaped: `~$` then `$` /
    // `1` / `$` is written `\~\$` + the formula (a census form). Only a `$` another node wrote
    // raw, a formula's fence, would make `$$`. `info.before` holds the last character only, so
    // the tree says which.
    const siblings = (parent as { children?: Node[] } | undefined)?.children;
    const previous = siblings?.[siblings.indexOf(node as never) - 1];
    const dollarBefore = info.before.endsWith("$") && previous?.type !== "text";
    if (
      strict &&
      fence === "$" &&
      lines.length > 1 &&
      !value.includes("$") &&
      value.trim() !== "" &&
      (/^[ \t]/u.test(value) || /\S[ \t]+$/u.test(value)) &&
      !/^[\r\n]|[\r\n]$/u.test(value) &&
      lines.at(-1)!.trim() !== "" &&
      !/^[ \t]*(?:[-*+#>`~$<=|%[_!:\\]|\d)/u.test(lines[0]!) &&
      !dollarBefore &&
      !info.after.startsWith("$")
    ) {
      return `$\n${value}\n$`;
    }
    // Under `strict` a `$` before a digit opens nothing (`$5 and $10`), so a formula opening with
    // one was read from `$` / `1` / `$`, and written `$1$` it was text (a mutant census
    // seed). The line endings go back unless its first line would open an ordered list.
    if (
      strict &&
      fence === "$" &&
      /^\d/u.test(value) &&
      !/^\d{1,9}[.)](?:[ \t]|$)/u.test(lines[0]!) &&
      !value.includes("$") &&
      !/[\r\n]$/u.test(value) &&
      lines.at(-1)!.trim() !== "" &&
      !dollarBefore &&
      !info.after.startsWith("$")
    ) {
      return `$\n${value}\n$`;
    }
    if (/[\r\n]/u.test(value) && !value.includes("$")) {
      // Padded where the formula's last line holds at most three columns of whitespace: its
      // closing `$$` would open a line there, which opens a math block (`a$$ a` / `····$$` holds
      // `a\n···`, written `a$$a` / `···$$`; a `structure` census family, both presets). And
      // where it both starts and ends with whitespace, which both presets drop one space of at
      // each end, as from a code span: unpadded, each format lost two (`a$$···` / `a····$$`).
      // Not a formula of whitespace alone, which keeps its padding as a code span does: padded,
      // `$$` / `$$a$` grew a space at each end every format. Nor one ending in a bare line
      // ending: its closing pad lands at a line start, where it is indentation, so legacy's
      // `1. a$$a` / `$$` (no block there, in a list item) grew `$$ a` every format. Under `strict`
      // "whitespace" is micromark's padding, spaces and line endings: a no-break space is data,
      // so `2$$····⍽` / `···$$$` lost a space at each end every format (the nightly sharded
      // sweep, seed 2246050).
      if (
        fence === "$$" &&
        (strict ? /[^ \t\r\n]/u.test(value) : value.trim() !== "") &&
        (/(?:\r\n?|\n)[ \t]{1,3}$/u.test(value) ||
          (/^[ \t]/u.test(value) && /[ \t]$/u.test(value)))
      ) {
        return `$$ ${value} $$`;
      }
      return fence + value + fence;
    }
    return (isDisplay ? display : inline)(node, parent, state, info);
  }) as typeof inline;
  // A `$$` at the start of a line opens a math block. A formula there was inline in the source
  // only through indentation the writer drops (`![` / `········$$y^2` / `····y^2$$`, found by
  // `fuzz/invariant-sweep.ts`), so it is written after an encoded space instead.
  const inlineMath = ((node, parent, state, info) => {
    let written = write(node, parent, state, info);
    // The checked writer's candidate (`checked-writing.ts`): the value between the fence it was
    // read with, whatever the rules below choose. They ask the reader with one character of
    // context, which cannot see a last-line `$$` decided by the text after it (`$$$\$$` /
    // `$$a$`, strict, wrote a `$$$` fence that grew every format).
    if (flippedAttention.has(node)) {
      const fence =
        (node as { data?: { display?: boolean } }).data?.display === true
          ? "$$"
          : "$";
      // Padded where the value ends in a backslash, which would escape the closer's first `$`
      // when another formula follows (`legacy`: `$$\\$$$$$$` holds `\\$`, `$$ \\ $$$$$$` two
      // formulas); both presets drop the padding. And where a `$` opens or ends it, which glued
      // to the fence makes a longer run (`$$%` / `\$$$$`: `strict`'s `$$ %` / `\$$ $$` holds `%⏎\$$`).
      // Under `strict` a formula opening with a digit or whitespace is spelled over lines, a `$`
      // before either opening nothing (`$` / `2` / `$$b$` holds two formulas, written `$2$$b$`).
      // A formula of whitespace over lines is padded with tabs: written bare, its lines open
      // with the value's own whitespace, which the container's indent then measures
      // (`0.   + ]$$` / `⇥$$$$` / ` ⇥$$`, `strict`, read a math block). Both presets keep a
      // whitespace-only formula's padding, so the tree's check treats it as a whitespace run.
      written =
        fence === "$$" && node.value.trim() === "" && /[\r\n]/u.test(node.value)
          ? `$$\t${node.value}\t$$`
          : fence === "$$" &&
              (node.value.endsWith("\\") || /^\$|\$$/u.test(node.value))
            ? `$$ ${node.value} $$`
            : strict && fence === "$" && /^[\d \t]/u.test(node.value)
              ? `$\n${blockSafeLines(node.value)}\n$`
              : fence + node.value + fence;
    }
    // A formula holding `$` on one line: each preset's reader pairs `$` runs in ways no single
    // spelling rule follows (`$$$\$$a$$` holds `$\$$a`, `$\$\$$2$` holds `\$\$$2`), and the
    // upstream writer's longer fence (`$$$`) is no fence to `strict`, which opens with two at
    // most. So the spelling written is asked of the preset's reader, with the characters
    // around; where it does not read back as this formula, the first candidate that does is
    // written instead (about 50 mutant and grammar census seeds, both presets).
    // And one ending in a backslash, which escapes a closer written against it (`$\$`: `$` /
    // `\` / `$` holds `\`, `pool` census seeds).
    // And, under `strict`, one over lines opening with whitespace, where a `$` before whitespace
    // opens nothing (`$` / `·1` / `a` / `$` holds `·1\na`, written `$ 1\na$`: text; `pool` census
    // seeds).
    const spaced =
      strict &&
      /[\r\n]/u.test(node.value) &&
      /^[ \t]/u.test(node.value) &&
      (node as { data?: { display?: boolean } }).data?.display !== true;
    // And, under `legacy`, one over lines holding `$`, whose fence the writer otherwise glues to
    // a `$` opening the value (`$$$\$$` / `$$a$` holds `$\$$⏎`, and grew a `$` every format:
    // `pool` census seeds). Not under `strict`, whose reading there depends on text past the one
    // character checked, and where the candidates skip the default writer's tab conversion
    // (`>$` / `⇥$$` / `$`: 20 census seeds).
    // Except where the writer's own spelling opens with `$$$`, a fence `strict` never reads,
    // which is wrong whatever follows (`$$$\$$` / `$$a$` came back `$$$ $\$$` / ` $$$a\$`:
    // about 25 census examples).
    const deadFence = strict && written.startsWith("$$$");
    if (flippedAttention.has(node)) {
      // Spelled above.
    } else if (
      spaced ||
      deadFence ||
      (node.value.includes("$") && !(strict && /[\r\n]/u.test(node.value))) ||
      (node.value.endsWith("\\") && !/[\r\n]/u.test(node.value))
    ) {
      // A neighbour that is whitespace, or none, decides nothing and is trimmed by the paragraph.
      // A `$` there is text's, which is written escaped while math is on, but `info` holds the
      // last character only.
      const near = (character: string) =>
        character === "$" ? "\\$" : /^\S$/u.test(character) ? character : "";
      written =
        mathSpelling(
          node.value,
          (node as { data?: { display?: boolean } }).data?.display === true,
          near(info.before.slice(-1)),
          near(info.after.slice(0, 1)),
          strict,
          written,
          parse,
        ) ?? written;
    }
    // Only a formula over lines: one on a single line closes on it, so its `$$` opens no
    // block, and the space was an extra text node (about 50 corpus documents). An empty one
    // still needs it: `$$$$` at a line start opens a block (40 seeds of the million-seed census).
    if (
      info.before === "\n" &&
      written.startsWith("$$") &&
      (/[\r\n]/u.test(node.value) || node.value.trim() === "")
    ) {
      written = `&#x20;${written}`;
    }
    return state.stack.includes("highlight" as never)
      ? FORMULA_OPEN + written + FORMULA_CLOSE
      : written;
  }) as typeof inline;
  (inlineMath as { peek?: unknown }).peek = (inline as { peek?: unknown }).peek;
  return { ...single, handlers: { ...single.handlers, inlineMath } };
}

/**
 * Whether a formula's own `fence` can delimit it again: every run of `$` in it as long as the
 * fence is escaped (or, for `$`, follows whitespace), and nothing at its edges could join the
 * fence.
 *
 * `mdast-util-math` lengthens the fence past the longest `$` run in the value, escaped or not.
 * But `$$a\$$b$$` parsed as one formula BECAUSE its `\$$` is escaped, and neither preset reads
 * a `$$$` fence -- so the writer's `$$$a\$$b$$$` came back as `$$` + `$a\$$b`, gained five
 * characters on every format and never settled (found by `fuzz/invariant-sweep.ts`). For inline
 * math the same miscount wrote `$a\$ $b$` as display math. Such a value is written back with
 * the fence it was read with.
 */
/**
 * The first spelling of a one-line formula holding `$` that the preset's reader reads back as
 * that formula between `before` and `after` (a character each, or empty), or `undefined`:
 * the processor's own parser (remark-parse 8 under `legacy`, micromark with every registered
 * extension under `strict`, where only the formula's own fence is tried, which is what marks
 * display math there). The writer's own spelling is asked first.
 */
function mathSpelling(
  value: string,
  display: boolean,
  before: string,
  after: string,
  strict: boolean,
  written: string,
  parse: (markdown: string) => Root,
): string | undefined {
  // Last, the value on a line of its own between single dollars, as `$` / `⇥$` / `$` spells a
  // formula holding `⇥$` that no one-line spelling can (35 `pool` census seeds).
  const all = [
    `$${value}$`,
    `$$${value}$$`,
    `$$ ${value} $$`,
    `$ ${value} $`,
    `$\n${value}\n$`,
  ];
  // What the writer chose first, kept wherever it reads back.
  const candidates = [
    written,
    ...(strict
      ? all.filter((candidate) => candidate.startsWith("$$") === display)
      : all),
  ];
  for (const candidate of candidates) {
    const text = `${before}${candidate}${after}`;
    const tree = parse(text);
    const paragraph = tree.children[0];
    if (tree.children.length !== 1 || paragraph?.type !== "paragraph") {
      continue;
    }
    const kids = paragraph.children.filter(
      (child) => !(child.type === "text" && child.value === ""),
    );
    const math = kids.filter((child) => child.type === "inlineMath");
    const around = kids
      .filter((child) => child.type === "text")
      .map((child) => (child as { value: string }).value)
      .join("");
    const one = math.length === 1 ? math[0] : undefined;
    if (
      one?.type === "inlineMath" &&
      one.value === value &&
      (strict ||
        ((one.data as { display?: boolean } | undefined)?.display === true) ===
          display) &&
      kids.length === 1 + (before ? 1 : 0) + (after ? 1 : 0) &&
      around === (before + after).replaceAll("\\$", "$")
    ) {
      return candidate;
    }
  }
  return undefined;
}

function escapedFenceOnly(value: string, fence: string): boolean {
  if (!value.includes("$")) return false;
  // A trailing `$` after whitespace is one the reader stepped over, as it steps over any `$`
  // after whitespace (below): `$x^` / `mark==⇥$$y^2$$` holds `x^` / `mark==⇥$` under both
  // presets, and written padded with `$$` it opened a display block in a list item (found by
  // `fuzz/invariant-sweep.ts`).
  const steppedOver = fence === "$" && /\s\$$/u.test(value);
  if (
    value.startsWith("$") ||
    (value.endsWith("$") && !steppedOver) ||
    value.endsWith("\\")
  ) {
    return false;
  }
  for (
    let at = value.indexOf(fence);
    at !== -1;
    at = value.indexOf(fence, at + 1)
  ) {
    if (value[at - 1] === "\\") continue;
    // A single `$` after whitespace cannot close the formula either: `$a\$ $b$` is one.
    if (fence === "$" && /\s/u.test(value[at - 1] ?? "")) continue;
    return false;
  }
  return true;
}

/** Whether `remark-gfm` (or `micromark-extension-gfm-footnote`) is among the extensions. */
function hasGfmFootnotes(extensions: ReadonlyArray<unknown>): boolean {
  return extensions.flat().some((extension) => {
    const document = (extension as { document?: Record<number, unknown> })
      .document;
    return [document?.[91]]
      .flat()
      .some(
        (construct) =>
          (construct as { name?: string } | undefined)?.name ===
          "gfmFootnoteDefinition",
      );
  });
}

/**
 * A literal link the re-run above made inside rebuilt `<https://…>` text, its brackets taken in:
 * that was an autolink, and kept as text the brackets were written `\<<https://…>>`, a pair more
 * on every format (8 seeds of the million-seed census). Only links the re-run made.
 */
function foldAngleAutolinks(tree: Root, earlier: WeakSet<object>): void {
  visit(tree, (node) => {
    const kids = (node as { children?: RootContent[] }).children;
    if (!Array.isArray(kids)) return;
    for (let index = 1; index < kids.length - 1; index++) {
      const link = kids[index];
      const before = kids[index - 1];
      const after = kids[index + 1];
      if (
        link?.type !== "link" ||
        // Only a link the re-run made: GFM's own, from the parse, keeps its brackets as text
        // where stock does (`<foo\+@bar.example.com>`, spec `autolinks/606`).
        earlier.has(link) ||
        before?.type !== "text" ||
        after?.type !== "text" ||
        !before.value.endsWith("<") ||
        !after.value.startsWith(">") ||
        link.position !== undefined
      ) {
        continue;
      }
      before.value = before.value.slice(0, -1);
      after.value = after.value.slice(1);
    }
    (node as { children: RootContent[] }).children = kids.filter(
      (kid) => kid.type !== "text" || kid.value !== "",
    );
  });
}

/**
 * `mdast-util-gfm-autolink-literal`'s transform, where the processor registered it (through
 * `remark-gfm`), found by name since this package does not depend on it.
 */
function gfmLiteralTransforms(
  extensions: unknown,
): Array<(tree: Root) => void> {
  const found: Array<(tree: Root) => void> = [];
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) {
      value.forEach(walk);
      return;
    }
    const transforms = (value as { transforms?: unknown } | null)?.transforms;
    if (!Array.isArray(transforms)) return;
    for (const transform of transforms) {
      if (
        typeof transform === "function" &&
        transform.name === "transformGfmAutolinkLiterals" &&
        !found.includes(transform as never)
      ) {
        found.push(transform as (tree: Root) => void);
      }
    }
  };
  walk(extensions);
  return found;
}

/**
 * Every footnote reference to a label no definition outside a comment holds, as the text it was
 * written with. A comment's definitions define nothing, as in `commentParseTransform`'s pass.
 */
function undefinedReferencesTransform(tree: Root, source: string): void {
  const defined = new Set<string>();
  visit(tree, (node) => {
    if (node.type === ("comment" as never)) return SKIP;
    if (node.type === "footnoteDefinition") defined.add(node.identifier);
    return undefined;
  });
  visit(tree, "footnoteReference", (node, index, parent) => {
    if (parent === undefined || index === undefined) return undefined;
    if (defined.has(node.identifier)) return undefined;
    if ((node.data as { inert?: boolean } | undefined)?.inert) return undefined;
    const from = node.position?.start?.offset;
    const to = node.position?.end?.offset;
    const value =
      from !== undefined && to !== undefined
        ? decodeString(source.slice(from, to))
        : `[^${node.label ?? node.identifier}]`;
    parent.children.splice(index, 1, {
      type: "text",
      value,
      ...(node.position ? { position: node.position } : {}),
    });
    return index;
  });
}

/**
 * Every link reference to a label no definition outside a comment holds, as written. micromark
 * resolves references against every definition it reads, and a comment pass can then take the
 * definition into a comment, where it defines nothing: `+ %%` / `>[ ^note]:a` / blank /
 * `[^note]` linked `[^note]` to a definition `itemCommentLazy` absorbed, and once formatted the
 * reference was text. A label written with its own text only (`[^note]`, `[a][b]`) goes back to
 * that text, or under `bareFootnoteRefs` a `[^x]` to the footnote reference that option reads;
 * one holding other nodes is left, being rarer than this pass is worth.
 */
function uncommentedLinkReferencesTransform(
  tree: Root,
  source: string,
  bareFootnoteRefs: boolean,
): void {
  const defined = new Set<string>();
  visit(tree, (node) => {
    if (node.type === ("comment" as never)) return SKIP;
    if (node.type === "definition") defined.add(node.identifier);
    return undefined;
  });
  visit(tree, (node, index, parent) => {
    if (node.type === ("comment" as never)) return SKIP;
    if (node.type !== "linkReference" && node.type !== "imageReference") {
      return undefined;
    }
    if (parent === undefined || index === undefined) return undefined;
    if (defined.has(node.identifier)) return undefined;
    const children = (node as { children?: Node[] }).children ?? [];
    if (children.some((child) => child.type !== "text")) return undefined;
    const from = node.position?.start?.offset;
    const to = node.position?.end?.offset;
    if (from === undefined || to === undefined) return undefined;
    const written = source.slice(from, to);
    const label = /^\[\^([^\s\]]+)\]$/u.exec(written)?.[1];
    if (
      bareFootnoteRefs &&
      node.type === "linkReference" &&
      label !== undefined &&
      !label.includes("\\")
    ) {
      parent.children.splice(index, 1, {
        type: "footnoteReference",
        identifier: label.toLowerCase(),
        label,
        position: node.position,
      } as RootContent as never);
      return index + 1;
    }
    parent.children.splice(index, 1, {
      type: "text",
      value: decodeString(written),
      position: node.position,
    } as never);
    return index + 1;
  });
}

export default function remarkObsidian(
  userOpts?: RemarkObsidianOptions,
): undefined | ((tree: Root, file: any) => void) {
  const preset = userOpts?.preset ?? "legacy";
  const opts: RemarkObsidianFlags = {
    ...defaultOptions,
    ...PRESETS[preset],
    ...userOpts,
  };
  // @ts-expect-error - unified `this` context
  const self = this as Processor<Root>;
  const data = self.data();

  data.micromarkExtensions ??= [];
  data.fromMarkdownExtensions ??= [];
  data.toMarkdownExtensions ??= [];
  // No option: a shortcut reference written back as its own label is correct for every
  // consumer, and the upstream branch it replaces can duplicate the label.
  data.toMarkdownExtensions.push(
    linkReferenceToMarkdown({ strict: preset === "strict" }),
  );
  data.toMarkdownExtensions.push(
    autolinkLiteralToMarkdown({ strict: preset === "strict" }),
  );
  data.toMarkdownExtensions.push(
    htmlTailToMarkdown({ strict: preset === "strict" }),
  );
  if (preset === "strict") {
    data.toMarkdownExtensions.push(quoteBeforeLazyToMarkdown());
  }
  data.toMarkdownExtensions.push(
    respelledToMarkdown({ strict: preset === "strict" }),
  );
  data.toMarkdownExtensions.push(
    textToMarkdown(
      opts.tags,
      opts.highlights,
      preset === "legacy",
      opts.bareFootnoteRefs,
    ),
  );
  let checking = false;
  const readings = new Map<string, string>();
  /**
   * The text each tree was parsed from. Written back unchanged, it needs no re-read: its reading
   * is the processor's own parse and run of that text, which is the tree being written. The
   * common case for a formatter: a note formatted before, formatted again (on save, by a linter).
   * A tree changed after its run (by hand between `run` and `stringify`) can only lose a repair
   * here, never gain a change: the plain output stands, as without the check.
   */
  const sources = new WeakMap<object, string>();
  data.toMarkdownExtensions.push(
    attentionToMarkdown({
      legacy: preset === "legacy",
      // The processor's own reading, transforms included, so the check asks exactly what a
      // consumer re-reading the text will get.
      check: opts.checkedWriting
        ? (tree, written) => {
            // A write from inside the check is the plain writer's.
            if (checking) return written;
            const source = sources.get(tree);
            if (source !== undefined && ended(source) === ended(written)) {
              return written;
            }
            checking = true;
            try {
              return checkWritten(
                tree,
                written,
                (markdown) => self.runSync(self.parse(markdown), markdown),
                (reading) => String(self.stringify(reading as Root)),
                readings,
                (written, nodes) => {
                  for (const node of nodes) flippedAttention.add(node);
                  try {
                    return String(self.stringify(written as Root));
                  } finally {
                    flippedAttention.clear();
                  }
                },
                opts.comments && !opts.keepComments ? "%%%%" : undefined,
                opts.positionedBreaks,
                (written, nodes) => {
                  for (const node of nodes) spelledParagraphs.add(node);
                  try {
                    return placeVerbatim(
                      String(self.stringify(written as Root)),
                    );
                  } finally {
                    spelledParagraphs.clear();
                  }
                },
              );
            } finally {
              checking = false;
            }
          }
        : undefined,
    }),
  );
  data.toMarkdownExtensions.push(emptyDeleteToMarkdown());
  // Whatever `math` says: it also writes a tag before attention as spelled.
  if (opts.checkedWriting) {
    data.toMarkdownExtensions.push(spelledParagraphToMarkdown());
  }
  data.toMarkdownExtensions.push(codeFenceToMarkdown());
  // Obsidian (remark-parse 8) reads `<<https://x>` as one autolink whose address starts with
  // `<`; CommonMark reads a `<` and then the autolink. Escaping a `<` written right before
  // another keeps both readings, so formatting reaches a fixed point under either.
  data.toMarkdownExtensions.push({
    unsafe: [{ character: "<", after: "<", inConstruct: "phrasing" }],
  });
  // A table cell's trailing whitespace is trimmed by every reader, so the writer spells it as a
  // reference, as it does a space before a line ending: `|a&#x20;|` holds `a ` under both
  // presets, where `a` and the padding lost it. The cell's content ends at the cell's padding
  // space, or at `|` without padding. A `legacy` cell `|*_**g**_ *\ |` could not be written at all
  // (the nightly invariants, seed 71948079): the checked writer's repair read back one space
  // narrower, so its table padded differently and it failed the stability check.
  data.toMarkdownExtensions.push({
    unsafe: [
      { character: " ", after: "[ |]$", inConstruct: "tableCell" },
      { character: "\t", after: "[ |]$", inConstruct: "tableCell" },
    ],
  });
  // And a text `<` that opens what remark-parse 8's `autoLink` reader takes: a run up to `@` or
  // `://`, then one up to `>`. CommonMark's own rule escapes only a `<` before a letter, `!`, `/`
  // or `?`, so `[<:@a>]` (text: an undefined reference) came back `\[<:@a>]`, a link, and so did
  // a text `<` before a literal's `[`-written form (about 110 mutant census seeds). Over-matching
  // costs a backslash, never a reading.
  if (preset === "legacy") {
    data.toMarkdownExtensions.push({
      unsafe: [
        // A line opening `:` then `|` is a delimiter row to remark-parse 8, whose cells may be
        // `:` alone; GFM's writer escapes a line-start `:` only before `-`, so `| a` / `:|`
        // (text) came back a table (about 40 mutant census seeds). So is `:` then spaces and a
        // `-` run, which GFM's escape misses for the space (`: -|`, mutant census seeds).
        { atBreak: true, character: ":", after: "[ \\t]*(?:\\||[ \\t]+-)" },
        {
          character: "<",
          // `\[`: a `<` ending a text sees only the next node's first character, and a link
          // written `[...](...)` after it (`\<http://a.>`) is read `<[http://a.>`, an autolink.
          after: "(?=[^\\s>@]+?(?:@[^\\s>]+|://[^\\s>]*)>|\\[)",
          inConstruct: "phrasing",
        },
      ],
    });
  }

  // Recorded whatever the option says: the passes that strip container prefixes read them
  // (`mathFenceTransform`), and without them `> $$` / `> > a` grew a `>` every format under
  // `strict` with `lineOffsets: false` (66 of 300 `structure` seeds). With the option off, the
  // table is removed from the finished tree.
  data.fromMarkdownExtensions.push(lineOffsetsFromMarkdown());
  if (opts.frontmatter) {
    data.micromarkExtensions.push(frontmatterSyntax(["yaml"]));
    data.fromMarkdownExtensions.push(frontmatterFromMarkdown(["yaml"]));
    data.toMarkdownExtensions.push(frontmatterToMarkdown(["yaml"]));
  }
  if (opts.inlineFootnotes) {
    data.micromarkExtensions.push(inlineFootnoteSyntax());
    data.fromMarkdownExtensions.push(inlineFootnoteFromMarkdown());
    data.toMarkdownExtensions.push(
      inlineFootnoteToMarkdown({ strict: preset === "strict" }),
    );
  }
  // A footnote label holds `[` and a backslash escapes nothing in it, under both presets and
  // whether inline notes are on or not: the default handler escapes a `[` or `\` in one, and
  // re-parsing that escape yields a different label every pass. Registered only with inline
  // footnotes, `[^\]:` doubled its backslash every format with them off (about 140 mutant
  // census seeds).
  data.toMarkdownExtensions.push(footnoteReferenceToMarkdown());
  data.toMarkdownExtensions.push(footnoteDefinitionToMarkdown());
  if (opts.wikilinks) {
    data.micromarkExtensions.push(wikilinkSyntax());
    data.fromMarkdownExtensions.push(wikilinkFromMarkdown());
    data.toMarkdownExtensions.push(
      wikilinkToMarkdown({ legacy: preset === "legacy" }),
    );
  }
  if (opts.comments) {
    data.micromarkExtensions.push(commentSyntax());
    data.fromMarkdownExtensions.push(commentFromMarkdown());
    data.toMarkdownExtensions.push(commentToMarkdown());
  }
  if (opts.tags) {
    data.micromarkExtensions.push(tagSyntax());
    data.fromMarkdownExtensions.push(tagFromMarkdown());
    data.toMarkdownExtensions.push(
      tagToMarkdown({ legacy: preset === "legacy" }),
    );
  }
  // Callouts are a transform, not a syntax extension, so this is the only
  // half there is -- without it any tree holding one cannot be serialised.
  if (opts.callouts) {
    data.toMarkdownExtensions.push(
      calloutToMarkdown({ strict: preset === "strict" }),
    );
  }
  if (opts.highlights) {
    data.micromarkExtensions.push(highlightSyntax());
    data.fromMarkdownExtensions.push(highlightFromMarkdown());
    data.toMarkdownExtensions.push(highlightToMarkdown());
  }
  // A line break is written as a newline, not a trailing backslash; see the
  // handler for what the backslash costs.
  data.toMarkdownExtensions.push(
    breakToMarkdown(opts.escapedLineBreaks, preset === "legacy"),
  );
  if (opts.math) {
    const base = mathSyntax();
    // Upstream applies no flanking rules, so `$5 and $10` parses as math. Keep its
    // block handling and swap in a gated text construct.
    data.micromarkExtensions.push({ ...base, text: { 36: mathTextSyntax() } });
    data.fromMarkdownExtensions.push(mathFromMarkdown());
    data.toMarkdownExtensions.push(
      // The processor's own parser: remark-parse 8 under `legacy` (`this.parser`), micromark with
      // every registered extension under `strict`. No transform runs, which a formula's own
      // reading does not need.
      displayAwareMathToMarkdown(preset === "strict", (markdown) =>
        self.parse(markdown),
      ),
    );
  }

  // Always: it writes a plain `[ ]` / `[x]` as GFM's writer does, and also boxes an item that
  // starts with something other than a paragraph, which GFM's writer drops (`- [ ] # &`, under
  // Quartz's options, where `customTaskChars` is off).
  data.toMarkdownExtensions.push(
    taskCharToMarkdown({
      legacy: preset === "legacy",
      anyChar: opts.customTaskChars,
    }),
  );

  // `legacy` parses with remark-parse 8, the parser Obsidian forks, rather than correcting
  // micromark towards it. Only the micromark extensions' `toMarkdown` halves above matter then.
  if (preset === "legacy") {
    self.parser = (document: string) => {
      const tree = parseLegacy8(document, opts);
      // Whatever `math` says: a tag before attention is spelled too (`formula-spelling.ts`).
      recordFormulaSpellings(tree, document);
      recordReferenceForms(tree, document);
      sources.set(tree, document);
      return tree;
    };
    return undefined;
  }

  // Footnotes are in neither CommonMark nor GFM's spec, so `strict` reads them as Obsidian does
  // where that departs from `remark-gfm`: a label's characters here, where a definition starts
  // and ends in `obsidianReadingTransform`. Only when `remark-gfm`'s footnotes are registered --
  // without them there are no footnotes to read, and these tokens would have no handler.
  if (hasGfmFootnotes(data.micromarkExtensions)) {
    data.micromarkExtensions.push(obsidianFootnoteSyntax());
  }

  // GFM's tokenizer can fire a task check in the paragraph after an EMPTY list item (`-` /
  // `[ ] x`), where its mdast handler asserts, or deletes the box. Inert without `remark-gfm`.
  // Its handlers must come after `remark-gfm`'s, which a chain may `.use()` after this plugin,
  // so the parser below moves it to the end before every parse.
  const taskCheckFix =
    preset === "strict" ? taskCheckOutsideItemFromMarkdown() : undefined;
  if (taskCheckFix) data.fromMarkdownExtensions.push(taskCheckFix);

  // Always returned under `strict`. It used to be skipped when `comments`, `customTaskChars`,
  // `math`, `callouts` and `bareFootnoteRefs` were all off, which silently dropped passes that
  // depend on none of them: `positionedBreaks`, `lineOffsets`, the frontmatter repairs and the
  // position passes.
  //
  // `strict` is what Obsidian INTENDS: CommonMark, GFM and LaTeX, plus the syntax Obsidian
  // documents. Each pass below implements that syntax, repairs an extension that falls short of
  // it, keeps positions honest, or carries out an option the caller turned on. What Obsidian's
  // parser merely DELIVERS is `legacy`'s, which parses with that parser instead.
  /** `keepComments: false`: every comment out of the tree, and the wrappers it leaves empty. */
  const stripComments = (tree: Root): void => {
    // A paragraph or inline wrapper left empty, having held only comments, goes too: no
    // writing spells it (`%%x%%` alone on a line, `*%%x%%*`; found by drawing option sets per
    // census seed). Removed upwards while each parent is left empty in turn.
    const wrappers = new Set([
      "paragraph",
      "emphasis",
      "strong",
      "delete",
      "highlight",
    ]);
    // Parents first, through the iterative walk, then the removals: no splicing mid-walk.
    const parents = new Map<Node, Node>();
    type Holder = Node & { children: Node[] };
    type Leaf = Node & { value?: unknown; position?: Position };
    // Whitespace a removed comment leaves opening a paragraph or heading before a tag, or closing
    // one, renders nothing, and the writer encodes it, which holds off what is next to it:
    // `%%%%` / `#a` was written `&#xA;#a`, no tag, and `*http://e.a*⇥%%%%` `…*&#x9;`, which the
    // literal took in. Inside an inline wrapper it moves outside, since `==⇥a==` is no highlight
    // (about 100 census examples, `keepComments: false`).
    const edgeWhitespace = (holder: Holder, side: "start" | "end"): void => {
      const block = holder.type === "paragraph" || holder.type === "heading";
      if (!block && !wrappers.has(holder.type)) return;
      const kid = (
        side === "start" ? holder.children[0] : holder.children.at(-1)
      ) as Leaf | undefined;
      if (kid?.type !== "text" || typeof kid.value !== "string") return;
      const run = edgeRun(kid.value, side);
      // A holder of whitespace alone is emptied below, as before.
      if (
        run === undefined ||
        (run === kid.value && holder.children.length === 1)
      )
        return;
      const rest =
        side === "start"
          ? kid.value.slice(run.length)
          : kid.value.slice(0, kid.value.length - run.length);
      // At a block's edge only a text of whitespace alone goes, and only where its encoding
      // would hold something off: a tag after it, or a literal before it. Elsewhere the encoded
      // whitespace is what keeps the line from opening a block (`&#x9;<a>`, `&#x9;~~~~a`,
      // `<a>&#x9;`: census seeds this rule's first version made new).
      if (
        block &&
        (rest !== "" ||
          (side === "start"
            ? holder.children[1]?.type !== "tag"
            : holder.children.at(-2)?.type === "html"))
      )
        return;
      if (rest === "") holder.children.splice(side === "start" ? 0 : -1, 1);
      else {
        kid.value = rest;
        const point = kid.position?.[side];
        if (point?.offset !== undefined) {
          kid.position![side] = {
            ...point,
            offset:
              side === "start"
                ? point.offset + run.length
                : point.offset - run.length,
          };
        }
      }
      if (block) return;
      const outer = parents.get(holder) as Holder | undefined;
      if (!outer) return;
      const own = outer.children.indexOf(holder);
      const edge =
        side === "start" ? own === 0 : own === outer.children.length - 1;
      if (edge && (outer.type === "paragraph" || outer.type === "heading"))
        return;
      const neighbour = outer.children[side === "start" ? own - 1 : own + 1] as
        Leaf | undefined;
      if (neighbour?.type === "text" && typeof neighbour.value === "string") {
        neighbour.value =
          side === "start" ? neighbour.value + run : run + neighbour.value;
      } else {
        outer.children.splice(side === "start" ? own : own + 1, 0, {
          type: "text",
          value: run,
        } as Node);
      }
    };
    const comments: Node[] = [];
    visit(tree, (node: Node, _index: number | undefined, parent: any) => {
      if (parent) parents.set(node, parent as Node);
      if (node.type === "comment") comments.push(node);
      return undefined;
    });
    for (const comment of comments) {
      let child: Node = comment;
      let holder = parents.get(child) as
        (Node & { children: Node[] }) | undefined;
      while (holder) {
        const at = holder.children.indexOf(child);
        if (at !== -1) {
          holder.children.splice(at, 1);
          if (at === 0) edgeWhitespace(holder, "start");
          if (at === holder.children.length && at > 0)
            edgeWhitespace(holder, "end");
        }
        // A break the comment followed, left ending a paragraph, has no spelling there: written
        // `\`, it was text (`a` / `%%%%` with `positionedBreaks`, `pool` census seeds).
        // Nor a line ending a text then ends it, which `positionedBreaks` makes that break.
        // And one ending a setext heading, which written lost its underline (`a` / `%%%%` /
        // `-`: drawn census examples).
        if (
          (holder.type === "paragraph" || holder.type === "heading") &&
          at === holder.children.length
        ) {
          const last = holder.children.at(-1) as
            (Node & { value?: string; position?: Position }) | undefined;
          if (last?.type === "break") holder.children.pop();
          else if (last?.type === "text" && typeof last.value === "string") {
            const trimmed = last.value.replace(/(?:\r\n|\r|\n)[ \t]*$/u, "");
            if (trimmed !== last.value && trimmed !== "") {
              const cut = last.value.length - trimmed.length;
              last.value = trimmed;
              const end = last.position?.end;
              if (end?.offset !== undefined) {
                last.position!.end = { ...end, offset: end.offset - cut };
              }
            }
          }
        }
        // Left holding whitespace and line breaks alone, it is as empty (`%%%%` / `%%%%`).
        // Not a task box's only paragraph, which stays with what is left: GFM builds a task only
        // over one, and with none (or with its space gone) `- [ ] %%a%% %%b%%` was written as the
        // text `[ ]` (census seeds, `keepComments: false`). Only the item's only child: with a
        // block after it the box moves onto that block, and a later paragraph kept empty was
        // written as nothing (`- [ ] [` / blank / `  %%%%`).
        const box = parents.get(holder) as
          { checked?: unknown; children?: Node[] } | undefined;
        if (
          !wrappers.has(holder.type) ||
          (holder.type === "paragraph" &&
            typeof box?.checked === "boolean" &&
            box.children?.length === 1) ||
          !holder.children.every(
            (kid) =>
              kid.type === "break" ||
              (kid.type === "text" &&
                /^\s*$/u.test(String((kid as { value?: unknown }).value))),
          )
        ) {
          break;
        }
        holder.children.length = 0;
        child = holder;
        holder = parents.get(child) as typeof holder;
      }
    }
  };

  const transform = (tree: Root, file: unknown): void => {
    const reading = {
      callouts: opts.callouts,
      comments: opts.comments,
      tasks: opts.customTaskChars,
    };
    const read = (markdown: string): Root => {
      const fragment = self.parse(markdown);
      obsidianReadingTransform(
        fragment,
        markdown,
        (text) => self.parse(text),
        reading,
      );
      return fragment;
    };
    // First, because it re-parses the whole document: every pass below sees the result.
    obsidianReadingTransform(
      tree,
      String(file),
      (markdown) => self.parse(markdown),
      reading,
    );
    // The frontmatter extension's three defects. A closing fence with a tail closes it, a fence
    // that never closes is no frontmatter, and neither is a `--- ` opener -- the first because
    // frontmatter is Obsidian's, the other two where CommonMark and Obsidian agree. Each re-parses
    // everything below the fence, so it runs before every other pass and reads that part the
    // way the pass above read the rest.
    if (opts.frontmatter) {
      frontmatterTailTransform(tree, String(file), read);
      // Mutually exclusive with the pass above, which is why either order works.
      frontmatterUnclosedTransform(tree, String(file), read);
      // After the pass above, which can rewrite the document this one inspects.
      frontmatterExactOpenerTransform(tree, String(file), read);
    }
    // The comment, task-box and math passes. Also run on what the callout pass re-reads below a
    // title, which comes after them: a body re-read without them kept what they repair, so
    // `>[!a] ***` / `····>%%` / `, %%%` held a paragraph of an inline comment where every other
    // spelling of that quote holds a comment block (a `structure` census family).
    const commentsTasksMath = (root: Root, source: string): void => {
      if (opts.comments && !opts.keepComments) {
        stripComments(root);
      } else if (opts.comments) {
        // A comment ends at its closing `%%`, so what follows the closer on that line is
        // visible: the block construct owns the whole closing line, and left alone it hides
        // the tail inside the comment.
        // A multi-line `%%` comment that opens its paragraph is a block of its own, as Obsidian
        // reports it.
        commentHoistTransform(root, source);
        commentTailTransform(root, source, reparse);
        // After the tail pass: a definition split off a `%%` closer was never seen by the
        // footnote parser, so its indented continuation is still a sibling at this point.
        definitionContinuationTransform(root, source, (markdown) =>
          self.parse(markdown),
        );
        // Where a `%%` inside a footnote definition ends, and that a `%%` there cannot open a block
        // comment: Obsidian recognises the definition first. A pair -- the first clamps what the
        // second turns back into prose.
        commentDefinitionExtentTransform(root, source, (markdown) =>
          reparse(markdown),
        );
        commentInDefinitionTransform(root, source, (markdown) =>
          self.parse(markdown),
        );
        visit(root, "comment", (node: any) => {
          node.data = {
            ...node.data,
            hName: COMMENT_ELEMENT,
            hChildren: [],
          };
        });
      }
      taskBoxLineEndingTransform(root, source);
      if (opts.customTaskChars) {
        customTaskCharTransform(root, source);
      }
      if (opts.math) {
        // LaTeX's `$$` delimiters, which the math extension reads as a code fence: the text after
        // an opening `$$` is formula rather than an info string, and a `$$` ending a content
        // line closes the block. Before the display pass, which only annotates.
        mathFenceTransform(root, source);
        mathDisplayTransform(root, source);
        // The same delimiters opening display math at the end of a paragraph line.
        mathMidlineTransform(root, source);
      }
    };
    commentsTasksMath(tree, String(file));
    if (opts.callouts) {
      // The title line is split by offsets, and GFM's autolink literals splice a link and the
      // text around it with none: the split gave up and kept the whole paragraph as the title,
      // a lazy `===` included (`> [!note] [link https://e.test` / `===`, 34 seeds of the
      // million-seed census). Placed again below, for what later passes splice.
      restoreInlinePositionsTransform(tree, String(file));
      // It re-reads the lines below the title as the callout's body, so the title is its own
      // line and `> [!note] title` / `> 2. item` opens a list starting at 2, as in Obsidian
      // (`probe/title-interrupt/*` in the parity corpus).
      // Through the reading pass, as the frontmatter repairs re-read: a lazy `[^]:a` under a
      // title re-read as a heading (`>[!a] #`) was a link definition, which footnote rule 4
      // keeps text (`pool` census seeds).
      calloutTransform(tree, String(file), (markdown) => {
        const fragment = read(markdown);
        commentsTasksMath(fragment, markdown);
        return fragment;
      });
    }
    // Obsidian's own syntax inside CommonMark's containers, which `strict` follows: a footnote
    // definition's lazy continuation under a container splits off as root blocks, an unclosed
    // `%%` in a quote or list item takes the lines below it, and a paragraph directly under an
    // empty definition is that definition's.
    // The comment-tail pass ran above, before this split existed: a closer's tail in a split-off
    // comment (`>` / `[^a]:a` / `%%` / `%%a`) is read as blocks here, as it was there.
    definitionLazySplitTransform(tree, String(file), (markdown) => {
      // Through the reading pass, as the rest of the note was read: `>` / `[^1]:]` / `[^]:x` split
      // `[^]:x` off and read it raw, a link definition of `^`, which footnote rule 3 keeps text.
      const fragment = read(markdown);
      if (opts.comments && opts.keepComments) {
        commentTailTransform(fragment, markdown, reparse);
      }
      return fragment;
    });
    if (opts.comments) quoteCommentLazyTransform(tree, String(file));
    if (opts.comments) itemCommentLazyTransform(tree, String(file));
    definitionLazyTransform(tree, String(file));
    // Before everything that reads offsets: gfm's autolink literal splices nodes
    // with no position at all, and a pass without offsets correctly stands aside.
    restoreInlinePositionsTransform(tree, String(file));
    // `[^` before an inline footnote's `^[` is a reference opener, and wins.
    doubledFootnoteOpenerTransform(tree, String(file), {
      bareFootnoteRefs: opts.bareFootnoteRefs,
    });
    // A label four columns into a definition, with no blank line, is the definition's text.
    definitionNestedLabelTransform(tree, String(file));
    // A `[[` straight after a bracket pair is no wikilink: `a [x][[w]] b` holds none. Before the
    // reference passes, which find the `[^9]` such a demoted `[[^9]]` still holds.
    if (opts.wikilinks) wikilinkAfterLabelTransform(tree, String(file));
    if (opts.bareFootnoteRefs) {
      bareFootnoteRefTransform(tree, String(file));
    } else {
      // Every definition a pass built from a re-parsed fragment, found the way GFM finds one:
      // micromark resolved references before those definitions existed.
      const defined = new Set<string>();
      visit(tree, "footnoteDefinition", (node) => {
        defined.add(node.identifier.toLowerCase());
      });
      bareFootnoteRefTransform(tree, String(file), { defined });
    }
    // A `[^x]` straight after a bracket pair is no footnote reference: `a [text][^9] b` holds
    // none. After the reference passes above, which would read it back from the text.
    footnoteAfterLabelTransform(tree, String(file));
    // An unclosed `$$` directly under a definition in a list item is the definition's.
    definitionMathAbsorbTransform(tree, String(file));
    // A definition's text ends before a column-0 label or block opener.
    definitionEndBeforeLabelTransform(tree, String(file), (markdown) =>
      self.parse(markdown),
    );
    // A label's spelling, where decoding changed it, for the writer: `[\%]:a` defines `\%`.
    spelledLabelTransform(tree, String(file));
    // A `#` against literal text is no tag: `a*#t`, `&amp;#t` and `x]#t` hold none.
    tagAgainstTextTransform(tree, String(file));
    // A tag straight after a highlight's colour marker: `==🔴#t==` holds one.
    if (opts.tags && opts.highlights)
      colourMarkerTagTransform(tree, String(file));
    // Everything inside `^[ … ]` is dead text, references included.
    if (opts.inlineFootnotes && !opts.inertFootnoteRefs) {
      inlineFootnoteInertTransform(tree);
    }
    // A setext heading under a link definition starts on its own line, not over the definition.
    setextStartTransform(tree);
    // Presence of the table means it was recorded, so it is started even for a
    // document holding no container at all.
    if (opts.lineOffsets) ensureLineOffsets(tree);
    // After every pass that can move, split or replace a comment node, so the
    // body is parsed from the span the comment finally claims.
    if (opts.keepComments && opts.parseComments) {
      commentParseTransform(tree, String(file), reparse);
      // The references in a comment's body, resolved as the rest of the document's were: the
      // body is parsed alone, after the passes above, so `%%` / `abc` / `[^2]: x` / `%%` held
      // `[^2]` as text where Obsidian indexes it (recorded live). Against definitions outside
      // comments, since one inside a comment defines nothing.
      const outsideComments = new Set<string>();
      visit(tree, (node) => {
        if (node.type === ("comment" as never)) return SKIP;
        if (node.type === "footnoteDefinition") {
          outsideComments.add(node.identifier.toLowerCase());
        }
        return undefined;
      });
      visit(tree, (node) => {
        if (node.type !== ("comment" as never)) return undefined;
        bareFootnoteRefTransform(
          node as unknown as Root,
          String(file),
          opts.bareFootnoteRefs ? {} : { defined: outsideComments },
        );
        return SKIP;
      });
      // Again, because parsing a comment's body revives a reference inside an inline footnote:
      // `a^[x %% [^1] %% y]` -- inertness beats the comment rule, settled live.
      if (opts.inlineFootnotes && !opts.inertFootnoteRefs) {
        inlineFootnoteInertTransform(tree);
      }
    } else if (opts.keepComments) {
      // Unparsed, a comment is its value alone. The passes that take lazy blocks into an unclosed
      // comment leave them as its children for the body parse to replace: kept, `[^1]:1. %%` /
      // `····1.` held a list item and `>>>2)` / `>>>····%%` / `····|` / `>|` a quote ending past
      // the comment (drawn census options with `parseComments: false`).
      visit(tree, (node) => {
        if (node.type === ("comment" as never)) {
          delete (node as { children?: unknown }).children;
          return SKIP;
        }
        return undefined;
      });
    }
    // Or kept as dead nodes, once the comments in an inline footnote have their bodies.
    if (opts.inlineFootnotes && opts.inertFootnoteRefs) {
      inlineFootnoteInertKeepTransform(tree, String(file));
    }
    // GFM's literal autolinks again, over text the passes above rebuilt after GFM had run: a
    // raw slice (`[^[[https://e.test/p]]]`, a dissolved label) held a bare URL as text, which
    // stock and Obsidian link and which every format linked on the way back (about 100 seeds
    // of the million-seed census, under "formatting keeps the tree"). Only when the caller
    // uses GFM: its own transform, found among the registered extensions.
    const literals = gfmLiteralTransforms(data.fromMarkdownExtensions);
    if (literals.length > 0) {
      const earlier = new WeakSet<object>();
      visit(tree, "link", (node) => {
        earlier.add(node);
      });
      for (const literal of literals) literal(tree);
      foldAngleAutolinks(tree, earlier);
      restoreInlinePositionsTransform(tree, String(file));
    }
    // After every pass that reads a newline out of a text value, and before points
    // are normalised from the offsets it sets.
    if (opts.positionedBreaks) breakPositionsTransform(tree, String(file));
    // After every pass that can move a list item's end, and before points are rebuilt.
    // The overlap it repairs comes from `remark-math`; its own file carries the controls.
    listItemExtentTransform(tree);
    // remark-gfm's footnote definitions leave their indent on a whitespace-only line of code.
    footnoteCodeBlankLinesTransform(tree);
    // After every pass that can CREATE a root code node, since it merges adjacent ones and a
    // pass running later could leave a fresh pair unmerged. micromark splits a run of indented
    // lines below a quote-with-heading, and CommonMark makes it one block.
    adjacentIndentedCodeTransform(tree, String(file));
    // Last, so every pass above only has to keep its offsets honest.
    // Last before positions: every pass above, re-parsed fragments included, built identifiers
    // the CommonMark way; Obsidian's are the label lowercased.
    footnoteIdentifierTransform(tree);
    // Display math again: the callout, definition and comment passes re-read fragments after
    // the display pass ran, and their `$$` formulas came back without `data.display`. The writer
    // then spelled them with one `$`, which a `$` inside the formula closed early
    // (`> [!note] $$y^2$$` / `), $$y^2` / `$y^2$$`, 11 forms of the million-seed census).
    if (opts.math) mathDisplayTransform(tree, String(file));
    // A reference whose definition a pass above dissolved is text again, as GFM has an undefined
    // label: `[^1]: def` / `····[^2]: two` leaves `[^2]: two` as the definition's text, and
    // `use[^2]` still referred to it. Obsidian indexes no `[^2]` there (asked of 1.15.0), and
    // every format wrote it back as text (3 corpus documents, `probes#506` among them).
    if (!opts.bareFootnoteRefs)
      undefinedReferencesTransform(tree, String(file));
    if (opts.comments) {
      uncommentedLinkReferencesTransform(
        tree,
        String(file),
        opts.bareFootnoteRefs,
      );
    }
    // After every pass that can rewrite a callout title's children.
    if (opts.callouts) syncCalloutTitlesTransform(tree);
    // Again, last: the callout pass re-reads a title's text and builds a comment again
    // (`>[!a] %%a`, found by drawing option sets per census seed).
    // And the titles again after it: a title's text held the comment's (`>[!a] %%a%%` / `=` named
    // the callout `a`, which written back named it nothing; about 80 census examples).
    if (opts.comments && !opts.keepComments) {
      stripComments(tree);
      if (opts.callouts) syncCalloutTitlesTransform(tree);
    }
    // Last before positions: any pass above can leave adjacent texts.
    mergeAdjacentTextTransform(tree);
    normalizePointsTransform(tree, String(file));
    if (!opts.lineOffsets && tree.data) {
      delete tree.data.lineOffsets;
      if (Object.keys(tree.data).length === 0) delete tree.data;
    }
  };

  /**
   * Re-parse a fragment through this plugin's own passes.
   *
   * Never through `self.runSync`. `self` is the whole processor, and the
   * moment it holds an asynchronous plugin -- `rehype-obsidian` is one in the
   * Quartz chain -- `runSync` refuses with "finished async", so a task list
   * or a `%%` comment with a tail threw outright. The harness never saw it
   * because it builds a markdown-only processor where every plugin is sync.
   *
   * Recursing into `transform` runs the same passes on the fragment while
   * staying synchronous.
   *
   * Fragments do *not* only ever shrink, which this used to claim. A pass that
   * locates a body by matching a marker hands back the text it was given when the
   * match fails -- the removed `taskReparseTransform` did exactly that for a nested
   * item whose paragraph already started past its own marker -- and the chain then
   * re-enters itself on identical input. 55 of 4000 generated documents overflowed
   * the stack that way, 37 frames deep, and a crash is worse than any divergence.
   *
   * So the depth is bounded rather than assumed. At the bound the fragment is still
   * parsed, just not transformed, which keeps it well-formed while cutting the
   * cycle. Bounding it here covers every pass that takes `reparse` instead of each
   * of them guarding separately.
   */
  let depth = 0;
  const reparse = (markdown: string): Root => {
    const fragment = self.parse(markdown);
    if (depth >= MAX_REPARSE_DEPTH) return fragment;
    depth++;
    try {
      transform(fragment, markdown);
    } finally {
      depth--;
    }
    return fragment;
  };

  // Around `transform`, not inside it: `reparse` runs it on fragments, whose positions the
  // caller places back. micromark reads past the mark without counting it, so the passes must
  // read the text the offsets index -- whatever `bomOffsets` says, or the mark changes the
  // reading. The callout markers are placed in the same coordinates, and only then, if asked,
  // does every point move.
  const finish = (tree: Root, file: unknown): void => {
    const source = String(file);
    const marked = source.charCodeAt(0) === 0xfeff;
    const text = marked ? source.slice(1) : source;
    transform(tree, marked ? text : file);
    if (opts.callouts) calloutMarkerTransform(tree, text);
    recordFormulaSpellings(tree, text);
    if (marked && opts.bomOffsets) countByteOrderMark(tree);
  };

  // The passes run at PARSE time, as `legacy`'s parser does its reading: they re-parse the
  // document (`obsidianReadingTransform`) and fragments of it (callouts, comments, definitions),
  // so as a transformer they discarded what every plugin before this one had done to the tree --
  // `remark-smartypants` and text replacements were undone in any note holding a callout. A
  // `self.parse` made by a pass is a plain parse (`finishing`), as it was before; a tree that
  // reaches the transformer without having come through this parser is finished there.
  let finishing = false;
  const finished = new WeakSet<Root>();
  const finishOnce = (tree: Root, file: unknown): void => {
    finishing = true;
    try {
      finish(tree, file);
      recordReferenceForms(tree, String(file));
    } finally {
      finishing = false;
    }
    finished.add(tree);
  };
  const parser = self.parser;
  if (parser) {
    self.parser = (document, file) => {
      const extensions = data.fromMarkdownExtensions;
      if (taskCheckFix && extensions && extensions.at(-1) !== taskCheckFix) {
        const at = extensions.indexOf(taskCheckFix);
        if (at !== -1) extensions.splice(at, 1);
        extensions.push(taskCheckFix);
      }
      const tree = parser(document, file) as Root;
      if (!finishing) {
        sources.set(tree, String(file));
        finishOnce(tree, file);
      }
      return tree;
    };
  }
  return (tree: Root, file: unknown): void => {
    if (finished.has(tree)) return;
    sources.set(tree, String(file));
    finishOnce(tree, file);
  };
}

export { wikilinkSyntax } from "./lib/syntax/wikilink.js";
export { highlightSyntax } from "./lib/syntax/highlight.js";
export { commentSyntax } from "./lib/syntax/comment.js";
export { tagSyntax } from "./lib/syntax/tag.js";
export { inlineFootnoteSyntax } from "./lib/syntax/inline-footnote.js";

export { wikilinkFromMarkdown } from "./lib/mdast/wikilink.js";
export { highlightFromMarkdown } from "./lib/mdast/highlight.js";
export { commentFromMarkdown } from "./lib/mdast/comment.js";
export { tagFromMarkdown } from "./lib/mdast/tag.js";
export { wikilinkToMarkdown } from "./lib/mdast/wikilink-to-markdown.js";
export { highlightToMarkdown } from "./lib/mdast/highlight-to-markdown.js";
export { commentToMarkdown } from "./lib/mdast/comment-to-markdown.js";
export { tagToMarkdown } from "./lib/mdast/tag-to-markdown.js";
export { customTaskCharTransform } from "./lib/task-char.js";
export { mathDisplayTransform } from "./lib/math-display.js";
export { bareFootnoteRefTransform } from "./lib/footnote-bare.js";
export { calloutTransform } from "./lib/callout.js";
export { commentTailTransform } from "./lib/comment-tail.js";
export { taskCharToMarkdown } from "./lib/mdast/task-char-to-markdown.js";

export {
  isWikilink,
  isEmbed,
  collectWikilinks,
  collectEmbedPaths,
} from "./lib/collect.js";

export type {
  Wikilink,
  Highlight,
  Comment,
  Tag,
  InlineFootnote,
  Callout,
  CalloutData,
  CalloutTitle,
  WikilinkData,
} from "./lib/types.js";
export type { CollectWikilinksOptions } from "./lib/collect.js";
// Both presets build `math` and `inlineMath`. Re-exporting their types makes the shipped
// declarations import `mdast-util-math`, whose `mdast` augmentation then reaches a consumer's
// program with ours, as `remark-math`'s does: `node.type === "inlineMath"` narrows with no
// extra import.
export type { InlineMath, Math } from "mdast-util-math";
