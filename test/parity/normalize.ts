/**
 * Our side of the comparison.
 *
 * Obsidian-specific constructs are projected from **mdast**, not HTML, because
 * producing correct mdast nodes is what remark-obsidian is responsible for.
 * Turning a `wikilink` node into an anchor is `obsidian-flavored-markdown`'s job,
 * so asserting on rendered anchors here would test the wrong package — and would
 * fail for a reason that is not a parity bug.
 */

import { load } from "js-yaml";
import { decodeNamedCharacterReference } from "decode-named-character-reference";
import { characterEntitiesLegacy } from "character-entities-legacy";
import type { Root } from "mdast";
import type { Node } from "unist";
import { SKIP, visit } from "unist-util-visit";
import { visitParents } from "unist-util-visit-parents";
import { applyTextTransform, parseOurs, type ProfileName } from "./chain.js";
import type {
  ComputedMeta,
  LinkItem,
  MetaProjections,
  MathItem,
  Projections,
  SectionItem,
  TaskItem,
} from "./types.js";

interface WikilinkNode extends Node {
  type: "wikilink";
  path: string;
  heading: string;
  alias: string;
  embedded: boolean;
  value: string;
}

interface ValueNode extends Node {
  value: string;
}

interface ListItemNode extends Node {
  type: "listItem";
  checked?: boolean | null;
  data?: { taskChar?: string };
}

interface HeadingNode extends Node {
  type: "heading";
  depth: number;
}

interface ImageNode extends Node {
  type: "image";
  url?: string;
}

interface LinkNode extends Node {
  type: "link";
  url?: string;
}

const isType = <T extends Node>(node: Node, type: string): node is T =>
  node.type === type;

/** Text descendants, with hard breaks kept so a multi-line highlight compares. */
/**
 * The twelve pictographs Obsidian 1.14 reads as a highlight's colour: the six
 * rainbow circles and the six rainbow squares. Closed rather than sampled --
 * both families were probed in full, and brown, black and white are not
 * markers in either.
 */
const COLOUR_MARKERS = new Set([
  0x1f534, 0x1f7e0, 0x1f7e1, 0x1f7e2, 0x1f535, 0x1f7e3, 0x1f7e5, 0x1f7e7,
  0x1f7e8, 0x1f7e9, 0x1f7e6, 0x1f7ea,
]);

/**
 * Drop a leading colour marker, as 1.14 does when it parses one.
 *
 * By **codepoint**, not grapheme: `==🔴\uFE0F text==` consumes the circle and
 * leaves the variation selector orphaned at the front of the content, which a
 * grapheme-aware strip would swallow too. Only the first is taken, so the
 * second of two survives, and whatever whitespace followed stays -- the marker
 * is removed, not the separator.
 *
 * This belongs to the projection and never to the tree. Obsidian drops the
 * character when rendering while the file keeps it, so reproducing the drop in
 * a node value would let a formatter delete the author's emoji -- the same rule
 * that keeps an undefined footnote reference and a surplus table cell intact.
 */
function stripColourMarker(content: string): string {
  const first = content.codePointAt(0);
  if (first === undefined || !COLOUR_MARKERS.has(first)) return content;
  return content.slice(String.fromCodePoint(first).length);
}

/**
 * An embed's display: its `src`, the path and the fragment with its `#` even when that is empty
 * (`![[a#]]`, `![[a# ]]` and `![[a#|b]]` show `a#`; recorded, 1.15.0). Whether a `#` was written
 * is read off the source, since an empty heading and none both leave `heading` empty.
 */
function embedDisplay(link: WikilinkNode, source?: string): string {
  if (link.heading) return `${link.path}#${link.heading}`;
  const from = link.position?.start?.offset;
  const to = link.position?.end?.offset;
  if (source === undefined || from === undefined || to === undefined) {
    return link.path;
  }
  const inner = source
    .slice(from, to)
    .replace(/^!?\[\[/u, "")
    .replace(/\]\]$/u, "");
  const pipe = inner.indexOf("|", 1);
  const target = (pipe === -1 ? inner : inner.slice(0, pipe)).trim();
  return target.includes("#") ? `${link.path}#` : link.path;
}

/**
 * Display text with whitespace kept exactly as written.
 *
 * `mdastText` ends in `.replace(/\s+/g, " ").trim()`, which is right for comparing
 * against a DOM `textContent` but destroys the only thing the 1.14 highlight rules
 * turn on: `==🔴\ttext==` keeps its tab, `==🔴\ntext==` keeps its line ending, and
 * the space after a colour marker survives. Switching the highlight projection to
 * `mdastText` fixed 8 cases and broke 20 for exactly that reason.
 *
 * So the node-type handling is deliberately duplicated from `mdastText` rather than
 * shared: the two agree on what each node *shows* and disagree on whitespace, and
 * that disagreement is the point.
 */
function textOf(
  node: Node,
  defined?: ReadonlySet<string>,
  source?: string,
  /** The note's link definitions: a reference to none renders as written. */
  references?: ReadonlySet<string>,
): string {
  let out = "";
  /** Whether the last thing written was display math, whose line ending the renderer drops. */
  let afterDisplay = false;

  /** Where `out` ended at that display math, so whitespace after it can go with the line ending. */
  let displayEnd = -1;
  /** The texts and line breaks so far, with their escapes, for the label-opener rule. */
  const before = { text: "", escaped: [] as boolean[] };

  const walk = (child: Node): void => {
    const wasDisplay = afterDisplay;
    afterDisplay = false;
    switch (child.type) {
      case "text": {
        const raw = (child as ValueNode).value;
        const from = child.position?.start?.offset;
        const to = child.position?.end?.offset;
        const flags = escapedCharacters(
          raw,
          from === undefined || to === undefined
            ? undefined
            : source?.slice(from, to),
        );
        // A `[` straight after a closed pair opens a label here too: `==[x][b==` reports the
        // highlight `[x]b` (recorded, 1.15.0; the probe sweep, 2026-12-12), as `mdastText` drops it.
        const value = dropLabelOpeners(raw, flags, { ...before });
        before.text += raw;
        for (let index = 0; index < raw.length; index++)
          before.escaped.push(flags[index] ?? false);
        out += LINE_OPENERS.has(child)
          ? lineOpenerShown(value, from, to, source, LINE_INDENT.get(child))
          : value;
        // Whitespace alone after display math leaves it in force for a line ending next, when it
        // is written as whitespace (`$$x$$&nbsp;··` / `b` keeps its space, as in `mdastText`).
        if (
          wasDisplay &&
          /^[^\S\r\n]+$/u.test(value) &&
          !spelledReference(child, source)
        )
          afterDisplay = true;
        return;
      }
      // A code span renders each line ending as a space and keeps the spaces around it, as
      // CommonMark has it (6.1): `==`a··` / `··b`==` reads `a·····b` (recorded, 1.15.0).
      case "inlineCode": {
        const code = (child as ValueNode).value.replace(/\r\n|\r|\n/gu, " ");
        // Opening a line, its leading whitespace goes, a no-break space too: `==a` / `` ` x` `` /
        // `b==` reports `a\nx\nb` and `` `⍽` `` an empty line, where a text's `&nbsp;` there stays
        // (recorded, 1.15.0; the nightly `pool` sweep, 2026-12-13).
        // Only from a code span at its source line's first column: behind any indent its content
        // stays, `==a` / `··\` x\`` / `b==` reporting ` x` and `····\`\`\`` / `····[[a#h` its four
        // spaces (recorded, 1.15.0; the nightly `structure` sweep, 2026-12-13).
        const opens = child.position?.start?.offset;
        const atColumnZero =
          opens === undefined ||
          source === undefined ||
          opens === 0 ||
          /[\r\n]/u.test(source[opens - 1]!);
        out +=
          out.endsWith("\n") && atColumnZero ? code.replace(/^\s+/u, "") : code;
        return;
      }
      case "break": {
        before.text += "\n";
        before.escaped.push(false);
        // Display math swallows the line ending after it, and the next line's leading
        // whitespace is what stands in for it: `==, $$y^2` / `y^2$$` / `===` reads `, ⟨math⟩=`
        // and `==a $$x$$` / `·b==` reads `a ⟨math⟩ b`, where `==a $x$` / `b==` keeps its
        // `\n` (recorded, 1.15.0; the differential fuzz, 2026-11-07). The whitespace comes
        // from the source, since the reader strips it from the line's text.
        if (
          wasDisplay &&
          source !== undefined &&
          !backslashBreak(child, source)
        ) {
          const indent = breakIndent(child, source);
          if (indent !== undefined) {
            out = out.slice(0, displayEnd) + indent;
            return;
          }
        }
        out += "\n";
        return;
      }
      case "wikilink": {
        const link = child as WikilinkNode;
        // `??`, as in `mdastText`: a written empty alias renders as nothing, `==[[a|]] [x]==`
        // reports ` [x]` (recorded, 1.15.0; the probe sweep, 2026-12-12).
        out += link.embedded
          ? embedDisplay(link, source)
          : (link.value ??
            link.alias ??
            [link.path, link.heading].filter(Boolean).join(" > "));
        return;
      }
      case "tag":
        out += `#${(child as ValueNode).value}`;
        return;
      // A link whose label is only a footnote marker renders nothing here too: `==[^blk](u)==`
      // reports an empty highlight (recorded, 1.15.0; the nightly grammar sweep, 2026-12-12).
      case "link":
        if (footnoteOnlyLabel(child, source)) return;
        break;
      // An image the vault resolves renders as an embed, which reads its path, as in `mdastText`:
      // `==🔴![alt](<a b.png>)==` reports the highlight `a b.png` (recorded, 1.15.0; the `wide`
      // trial, 2026-12-11).
      case "image": {
        const url = (child as { url?: string }).url ?? "";
        if (isVaultTarget(url)) out += url;
        return;
      }
      case "inlineMath":
        out += "\u27e8math\u27e9";
        afterDisplay =
          (child as unknown as { data?: { display?: boolean } }).data
            ?.display === true;
        displayEnd = out.length;
        return;
      // Renders nothing, and it carries its parsed body as children.
      case "comment":
        return;
      case "html":
        out += rawHtmlText((child as ValueNode).value);
        return;
      // A reference renders a marker, which reads `⟨fn⟩` as an inline note's does: `==[^1]==` over
      // `[^1]: x` reports the highlight `⟨fn⟩` (recorded, 1.15.0; the differential fuzz,
      // 2026-12-05). Since 1.16 an undefined one does too, labelled with its name and linking
      // nowhere (recorded, 1.16.2), where 1.15 showed the bare label.
      case "footnoteReference":
        if (defined) out += "\u27e8fn\u27e9";
        return;
      // An inline note renders as a marker here too, so its body is not part of
      // the surrounding construct: `# ==^[inline]==` reports the highlight as
      // `⟨fn⟩`, where walking the children reported `inline`. Without this case the
      // body leaks into whichever construct encloses it, since the default below
      // descends into it.
      case "footnote":
        out += "\u27e8fn\u27e9";
        return;
      // A reference nothing defines renders its brackets and label as written, around its
      // text, as in `mdastText`: `==[a][nope]==` reports the highlight `[a][nope]` (recorded,
      // 1.15.0; the `wide` differential trial, 2026-12-11).
      case "linkReference":
      case "imageReference": {
        const from = child.position?.start?.offset;
        const to = child.position?.end?.offset;
        if (
          references === undefined ||
          source === undefined ||
          from === undefined ||
          to === undefined ||
          references.has(referenceKey(child))
        )
          break;
        const children = (child as { children?: Node[] }).children ?? [];
        const first = children[0]?.position?.start?.offset;
        const last = children[children.length - 1]?.position?.end?.offset;
        if (
          child.type === "linkReference" &&
          first !== undefined &&
          last !== undefined &&
          from <= first &&
          last <= to
        ) {
          out += source.slice(from, first);
          for (const grandchild of children) walk(grandchild);
          out += source.slice(last, to);
        } else {
          out += imageReferenceSpelling(child, source, from, to);
        }
        return;
      }
      default:
        break;
    }

    const children = (child as { children?: Node[] }).children;
    if (children) for (const grandchild of children) walk(grandchild);
    // Display math ending a wrapper keeps the line ending after the wrapper.
    afterDisplay = false;
  };

  walk(node);
  return out;
}

/** Once inside one of these, no descendant is a block boundary. */
const PHRASING_HOSTS = new Set([
  "paragraph",
  "heading",
  "tableCell",
  "calloutTitle",
]);

/** An inline link's destination, as the comment scan reads one straight after a label. */
const LINK_DESTINATION =
  /^\((?:<[^<>\n]*>|[^\s()]*)(?:\s+(?:"[^"]*"|'[^']*'))?\)/u;

/**
 * Whether the `[` at `open` is closed by the `]` at `close`, brackets paired as link text pairs
 * them: a backslash escapes the character after it.
 */
function closesAt(value: string, open: number, close: number): boolean {
  let depth = 0;
  for (let at = open; at <= close; at++) {
    const char = value[at];
    if (char === "\\") {
      at++;
      continue;
    }
    if (char === "[") depth++;
    else if (char === "]") {
      depth--;
      if (depth === 0) return at === close;
    }
  }
  return false;
}

/** Past every offset in a note: where what an inline note's body references is numbered. */
const NOTE_BODY_RANK = 1e12;

const BLOCK_TYPES = new Set([
  "callout",
  "calloutTitle",
  "paragraph",
  "heading",
  "listItem",
  "blockquote",
  "code",
  "math",
  "table",
  "tableRow",
  "tableCell",
  "thematicBreak",
  "html",
  "footnoteDefinition",
]);

/** Identifiers the document defines, so a reference can be told from bare text. */
export function definedFootnotes(tree: Node): Set<string> {
  const defined = new Set<string>();
  visit(tree, (node: Node) => {
    // A definition written inside a `%%` comment does not define. Measured:
    // `%%` / `[^1]: buried` / `%%` / `text[^1] ref` renders `text1 ref`, the
    // bare label of an *undefined* reference. The asymmetry is Obsidian's --
    // a reference inside a comment is still indexed by `metadataCache`, while
    // a definition inside one binds nothing.
    if (node.type === "comment") return SKIP;
    if (node.type === "footnoteDefinition") {
      defined.add(
        String((node as unknown as { identifier: string }).identifier),
      );
    }
    return;
  });
  return defined;
}

/**
 * `$$…$$` written inline, marked so the `break` beside it can be dropped.
 *
 * The NUL is a marker, not output: it is stripped before the text is returned, so
 * display and inline math still compare identically. Reusing the plain placeholder
 * here instead made the check fire for *every* inline formula, which cost 11 cases.
 */
const DISPLAY_INLINE_MATH = "\u27e8math\u27e9\u0000";
/**
 * The separator a block's end pushes in `mdastText`. A private character, read as a space when
 * the parts are joined, so that the look-back for whitespace between display math and a line
 * ending, which steps over any whitespace, stops at a block's end: `$$y$$` / blank / `%%x%%` / `b` reads
 * `⟨math⟩ b` (recorded, 1.15.0; the differential fuzz, 2026-12-11).
 */
// A noncharacter: `&#1` renders U+0001 itself, which the old separator turned into a space
// (`foo&#1#0`; the nightly `pool` sweep, 2026-12-11).
const BLOCK_GAP = "\ufdd0";

/** Labels the document defines, so a dangling reference can be told from a live one. */
/**
 * How an undefined reference with no placed children renders: an image reference shows its alt
 * text decoded and its label as written (`![a\\!b][nope]` reads `![a!b][nope]`; recorded, 1.15.0;
 * the nightly `pool` sweep, 2026-12-11), anything else its source.
 */
function imageReferenceSpelling(
  node: Node,
  source: string,
  from: number,
  to: number,
): string {
  const spelled = source.slice(from, to);
  if (node.type !== "imageReference") return spelled;
  const { alt, referenceType } = node as unknown as {
    alt?: string | null;
    referenceType?: string;
  };
  if (alt == null) return spelled;
  // The label's own `[`: the last unescaped one, so `![x][\[w]]` keeps `][\[w]` (recorded,
  // 1.15.0; the nightly `wide` sweep, 2026-12-13).
  let opener = spelled.length - 2;
  for (; opener >= 0; opener--) {
    if (spelled[opener] !== "[") continue;
    let slashes = 0;
    while (spelled[opener - 1 - slashes] === "\\") slashes += 1;
    if (slashes % 2 === 0) break;
  }
  const tail = referenceType === "shortcut" ? "]" : spelled.slice(opener - 1);
  return `![${alt}${labelAsRead(node, tail)}`;
}

/**
 * A reference's `][label]` as the renderer shows it. Sliced from the source, a label over lines
 * keeps their container prefixes, which the reader strips: `>` / `·![[*em` / `*]][link` /
 * `>·····link](u)` reads `…][link link](u)` (recorded, 1.15.0; the nightly `structure` sweep,
 * 2026-12-12). Only the quote markers go, read off the source, not remark-parse 8's `label`,
 * which is decoded: `[foo][ref\[` / `]` keeps its backslash (the nightly `pool` sweep). A `>`
 * opening a label's later line is always a prefix, since no quote starts inside a label.
 */
function labelAsRead(node: Node, tail: string): string {
  const { referenceType } = node as unknown as { referenceType?: string };
  if (referenceType !== "full" || !/[\r\n]/u.test(tail)) return tail;
  // Any whitespace between the markers too: `> > [x][^1` / `>     > 1]` reads `[x][^1 1]` (recorded,
  // 1.15.0; the nightly `structure` sweep, 2026-12-13).
  // Only the container's markers, though: a `>` past them is the label's own text where the reader
  // kept it, `> > [x][link` / `> >     > link](u)` reading `[x][link > link](u)` and `[x][a` /
  // `····> b](u)` `[x][a > b](u)` (recorded, 1.15.0; the nightly `structure` sweep, 2026-12-17).
  // remark-parse 8's `label` shows which it kept; counted from it, since its escapes are decoded.
  const label = (node as unknown as { label?: string }).label;
  const kept =
    typeof label === "string"
      ? label
          .split(/\r\n?|\n/u)
          .map(
            (line) =>
              /^[ \t]*((?:>[ \t]*)*)/u.exec(line)![1]!.split(">").length - 1,
          )
      : [];
  let line = 0;
  return tail.replace(
    /([\r\n])([ \t]*(?:>[ \t]*)+)/gu,
    (_, ending: string, prefix: string) => {
      line += 1;
      const keep = kept[line] ?? 0;
      if (keep === 0) return ending;
      // Drop markers from the front until `keep` remain, with the whitespace before them.
      const markers = [...prefix.matchAll(/>/gu)];
      const from = markers[markers.length - keep]?.index ?? 0;
      return ending + prefix.slice(from);
    },
  );
}

/**
 * A text's characters as Obsidian's renderer shows them, where remark-parse 8 decoded a
 * character reference that is none: rp8 reads `&am;` as `&` and decodes a bare `&` after a
 * reference as that reference (`&#35;tag &=x5B;` reads `#tag #=x5B;`), while the renderer
 * decodes as CommonMark does and shows `&am;` and `&=x5B;` (recorded, 1.15.0; the nightly `pool`
 * sweep, 2026-12-11). `legacy` keeps rp8's reading by decision, so the projection reads such a
 * text's rendering off its source. A single line only, where the slice is the text itself.
 */
/**
 * Each text's characters as the renderer shows them (`rendersAs`), before block ids are stripped
 * off them, which a later re-read would undo (`&lt;b ^x` reads `<b`; the nightly `wide` sweep).
 */
function renderReferences(tree: Root, source: string): Root {
  // rp8 decodes `&#xD;` as a line ending, splitting the text into unplaced texts and a break.
  // A one-line paragraph of only those is read off its own source instead: `&#35;tag &=x5B;&#xD;`
  // shows `#tag &=x5B;` and a space (recorded, 1.15.0; the nightly `pool` sweep, 2026-12-11).
  visit(tree, (node: Node, _index, parent) => {
    if (node.type !== "paragraph" && node.type !== "heading") return;
    const children = (node as { children?: Node[] }).children ?? [];
    if (children.length === 0) return;
    // Unplaced texts inside a wrapper too, a reverted image's in a strong: `**![` / `fo\+@` /
    // `ng]]**` shows `fo+@` (recorded, 1.15.0; the nightly `structure` sweep, 2026-12-14).
    const nested: ValueNode[] = [];
    for (const child of children) {
      if (child.type === "text" || child.position === undefined) continue;
      visit(child, "text", (inner: Node) => {
        if (inner.position === undefined) nested.push(inner as ValueNode);
      });
    }
    if (nested.length > 0) {
      const block = source.slice(
        node.position?.start?.offset ?? 0,
        node.position?.end?.offset ?? source.length,
      );
      for (const inner of nested)
        if (block.includes(inner.value))
          inner.value = rendersAs(decodeEscapes(inner.value), inner.value);
    }
    if (children.every((child) => child.position !== undefined)) return;
    // A run of them opening the paragraph, up to its first placed node on the same line, is read
    // off that line's source too, as a one-line paragraph is: `&&amp; &#35;tag &=x5B;&#x5B;a&#xD;`
    // over a `[^1]: def` line shows `&=x5B;`, where rp8 reuses the `&#35;` for the bare `&`
    // (recorded, 1.15.0; the nightly `pool` sweep, 2026-12-15).
    {
      const firstPlaced = children.findIndex(
        (child) => child.position !== undefined,
      );
      const start = node.position?.start?.offset;
      const end = children[firstPlaced]?.position?.start?.offset;
      if (
        firstPlaced > 0 &&
        start !== undefined &&
        end !== undefined &&
        children
          .slice(0, firstPlaced)
          .every((child) => child.type === "text" || child.type === "break")
      ) {
        const spelled = source.slice(start, end);
        if (!/[\r\n]/u.test(spelled))
          children.splice(0, firstPlaced, {
            type: "text",
            value: rendersAs(decodeEscapes(spelled), spelled),
          } as Node);
      }
    }
    // Beside other nodes, each unplaced text is its own raw slice, read with its escapes decoded:
    // `![` / `g\]] [^1]` shows `![ g]] 1` (recorded, 1.15.0; the nightly `pool` sweep, 2026-12-13).
    if (
      !children.every(
        (child) => child.type === "text" || child.type === "break",
      )
    ) {
      const block = source.slice(
        node.position?.start?.offset ?? 0,
        node.position?.end?.offset ?? source.length,
      );
      for (const child of children) {
        if (child.type !== "text" || child.position !== undefined) continue;
        const value = (child as ValueNode).value;
        if (block.includes(value))
          (child as ValueNode).value = rendersAs(decodeEscapes(value), value);
      }
      // A run of unplaced texts and the breaks a reference made (`&#10;`) between placed nodes, within
      // one source line, is read off that stretch of the line as one text: `*a* foo&#10;&#` +
      // U+00A0 + `0;bar` shows `a foo &# 0;bar`, where each text read alone lost the `&#` the
      // breaks covered (recorded, 1.15.0; the nightly `pool` sweep, 2026-12-17).
      const loose = (child: Node | undefined): boolean =>
        child !== undefined &&
        (child.type === "text" || child.type === "break") &&
        child.position === undefined;
      for (let at = 0; at < children.length; at++) {
        if (!loose(children[at])) continue;
        let end = at;
        while (loose(children[end + 1])) end += 1;
        const run = children.slice(at, end + 1);
        const from =
          children[at - 1]?.position?.end?.offset ??
          (at === 0 ? node.position?.start?.offset : undefined);
        const to =
          children[end + 1]?.position?.start?.offset ??
          (end === children.length - 1
            ? node.position?.end?.offset
            : undefined);
        if (
          run.some((child) => child.type === "break") &&
          from !== undefined &&
          to !== undefined
        ) {
          const spelled = source.slice(from, to);
          if (!/[\r\n]/u.test(spelled))
            children.splice(at, run.length, {
              type: "text",
              value: rendersAs(decodeEscapes(spelled), spelled),
            } as Node);
        }
      }
      return;
    }
    const from = node.position?.start?.offset;
    const to = node.position?.end?.offset;
    if (from === undefined || to === undefined) return;
    const spelled = source.slice(from, to);
    if (node.type === "heading") return;
    if (!/[\r\n]/u.test(spelled)) {
      (node as unknown as { children: Node[] }).children = [
        {
          type: "text",
          value: rendersAs(decodeEscapes(spelled), spelled),
        } as Node,
      ];
      return;
    }
    // Over lines too, each read off its own source, where no container prefix stands before
    // them: `a` / `foo&#10;&#{10;bar` shows `a foo &#{10;bar` (recorded, 1.15.0; the nightly
    // `pool` sweep, 2026-12-13).
    // In a quote too, each later line read past its quote markers: `> x` / `![a\` / `b]` with
    // `\r` endings shows `x ![a b]` (recorded, 1.15.0; the nightly `structure` sweep, 2026-12-13).
    // In a list item too, each later line read past its leading whitespace, which a paragraph's
    // continuation line renders without: `- ![` / `&notre]l` shows `![ ¬re]l` (recorded, 1.15.0;
    // the nightly `pool` sweep, 2026-12-16).
    const container = (parent as Node | undefined)?.type;
    if (
      container !== "root" &&
      container !== "blockquote" &&
      container !== "listItem"
    )
      return;
    // A line ending in an unescaped backslash, all but the last, ends in a hard break, so that
    // backslash is no text: `foo\` / `foo&#10;` shows `foo foo` (recorded, 1.15.0; the nightly
    // `pool` sweep, 2026-12-13).
    const lines = spelled
      .split(/\r\n?|\n/u)
      .map((line, index) =>
        index > 0 && container === "blockquote"
          ? line.replace(/^[ \t]*(?:>[ \t]?)+/u, "")
          : index > 0 && container === "listItem"
            ? // Past any quote markers too, the item being in a quote: `> - ![` / `> &copy;]l`.
              line.replace(/^[ \t]*(?:>[ \t]?)*[ \t]*/u, "")
            : line,
      )
      .map((line, index, all) => {
        if (index === all.length - 1) return line;
        let slashes = 0;
        while (line[line.length - 1 - slashes] === "\\") slashes += 1;
        return slashes % 2 === 1 ? line.slice(0, -1) : line;
      });
    (node as unknown as { children: Node[] }).children = lines.flatMap(
      (line, index) => [
        ...(index > 0 ? [{ type: "break" } as Node] : []),
        // Its escapes decoded, a line with no `&` too: `\~~te` / `foo&#10;` shows `~~te foo`
        // (recorded, 1.15.0; the nightly `pool` sweep, 2026-12-13).
        { type: "text", value: rendersAs(decodeEscapes(line), line) } as Node,
      ],
    );
  });
  visit(tree, "text", (node: Node, _index, parent) => {
    const from = node.position?.start?.offset;
    const to = node.position?.end?.offset;
    if (from === undefined || to === undefined) return;
    const text = node as ValueNode;
    const spelled = source.slice(from, to);
    // A bare web address is literal text, shown as remark-parse 8 read it: a backslash escapes
    // nothing, `https://e.test/p&amp;\[x` shows `https://e.test/p&\[x` (recorded, 1.15.0; the
    // nightly grammar sweep, 2026-12-11), and a reference it does not decode stays, as `&#1` in
    // `&#1a@e.test` (the probe sweep, 2026-12-12). Its text starts where the link does, or one past
    // an autolink's `<` (`<https://e.test/a&amp;\[b>` too).
    const linkFrom = (parent as Node | undefined)?.position?.start?.offset;
    const literal =
      (parent as Node | undefined)?.type === "link" &&
      linkFrom !== undefined &&
      (linkFrom === from ||
        (linkFrom === from - 1 && source[linkFrom] === "<") ||
        // Or past a `<mailto:` the autolink's text leaves out: `<mailto:@\.test>` shows
        // `@\.test` (recorded, 1.15.0; the nightly `pool` sweep, 2026-12-13).
        (linkFrom === from - "<mailto:".length &&
          /^<mailto:/iu.test(source.slice(linkFrom, from))));
    // A text still spelled with its backslash escapes was never decoded, as remark-parse 8 leaves
    // an image reference nothing defines: `![foo\[bar]` shows `![foo[bar]` (recorded, 1.15.0; the
    // nightly `pool` sweep, 2026-12-12). A decoded text has lost them, so it never equals its spelling.
    if (!literal && text.value === spelled && /\\[!-/:-@[-`{-~]/u.test(spelled))
      text.value = decodeEscapes(spelled);
    if (!literal) text.value = rendersAs(text.value, spelled);
  });
  return tree;
}

function rendersAs(value: string, spelled: string | undefined): string {
  if (
    spelled === undefined ||
    !spelled.includes("&") ||
    /[\r\n]/u.test(spelled)
  )
    return value;
  // remark-parse 8 splits text where an email address starts, a link label included, so a
  // reference running into one is never read: `[&copya@e.test](u)` shows `&copya@e.test`, where
  // `[&copya](u)` shows `©a` and `[&copy;a@e.test](u)` `©a@e.test` (recorded, 1.15.0; the probe
  // sweep, 2026-12-12). Its `&` is held back from the decoder.
  // Counted as a run, so `[\\\\&copya@e.test](u)` holds an unescaped one.
  spelled = spelled.replace(
    EMAIL_AFTER_AMPERSAND,
    (whole: string, slashes: string) =>
      slashes.length % 2 === 1 ? whole : `${slashes}\ue000`,
  );
  let decoded = "";
  let rest = spelled;
  // A backslash escape is the character itself, decoding nothing: `\&am;` shows `&am;`.
  for (const match of spelled.matchAll(/\\([!-/:-@[-`{-~])/gu)) {
    const at = spelled.length - rest.length;
    decoded += decodeHtml(spelled.slice(at, match.index)) + match[1];
    rest = spelled.slice(match.index + match[0].length);
  }
  decoded += decodeHtml(rest);
  decoded = decoded.replaceAll("\ue000", "&");
  return decoded === value ? value : decoded;
}

/** An `&` whose reference runs into an email address's local part and domain. */
// An escaped `&` is no reference at all, and its escape still goes: `[\&a@e.test](u)` shows
// `&a@e.test` (recorded, 1.15.0; the probe sweep, 2026-12-12).
// Any `@` ends the reference, whatever follows it: `&not@ral`, `&not@` and `&not.@x` show as
// spelled, while `&not @x` and `&not;@ral` decode (recorded, 1.15.0; the nightly `pool` sweep,
// 2026-12-13).
const EMAIL_AFTER_AMPERSAND = /(\\*)&(?=#?[A-Za-z0-9._+-]*@)/gu;

/** HTML's legacy names, which a browser decodes without a semicolon, longest first. */
const LEGACY_NAMES = [...characterEntitiesLegacy].sort(
  (a, b) => b.length - a.length,
);

/**
 * Character references decoded as a browser decodes text: a numeric reference with or without its
 * semicolon (U+FFFD out of range), a named one with its semicolon, and with none the longest
 * legacy name opening the run (`&amp` and `&copyx` decode, `&am;` does not).
 */
function decodeHtml(text: string): string {
  return text.replace(
    /&(?:#(\d+);?|#[Xx]([\dA-Fa-f]+);?|([A-Za-z][A-Za-z\d]*)(;?))/gu,
    (
      whole: string,
      decimal?: string,
      hex?: string,
      name?: string,
      semicolon?: string,
    ): string => {
      if (name !== undefined) {
        if (semicolon) {
          const named = decodeNamedCharacterReference(name);
          if (named !== false) return named;
        }
        const legacy = LEGACY_NAMES.find((candidate) =>
          name.startsWith(candidate),
        );
        if (legacy === undefined) return whole;
        const named = decodeNamedCharacterReference(legacy);
        return named === false ? whole : named + whole.slice(1 + legacy.length);
      }
      const code = Number.parseInt(
        (decimal ?? hex)!,
        decimal === undefined ? 16 : 10,
      );
      if (
        !Number.isFinite(code) ||
        code === 0 ||
        code > 0x10ffff ||
        (code >= 0xd800 && code <= 0xdfff)
      )
        return "\uFFFD";
      return WINDOWS_1252.get(code) ?? String.fromCodePoint(code);
    },
  );
}

/**
 * HTML's table for a numeric reference in 0x80-0x9F, which reads it as windows-1252: `&#128;`
 * shows `€` (recorded, 1.15.0; the probe sweep, 2026-12-12). The five it leaves undefined stay.
 */
const WINDOWS_1252 = new Map<number, string>(
  [
    [0x80, 0x20ac],
    [0x82, 0x201a],
    [0x83, 0x0192],
    [0x84, 0x201e],
    [0x85, 0x2026],
    [0x86, 0x2020],
    [0x87, 0x2021],
    [0x88, 0x02c6],
    [0x89, 0x2030],
    [0x8a, 0x0160],
    [0x8b, 0x2039],
    [0x8c, 0x0152],
    [0x8e, 0x017d],
    [0x91, 0x2018],
    [0x92, 0x2019],
    [0x93, 0x201c],
    [0x94, 0x201d],
    [0x95, 0x2022],
    [0x96, 0x2013],
    [0x97, 0x2014],
    [0x98, 0x02dc],
    [0x99, 0x2122],
    [0x9a, 0x0161],
    [0x9b, 0x203a],
    [0x9c, 0x0153],
    [0x9e, 0x017e],
    [0x9f, 0x0178],
  ].map(([from, to]) => [from!, String.fromCodePoint(to!)]),
);

/** The texts below `node` joined, line breaks as `\n`, for bracket counting. */
function plainText(node: Node): string {
  if (node.type === "text") return (node as ValueNode).value;
  if (node.type === "break") return "\n";
  return ((node as { children?: Node[] }).children ?? [])
    .map(plainText)
    .join("");
}

export function definedReferences(tree: Node): Set<string> {
  const defined = new Set<string>();
  visit(tree, "definition", (node: Node) => {
    defined.add(referenceKey(node));
  });
  return defined;
}

/**
 * A link label as remark-parse 8 matches it: as mdast's identifier, but not trimmed, so
 * `[\nbar]: /url` defines ` bar` and leaves `[foo][bar]` as text, while `[b\nar]:` matches
 * `[b ar]` (recorded, 1.15.0; the nightly `pool` sweep, 2026-12-13). The identifier keeps the
 * label's escapes (`[bar][foo\!]` is not `[foo!]`, `commonmark/links/545`); only its edges are
 * put back.
 */
export function referenceKey(node: Node): string {
  const { label, identifier } = node as unknown as {
    label?: string | null;
    identifier: string;
  };
  const written = String(label ?? "");
  return (
    (/^\s/u.test(written) ? " " : "") +
    String(identifier) +
    (/\s$/u.test(written) ? " " : "")
  );
}

/**
 * A formula as Obsidian hands it to MathJax, with a no-break space entity-encoded.
 *
 * Measured from `data-latex`: `$⟨nbsp⟩x⟨nbsp⟩$` is reported as the literal six
 * characters `&nbsp;` either side of the `x`, and the stored html agrees --
 * `data-latex="&amp;nbsp;x&amp;nbsp;"` is the escaped spelling of that string, so this
 * is Obsidian's own encoding and not the recorder's. The tree keeps U+00A0 because
 * that is what the source holds; only the projection speaks the renderer's dialect.
 *
 * Encoding here rather than relaxing the comparison's trim is what makes it work at
 * all: `alignMath` trims the formula's edges, and `String.prototype.trim` counts
 * U+00A0 as whitespace, so a raw no-break space at either end is removed from our
 * side before the two are ever compared. As `&nbsp;` it is no longer trimmable.
 *
 * U+00A0 alone, because that is the only character the corpus can adjudicate: it
 * holds exactly one formula containing one, and none containing a raw `&`, `<` or
 * `>`. Widening to those would be a guess dressed as a rule.
 */
function renderedTex(value: string): string {
  return value.replaceAll("\u00a0", "&nbsp;");
}

/**
 * Whether `node` opens a continuation line of its paragraph or heading: only container prefixes
 * (`>`, spaces, tabs) between it and the line ending before it, which falls inside the block.
 * The renderer drops whitespace there, a no-break space included, where remark-parse 8 drops only
 * spaces and tabs: `a` / `$\u00a0x$` renders the formula `x`, and `==a` / `\u00a0b==` the
 * highlight `a\nb` (recorded, 1.15.0). On a block's first line it stays (`$\u00a0x$` alone is
 * `&nbsp;x`).
 */
const LINE_OPENERS = new WeakSet<Node>();
/** Each line opener's indent past its containers' prefixes. */
const LINE_INDENT = new WeakMap<Node, string>();

/**
 * The indent past its containers of an element other than text, a formula or a highlight that
 * opens a continuation line, for the highlight rule that trims such an element's leading
 * whitespace: behind an indent it keeps it, `==a` / `··[⍽](u)` / `b==` reports the no-break
 * space where `==a` / `[⍽](u)` / `b==` does not (recorded, 1.15.0; the nightly `grammar` sweep,
 * 2026-12-19).
 */
const ELEMENT_INDENT = new WeakMap<Node, string>();

function indexLineOpeners(tree: Node, source: string): void {
  visitParents(tree, (node: Node, ancestors: Node[]) => {
    if (
      node.type !== "inlineMath" &&
      node.type !== "text" &&
      node.type !== "highlight" &&
      node.type !== "break" &&
      ancestors.some((a) => a.type === "highlight")
    ) {
      let at = node.position?.start?.offset;
      if (at === undefined) return;
      while (at > 0 && /[ \t>]/u.test(source[at - 1]!)) at -= 1;
      if (source[at - 1] === "\n" || source[at - 1] === "\r")
        ELEMENT_INDENT.set(node, indentPastContainers(source, at, ancestors));
      return;
    }
    if (
      node.type !== "inlineMath" &&
      node.type !== "text" &&
      node.type !== "highlight"
    )
      return;
    const block = [...ancestors]
      .reverse()
      .find((a) => a.type === "paragraph" || a.type === "heading");
    const blockStart = block?.position?.start?.offset;
    let at = node.position?.start?.offset;
    if (blockStart === undefined || at === undefined) return;
    while (at > 0 && /[ \t>]/u.test(source[at - 1]!)) at -= 1;
    if (
      at > blockStart &&
      (source[at - 1] === "\n" || source[at - 1] === "\r") &&
      // A formula only where nothing but its containers' prefixes stands before it: `a` /
      // `··$\u00a0x$` and `- a` / `···$\u00a0x$` keep `&nbsp;x`, where `a` / `$\u00a0x$` and
      // `1. a` / `····$\u00a0x$` render `x` (recorded, 1.15.0; the differential fuzz,
      // 2026-12-11). Text drops it either way (`==a` / `··\u00a0b==` reads `a\nb`).
      (node.type !== "inlineMath" ||
        indentPastContainers(source, at, ancestors) === "") &&
      !afterDisplayMath(node, ancestors, source)
    ) {
      LINE_OPENERS.add(node);
      LINE_INDENT.set(node, indentPastContainers(source, at, ancestors));
    }
  });
}

/**
 * Whether the line ending before `node` follows display math, which swallows it: then no line
 * starts there for the renderer, and `$$x$$` / `$\u00a0$` keeps `&nbsp;` (recorded, 1.15.0; the
 * nightly `structure` sweep, 2026-12-11).
 */
function afterDisplayMath(
  node: Node,
  ancestors: Node[],
  source: string,
): boolean {
  const parent = ancestors[ancestors.length - 1] as
    { children?: Node[] } | undefined;
  const siblings = parent?.children ?? [];
  let index = siblings.indexOf(node) - 1;
  if (siblings[index]?.type !== "break") return false;
  // A backslash break keeps its line ending, so a line starts there after all: `==$$ $$\` /
  // `&#9;==` reports `⟨math⟩\n` (recorded, 1.15.0; the probe sweep, 2026-12-12).
  if (backslashBreak(siblings[index]!, source)) return false;
  index -= 1;
  // Whitespace spelled as a reference is no whitespace to the swallowed line ending, so it stops
  // here as in the look-back: `==$$x$$ &#9;` / `&#9;==` drops the second tab (recorded, 1.15.0;
  // the probe sweep, 2026-12-12).
  while (
    siblings[index]?.type === "text" &&
    /^[^\S\r\n]*$/u.test((siblings[index] as ValueNode).value) &&
    !spelledReference(siblings[index]!, source)
  )
    index -= 1;
  const math = siblings[index] as
    { type: string; data?: { display?: boolean } } | undefined;
  return math?.type === "inlineMath" && math.data?.display === true;
}

/**
 * Whether Obsidian would resolve this destination against the vault.
 *
 * A colon **anywhere** marks it external, not merely a leading scheme. That is
 * measured rather than assumed: `[link](foo\)\:)` is a link to `foo):` in both our
 * tree and Obsidian's, and Obsidian renders it `class="external-link"` -- so the
 * recorder, which captures `a.internal-link`, reports no link where a leading-scheme
 * test reported one. Across the corpus no internal link's destination holds a colon,
 * and every `mailto:` and `https://` one already did.
 *
 * Note this is a *classification* question and not a resolution one. Obsidian's real
 * answer depends on the vault -- `b.md` and `/uri` are external in the recording while
 * `#fragment` is internal -- and the harness has no vault to consult, so the test only
 * has to agree with the recording on the cases the corpus holds. It does, on all 500.
 */
// A protocol-relative `//…` too: `[b](//e.test/x)`, `[b](//)` and `![i](//url.png)` link and
// embed in the vault (recorded, 1.15.0; the nightly `structure` sweep, 2026-12-13).
const isVaultTarget = (url: string): boolean =>
  url !== "" && !url.includes(":");

/**
 * Whether a destination percent-decodes. A link's that does not is external: `[a](u%E2%82)` records
 * no link (1.15.0; the nightly `pool` sweep, 2026-12-13), as `%zz` was recorded before. An image's
 * is still an embed (`![a](u%E2.png)` embeds `u%E2.png`).
 */
function decodes(url: string): boolean {
  try {
    decodeURI(url);
    return true;
  } catch {
    return false;
  }
}

/** Source spans of the emphasis-like wrappers inside `block` that close by `at`. */
function wrapperSpans(block: Node, at: number): [number, number][] {
  const spans: [number, number][] = [];
  visit(block, (node: Node) => {
    if (
      node.type !== "emphasis" &&
      node.type !== "strong" &&
      node.type !== "delete" &&
      node.type !== "highlight"
    )
      return;
    const start = node.position?.start?.offset;
    const end = node.position?.end?.offset;
    if (start !== undefined && end !== undefined && end <= at)
      spans.push([start, end]);
  });
  return spans;
}

/** Source spans of the constructs inside `block`, whose brackets are their own. */
function constructSpans(block: Node): [number, number, string][] {
  const spans: [number, number, string][] = [];
  visit(block, (node: Node) => {
    if (node === block) return;
    if (
      node.type === "text" ||
      node.type === "emphasis" ||
      node.type === "strong" ||
      node.type === "delete" ||
      node.type === "highlight" ||
      node.type === "break"
    ) {
      return;
    }
    const start = node.position?.start?.offset;
    const end = node.position?.end?.offset;
    if (start !== undefined && end !== undefined)
      spans.push([start, end, node.type]);
    return SKIP;
  });
  return spans;
}

/**
 * Whether an unescaped `[` is still open at `at`, counting from `from`.
 *
 * This is what licenses a `]` run *after* an escaped-bracket block identifier. With no
 * closers behind it the identifier always registers, but `\[^1]` registers nothing
 * while `[[\[^1]` and `[\[^1]]]` both do -- the trailing `]` has to be answering an
 * opener that is still outstanding. Presence is not enough:
 * `# ![[[[link](u)]]](\[^1]` has four openers before the identifier and all of them
 * are already closed, so it registers nothing too.
 *
 * Escaped brackets are skipped on both sides, since a `\[` opens nothing and a `\]`
 * closes nothing. An unescaped `]` anywhere before the identifier answers no. Counted over the block rather than the line, which
 * `[^[[a#` / `\[^1]` is what settles: its closer answers an opener one line up.
 */
function bracketStillOpen(
  source: string,
  from: number,
  at: number,
  block?: Node,
): boolean {
  const skip = block ? constructSpans(block) : [];
  // An opener inside emphasis-like wrapping that closes before the identifier is the wrapper's,
  // opening nothing past it: `_[a_ \[^1]`, `*[a* \[^1]`, `==[a== \[^1]` and `~~[a~~ \[^1]` keep
  // `^1`, while `[_a_ \[^1]` registers it (recorded, 1.15.0; the nightly grammar sweep,
  // 2026-12-13).
  const wrappers = block ? wrapperSpans(block, at) : [];
  const opened: [number, number][] = [];
  let depth = 0;
  let holdsBracket = false;
  for (let index = from; index < at; index++) {
    for (const [start] of wrappers)
      if (start === index) opened.push([start, depth]);
    for (let last = opened.at(-1); last; last = opened.at(-1)) {
      const wrapper = wrappers.find(([start]) => start === last![0])!;
      if (wrapper[1] > index) break;
      depth = Math.min(depth, last[1]);
      opened.pop();
      // And a wrapper holding an unescaped `[` at all, closed or not, keeps the caret whatever is
      // open outside it: `[==[==\[^1]`, `[_[a_ \[^1]` and `[==[a]== \[^1]` keep `^1`, while
      // `[==a==\[^1]` and `[==\[==\[^1]` register it (recorded, 1.15.0; the nightly grammar
      // sweep, 2026-12-14).
      if (/(?<!\\)(?:\\\\)*\[/u.test(source.slice(wrapper[0], wrapper[1])))
        holdsBracket = true;
    }
    const span = skip.find(([start, end]) => start <= index && index < end);
    if (span) {
      // A wikilink's closer still closes an opener outstanding before it: `[ [[a]] \[^1]` and
      // `[[[[a#h]] b` / `\[^1]` register nothing, while `[[a]] [ \[^1]`, `[ $a$ \[^1]` and
      // `` [ `c` \[^1] `` register `1` (recorded, 1.15.0; the differential fuzz, 2026-12-11).
      // A link's or an image's too: `[x [l](u) \[^1]` and `[[l](u), \[^1]` register nothing (the nightly
      // grammar sweep, 2026-12-11). Only one ending before the identifier, not one holding it.
      if (
        (span[2] === "wikilink" ||
          // An inline note's closer too: `[ ^[n] \[^1]` registers nothing (recorded, 1.15.0;
          // the nightly `pool` sweep, 2026-12-12).
          // And a footnote reference's, defined or not: `[ [^b] \[^1]` and `[^[[a#` / `[^[[a#]` /
          // `\[^1]` register nothing (recorded, 1.15.0; the nightly `pool` sweep, 2026-12-13).
          ((span[2] === "link" ||
            span[2] === "image" ||
            span[2] === "footnote" ||
            span[2] === "footnoteReference") &&
            span[1] <= at)) &&
        depth > 0
      )
        return false;
      // A code span's `]` still closes one, as in a label's own text: `![[img.png. \`[[[[t]]\`` /
      // `\t\[^1]` keeps `^1` (recorded, 1.15.0; the nightly `structure` sweep, 2026-12-13).
      if (
        span[2] === "inlineCode" &&
        span[1] <= at &&
        depth > 0 &&
        source.slice(span[0], span[1]).includes("]")
      )
        return false;
      // A comment holding a bracket keeps the caret, as an emphasis-like wrapper holding one
      // does: `[^1 %%]%% \[^1]` and `[a %%![[i]]%% \[^1]` keep `^1`, `[a %%x%% \[^1]` registers
      // it (recorded, 1.15.0; the nightly grammar sweep, 2026-12-15).
      if (
        span[2] === "comment" &&
        span[1] <= at &&
        /[[\]]/u.test(source.slice(span[0], span[1]))
      )
        return false;
      index = span[1] - 1;
      continue;
    }
    const character = source[index];
    if (character === "\\") {
      index += 1;
      continue;
    }
    if (character === "[") depth += 1;
    // A closer that closes an opener before it, even one leaving another outstanding, and the
    // identifier registers nothing: `[a [b ] \[^1]`, `[[_ ] \[^1]` and `![[_` / `] \[^1]` keep
    // their text and record no block, where `[[\[^1]` and `[[a` / `\[^1]` register `1`. A stray
    // one closes nothing, and a construct's own brackets are not counted: `[[a|b\]]]([\[^1]](u)`
    // registers `1` (recorded, 1.15.0; the differential fuzz, 2026-12-01 and 2026-12-10).
    else if (character === "]" && depth > 0) return false;
  }
  for (const [, before] of opened) depth = Math.min(depth, before);
  return depth > 0 && !holdsBracket;
}

/**
 * A `[` straight after a balanced `]` is a label opener and is not rendered.
 *
 * `[foo][ref[]` renders `[foo]ref[]`: the bracket after the closer opens a label, and
 * the label is shown bare because nothing defines it. Measured across both label
 * shapes, defined and undefined, and with a destination for the first pair --
 * `[foo][ref[bar]]` gives `[foo]ref[bar]]`, `see [foo][ref[] end` gives
 * `see [foo]ref[] end`, and `[foo][ref[]` over `[foo]: /other` resolves the first pair
 * to a link and still shows `ref[]`.
 *
 * The closer must balance to depth zero, which `[ref[][]` is what forces: its `]`
 * closes an inner `[` while the outer one is still open, so no label opens and Obsidian
 * renders the whole run. Same balance test the escaped block identifier needed, for the
 * same reason -- a bracket only closes a label if it was the label's own.
 *
 * Downstream by the governing rule rather than by preference. Obsidian *drops* this
 * character, and a drop belongs in the projection: removing it from a node value would
 * let a formatter delete a bracket the author wrote, which is the same reasoning that
 * keeps a dangling footnote reference and a surplus table cell in the tree.
 */
/**
 * Whether the unescaped `]` at `at` closes a `[` before it, as a label: a pair holding a bracket is
 * none, so `[x][[w]][x][[w]]` drops the second `[x]`'s opener too (recorded, 1.15.0; the nightly
 * `wide` sweep, 2026-12-13).
 */
function closesAPair(
  out: string,
  escaped: readonly boolean[],
  at: number,
): boolean {
  const openers: number[] = [];
  for (let index = 0; index < at; index++) {
    if (escaped[index]) continue;
    if (out[index] === "[") openers.push(index);
    else if (out[index] === "]") openers.pop();
  }
  const opener = openers.pop();
  if (opener === undefined) return false;
  for (let index = opener + 1; index < at; index++) {
    if ((out[index] === "[" || out[index] === "]") && !escaped[index])
      return false;
  }
  return true;
}

/** Stands for a formula holding a bracket in the text a label opener is read against. */
const BRACKETED_FORMULA = "\u0002";

function dropLabelOpeners(
  value: string,
  escaped: readonly boolean[] = [],
  /**
   * The texts before this one in its paragraph, joined across line breaks, with their escapes: a
   * bracket opened on the line above still counts (`[!` / `\[^a][` renders `[! []`; recorded,
   * 1.15.0; the nightly `pool` sweep, 2026-12-11). Nothing in it is dropped.
   */
  before: { readonly text: string; readonly escaped: readonly boolean[] } = {
    text: "",
    escaped: [],
  },
): string {
  const offset = before.text.length;
  if (offset > 0) {
    escaped = [
      ...Array.from(
        { length: offset },
        (_, index) => before.escaped[index] ?? false,
      ),
      ...Array.from(
        { length: value.length },
        (_, index) => escaped[index] ?? false,
      ),
    ];
  }
  let out = before.text + value;
  for (let at = out.length - 1; at >= Math.max(1, offset); at--) {
    if (out[at] !== "[" || out[at - 1] !== "]") continue;
    // An escaped `[` opens nothing to drop: `*\^[inline]*\[[t` renders `^[inline][[t` (recorded,
    // 1.15.0; the nightly `structure` sweep, 2026-12-11).
    if (escaped[at]) continue;
    // A `]` the source escaped closes nothing: `a ^[i\][b` renders `a ^[i][b` (recorded,
    // 1.15.0; the differential fuzz, 2026-10-29). The value is decoded, so the source says.
    if (escaped[at - 1]) continue;
    // Through the closer itself, so the depth read is the one *after* it: in
    // `[foo][ref[]` the `]` closes the only opener and the next `[` is a label's,
    // while in `[ref[][]` it closes an inner one and the outer is still waiting.
    let depth = 0;
    // Whether the `]` right before closed an opener. A stray one closes nothing, and the `[`
    // after it is shown: Obsidian renders `(u)]][[` and `*]][` as written, where `[x][[w]]`
    // drops the `[` (found by the differential fuzz, 2026-10-28, 2 of 20 causes).
    let closed = false;
    /** Where each still-open `[` sits, so the pair the `]` closes can be read. */
    const openers: number[] = [];
    let opener = -1;
    for (let scan = 0; scan < at; scan++) {
      const character = out[scan];
      // A backslash still in the decoded value escapes nothing, it is one the source escaped:
      // `[\\][a` renders `[\]a` (recorded, 1.15.0; the probe sweep, 2026-12-12). Without the
      // escapes, as written.
      if (character === "\\" && escaped.length === 0) {
        scan += 1;
        continue;
      }
      if (escaped[scan]) continue;
      if (character === "[") {
        depth += 1;
        openers.push(scan);
      } else if (character === "]") {
        closed = depth > 0;
        if (closed) {
          depth -= 1;
          opener = openers.pop() ?? -1;
        }
      }
    }
    if (!closed) continue;
    // An outer `[` still open does not matter once the `]` closed a pair: `[a[b\]][c` renders
    // `[a[b]]c`, the label being `[b\]]`, and an empty pair too, `[a[][b` renders `[a[]b`
    // (recorded, 1.15.0; the nightly `pool` sweep, 2026-12-11). `[ref[][]` keeps its `[` for
    // the label after it, which is well formed (below).
    // A pair that is no label opens none after it: a footnote's `[^]` and a pair holding a
    // bracket. `[^][a`, `[^][[a]`, `[[]][[a` and `[[]][a` render as written, where `[x][a`
    // renders `[x]a` (recorded, 1.15.0; the differential fuzz, 2026-11-07) -- the pairs the
    // wikilink rule already exempts.
    const pair = out.slice(opener + 1, at - 1);
    // Only an unescaped bracket counts: `[a\]][c` renders `[a]]c` (the nightly `pool` sweep).
    let bracketed = false;
    for (let index = opener + 1; index < at - 1; index++) {
      if (
        ((out[index] === "[" || out[index] === "]") && !escaped[index]) ||
        out[index] === BRACKETED_FORMULA
      )
        bracketed = true;
    }
    // A footnote label's `^` only unescaped: `[[[\^1` / `][[\^1]` renders `[[[^1 ][^1]`
    // (recorded, 1.15.0; the nightly `pool` sweep, 2026-12-13).
    if ((pair.startsWith("^") && !escaped[opener + 1]) || bracketed) continue;
    // Nor the second pair of a reference: `[x][][[a` and `[x][][a` render as written, where
    // `[x][a` renders `[x]a` (recorded, 1.15.0; the nightly `wide` sweep, 2026-12-11).
    // Only a `]` that closes a pair of its own: a stray one closes nothing, and `][][a` renders
    // `][]a` (recorded, 1.15.0; the nightly `pool` sweep, 2026-12-13).
    // Groups pair from the left, so it is a second half when an odd number of groups precede it:
    // `[a][][b][x` renders `[a][][b]x` and `[a][][b][[w]]` `[a][][b][w]]`, `[b]` opening a pair
    // of its own, while `[a][][b][][x` keeps its `[` (recorded, 1.15.0; the nightly `wide` sweep,
    // 2026-12-17).
    let before = 0;
    for (
      let close = opener - 1;
      close > 0 &&
      out[close] === "]" &&
      !escaped[close] &&
      closesAPair(out, escaped, close);
    ) {
      let open = close - 1;
      while (open >= 0 && (out[open] !== "[" || escaped[open])) open -= 1;
      // A `[^` group, a footnote's or not, pairs with nothing after it, so the count stops there:
      // `[^a b][ref][[#H]]` and `[^][ref][[#H]]` render `…[ref][#H]]`, while `[a][ref][[#H]]` pairs
      // `[a][ref]` and keeps the wikilink (recorded, 1.15.0; the nightly sharded sweep, 2026-12-19).
      if (open >= 0 && out[open + 1] === "^" && !escaped[open + 1]) break;
      before += 1;
      close = open - 1;
    }
    if (before % 2 === 1) continue;
    // Only a label that is not one: a WELL-FORMED label after the closer is a full reference
    // nothing defines, and renders whole -- `a [text][^9] b` shows `[text][^9]`. A tree from
    // remark-parse 8 never holds that as text, since its reader makes a reference node of
    // every such pair; a CommonMark tree does, so the rule has to say which labels it means.
    // Unescaped brackets only: `[x][a\]` and `[x][^1\]` leave the label open and render `[x]a]`
    // and `[x]^1]` (recorded, 1.15.0; the nightly grammar sweep, 2026-12-11).
    const unescaped = (bracket: string): number => {
      for (let index = at + 1; index < out.length; index++) {
        if (out[index] === bracket && !escaped[index]) return index;
      }
      return -1;
    };
    const end = unescaped("]");
    const inner = unescaped("[");
    if (end !== -1 && (inner === -1 || inner > end)) continue;
    out = out.slice(0, at) + out.slice(at + 1);
  }
  return out.slice(offset);
}

/**
 * Which characters of a text's value the source wrote as a backslash escape, found by walking
 * value and source together. Empty where they do not align (a reference, a container prefix),
 * so a caller falls back to reading every character as written.
 */
function escapedCharacters(
  value: string,
  slice: string | undefined,
): boolean[] {
  if (slice === undefined) return [];
  const escaped: boolean[] = [];
  let at = 0;
  let reference: { length: number; decoded: string } | undefined;
  for (let index = 0; index < value.length; index++) {
    if (
      slice[at] === "\\" &&
      slice[at + 1] === value[index] &&
      /[!-/:-@[-`{-~]/u.test(value[index]!)
    ) {
      escaped[index] = true;
      at += 2;
    } else if (
      (reference = referenceAt(slice, at)) !== undefined &&
      value.startsWith(reference.decoded, index)
    ) {
      // A character reference decodes to fewer characters than it spells: `&amp;](\[[t]]`
      // keeps its `\[` escaped behind it (the nightly `pool` sweep, 2026-12-11).
      // And what it decodes to is no markup: `[]&#91;` / `[l](u)` keeps its `[` (recorded,
      // 1.15.0; the probe sweep, 2026-12-12), as an escaped one does.
      for (let offset = 0; offset < reference.decoded.length; offset++)
        escaped[index + offset] = true;
      at += reference.length;
      index += reference.decoded.length - 1;
    } else if (slice[at] === value[index]) {
      at += 1;
    } else {
      // A block identifier the projection stripped from the value is still in the source:
      // `[[! \[^a][` holds `[[! [][` once `^a` is gone (the nightly `pool` sweep, 2026-12-11).
      const id = /^\^[A-Za-z0-9-]+/u.exec(slice.slice(at));
      if (id && slice[at + id[0].length] === value[index]) {
        at += id[0].length;
        index -= 1;
        continue;
      }
      return [];
    }
  }
  return escaped;
}

/** The character reference spelled at `at`, with what it decodes to, if one is there. */
function referenceAt(
  slice: string,
  at: number,
): { length: number; decoded: string } | undefined {
  if (slice[at] !== "&") return undefined;
  const spelled =
    /^&(?:#[0-9]{1,7};?|#[xX][0-9a-fA-F]{1,6};?|[A-Za-z][A-Za-z0-9]{0,31};?)/u.exec(
      slice.slice(at),
    )?.[0];
  if (spelled === undefined) return undefined;
  const decoded = decodeHtml(spelled);
  return decoded === spelled ? undefined : { length: spelled.length, decoded };
}

/** Nodes whose children are a label, where a bracket is content and opens nothing. */
const LABEL_HOSTS = new Set([
  "link",
  "linkReference",
  "image",
  "imageReference",
]);

/**
 * Whether Obsidian's parser would accept this as an html comment.
 *
 * remark-parse@8 keeps CommonMark 0.28's restriction and micromark dropped it, which is
 * the whole difference: the body may not contain `--`, may not start with `>` or `->`,
 * and may not end with `-`. An invalid one is not a comment at all, so Obsidian renders
 * it as visible text -- `foo <!-- a -- b --> bar` reads in full.
 *
 * Confirmed against the arbiter rather than inferred. The note on
 * `commonmark/raw-html/625` had claimed this needed "an unbounded scan on `<`" and
 * quoted a quadratic cost for it; the rule is a check on the node's own body and
 * `foo <!-- a -- b --> bar` is literal on one line, so line-spanning was never
 * involved either.
 */
function isRealComment(raw: string): boolean {
  if (!raw.startsWith("<!--") || !raw.endsWith("-->") || raw.length < 7) {
    return false;
  }
  const body = raw.slice(4, -3);
  return (
    !body.startsWith(">") &&
    !body.startsWith("->") &&
    !body.includes("--") &&
    !body.endsWith("-")
  );
}

/** A tag opens on `<` plus a letter, `/`, `!` or `?`; any other `<` is literal text. */
const TAG_START = /[a-zA-Z/!?]/;

/**
 * What a raw HTML node shows as text, as the browser reads it: a raw-text element, a comment and
 * a bogus comment nothing, a tag nothing, the rest decoded. Shared by block text and by the
 * phrasing walkers, where an inline `<![CDATA[ b > c ]]>` inside a highlight shows ` c ]]>`
 * (recorded, 1.15.0; the fuzz chain, 2026-12-22).
 */
function rawHtmlText(raw: string): string {
  const shown = raw
    .replace(/<(script|style|textarea|title)\b[\s\S]*?(?:<\/\1\s*>|$)/gi, " ")
    // A comment renders nothing, and an unclosed one swallows the rest
    // of the note. Tag-stripping alone leaves its body behind, because
    // `<!--` has no `>` for that pattern to match.
    // It adds no word boundary, inline or in a block: `words<!-- c -->, x` reads `words, x`
    // (recorded, 1.15.0; the `wide` differential trial, 2026-12-11), and `<a>··` /
    // `·^blk<!-- h -->~` reads `^blk~` (the probe sweep, 2026-12-12).
    // A bogus comment first, as the browser reads in order: `<![CDATA[` ends at the first `>`,
    // which may be a later comment's (`<![CDATA[` / `<!-- c --> |` shows `|`; recorded,
    // 1.15.0; the nightly `wide` sweep, 2026-12-11).
    .replace(/<!\[CDATA\[[^>]*>/g, "")
    // `<!-->` and `<!--->` close where they open, as HTML5 reads them: `>><!-->>More %%`
    // shows `>More %%` (recorded, 1.15.0; the nightly `wide` sweep, 2026-12-14).
    .replace(/<!--(?:-?>|[\s\S]*?(?:-->|$))/g, "");
  return decodeHtml(stripTags(shown));
}

/**
 * Tags removed as an HTML tokenizer removes them, leaving only the visible text.
 *
 * Two rules a `<[^>]*>` pattern cannot express:
 *
 * - A `>` inside a quoted attribute value does not close the tag. So
 *   `<a bam='baz <em>"</em>'` continued onto a second line ending `/>` is **one**
 *   element and renders nothing; stopping at the first `>` leaks the attribute tail
 *   as text. As a regex the quote rule needs a nested quantifier --
 *   `(?:[^>"']|"[^"]*"|'[^']*')*` -- which the ReDoS lint rejects, hence a scanner.
 * - That quote rule holds for a **tag only**. `<!` and `<?` enter the bogus-comment
 *   state, which has no notion of attributes and ends at the first `>` whatever
 *   quotes enclose it. `<?php` / `echo '>';` / `?>` is the case that discriminates:
 *   the bogus comment ends inside the PHP string literal, so `'; ?>` is visible
 *   text and Obsidian reports it. Honouring quotes there swallows the block whole.
 * - An unterminated tag takes the remainder of the value with it, because a
 *   tokenizer reaching end-of-input mid-tag emits nothing and the browser discards
 *   it along with everything it swallowed.
 */
function stripTags(raw: string): string {
  let out = "";
  let at = 0;

  while (at < raw.length) {
    if (raw[at] !== "<" || !TAG_START.test(raw[at + 1] ?? "")) {
      out += raw[at];
      at += 1;
      continue;
    }

    const marker = raw[at + 1];
    const quotesApply = marker !== "!" && marker !== "?";
    let cursor = at + 2;
    let quote = "";
    let closed = false;
    while (cursor < raw.length) {
      const code = raw[cursor];
      if (quote !== "") {
        if (code === quote) quote = "";
      } else if (
        quotesApply &&
        (code === '"' || code === "'") &&
        // Only an attribute's value, straight after its `=`: in a tag or attribute name a quote is
        // a character of it, so `<mailto:a@e."test>` ends at its `>` and `<div>` /
        // `]<mailto:a@e."test>` / `··It[^3` shows `] It[^3` (recorded, 1.15.0; the nightly
        // grammar sweep, 2026-12-13).
        /=[\t\n\f\r ]*$/u.test(raw.slice(at, cursor))
      ) {
        quote = code;
      } else if (code === ">") {
        cursor += 1;
        closed = true;
        break;
      }
      cursor += 1;
    }

    at = cursor;
    if (!closed) break;
  }

  return out;
}

/** An opening or closing raw tag for an element the recorder projects. */
const RAW_PHRASING_TAG = /^<(\/?)(mark|strong|em)(?:[\t\n ][^>]*)?>$/iu;

/**
 * The element a raw inline `<mark>`, `<strong>` or `<em>` tag opens.
 *
 * Inline html arrives as one node per tag, so the element is the run of siblings
 * between the opening tag and its matching close, wrapped in a parent so the text
 * walkers can read it. `undefined` when `children[index]` opens none, or when
 * nothing closes it: the browser would close it at the end of the block, and no
 * recorded case says so.
 */
function rawPhrasingElement(
  index: number,
  children: readonly Node[],
): { tag: string; node: Node } | undefined {
  const open = RAW_PHRASING_TAG.exec(
    (children[index] as ValueNode).value ?? "",
  );
  if (!open || open[1] === "/") return undefined;
  const tag = open[2]!.toLowerCase();
  let depth = 0;
  for (let at = index + 1; at < children.length; at += 1) {
    const sibling = children[at]!;
    if (sibling.type !== "html") continue;
    const match = RAW_PHRASING_TAG.exec((sibling as ValueNode).value);
    if (!match || match[2]!.toLowerCase() !== tag) continue;
    if (match[1] !== "/") depth += 1;
    else if (depth > 0) depth -= 1;
    else {
      const node = {
        type: "paragraph",
        children: children.slice(index + 1, at),
      };
      return { tag, node: node as Node };
    }
  }
  return undefined;
}

/** From mdast, not HTML: `wikilink`/`tag` have no hast handler and vanish when rendered. */
/**
 * A markdown link's display text as `metadataCache` reports it: the label's text as written,
 * untrimmed, line endings and continuation indent kept (`[\na](u)`, `[ ](u)`, `[a\n  b](u)`);
 * a formula, code span or wrapper gives its content (`[$x$](u)` displays `x`), and a footnote
 * reference, a `%%` comment or raw HTML nothing (`[a %%c%% b](u)` displays `a  b`). Entities
 * and escapes are decoded; a trailing line ending goes, and a label opening `[^` displays
 * nothing (`[^1](u)`, the recorded `probe/caret-link` cases). Asked live (1.15.0) on 20 probes, after the live differential found
 * the trimmed text projection wrong on 194 of 3,000 `structure` seeds.
 */
function linkDisplay(node: Node, source: string, strip = 0): string {
  const value = (node as { value?: unknown }).value;
  switch (node.type) {
    case "footnoteReference":
    case "footnote":
    case "comment":
    case "html":
      return "";
    case "break": {
      // As written, with the indent after it: its span covers both.
      const { start, end } = node.position ?? {};
      const written =
        start?.offset === undefined || end?.offset === undefined
          ? ""
          : source.slice(start.offset, end.offset);
      if (!/^[ \t]*(?:\r\n|\r|\n)[ \t>]*$/u.test(written)) return "\n";
      // Less the columns of the containers around it, which their reader strips from the line:
      // `- [a` / `·····b](u)` displays `a\n···b`, `[^1]:[a` / `⇥b](u)` `a\nb` (live
      // differential, 1.15.0). A tab the strip reaches into goes whole.
      const lineEnd = written.replace(/^[ \t]+/u, "");
      const ending = /^(?:\r\n|\r|\n)/u.exec(lineEnd)?.[0] ?? "";
      // Quote markers go first, each with one space after it: `> [a` / `>···b](u)` displays
      // `a\n··b` (live differential, 1.15.0).
      let indent = lineEnd.slice(ending.length).replace(/^(?:[ \t]*> ?)+/u, "");
      let column = 0;
      while (indent !== "" && column < strip) {
        column = indent[0] === "\t" ? column + 4 - (column % 4) : column + 1;
        indent = indent.slice(1);
      }
      return ending + indent;
    }
    case "tag":
      return `#${String(value ?? "")}`;
    // An image gives its destination, an embed its target as written:
    // `[![moon](moon.jpg)](/uri)` displays `moon.jpg`, `[![[#tag]]](u)` `#tag`.
    case "image":
      return String((node as { url?: unknown }).url ?? "");
    case "wikilink": {
      // A link displays its own text (`[[[a#h]]` gives `[a > h`), an embed its target.
      if (!(node as { embedded?: boolean }).embedded)
        return String(value ?? "");
      const { start, end } = node.position ?? {};
      if (start?.offset === undefined || end?.offset === undefined) return "";
      return source
        .slice(start.offset, end.offset)
        .replace(/^!?\[\[/u, "")
        .replace(/\]\]$/u, "")
        .replace(/\|.*$/su, "");
    }
  }
  const children = (node as { children?: Node[] }).children;
  if (
    Array.isArray(children) &&
    node.type !== "inlineMath" &&
    node.type !== "math"
  ) {
    return children.map((child) => linkDisplay(child, source, strip)).join("");
  }
  return typeof value === "string" ? value : "";
}

export function mdastText(
  tree: Node,
  defined?: ReadonlySet<string>,
  source?: string,
  /**
   * Whether the walk starts *inside* a link label.
   *
   * `emphasis` calls this on an emphasis node directly, so the walk begins below any
   * enclosing `linkReference` and cannot see it -- and inside a label a bracket is
   * content rather than a label opener. `commonmark/links/533` is what measures it:
   * `[foo *bar [baz][ref]*][ref]` reports the emphasis as `bar [baz][ref]`, brackets
   * and all.
   */
  startsInLabel = false,
  /**
   * The note's link definitions, where `tree` is only part of it: an emphasis walked alone
   * holds none of the note's definitions (`*[x][x]*` over `[x]: /u` is a link).
   */
  noteReferences?: ReadonlySet<string>,
): string {
  const parts: string[] = [];
  const references =
    source === undefined
      ? undefined
      : (noteReferences ?? definedReferences(tree));
  /** Each text's earlier texts in its paragraph, joined across line breaks (`dropLabelOpeners`). */
  const earlier = new WeakMap<Node, { text: string; escaped: boolean[] }>();
  visit(tree, (host: Node) => {
    const children = (host as { children?: Node[] }).children;
    if (!children) return;
    let text = "";
    let escaped: boolean[] = [];
    for (const child of children) {
      if (child.type === "text") {
        if (text !== "") earlier.set(child, { text, escaped: [...escaped] });
        const value = (child as ValueNode).value;
        const from = child.position?.start?.offset;
        const to = child.position?.end?.offset;
        const flags = escapedCharacters(
          value,
          from === undefined || to === undefined
            ? undefined
            : source?.slice(from, to),
        );
        text += value;
        for (let index = 0; index < value.length; index++)
          escaped.push(flags[index] ?? false);
      } else if (child.type === "break") {
        text += "\n";
        escaped.push(false);
      } else if (
        child.type === "emphasis" ||
        child.type === "strong" ||
        child.type === "delete" ||
        child.type === "highlight"
      ) {
        // Their text counts, their markers do not: `[*a*` / `][b` renders `[a ]b` (recorded,
        // 1.15.0; the nightly `pool` sweep, 2026-12-11).
        // Their brackets do not: `*[x]*[a` keeps its `[` (recorded, 1.15.0).
        // But one holding a bracket still makes its pair one that holds a bracket, as a formula does:
        // `^[**[[a#^blk**][[==mark` keeps its `[` (recorded, 1.15.0; the nightly grammar sweep,
        // 2026-12-14).
        const plain = plainText(child);
        const masked = plain.replace(/[[\]]/gu, "x");
        const inner = /[[\]]/u.test(plain)
          ? BRACKETED_FORMULA + masked.slice(1)
          : masked;
        text += inner;
        for (let index = 0; index < inner.length; index++) escaped.push(false);
      } else if (child.type === "html" || child.type === "tag") {
        // Inline HTML carries it on too, as a tag renders nothing: `[<span>s</span>` / `][[w]]`
        // renders `[s ][w]]` (recorded, 1.15.0; the probe sweep, 2026-12-12).
        // And a hashtag, which holds no bracket: `[%[#a\]][[[` renders `[%[#a]][[` (recorded,
        // 1.15.0; the nightly `wide` sweep, 2026-12-14).
        text += "x";
        escaped.push(false);
      } else if (child.type === "inlineCode" || child.type === "inlineMath") {
        // And code and math, whose brackets are their own: `[**s** \`c\`` / `][[#h]]](u)` renders
        // `[s c ][#h]]](u)` (recorded, 1.15.0; the probe sweep, 2026-12-12).
        // A formula holding a bracket still makes its pair one that holds a bracket, so no label
        // opens after it: `^[$[[l](u)$][a` keeps its `[`, where `^[\`\`c\`][a` drops it (recorded,
        // 1.15.0; the nightly sweeps, 2026-12-12 and 2026-12-13).
        text +=
          child.type === "inlineMath" &&
          /[[\]]/u.test((child as ValueNode).value)
            ? BRACKETED_FORMULA
            : "x";
        escaped.push(false);
      } else {
        text = "";
        escaped = [];
      }
    }
  });

  const strip = (value: string): string => value.replace(/\u0000/gu, "");

  /**
   * A `%%` comment that never closes, read from its own source slice.
   *
   * The node's value cannot answer this: an unclosed comment and one closed around
   * the same body both hold that body. The slice can -- `%%` and `%%note` carry no
   * closer, while `%%x%%` and `%%%%` do, so a closer is a trailing `%%` with at least
   * four characters to sit in.
   */
  const unclosedComment = (candidate: Node): boolean => {
    if (source === undefined) return false;
    // The comment itself only: the hiding does NOT propagate out of its container.
    //
    // It once did for a quote, because a micromark-era tree left `> > %%`'s lazy `em*` BESIDE
    // the inner quote, where only propagation could hide it. Both parsers now take a lazy line
    // into the comment, so propagation only ever reached what follows the quote -- and Obsidian
    // shows that: `> %%` / `[^note]: Definition` / blank / `use[^note]` renders `usenote`, and
    // `> > %%` / `## Footnotes` / `[^x]: a` renders the heading. Dropping it moved the four
    // `probe/quote-comment-deep` cases from `replicate` to `match` and changed no other case.
    // A list never propagated, measured: `1.⇥%%` / `⟨2sp⟩[^3]: It` / blank / `use[^3]` renders
    // `use3`.
    if (candidate.type !== "comment") {
      return false;
    }
    const from = candidate.position?.start?.offset;
    const to = candidate.position?.end?.offset;
    if (from === undefined || to === undefined) return false;
    const slice = source.slice(from, to);
    return !(slice.length >= 4 && slice.endsWith("%%"));
  };
  const walk = (
    node: Node,
    phrasing = false,
    inLabel = startsInLabel,
  ): void => {
    switch (node.type) {
      case "text":
        // Not inside a link label, where nothing parses and both brackets stay:
        // `[foo [bar][ref]](u)` renders `foo [bar][ref]`, so the inner `[` is
        // content there rather than a label opener. Three cases measure it.
        {
          const from = node.position?.start?.offset;
          const to = node.position?.end?.offset;
          const value = (node as ValueNode).value;
          parts.push(
            inLabel
              ? value
              : dropLabelOpeners(
                  value,
                  escapedCharacters(
                    value,
                    from === undefined || to === undefined
                      ? undefined
                      : source?.slice(from, to),
                  ),
                  earlier.get(node),
                ),
          );
          // Whitespace spelled as a reference is no whitespace to the line ending after display
          // math: `$$x$$&nbsp;··` / `b` keeps its space (recorded, 1.15.0; the probe sweep,
          // 2026-12-12). An empty part stops that look-back, as a comment does.
          if (spelledReference(node, source)) parts.push("");
        }
        return;
      // A code span is literal, so its brackets are content and no label opens in it.
      // It is an element, so one of whitespace alone still stands between display math and a
      // later line ending, as an empty part says: `$$x$$ \` \`` / `b` reads `⟨math⟩ b`
      // (recorded, 1.15.0; the nightly `wide` sweep, 2026-12-13).
      case "inlineCode": {
        const value = (node as ValueNode).value;
        parts.push(value);
        if (value.trim() === "") parts.push("");
        return;
      }
      case "wikilink": {
        const link = node as WikilinkNode;
        // `value` is the display form the parser resolved, which can differ from
        // `path`: `[[target\]]` resolves to `target` but shows `target\`.
        parts.push(
          link.embedded
            ? // An unresolved embed shows the target as written, fragment and
              // all: `![[Document.pdf#page=3]]` reads `Document.pdf#page=3`,
              // where a plain link would read only its path.
              embedDisplay(link, source)
            : // `??`, not `||`: an empty `value` is a written empty alias and
              // renders as nothing, so falling through to the path would show
              // a target Obsidian hides.
              (link.value ??
                link.alias ??
                [link.path, link.heading].filter(Boolean).join(" > ")),
        );
        return;
      }
      case "tag":
        parts.push(`#${(node as ValueNode).value}`);
        return;
      // A `%%` comment renders nothing. It carries its body parsed as children
      // as well as text now, so returning here is what keeps that body out of
      // the rendered projection -- without it the comment's own contents are
      // walked and appear as visible text.
      // It also stands between display math and a later line ending, which then survives:
      // `$$y^2$$` / `%%x%%` / `b` reads `⟨math⟩ b` (recorded, 1.15.0).
      // Whitespace before it too: `$$x$$ %%a%%` / `b` reads `⟨math⟩ b` (the `wide` trial).
      case "comment":
        parts.push("");
        return;
      case "inlineMath":
        // `data.display`, not `display`: `mathDisplayTransform` writes the flag
        // into `data` alongside the hast properties, which is where `math[].display`
        // reads it from too.
        //
        // The marker is pushed only for math starting in column 1, because that is
        // what decides whether the `break` beside it survives. `$$y^2$$` over `word`
        // reads `⟨math⟩word`, while `··$$y^2$$` over `··[[` reads `⟨math⟩ [[` -- five
        // unindented cases drop the separator and both indented ones keep it. Indented
        // display math therefore takes the plain placeholder, which is identical once
        // the marker is stripped and leaves the line ending to speak for itself.
        //
        // Not only column 1, and not the indentation before the `$$` either: what keeps the
        // separator is the NEXT line starting with whitespace, read at the line break below.
        // Recorded live (1.15.0): `a $$x$$` over `··b` and `$$x$$` over `·b` read `⟨math⟩ b`,
        // while `··$$x$$` over `b` and `a` / `·$$x$$` / `===` read `⟨math⟩b` and `⟨math⟩===`.
        // The earlier "indented display keeps it" cases were indented on both lines.
        parts.push(
          (node as unknown as { data?: { display?: boolean } }).data
            ?.display === true
            ? DISPLAY_INLINE_MATH
            : "\u27e8math\u27e9",
        );
        return;
      case "math":
        parts.push("\u27e8math\u27e9 ");
        return;
      case "code":
        parts.push(`${(node as ValueNode).value} `);
        return;
      case "html": {
        // A comment Obsidian's parser rejects is not a comment, so it renders in
        // full. Emitted before the strips below, because every one of them would
        // otherwise treat it as markup and hide it.
        {
          const raw = (node as ValueNode).value;
          // Closed but invalid only. An *unclosed* comment still hides everything
          // it swallowed -- `html/unclosed-comment-plain` and seven others measure
          // that -- so it must keep going through the strips below.
          // Inline only: an HTML block goes to the browser whole, which reads each comment in it
          // (`<!-- c --> word⇥<!-- c -->` shows `word`; recorded, 1.15.0; the nightly `wide`
          // sweep, 2026-12-11).
          if (
            phrasing &&
            raw.startsWith("<!--") &&
            raw.endsWith("-->") &&
            !isRealComment(raw)
          ) {
            // With the whitespace micromark dropped in front of it. The comment scan
            // runs to the LAST `-->` on the line, so `foo <!--> foo -->` arrives as
            // one html node spanning `<!--> foo -->` with the space at offset 3
            // belonging to no node at all -- text ends at 3 and html starts at 4.
            // Obsidian renders `foo <!--> foo -->`, so the space has to come back,
            // and it comes from the source rather than being assumed.
            const at = node.position?.start?.offset;
            let gap = "";
            if (at !== undefined && source !== undefined) {
              let back = at;
              while (
                back > 0 &&
                (source[back - 1] === " " || source[back - 1] === "\t")
              ) {
                back -= 1;
              }
              gap = source.slice(back, at);
            }
            const previous = parts[parts.length - 1];
            if (typeof previous === "string" && /[ \t]$/u.test(previous)) {
              gap = "";
            }
            parts.push(`${gap}${raw}${phrasing ? "" : " "}`);
            return;
          }
        }
        // Obsidian's textContent has no markup, so compare inner text only. The
        // trailing space is the block separator every other block type gets from
        // BLOCK_TYPES below, which this early return would otherwise skip.
        //
        // A raw-text element contributes nothing: Obsidian sanitises `script`
        // and friends out of reading view, so their content is not in the
        // rendered text at all, and stripping only the tags would surface a
        // body no renderer shows.
        const raw = (node as ValueNode).value;
        // A tag contributes nothing to `textContent`, so it is removed rather
        // than separated: `a<br>b` reads `ab`. Replacing one with a space
        // invented a word boundary the DOM has no equivalent for.
        //
        // Only a `<` that really opens a tag is removed, which is what keeps
        // `<![CDATA[>&<]]>` honest: HTML5 has no CDATA in content, so a browser
        // reads `<![CDATA[>` as a bogus comment ending at the first `>` and shows
        // the rest, `&<]]>`, as text. Note that none of this is a parse question --
        // micromark takes the whole CDATA span as one html node and the arbiter
        // agrees, so the drop is downstream by construction.
        // Decoded as the browser decodes, a numeric reference without its `;` too: `<br>` / `&#1x`
        // shows U+0001 then `x` (recorded, 1.15.0; the probe sweep, 2026-12-12).
        parts.push(`${rawHtmlText(raw)}${phrasing ? "" : " "}`);
        return;
      }
      // A reference whose label nothing defines renders as its own source, brackets
      // and all: Obsidian shows `[foo]` where walking the children shows `foo`.
      // Taken as a source slice rather than rebuilt, because the written form
      // varies by reference type and may hold escapes -- `[bar][foo\!]` has to come
      // back exactly, and reconstructing it from `identifier` would unescape it.
      //
      // Same class as a dangling footnote reference, which `rehype-obsidian`
      // already bares: the node stays in the tree so a formatter cannot delete the
      // author's brackets, and the drop belongs downstream.
      // An image reference too: `![a][b]` with nothing defining `b` renders `![a][b]` (recorded,
      // 1.15.0; the differential fuzz, 2026-10-31), where the tree's node projected nothing.
      case "imageReference":
      case "linkReference": {
        const reference = node as unknown as { identifier: string };
        const from = node.position?.start?.offset;
        const to = node.position?.end?.offset;
        if (
          references === undefined ||
          source === undefined ||
          from === undefined ||
          to === undefined ||
          references.has(referenceKey(node))
        ) {
          // A defined image renders an element, which stands between display math and a later
          // line ending: `$$x$$⇥![ref][x]···` / `\;` reads `⟨math⟩ ;` (recorded, 1.15.0; the
          // nightly `wide` sweep, 2026-12-12).
          if (node.type === "imageReference") parts.push("");
          break;
        }
        // The text between the brackets is rendered, though: `[*a*][nope]` shows an `em`,
        // `[a [[w]] b][nope]` a link, and `[a\!b][nope]` and `[a &amp; b][nope]` read `a!b`
        // and `a & b` (recorded, 1.15.0; the differential fuzz, 2026-11-07). Only the
        // brackets and the label after them are the source's, which keeps `[bar][foo\!]`.
        const children = (node as { children?: Node[] }).children ?? [];
        const first = children[0]?.position?.start?.offset;
        const last = children[children.length - 1]?.position?.end?.offset;
        if (
          node.type === "linkReference" &&
          first !== undefined &&
          last !== undefined &&
          from <= first &&
          last <= to
        ) {
          parts.push(source.slice(from, first));
          for (const child of children) walk(child, phrasing, true);
          parts.push(labelAsRead(node, source.slice(last, to)));
          return;
        }
        parts.push(imageReferenceSpelling(node, source, from, to));
        return;
      }
      case "break":
        // Nothing after display math, unless the next line starts with whitespace.
        // `$$y^2$$` over `word` reads `⟨math⟩word` in Obsidian with no separator at all,
        // where every other line ending in a paragraph reads as one -- the rendered math
        // is a block-level element, so the `<br>` beside it contributes nothing to
        // `textContent`. The next line's leading whitespace survives it (see the
        // `inlineMath` case above).
        // Whitespace between the math and the line ending goes with it: `x $$u$$⇥` / `w` and
        // `x $$u$$·⍽` / `w` read `x ⟨math⟩w` (recorded, 1.15.0; the differential fuzz,
        // 2026-12-11). Two spaces make a hard break, already a `break` of their own.
        {
          let at = parts.length - 1;
          while (
            at >= 0 &&
            parts[at] !== "" &&
            /^[^\S\r\n]+$/u.test(parts[at]!)
          )
            at -= 1;
          if (
            parts[at] === DISPLAY_INLINE_MATH &&
            (source === undefined || !backslashBreak(node, source))
          ) {
            // Without the source (an emphasis is read so), the indent indexed for this break:
            // `*em` / `$$y$$` / `em*` reports `em:em ⟨math⟩em` (recorded, 1.15.0; the
            // differential fuzz, 2026-12-11).
            const indent =
              source === undefined
                ? BREAK_INDENT.get(node)
                : breakIndent(node, source);
            if (indent !== undefined && indent === "") {
              parts.length = at + 1;
              return;
            }
          }
        }
        parts.push("\n");
        return;
      // Obsidian resolves a relative image path against the vault and renders it
      // as an internal embed, which the recorder reduces to its `src`. An
      // absolute URL stays an ordinary external image.
      case "image": {
        const url = (node as { url?: string }).url ?? "";
        // An external image is an element with no text, which still stands between display
        // math and a later line ending: `$$x$$ ![a](https://e.test/i.png)` / `b` reads
        // `⟨math⟩ b` (recorded, 1.15.0; the nightly `wide` sweep, 2026-12-11).
        parts.push(isVaultTarget(url) ? url : "");
        return;
      }
      // Obsidian shows the callout's title, defaulting a missing one to the
      // capitalised type (`> [!warning]` reads "Warning"). A present title lives
      // in a `calloutTitle` child, so walking the children emits it.
      // 1.14 consumes a leading colour marker, so neither the rendered text nor
      // the highlight's own content holds it. Stripped after the children are
      // walked, which keeps every other construct inside the highlight -- a
      // wikilink, math, a bare reference -- handled exactly as it is elsewhere.
      case "highlight": {
        // An element, which stands between display math and a line ending inside it (below).
        parts.push("");
        const mark = parts.length;
        for (const child of (node as unknown as { children: Node[] })
          .children) {
          walk(child, phrasing, inLabel);
        }
        const first = parts[mark];
        if (typeof first === "string") parts[mark] = stripColourMarker(first);
        // As for any wrapper (below): the line ending follows the highlight, not its math.
        if (parts[parts.length - 1] === DISPLAY_INLINE_MATH) {
          parts[parts.length - 1] = "\u27e8math\u27e9";
        }
        return;
      }
      case "callout": {
        const callout = node as unknown as {
          calloutType: string;
          children?: Node[];
        };
        const children = callout.children ?? [];
        if (!children.some((c) => c.type === "calloutTitle")) {
          // Humanised, not merely capitalised: `[!NOTE]` reads "Note" and
          // `[!project-status]` reads "Project status", so the rest is
          // lowercased and hyphens become spaces.
          const type = callout.calloutType.toLowerCase().replace(/-/gu, " ");
          parts.push(`${type.charAt(0).toUpperCase()}${type.slice(1)} `);
        }
        for (const child of children) walk(child, phrasing, inLabel);
        parts.push(BLOCK_GAP);
        return;
      }
      // Counterpart to the recorder dropping `section.footnotes`: the renderer
      // relocates every definition body to the document end, so comparing them
      // in source position would diverge on placement alone.
      case "footnoteDefinition":
        return;
      // Obsidian renders the marker as `[n]`, other renderers as `n`. A
      // placeholder on both sides compares "a reference is here" without
      // comparing renderer styling, the same way math is handled.
      //
      // Defined or not: since 1.16 an undefined one renders a marker labelled with its name
      // (recorded, 1.16.2), where 1.15 showed the bare label.
      case "footnoteReference": {
        parts.push("\u27e8fn\u27e9");
        // Still an element, whitespace label or not, which stands between display math and a
        // later line ending: `a $$y$$` / `[^⍽]` / `1]` reads `a ⟨math⟩ 1]` (recorded, 1.15.0; the
        // nightly `structure` sweep, 2026-12-13).
        parts.push("");
        return;
      }
      case "footnote":
        parts.push("\u27e8fn\u27e9");
        return;
      // An email autolink shows the address without its scheme: Obsidian
      // renders `<mailto:a@e.test>` as `a@e.test`, while `<https://x>` keeps
      // `https://` -- measured, and only `mailto:` is dropped.
      case "link": {
        const link = node as unknown as { url?: string; children?: Node[] };
        const url = link.url ?? "";
        const children = link.children ?? [];
        const only = children.length === 1 ? children[0] : undefined;
        // A label that is only a footnote marker renders as nothing. `[^1](u)` is
        // an internal link to `u` whose anchor comes back **empty** --
        // `<a class="internal-link" data-href="u"></a>` -- so the `^1` is consumed
        // and never drawn, which is the same answer `probe/reference-in-link/*`
        // already recorded for a reference inside a link: it survives almost
        // nowhere. The node keeps its text, so a formatter cannot lose the
        // characters; only the rendering drops them.
        //
        // Undefined only. `[^1](u)` with a `[^1]:` definition parses differently --
        // a real `footnoteReference` followed by the literal `(u)` -- and never
        // reaches here.
        // Still an element, which stands between display math and a later line ending:
        // `$$ $$` / `[^a](u)` / `&copy` reads `⟨math⟩ ©` (recorded, 1.15.0; the probe sweep).
        if (footnoteOnlyLabel(node, source)) {
          parts.push("");
          return;
        }
        if (
          only &&
          only.type === "text" &&
          (only as ValueNode).value === url &&
          MAILTO_PREFIX.test(url)
        ) {
          parts.push(url.slice("mailto:".length));
          return;
        }
        break;
      }
      default:
        break;
    }

    const children = (node as { children?: Node[] }).children;
    const inner = phrasing || PHRASING_HOSTS.has(node.type);
    const label = inLabel || LABEL_HOSTS.has(node.type);
    // An emphasis-like element opening stands between display math before it and a line ending
    // inside it: `1. $$x$$ *` / `<b>*e*</b>` reads `⟨math⟩ e*` (recorded, 1.15.0; the probe sweep,
    // 2026-12-12).
    // A link's too: `$$ $$` / `[` / `&#1](u)` reads `⟨math⟩ \u0001` (the probe sweep).
    // A defined reference's as well, which renders the same anchor: `[ref]:'` /
    // `$$}$$[ ][ref]` / `)` reads `⟨math⟩ )` (recorded, 1.15.0; the nightly `wide` sweep,
    // 2026-12-15). An undefined one renders as text and returns above.
    if (
      node.type === "emphasis" ||
      node.type === "strong" ||
      node.type === "delete" ||
      node.type === "link" ||
      node.type === "linkReference"
    )
      parts.push("");
    if (children) {
      for (const child of children) {
        walk(child, inner, label);
        // A comment with no closer hides its following *siblings* as well as its own
        // body. Usually it absorbs what follows -- `a` / `%%` / `b` arrives as a
        // comment spanning `b`, so skipping the node is enough -- but inside a list
        // item a `===` line lands beside it instead: `1. %%note` / `===` leaves
        // `comment "note"` and a sibling paragraph, and Obsidian renders nothing for
        // either. Our `sections` already agree with its `list@0:0-1:3`, so the
        // structure was right and only this projection was wrong.
        if (unclosedComment(child)) break;
      }
      // Display math ending a highlight, strikethrough or emphasis is not what the line
      // ending follows: `==$$x$$==` over `b` reads `⟨math⟩ b` (recorded, 1.15.0; the
      // differential fuzz, 2026-10-29/31). Only math straight before the `<br>` swallows it.
      if (
        inner &&
        node.type !== "paragraph" &&
        node.type !== "heading" &&
        parts[parts.length - 1] === DISPLAY_INLINE_MATH
      ) {
        parts[parts.length - 1] = "\u27e8math\u27e9";
      }
      // Its closing too, whitespace inside it or not: `*==h== $$x$$ *` / `\$*` reads
      // `h ⟨math⟩ $*` (recorded, 1.15.0; the probe sweep, 2026-12-12).
      if (
        node.type === "emphasis" ||
        node.type === "strong" ||
        node.type === "delete"
      )
        parts.push("");
    }
    // A link is an element even with nothing in it: `$$x$$ [](u)` / `b` reads `⟨math⟩ b`
    // (recorded, 1.15.0; the probe sweep, 2026-12-12).
    if (node.type === "link" || node.type === "linkReference") parts.push("");
    if (!phrasing && BLOCK_TYPES.has(node.type)) parts.push(BLOCK_GAP);
  };

  // Started at a phrasing node (the emphasis projection walks each emphasis alone), the walk
  // is already inside phrasing: `*a<br>b*` reports `em:ab` (recorded, 1.15.0), where a tag
  // read as a block's took a separator.
  walk(tree, !BLOCK_TYPES.has(tree.type) && tree.type !== "root");
  return strip(parts.join(""))
    .replaceAll(BLOCK_GAP, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Counterpart to Obsidian's `sections`. Offsets index the *transformed* source we parsed. */
/**
 * Back an offset up to the start of its line.
 *
 * mdast puts a block's start *after* its leading indentation, while Obsidian's
 * section offsets begin at the line, so `   # H` compared as `# H` and reported
 * a divergence for a heading both sides had parsed identically.
 */
function lineStartOf(source: string, offset: number): number {
  // After any line ending: a `\r` line holds no section (`\r[^1]:-` is named `[^1]:-`).
  const newline = Math.max(
    source.lastIndexOf("\n", offset - 1),
    source.lastIndexOf("\r", offset - 1),
  );
  const start = newline + 1;
  return source.slice(start, offset).trim() === "" ? start : offset;
}

export function mdastSections(tree: Root, source: string): SectionItem[] {
  const out: SectionItem[] = [];
  let consumed = 0;
  for (const child of tree.children) {
    const start = child.position?.start?.offset;
    const end = child.position?.end?.offset;
    if (start === undefined || end === undefined) continue;
    // Clamp to the previous block's end. A setext heading preceded by a link
    // reference definition carries a position that starts back at the
    // definition, so `[ref]: /url\npara\n===` reported the heading as all three
    // lines where Obsidian reports only the two it owns.
    const from = Math.max(lineStartOf(source, start), consumed);
    consumed = Math.max(consumed, end);
    out.push({
      type: child.type,
      text: source.slice(from, end).replace(/^\n+/, "").replace(/\n+$/, ""),
    });
  }
  return out;
}

/**
 * The heading name as `metadataCache.headings[].heading` reports it: the raw
 * source between the marker and any closing sequence, with inline markup left
 * intact (`# **a**` is `**a**`, `# [[target]]` is `[[target]]`).
 *
 * Sliced from the source rather than walked, because walking cannot reproduce it —
 * the markup has already been consumed into nodes, and a `wikilink` or `inlineMath`
 * child would contribute nothing at all. Slicing also makes this assert the
 * heading's own position, which nothing else here does.
 */
export function headingName(node: Node, source: string): string {
  const start = node.position?.start?.offset;
  const end = node.position?.end?.offset;
  if (start === undefined || end === undefined) return "";
  // Obsidian starts a heading at its LINE, indentation included (`compute` records
  // ` ### foo` as `heading@0:0`), where micromark starts it at the `#`; read both.
  // Any indentation the span opens with, a tab included: a heading behind container prefixes
  // can start at `····⇥#` (recorded, 1.15.0; the nightly `structure` sweep, 2026-12-11).
  const raw = source.slice(start, end).replace(/^[ \t]+(?=#)/, "");
  // `[ \t]*$` as well as `[ \t]+`, or an empty heading never matches at all and
  // falls through to the setext branch below, which then reports its own marker:
  // `#` was named `#` and `## ⏎#⏎### ###` named its middle heading `#`.
  const atx = /^#{1,6}(?:[ \t]+|[ \t]*$)/.exec(raw);
  if (atx) {
    // A closing sequence has to be *preceded by whitespace*, or be the whole
    // content, and an escaped run is not one at all. Stripping `#*$`
    // unconditionally renamed `# foo#` to `foo` and `### foo \###` to `foo \`,
    // neither of which Obsidian or CommonMark does.
    // Every such run, as remark-parse 8 strips them: `# a # #` and `# a\t# #` are named `a`,
    // where CommonMark takes the last run only (recorded, 1.15.0; the nightly `structure` sweep,
    // 2026-12-13).
    let name = raw.slice(atx[0].length);
    for (;;) {
      const stripped = name.replace(/(?:^|[ \t]+)#+[ \t]*$/, "");
      if (stripped === name) break;
      name = stripped;
    }
    return name.trim();
  }
  // Setext: the underline is inside the node's span but outside its name. Inside a
  // container the slice keeps the block prefix, so `para\n> ===` must lose the
  // whole final line, marker included.
  // After any line ending: `a` / `==` with lone `\r` endings is named `a` (recorded, 1.15.0; the
  // `wide` differential trial, 2026-12-11).
  const underlined = raw.replace(
    /(?:\r\n?|\n)[ \t]*(?:>[ \t]*)*[=-]+[ \t]*$/,
    "",
  );
  // A heading keeps a trailing block identifier, always. There used to be a strip
  // here with a carve-out for the case where it ate everything, because `^blk\n---`
  // is named `^blk`; the carve-out was the clue that the rule was wrong rather than
  // incomplete. `Setext heading ^setext-id\n---` is named in full, and removing the
  // strip fixes that while leaving every other case alone -- 1 case gained, 0 lost.
  const body = underlined;
  // A setext heading shares its content chunk with any link reference
  // definitions above it, so its span starts back at them: `[ref]: /url\npara\n===`
  // reports a heading named `para`, not `[ref]: /url\npara`.
  const lines = body.split("\n");
  while (lines.length > 1 && /^ {0,3}\[[^\]]*\]:/.test(lines[0] ?? "")) {
    lines.shift();
  }
  return lines.join("\n").trim();
}

/**
 * An internal destination as `data-href` reports it: path and subpath apart, and
 * percent-decoded.
 *
 * A wikilink arrives already split by the tokenizer, but `[x](a.md#^b)` does not,
 * and Obsidian resolves it the same way -- the recorder captures both as
 * `a.internal-link`. Reporting the raw destination named the whole of `a.md#^b` as
 * the path and left the heading empty, so a block reference written in the ordinary
 * link syntax looked like a parse divergence.
 *
 * Split before decoding, so a `%23` in a path cannot invent a subpath that the
 * author did not write. `decodeURIComponent` throws on a malformed escape, and a
 * lone `%` is ordinary in a filename, so the raw text stands in when it does.
 */
/**
 * A destination ending in an empty `#` keeps it in the cache's target, as a wikilink's does:
 * `[a](#)` and `[a](u#)` are recorded as `#` and `u#` (1.15.0; the nightly `pool` sweep,
 * 2026-12-13).
 */
function emptyFragmentOf(
  url: string,
  writtenTargets: boolean | undefined,
): { emptyFragment?: true } {
  return writtenTargets && url.trim().endsWith("#")
    ? { emptyFragment: true }
    : {};
}

function splitTarget(url: string): { path: string; heading: string } {
  // Trimmed whole first, a no-break space included: `[a](< u v >)` links to `u v` and
  // `[a](<u# h >)` to `u` under ` h` (recorded, 1.15.0; the nightly `pool` sweep, 2026-12-12).
  url = url.trim();
  const hash = url.indexOf("#");
  const path = hash === -1 ? url : url.slice(0, hash);
  const heading = hash === -1 ? "" : url.slice(hash + 1);
  // A no-break space resolves as a space, as in a wikilink: `[](<u⍽v>)` links to `u v`
  // (recorded, 1.15.0; the nightly `pool` sweep, 2026-12-11).
  return {
    path: percentDecode(path).replace(/\u00a0/gu, " "),
    heading: percentDecode(heading).replace(/\u00a0/gu, " "),
  };
}

/**
 * As `decodeURI`, not `decodeURIComponent`: an escaped reserved character stays escaped. `[a](u%2Fv)`,
 * `[a](u%23)` and `[a](u%3Fv)` link to `u%2Fv`, `u%23` and `u%3Fv`, while `%20`, `%25`, `%5E` and
 * UTF-8 sequences decode (recorded, 1.15.0; the nightly `pool` sweep, 2026-12-13).
 */
function percentDecode(value: string): string {
  if (!value.includes("%")) return value;
  try {
    return decodeURI(value);
  } catch {
    return value;
  }
}

/**
 * What the browser makes of an anchor inside a link. The renderer writes a wikilink or a tag as
 * an `<a>`, and an `<a>` inside another one closes it (HTML's adoption agency): every `<em>` or
 * `<strong>` open around the inner anchor is split there, the first half (possibly empty) inside
 * the link and the rest reopened after it, while a `<mark>`, no formatting element to HTML, keeps
 * only the first half. Only the first anchor in a link splits; the link is closed after it.
 * Recorded (1.15.0; the differential fuzz, 2026-10-30 to 2026-12-10): `[_[[a|b]]_](u)` reports
 * `em:` and `em:b`, `[*a **[[b]]** c*](u)` reports `em:a`, `strong:`, `em:b c`, `strong:b`, and
 * `[==x [[a]]==](u)` the highlight `x `. An embed is no anchor (`[*x ![[a]] y*](u)` stays whole).
 *
 * Maps each split node to what it reports: the outermost gets every half in document order, the
 * ones inside it nothing, since the outermost's list holds theirs.
 */
function anchorSplits(
  tree: Node,
  defined: ReadonlySet<string>,
  source: string,
  linkDefinitions: ReadonlySet<string>,
): Map<Node, { emphasis: string[]; highlight?: string }> {
  const splits = new Map<Node, { emphasis: string[]; highlight?: string }>();
  // A footnote's marker is an anchor too, an inline note's or a defined reference's, but the
  // split leaves the marker's `sup` in the first half and its `a` in the second, which the
  // recorder reads as nothing: `[_a ^[x] b_](u)` reports `em:a ⟨fn⟩` and `em:b`, where
  // `[_a [[w]] b_](u)` reports `em:a` and `em:w b` (recorded, 1.15.0; the differential fuzz,
  // 2026-12-11).
  const isMarker = (node: Node): boolean =>
    node.type === "footnote" ||
    // Any reference since 1.16, which renders an undefined one as a `sup` too (recorded, 1.16.2).
    node.type === "footnoteReference";
  const isAnchor = (node: Node): boolean =>
    (node.type === "wikilink" && !(node as WikilinkNode).embedded) ||
    node.type === "tag" ||
    isMarker(node);
  const FORMATTING = new Set(["emphasis", "strong"]);
  visitParents(tree, (link: Node) => {
    if (link.type !== "link" && link.type !== "linkReference") return;
    // A reference nothing defines renders as text, no anchor, so nothing inside splits:
    // `[**^[x]**][nope]` reports one strong (recorded, 1.15.0; the `wide` trial, 2026-12-11).
    if (
      link.type === "linkReference" &&
      !linkDefinitions.has(referenceKey(link))
    )
      return;
    let anchorPath: Node[] | undefined;
    visitParents(link, (node: Node, ancestors: Node[]) => {
      // A comment renders nothing, so a tag inside one is no anchor: `[_%%#a%%_](u)` reports one
      // empty emphasis (recorded, 1.15.0; the nightly `wide` sweep, 2026-12-15).
      if (node.type === "comment") return SKIP;
      if (anchorPath || !isAnchor(node)) return;
      anchorPath = [...ancestors, node];
      return SKIP;
    });
    if (!anchorPath) return SKIP;
    const path = anchorPath;
    const anchor = path[path.length - 1]!;
    const marker = isMarker(anchor);
    /** `node` with only what precedes (or, `before` false, what follows from) the anchor. */
    const cut = (node: Node, before: boolean): Node => {
      const children = (node as { children?: Node[] }).children;
      if (!children) return node;
      const at = children.findIndex((c) => c === anchor || path.includes(c));
      if (at === -1) return node;
      const child = children[at]!;
      const kept = before
        ? [
            ...children.slice(0, at),
            ...(child === anchor
              ? marker
                ? [anchor]
                : []
              : [cut(child, true)]),
          ]
        : [
            ...(child === anchor
              ? marker
                ? []
                : [anchor]
              : [cut(child, false)]),
            ...children.slice(at + 1),
          ];
      return { ...node, children: kept } as Node;
    };
    const chain = path
      .slice(1, -1)
      .filter((n) => FORMATTING.has(n.type) || n.type === "highlight");
    const formatting = chain.filter((n) => FORMATTING.has(n.type));
    const kind = (n: Node) => (n.type === "strong" ? "strong" : "em");
    if (formatting.length > 0) {
      const halves = [
        ...formatting.map(
          (n) =>
            `${kind(n)}:${mdastText(cut(n, true), defined, undefined, true)}`,
        ),
        ...formatting.map(
          (n) =>
            `${kind(n)}:${mdastText(cut(n, false), defined, undefined, true)}`,
        ),
      ];
      splits.set(formatting[0]!, { emphasis: halves });
      for (const n of formatting.slice(1)) splits.set(n, { emphasis: [] });
    }
    for (const n of chain) {
      if (n.type !== "highlight") continue;
      splits.set(n, {
        emphasis: [],
        highlight: textOf(cut(n, true), defined, source),
      });
    }
    return SKIP;
  });
  return splits;
}

export function projectMdast(
  tree: Root,
  source: string,
  options: {
    readonly skipUnreferencedDefinitions?: boolean;
    readonly skipComments?: boolean;
    readonly writtenTargets?: boolean;
  } = {},
): Omit<Projections, "text" | "sections"> {
  const skipUnreferenced = options.skipUnreferencedDefinitions ?? true;
  const skipComments = options.skipComments ?? true;
  // Off for the compared `links` projection, which is matched structurally
  // against Obsidian's DOM and would see this as a surplus key. Only the cache
  // cares how the target was written.
  const writtenTargets = options.writtenTargets ?? false;
  const math: MathItem[] = [];
  const defined = definedFootnotes(tree);
  /** The note's link definitions, for a reference inside an emphasis or a highlight. */
  const linkDefinitions = definedReferences(tree);
  /** Table cells `alignTableCells` truncated: hidden, but their footnotes render. */
  const surplus = SURPLUS_CELLS.get(tree) ?? [];
  const roots: Node[] = [tree, ...surplus];
  /** Every node under a footnote definition or an inline footnote. */
  const inFootnote = new Set<Node>();
  /** Every node under a link label, where a bracket is content. */
  const inLabelNode = new Set<Node>();
  for (const root of roots) {
    visit(root, (node: Node) => {
      if (node.type !== "footnoteDefinition" && node.type !== "footnote")
        return;
      visit(node, (inner: Node) => {
        inFootnote.add(inner);
      });
    });
    visit(root, (node: Node) => {
      if (!LABEL_HOSTS.has(node.type)) return;
      visit(node, (inner: Node) => {
        inLabelNode.add(inner);
      });
    });
  }
  /** The last definition for each label, which is the one a reference in the text renders. */
  const lastDefinition = new Map<string, Node>();
  /**
   * The first, which is the one a reference inside an inline note's body renders: `^[[^1]]` over
   * `[^1]: [[x]]` and `[^1]: [[y]]` reports `x`, `a[^1] ^[[^1]]` over them `y x` (recorded,
   * 1.15.0; the differential fuzz, 2026-12-11).
   */
  const firstDefinition = new Map<string, Node>();
  visit(tree, "footnoteDefinition", (node: Node) => {
    const id = String((node as unknown as { identifier: string }).identifier);
    lastDefinition.set(id, node);
    if (!firstDefinition.has(id)) firstDefinition.set(id, node);
  });
  const referenced = new Set<string>();
  for (const root of roots) {
    visit(root, "footnoteReference", (node: Node) => {
      referenced.add(
        String((node as unknown as { identifier: string }).identifier),
      );
    });
  }
  /**
   * A `[^x]` in an inline note's text, which the renderer reads as a reference where this parse
   * and `metadataCache` read text: `a ^[[^1]]` and `a ^[b [^1] c]` over `[^1]: [[x]]` render the
   * definition, numbered after the notes of the main text since the note's body renders at the end
   * (`a ^[[^1]] ^[[[z]]]` reports `z x`). Not an escaped one, nor one in code (recorded, 1.15.0;
   * the differential fuzz, 2026-11-09 and after). The first offset of each, past every other.
   */
  const noteReferences = new Map<string, number>();
  for (const root of roots) {
    visit(root, "footnote", (note: Node) => {
      // The outermost note only; the visit below skips the ones inside it.
      visit(note, (text: Node) => {
        // A `%%` comment inside the note renders nothing, so a `[^1]` there references nothing:
        // `[^1]: - [ ] x` / blank / `^[%%[^1]%%]` renders no task (recorded, 1.15.0; the
        // differential fuzz, 2026-12-11).
        if (text.type === "comment") return SKIP;
        // Nor in a note nested in this one, nor in the nested note on its own: `x ^[y ^[[^1]]]`
        // and `x ^[^[[^1]]]` over `[^1]: [[a]]` render no link (recorded, 1.15.0; the probe sweep,
        // 2026-12-12).
        if (text.type === "footnote" && text !== note) return SKIP;
        if (text.type !== "text") return;
        const value = (text as ValueNode).value;
        const from = text.position?.start?.offset;
        const to = text.position?.end?.offset;
        if (from === undefined || to === undefined) return;
        // Read only where the text is spelled as it reads, so an escaped `\[^1]` counts for
        // nothing; a character reference beside the label changes the spelling but not the label:
        // `^[a` / `[^1], &amp;]` renders the definition (recorded, 1.15.0; the nightly `structure`
        // sweep, 2026-12-11).
        const spelled = source.slice(from, to);
        // Read off the source where an escape elsewhere in the text changes it, skipping only a
        // label whose own `[` is escaped: `^[[^1]. \[[t]] | c |` renders the definition
        // (recorded, 1.15.0; the nightly `structure` sweep, 2026-12-13).
        const read =
          spelled !== value && spelled.includes("\\") ? spelled : value;
        // A label may hold `[` (footnote rule 3), so `[^[^1]` is one label, `[^1`, and the `[^1]`
        // inside it references nothing: `^[[^[^1]]]` over `[^1]: - [ ] x` renders no task
        // (recorded, 1.15.0; the differential fuzz, 2026-12-11).
        for (const match of read.matchAll(/\[\^([^\]\s]+)\]/gu)) {
          let slashes = 0;
          while (read[match.index - 1 - slashes] === "\\") slashes += 1;
          if (slashes % 2 === 1) continue;
          const id = match[1]!.toLowerCase();
          if (!lastDefinition.has(id) || noteReferences.has(id)) continue;
          noteReferences.set(id, NOTE_BODY_RANK + from + match.index);
          referenced.add(id);
        }
      });
      return SKIP;
    });
  }

  const links: LinkItem[] = [];
  /**
   * Links whose node sits inside an inline footnote, kept apart until the end.
   *
   * Obsidian relocates an inline footnote's body to a trailing section, and
   * `metadataCache` indexes it there -- so `^[... ![[d.pdf]] ...] ... ![[img.png]]`
   * reports `img.png` first even though `d.pdf` is written earlier on the line. A
   * single in-order walk cannot produce that, so the two buckets are concatenated.
   *
   * Inline footnotes only. A `footnoteDefinition` is already written at the end of a
   * document in every recorded case, so hoisting one would reorder nothing and the
   * six matching controls here cannot tell the two rules apart -- which is reason to
   * implement the one that is measured rather than the one that sounds symmetrical.
   */
  const relocated: LinkItem[] = [];
  /** Definitions the walk skipped, whose inline footnotes are rendered anyway. */
  const skipped: Node[] = [];
  /** Inline notes a rendered nested definition already walked, so `skipped` passes them by. */
  const walkedNotes = new WeakSet<Node>();
  /** Every node under an inline footnote, whose body the renderer moves. */
  const inInlineNote = new Set<Node>();
  for (const root of roots) {
    visit(root, (node: Node) => {
      if (node.type !== "footnote") return;
      visit(node, (inner: Node) => {
        inInlineNote.add(inner);
      });
    });
  }
  const tags: string[] = [];
  const headings: string[] = [];
  const tasks: TaskItem[] = [];
  const highlights: string[] = [];
  const emphasis: string[] = [];
  const splits = anchorSplits(tree, defined, source, linkDefinitions);

  /**
   * Where the renderer puts what a footnote holds: after the text, in the order of the
   * footnotes' numbers. A definition is numbered at its first reference and an inline note
   * where it is written, both in source order across the whole note, definitions' bodies and
   * surplus table cells included. Recorded (1.15.0; the differential fuzz, 2026-11-07):
   * `a[^1] b ^[[[x]]]` / `[^1]: [[y]]` reports `y` before `x`, `a[^1] b[^2]` /
   * `[^1]: [[p]] ^[[[q]]]` / `[^2]: [[r]]` reports `p r q`, and `[^1]: ^[[[y]]]` over
   * `^[[[x]]]` reports `y x` though nothing references the definition. An earlier reading,
   * "inline notes first, then definitions", held only where every inline note came first.
   * What a note holds belongs to the innermost note around it.
   */
  const firstReference = new Map<string, number>();
  for (const root of roots) {
    visit(root, "footnoteReference", (node: Node) => {
      const id = String((node as unknown as { identifier: string }).identifier);
      const at = node.position?.start?.offset ?? Number.POSITIVE_INFINITY;
      if (!(at >= (firstReference.get(id) ?? Number.POSITIVE_INFINITY)))
        firstReference.set(id, at);
    });
  }
  /** Where a definition renders for a reference in the text, and for one in a note's body. */
  const renderedAt = (definition: Node): number[] => {
    const id = String(
      (definition as unknown as { identifier: string }).identifier,
    );
    const ranks: number[] = [];
    const text = firstReference.get(id);
    const note = noteReferences.get(id);
    if (text !== undefined && lastDefinition.get(id) === definition)
      ranks.push(text);
    if (note !== undefined && firstDefinition.get(id) === definition)
      ranks.push(note);
    return ranks;
  };
  const footnoteRank = new Map<Node, number>();
  /** What a note nested three deep holds, which the renderer never shows. */
  const unrendered = new WeakSet<Node>();
  /**
   * Where a definition renders again: referenced from the text and from an inline note's body,
   * it renders at both (`a[^1] ^[[^1]]` over `[^1]: [[x]]` reports `x x`, and
   * `a[^1] ^[[^1]] [[y]] ^[[[z]]]` reports `y x z x`), where two references from notes render it
   * once (recorded, 1.15.0; the differential fuzz, 2026-11-15).
   */
  const secondRank = new Map<Node, number>();
  // Rendered projections only. `metadataCache` indexes a definition where it is written
  // (`[^1]: [l](u)` before `[[a]]` reports `u` first), though it follows the renderer for an
  // inline note's body.
  if (skipUnreferenced) {
    for (const root of roots) {
      visit(root, "footnoteDefinition", (definition: Node) => {
        const [rank, again] = renderedAt(definition);
        if (rank === undefined) return;
        visit(definition, (inner: Node) => {
          footnoteRank.set(inner, rank);
          // A definition nested in one rendered twice renders once, as its own item, so it drops
          // the outer one's second rendering: `^[[^1][^3]][^1]` over `[^1]:[^3]:#m` reports `m`
          // once (recorded, 1.15.0; the nightly `structure` sweep, 2026-12-14).
          if (again !== undefined) secondRank.set(inner, again);
          else secondRank.delete(inner);
        });
      });
    }
    // After the definitions, and outer before inner, so a note's rank overwrites theirs.
    // In tiers: what the top-level notes and the definitions the text references hold, in the
    // order of their numbers (a note inside a definition numbered where it is written, like any
    // other); then the definitions only a note's body references (`NOTE_BODY_RANK`); then the
    // notes inside notes; and nothing inside a third inline note. Recorded (1.15.0; the nightly
    // `structure` sweep, 2026-12-12):
    // `^[^[[[a]]]] ^[[[b]]]` reports `b a`, `^[[[a]] ^[[[c]]]] ^[[[b]]]` reports `a b c`,
    // `[^1] ^[[^2] ^[[[a]]]]` over `[^1]: [[b]] ^[[[c]]]` and `[^2]: [[d]]` reports `b c d a`, and
    // `^[x ^[y ^[[[a]]]]]` reports nothing, and `[^1]: ^[[[x]]] [[y]] [^1]`, the definition
    // numbered at its own reference after the note, reports `x y`.
    for (const root of roots) {
      visitParents(root, "footnote", (note: Node, ancestors: Node[]) => {
        const notes = ancestors.filter(
          (node) => node.type === "footnote",
        ).length;
        if (notes >= 2) {
          visit(note, (inner: Node) => {
            unrendered.add(inner);
          });
          return SKIP;
        }
        // A note inside a note shares the tier of the definitions a note's body references: the
        // bodies render in one later pass, numbered as they come, so each ranks by where it is.
        // `[^1]:[](u)^[^[[[g]]]]^[[^1]]` reports `g u`, the nested note coming before the body's
        // reference to the definition (recorded, 1.15.0; the nightly grammar sweep, 2026-12-16).
        const tier = notes > 0 ? NOTE_BODY_RANK : 0;
        const rank =
          tier + (note.position?.start?.offset ?? Number.POSITIVE_INFINITY);
        visit(note, (inner: Node) => {
          footnoteRank.set(inner, rank);
          // A note inside a definition rendered twice renders once, as its own item: under
          // `[^1]: > [!warning]+` / `> # ^[[[a#h]]]`, referenced from the text and from a note,
          // the link reports once (recorded, 1.15.0; the nightly `structure` sweep, 2026-12-11).
          secondRank.delete(inner);
        });
      });
    }
  }
  const inline = {
    links: relocated,
    math: [] as MathItem[],
    tags: [] as string[],
    headings: [] as string[],
    tasks: [] as TaskItem[],
  };
  const deferred = {
    links: [] as { rank: number; item: LinkItem }[],
    math: [] as { rank: number; item: MathItem }[],
    tags: [] as { rank: number; item: string }[],
    headings: [] as { rank: number; item: string }[],
    tasks: [] as { rank: number; item: TaskItem }[],
  };
  const main = { links, math, tags, headings, tasks };
  /** Collect `item` under `key` in the bucket `node` renders into. */
  const place = <K extends keyof typeof main>(
    node: Node,
    key: K,
    item: (typeof main)[K][number],
  ): void => {
    if (unrendered.has(node)) return;
    const rank = footnoteRank.get(node);
    const again = secondRank.get(node);
    if (again !== undefined)
      (deferred[key] as { rank: number; item: unknown }[]).push({
        rank: again,
        item,
      });
    if (rank !== undefined)
      (deferred[key] as { rank: number; item: unknown }[]).push({ rank, item });
    else if (inInlineNote.has(node)) (inline[key] as unknown[]).push(item);
    else (main[key] as unknown[]).push(item);
  };

  const handle = (
    node: Node,
    index: number | undefined,
    parent: Node | undefined,
  ): typeof SKIP | undefined => {
    // Nothing inside a `%%` comment renders, so nothing inside one reaches a
    // *rendered* projection. The body is parsed into children now, and without
    // this a wikilink or a tag written inside a comment would be collected as
    // though the document displayed it.
    //
    // `metadataCache` is the other half of that asymmetry and indexes the
    // comment's contents anyway, so it clears this flag: `%%[[target]]%%`
    // reports a link to `target` while rendering nothing at all. The same split
    // already governs footnote references.
    // Except an inline note's body: the renderer still lists the note, and what it holds
    // renders in the footnote section, closed comment or not (`%%^[[[a]]]%%`, `%%note` /
    // `^[[[a]]]`, `%%^[$x$]%%`; recorded, 1.15.0). A reference there renders nothing.
    if (skipComments && node.type === "comment") {
      // Not a comment inside an inline note: `^[%%^[#t]%%]` and `^[x %%^[[[a]]]%%]` render
      // nothing, where `%%^[#t]%%` renders the tag (recorded, 1.15.0; the nightly `wide` sweep,
      // 2026-12-13).
      if (inInlineNote.has(node)) return SKIP;
      visit(node, "footnote", (note: Node) => {
        visit(note, handle);
        return SKIP;
      });
      return SKIP;
    }
    // An unreferenced definition is never rendered, so nothing inside it
    // reaches the capture. A referenced one is rendered into
    // `section.footnotes`: the recorder drops that for `text`, which is why
    // `mdastText` skips definitions wholesale, but its math and links are
    // still collected from the document. So the skip here is conditional on
    // the reference, not on the node.
    if (node.type === "footnoteDefinition") {
      const id = String((node as unknown as { identifier: string }).identifier);
      // A definition nested in one that does not render still renders itself:
      // `[^1]: [^1]: x` / `#a/b` over `[^1]` renders the tag (recorded, 1.15.0; the
      // `structure` differential trial, 2026-12-11).
      const renderNested = (): void => {
        visit(node, "footnoteDefinition", (inner: Node) => {
          if (inner === node) return;
          const innerId = String(
            (inner as unknown as { identifier: string }).identifier,
          );
          if (referenced.has(innerId) && renderedAt(inner).length > 0) {
            // Not the notes of a definition nested in it that does not render, which the walk
            // skips and the pass over `skipped` collects: `[^1]: [^1]: x` /
            // `········[^3]: [^1]` / `············^[[[a]]]` renders `a` (recorded, 1.15.0; the
            // nightly `structure` sweep, 2026-12-12).
            visit(inner, (note: Node) => {
              if (
                note !== inner &&
                note.type === "footnoteDefinition" &&
                !(
                  referenced.has(
                    String(
                      (note as unknown as { identifier: string }).identifier,
                    ),
                  ) && renderedAt(note).length > 0
                )
              )
                return SKIP;
              if (note.type === "footnote") walkedNotes.add(note);
            });
            visit(inner, handle);
            return SKIP;
          }
        });
      };
      if (skipUnreferenced && !referenced.has(id)) {
        skipped.push(node);
        renderNested();
        return SKIP;
      }
      // Duplicates: only the LAST definition for a label is rendered. The recorded
      // html for `fuzz/embed/46` shows it -- `[^1]: > [!note] ![[[[word]]]]` over
      // `[^1]: - [^1]` renders `<li data-footnote-id="fn-1">` holding the *second*
      // definition's list, so the first one's embed never appears and Obsidian
      // indexes no link. We collected from both and reported the discarded one.
      // A reference inside an inline note's body renders the FIRST definition instead.
      if (skipUnreferenced && renderedAt(node).length === 0) {
        skipped.push(node);
        renderNested();
        return SKIP;
      }
    }
    // `mdastText`, not `textOf`, so a wikilink or math span inside the emphasis
    // yields the same display text the DOM side reads off the rendered element.
    if (node.type === "strong" || node.type === "emphasis") {
      // Not inside a footnote, for the reason given at the `highlight` branch
      // above: the recorder reads `text`, `highlights` and `emphasis` off a clone
      // with `.footnotes` removed, because the renderer relocates every footnote
      // body to a trailing section.
      if (inFootnote.has(node)) return;
      const split = splits.get(node);
      if (split) {
        emphasis.push(...split.emphasis);
        return;
      }
      const kind = node.type === "strong" ? "strong" : "em";
      emphasis.push(
        `${kind}:${mdastText(node, defined, source, inLabelNode.has(node), linkDefinitions)}`,
      );
      return;
    }
    if (isType<WikilinkNode>(node, "wikilink")) {
      const from = node.position?.start?.offset;
      const to = node.position?.end?.offset;
      // Read off the source, because an empty fragment and an absent one both
      // leave `heading` empty. Only the target matters here, so the alias is cut
      // at the first `|` and the inner text is trimmed as a whole, exactly as the
      // parser splits it.
      // A leading `|` is the path's (`[[|#]]` is recorded as `|#`, 1.15.0).
      const inner =
        from === undefined || to === undefined
          ? ""
          : source
              .slice(from, to)
              .replace(/^!?\[\[/, "")
              .replace(/\]\]$/, "")
              .trim();
      const pipe = inner.indexOf("|", 1);
      const written = pipe === -1 ? inner : inner.slice(0, pipe);
      place(node, "links", {
        path: node.path,
        heading: node.heading,
        embedded: node.embedded,
        // A heading of backslashes or whitespace resolves empty and keeps its `#` too: `[[a#\]]`
        // and `[[a#\ ]]` are recorded as `a#` (1.15.0; the nightly `pool` sweep, 2026-12-11).
        ...(writtenTargets && node.heading === "" && /#[\\\s]*$/u.test(written)
          ? { emptyFragment: true }
          : {}),
      });
      return;
    }
    if (isType<ImageNode>(node, "image")) {
      const url = node.url ?? "";
      if (isVaultTarget(url)) {
        place(node, "links", {
          ...splitTarget(url),
          embedded: true,
          ...emptyFragmentOf(url, writtenTargets),
        });
      }
      return;
    }
    // Same resolution as the image above, one step along: Obsidian resolves a
    // relative markdown destination against the vault and renders `[x](url)`
    // as an internal link, which the recorder captures like a wikilink. An
    // absolute URL stays an ordinary external link and is not a vault link.
    if (isType<ImageNode>(node, "link")) {
      const url = node.url ?? "";
      if (isVaultTarget(url) && decodes(url)) {
        place(node, "links", {
          ...splitTarget(url),
          embedded: false,
          ...emptyFragmentOf(url, writtenTargets),
        });
      }
      // Children still walk: a wikilink or tag can sit inside the label.
    }
    if (node.type === "tag") {
      place(node, "tags", (node as ValueNode).value);
      return;
    }
    // A raw `<mark>`, `<strong>` or `<em>` is an element in the DOM like any
    // other, so the recorder's `querySelectorAll` counts it:
    // `probe/html-markdown/item-inline-and-block` reports `- <mark>*e*</mark>` as
    // the highlight `e`. Read at the opening tag, which is where the element sits
    // in document order.
    if (node.type === "html" && parent && index !== undefined) {
      const element = rawPhrasingElement(
        index,
        (parent as unknown as { children: Node[] }).children,
      );
      if (element && !inFootnote.has(node)) {
        if (element.tag === "mark")
          highlights.push(textOf(element.node, defined));
        else
          emphasis.push(`${element.tag}:${mdastText(element.node, defined)}`);
      }
      return;
    }
    if (node.type === "highlight") {
      // Same reason as `emphasis` below: read off the clone, which has `.footnotes`
      // removed, so a highlight inside a footnote body is one Obsidian cannot
      // report. `math`, `links`, `tags`, `headings` and `tasks` come from the
      // undisturbed root and are not restricted this way.
      if (inFootnote.has(node)) return;
      const split = splits.get(node)?.highlight;
      // An element opening a continuation line loses its leading whitespace: `==a` /
      // `[&nbsp;x](u)==` reports `a` + line ending + `x`, `==a` / `[&nbsp;](u)==` `a` + line
      // ending, and `==a` / `*&nbsp;b*==` `a` + line ending + `b` (recorded, 1.15.0; the nightly
      // `structure` sweep, 2026-12-17). Plain text there keeps it (`==a` / `·b==` reports ` b`).
      const trimLead = (inner: Node): Node => {
        if (inner.type === "text")
          return {
            ...inner,
            value: String((inner as ValueNode).value).replace(
              /^[^\S\r\n]+/u,
              "",
            ),
          } as Node;
        // The element's own first text only: `==a` / `*[&nbsp;x](u)*==` keeps the link's no-break
        // space.
        const children = (inner as { children?: Node[] }).children;
        if (children?.[0]?.type !== "text") return inner;
        return {
          ...inner,
          children: [trimLead(children[0]), ...children.slice(1)],
        } as Node;
      };
      const kids = (node as { children?: Node[] }).children ?? [];
      const trimmed = kids.map((kid, index) => {
        const before = kids[index - 1];
        const opensLine =
          before?.type === "break" ||
          (before?.type === "text" &&
            /[\r\n]$/u.test(String((before as ValueNode).value)));
        return opensLine && kid.type !== "text" && !ELEMENT_INDENT.get(kid)
          ? trimLead(kid)
          : kid;
      });
      const shown = stripColourMarker(
        split ??
          textOf(
            { ...node, children: trimmed } as Node,
            defined,
            source,
            linkDefinitions,
          ),
      );
      // Opening a continuation line, the marker goes first and then the line's leading
      // whitespace: `x` / `==🔴 a==` reports `a`, where `==🔴 a==` alone reports ` a` (recorded,
      // 1.15.0; the nightly `pool` sweep, 2026-12-11).
      // Only its own text: a link opening it keeps its label, `2) [ ]` / `==[\u3000](u)==` reports
      // the space (recorded, 1.15.0; the nightly `wide` sweep, 2026-12-12).
      // Past a text holding the colour marker alone: `x` / `==🔴[&nbsp;](u)==` reports the link's
      // no-break space (recorded, 1.15.0; the nightly `wide` sweep, 2026-12-17).
      const children = (node as { children?: Node[] }).children ?? [];
      const first =
        children[0]?.type === "text" &&
        children.length > 1 &&
        stripColourMarker(String((children[0] as ValueNode).value)) === ""
          ? children[1]
          : children[0];
      highlights.push(
        // Whitespace on the line only: a line ending straight after the marker stays,
        // `%<br>%%` / `==🔴` / `etxt==` reports `\netxt` (recorded, 1.15.0; the probe sweep).
        // A reference nothing defines too, which renders as its bare label: `a` / `==[^⍽]==`
        // reports an empty highlight (recorded, 1.15.0; the nightly `structure` sweep, 2026-12-13).
        // Only a highlight at its line's first column past its containers, as for a code span: behind an indent the
        // whitespace stays, `x` / `·==🟣&nbsp==` reports a no-break space where `x` /
        // `==🟣&nbsp==` reports nothing (recorded, 1.15.0; the nightly `wide` sweep, 2026-12-14).
        LINE_OPENERS.has(node) &&
          !LINE_INDENT.get(node) &&
          (first?.type === "text" || first?.type === "footnoteReference")
          ? shown.replace(/^[^\S\r\n]+/u, "")
          : shown,
      );
      return;
    }
    if (node.type === "inlineMath") {
      const display = Boolean(
        (node as { data?: { display?: boolean } }).data?.display,
      );
      const value = (node as ValueNode).value;
      place(node, "math", {
        display,
        tex: renderedTex(LINE_OPENERS.has(node) ? value.trimStart() : value),
      });
      return;
    }
    if (node.type === "math") {
      place(node, "math", {
        display: true,
        tex: renderedTex((node as ValueNode).value),
      });
      return;
    }
    if (isType<HeadingNode>(node, "heading")) {
      place(node, "headings", `${node.depth}:${headingName(node, source)}`);
      return;
    }
    if (isType<ListItemNode>(node, "listItem")) {
      if (node.checked === null || node.checked === undefined) return;
      place(node, "tasks", {
        // A box of other whitespace has an empty `data-task`, which the recorder reads as a space,
        // still checked: `- [⍽] x` reports `" "`, checked (recorded, 1.15.0; the nightly `pool`
        // sweep, 2026-12-13).
        char: (node.data?.taskChar ?? (node.checked ? "x" : " ")).trim() || " ",
        checked: node.checked,
      });
    }
    return undefined;
  };
  visit(tree, handle);

  // An inline footnote is self-referencing: the renderer relocates its body to the
  // trailing section and shows it even when the definition around it is never
  // rendered. `fuzz/embed/22` is the case -- `[^1]: - ![[[[a|b]]]]](^[[[a#h]]]` has
  // no reference anywhere, so the definition is skipped and its own `![[[[a|b]]]]`
  // never appears, while the `a#h` inside the inline footnote does.
  //
  // Collected in a second pass rather than by not skipping, because the definition's
  // *own* content must stay suppressed -- letting the walk through would report the
  // `[a` the recording does not have. Tags, math and tasks too (`[^1]:   ` / `u). ^[#tag]`
  // renders the tag); the text and emphasis projections read a clone with the footnotes
  // section removed, so nothing there is expected either way.
  //
  // A surplus table cell is hidden the same way, and its notes render too: `| a |` / `| --- |` /
  // `| b | ^[#t] |` renders the tag, and `| b | c[^1] |` over `[^1]: #t` renders the
  // definition (recorded, 1.15.0; the differential fuzz, 2026-11-07). `alignTableCells` hands
  // the cells it truncated over in `SURPLUS_CELLS`.
  for (const hidden of [...skipped, ...surplus]) {
    visit(hidden, (node: Node) => {
      if (node.type !== "footnote") return;
      // Once only: `[^2]: [^1]: ^[[[a#h]]]` over `[^1]` renders the link once (recorded, 1.15.0;
      // the `structure` differential trial, 2026-12-11).
      if (walkedNotes.has(node)) return SKIP;
      // Through the same walk as the rest, which places a nested note's content once, under
      // its own rank: `[^1]: > ^[[` / `····^[![[i.png|100]]] img.png]]` renders the embed once
      // (recorded, 1.15.0), where a second walk over the inner note reported it twice.
      visit(node, handle);
      // A definition skipped inside a skipped one is listed too; its notes render once.
      walkedNotes.add(node);
      return SKIP;
    });
  }

  const after = <T>(rows: { rank: number; item: T }[]): T[] =>
    rows
      .map((row, at) => ({ ...row, at }))
      .sort((a, b) => a.rank - b.rank || a.at - b.at)
      .map((row) => row.item);
  return {
    math: [...math, ...inline.math, ...after(deferred.math)],
    links: [...links, ...relocated, ...after(deferred.links)],
    tags: [...tags, ...inline.tags, ...after(deferred.tags)],
    headings: [...headings, ...inline.headings, ...after(deferred.headings)],
    tasks: [...tasks, ...inline.tasks, ...after(deferred.tasks)],
    highlights,
    emphasis,
  };
}

interface ParentNode extends Node {
  children: Node[];
}

/** The cells `alignTableCells` removed from each tree, for the footnotes they still render. */
const SURPLUS_CELLS = new WeakMap<Node, Node[]>();

/**
 * GFM 4.10 discards an over-long row's excess cells when *rendering*, so mdast
 * keeps every cell it parsed while `mdast-util-to-hast` truncates. Obsidian's
 * side is read off the DOM, so without matching that truncation the retained
 * cells read as a parser divergence where both sides actually agree.
 */
function alignTableCells(tree: Root): Root {
  const dropped: Node[] = [];
  SURPLUS_CELLS.set(tree, dropped);
  visit(tree, "table", (table: Node) => {
    const rows = (table as ParentNode).children;
    // The delimiter row declares the columns, so `align` is the count to
    // truncate to. It only differs from the header when the delimiter runs
    // short, which Obsidian renders as the narrower table while the tree
    // keeps every cell it parsed.
    const declared = (table as { align?: unknown[] }).align?.length;
    const columns =
      declared ?? (rows[0] as ParentNode | undefined)?.children.length;
    if (columns === undefined) return;
    for (const row of rows) {
      const cells = (row as ParentNode).children;
      if (cells.length > columns) dropped.push(...cells.splice(columns));
    }
  });
  return tree;
}

/**
 * Our side of `metadataCache`, the oracle recorded alongside every golden and
 * until now never compared. It is independent of the DOM: Obsidian builds it
 * from its own parse rather than from what the renderer produced, so it can
 * disagree with the rendered text and catch what a text projection cannot.
 *
 * `link` and `embed` are one string, the target with its fragment appended,
 * which is how the cache spells them -- `[[a#b#c|d]]` is recorded as `a#b#c`,
 * alias dropped. A reference nothing defines is absent entirely, matching the
 * cache, and so is an inline `^[...]`, which the cache does not treat as a
 * reference.
 */
/**
 * The closed inline notes in a comment's text, as `[start, end)` ranges: `^[` to the `]` that
 * balances it, a backslash stepping over the character after it, as the inline note reader does.
 * Nested notes fall inside their outer note's range.
 */
/**
 * `value` with the backticks its footnote labels hold blanked, for pairing code spans in a comment.
 *
 * Labels and code spans are read left to right, and whichever opens first keeps its backticks:
 * `%%[^`a] [^`b]%%` indexes `` `a `` and `` `b ``, and `` %%[^`a] `[^b]`%% `` only `` `a ``, where
 * `` %%`[^`a] [^b]%% `` opens the code span first and indexes `b` (recorded, 1.16.2, which indexes
 * undefined references; the same text outside a comment too).
 *
 * Not a label whose opener one of `taken` holds and closes before its `]`: `` %%*x[^*`a] [^b] `%% ``
 * reads `*x[^*` as emphasis, and its backticks pair round `[^b]` (recorded, 1.16.2, as with a
 * formula, an HTML comment or an autolink there).
 */
function blankLabelBackticks(
  value: string,
  taken: readonly (readonly [number, number])[],
): string {
  let blanked = value;
  for (const label of value.matchAll(/\[\^[^\]\t\n\r ]+\]/gu)) {
    if (!label[0].includes("`")) continue;
    const end = label.index + label[0].length;
    if (
      taken.some(
        ([from, to]) => from < label.index && label.index < to && to < end,
      )
    )
      continue;
    let slashes = 0;
    while (value[label.index - 1 - slashes] === "\\") slashes += 1;
    if (slashes % 2 === 1) continue;
    if (
      codeSpanRanges(blanked).some(
        ([from, to]) => from < label.index && label.index < to,
      )
    )
      continue;
    blanked =
      blanked.slice(0, label.index) +
      label[0].replace(/`/gu, " ") +
      blanked.slice(end);
  }
  return blanked;
}

/**
 * Code spans in a comment's text as `[start, end)`: a backtick run closed by the next run no
 * longer than it. Obsidian's index closes a longer run on a shorter one there: `%%``[^note]`%%`,
 * `%%```[^note]``%%` and `%%``[^note] ` z%%` index nothing, while `%%`[^note]``%%` indexes `note`
 * (recorded, 1.15.0; the nightly `pool` sweep, 2026-12-13). Outside a comment remark-parse 8 pairs
 * equal runs only.
 */
function codeSpanRanges(value: string): [number, number][] {
  const runs: [number, number][] = [];
  for (const match of value.matchAll(/`+/gu))
    runs.push([match.index, match[0].length]);
  const spans: [number, number][] = [];
  for (let index = 0; index < runs.length; index++) {
    let [start, length] = runs[index]!;
    // An escaped backtick opens nothing: the run opens past it, if anything is left. A closer's
    // backslash is the code's own text, so runs still close as written: `[^1]:` / `%%\`[^1]``
    // indexes `1`, `%%\`e`[^1]`` nothing, its code span `` `[^1]` `` (recorded, 1.15.0; the
    // nightly grammar sweep, 2026-12-15).
    let slashes = 0;
    while (value[start - 1 - slashes] === "\\") slashes += 1;
    if (slashes % 2 === 1) {
      start += 1;
      length -= 1;
      if (length === 0) continue;
    }
    // The next run as long, where one follows; only failing that the first shorter one:
    // `%%\`\`d\` [^1]\`\`%%` is one code span to the doubled closer and indexes nothing
    // (recorded, 1.15.0; the nightly sweeps, 2026-12-13).
    const equal = runs.findIndex(
      ([, other], later) => later > index && other === length,
    );
    const close =
      equal !== -1
        ? equal
        : runs.findIndex(([, other], later) => later > index && other < length);
    if (close === -1) continue;
    // To the closer's own end: `[^1]:` / `%%\`\` \`[^1]` indexes `1`, the code ending at the
    // shorter closer before the label (recorded, 1.15.0; the nightly `structure` sweep,
    // 2026-12-16).
    spans.push([start, runs[close]![0] + runs[close]![1]]);
    index = close;
  }
  return spans;
}

/** Closed wikilinks and embeds in a comment's text, `[[` to the first `]]` after it. */
/** Whether the `]` at `index` closes an unescaped `[` before it, counting depth. */
function closesPairAt(value: string, index: number): boolean {
  let depth = 0;
  for (let back = index; back >= 0; back--) {
    let slashes = 0;
    while (value[back - 1 - slashes] === "\\") slashes += 1;
    if (slashes % 2 === 1) continue;
    if (value[back] === "]") depth += 1;
    // Not a footnote label, empty or not, which is no pair: `%%[^][[^1]]%%`, `%%[^ ][[^1]]%%` and
    // `%%[^1][[^1]]%%` are wikilinks that hide their
    // label (recorded, 1.15.0; the nightly `structure` sweep, 2026-12-14).
    else if (value[back] === "[" && --depth === 0)
      return !/^\[\^[^\]]*\]$/u.test(value.slice(back, index + 1));
  }
  return false;
}

/**
 * Whether `before` ends inside a web address GFM or an angle-bracket autolink would take. Not one
 * a construct in `closed` holds and closes before the label: `%%![[https://e.test/p]]]([^1]%%`
 * indexes `1` (recorded, 1.15.0; the nightly `structure` sweep, 2026-12-14).
 */
function bareAddressBefore(
  before: string,
  closed: readonly (readonly [number, number])[] = [],
): boolean {
  const opens = (start: number): boolean =>
    !closed.some(
      ([from, to]) => from <= start && start < to && to <= before.length,
    );
  const angle = /<https?:\/\/[^\s<>]*$/iu.exec(before);
  if (angle && opens(angle.index)) return true;
  const address = /(?:https?:\/\/|(?=www\.))([^\s<>]*)$/iu.exec(before);
  if (!address || !opens(address.index)) return false;
  // A bracket opened before the address and closed after it ends the address at its `]`, link
  // or not: `%%[http://e.]^[]%%` indexes `""` and `%%[https://e.test/p]([^1]%%` indexes `1`, while
  // `%%https://e.test/p]^[]%%` and `%%(http://e.a)^[]%%` index nothing (recorded, 1.15.0; the
  // nightly sharded sweep, 2026-12-19).
  if (address[1]!.includes("]")) {
    let depth = 0;
    for (let at = 0; at < address.index; at++) {
      if (before[at] === "\\") at += 1;
      else if (before[at] === "[") depth += 1;
      else if (before[at] === "]" && depth > 0) depth -= 1;
    }
    if (depth > 0) return false;
  }
  const domain = /^[^/?#]*/u.exec(address[1]!)![0];
  if (!domain.includes(".") || domain.startsWith(".")) return false;
  return !domain
    .split(".")
    .slice(-2)
    .some((segment) => segment.includes("_"));
}

function wikilinkRanges(value: string): [number, number][] {
  const spans: [number, number][] = [];
  let at = 0;
  while ((at = value.indexOf("[[", at)) !== -1) {
    // Straight after a bracket pair it is no wikilink: `%%[t][[^a]]%%` indexes `a` (recorded,
    // 1.15.0; the nightly `pool` sweep, 2026-12-11), as `a [x][[w]] b` holds no link.
    // Unless that `]` closes a wikilink or embed: `%%![[i.png]][[#h]][^1]%%` indexes `1`
    // (recorded, 1.15.0; the probe sweep, 2026-12-12).
    // Only a `]` that closes a pair: a stray one closes nothing, and `%%][[^1]]%%` is a
    // wikilink that hides its label (recorded, 1.15.0; the nightly `structure` sweep, 2026-12-14).
    if (
      at > 0 &&
      value[at - 1] === "]" &&
      spans[spans.length - 1]?.[1] !== at &&
      closesPairAt(value, at - 1)
    ) {
      at += 1;
      continue;
    }
    // Its body holds a character at least, so `[[]]` does not close there: `%%[[]], [^1]]%%` is
    // one wikilink to `]], [^1` and indexes nothing (recorded, 1.15.0; the nightly `structure`
    // sweep, 2026-12-13).
    const close = value.indexOf("]]", at + 3);
    if (close === -1) break;
    // Within its line: `[[^1]: x··` / `[x][]](u)` holds no wikilink, and `1` is indexed (recorded,
    // 1.15.0; the probe sweep, 2026-12-12).
    if (/[\r\n]/u.test(value.slice(at, close))) {
      at += 2;
      continue;
    }
    // A `[[` inside abandons this opener for that one: in `%%[[a ^[] [[b]]%%` only `[[b]]` is a
    // wikilink, and the empty note is indexed (recorded, 1.15.0; the nightly `structure` sweep,
    // 2026-12-13).
    // One bracket at a time, so a target may open with one `[`: `%%[[[[a|b]]]]%%` links to `[a`
    // from the second `[` (recorded, 1.15.0; 98 probes, 2026-12-14).
    if (value.slice(at + 2, close).includes("[[")) {
      at = value.indexOf("[[", at + 1);
      continue;
    }
    spans.push([at, close + 2]);
    at = close + 2;
  }
  return spans;
}

function inlineNoteSpans(value: string): [number, number][] {
  const spans: [number, number][] = [];
  let at = 0;
  while ((at = value.indexOf("^[", at)) !== -1) {
    let slashes = 0;
    while (value[at - 1 - slashes] === "\\") slashes += 1;
    if (slashes % 2 === 1) {
      at += 2;
      continue;
    }
    let depth = 0;
    let end = -1;
    for (let index = at + 1; index < value.length; index += 1) {
      const character = value[index];
      if (character === "\\") index += 1;
      // A code span inside is stepped over, and a backtick run nothing closes leaves the note
      // open: `%%^[\`][^1]%%` holds no note, its `[` a plain bracket, so the `[^1]` after the
      // pair is no reference, where `%%^[\`]\`][^1]%%` and `%%^[\`] [^1]%%` index it (recorded,
      // 1.15.0; the nightly `structure` sweep, 2026-12-14).
      else if (character === "`") {
        let run = 1;
        while (value[index + run] === "`") run += 1;
        const fence = "`".repeat(run);
        // A closer is a whole run as long, stepping over longer runs whole: `[^2]:` /
        // `%%^[\` \`\`\`[^2]]` holds no note and indexes `2`, the single backtick closing on no
        // backtick of the triple run (recorded, 1.15.0; the nightly `structure` sweep, 2026-12-17).
        let close = value.indexOf(fence, index + run);
        while (close !== -1) {
          let length = 0;
          while (value[close + length] === "`") length += 1;
          if (length === run) break;
          close = value.indexOf(fence, close + length);
        }
        if (close === -1) break;
        index = close + run - 1;
      } else if (character === "[") depth += 1;
      else if (character === "]" && --depth === 0) {
        end = index + 1;
        break;
      }
    }
    if (end === -1) {
      at += 2;
      continue;
    }
    spans.push([at, end]);
    at = end;
  }
  return spans;
}

export function metaOurs(tree: Root, source: string): MetaProjections {
  // The cache indexes the source, so a definition nothing references is still
  // indexed -- unlike the rendered text, where it never appears.
  const projected = projectMdast(tree, source, {
    skipUnreferencedDefinitions: false,
    skipComments: false,
    writtenTargets: true,
  });
  const defined = definedFootnotes(tree);
  const target = (link: LinkItem): string =>
    link.heading === ""
      ? `${link.path}${link.emptyFragment === true ? "#" : ""}`
      : `${link.path}#${link.heading}`;

  // Only a resolved `[^x]`, never a `[^x]` nothing defines. An inline `^[...]`
  // is not a reference either -- with one exception, measured rather than
  // assumed: an *empty* one is recorded with an empty name. `^[] and ^[x]`
  // reports a reference named `""` beside a definition named `[inline1`, so the
  // empty body is both indexed and counted.
  const footnotes: string[] = [];
  const commentsInDefinitions = new WeakSet<Node>();
  visit(tree, "footnoteDefinition", (definition: Node) => {
    visit(definition, "comment", (comment: Node) => {
      commentsInDefinitions.add(comment);
    });
  });
  visit(tree, (node: Node) => {
    if (node.type === "footnoteReference") {
      const id = String((node as unknown as { identifier: string }).identifier);
      // Defined or not since 1.16 (recorded, 1.16.2).
      footnotes.push(id);
      return;
    }
    // `footnote` is the inline form. Nothing inside one is indexed, so the
    // subtree is skipped rather than walked.
    //
    // Emptiness is read from the source between `^[` and `]`, not from the
    // node's children: a whitespace-only body produces no children either, yet
    // `^[ ]` is a *definition* to the cache (`[inline0`) while only a truly
    // empty `^[]` becomes the empty-named reference.
    if (node.type === "footnote") {
      const start = node.position?.start?.offset;
      const end = node.position?.end?.offset;
      const body =
        start === undefined || end === undefined
          ? ""
          : source.slice(start + 2, end - 1);
      if (body === "") footnotes.push("");
      return SKIP;
    }
    // Obsidian indexes the text inside a `%%` comment: a reference written
    // there is recorded even though nothing renders it. Our tree keeps the
    // comment as one opaque value, so the references have to be read out of
    // it rather than walked.
    if (node.type !== "comment") return;
    // Inside a footnote definition, from the comment's parsed body: there the cache indexes what
    // the definition's own parse holds, so `[^3]:%%^[[^3]\`]` indexes `3`, the backtick keeping
    // the note open, where `[^3]:%%^[[^3]]` indexes nothing (recorded, 1.15.0; the nightly
    // sweeps, 2026-12-13).
    if (commentsInDefinitions.has(node)) return;
    const value = String((node as unknown as { value: string }).value);
    let notes = inlineNoteSpans(value);
    // A closed HTML comment hides its references too, an unclosed one does not:
    // `%%x <!-- [^a] -->%%` indexes nothing, `%%` / `x <!--[^a]` indexes `a` (recorded, 1.15.0;
    // the nightly `pool` sweep, 2026-12-11).
    const htmlComments = [...value.matchAll(/<!--[\s\S]*?-->/gu)].map(
      (match): [number, number] => [match.index, match.index + match[0].length],
    );
    /** Constructs that close whatever they hold, a footnote label's opener included. */
    const closed: [number, number][] = [...htmlComments];
    // The angle-bracket spans the label scan below reads as autolinks, by the same two rules.
    for (const pattern of [
      /<[^\s<>@]+@[^\s<>]*>/gu,
      /<(?:[^\s<>@:]|:(?!\/))+:\/\/[^\s<>]*>/gu,
    ])
      for (const match of value.matchAll(pattern))
        closed.push([match.index, match.index + match[0].length]);
    // Whichever opens first wins, a wikilink or a code span: inside a wikilink backticks pair
    // nothing, so `%%` / `` [[`code``]]](`[^1]` `` / `%%` reads `` `[^1]` `` as code and indexes no
    // `1`, while `` %%`[[a`[^1]`]]`%% `` opens the code span first and indexes `1` (recorded,
    // 1.15.0; the nightly `structure` sweep, 2026-12-13).
    const spansFirst = codeSpanRanges(blankLabelBackticks(value, closed));
    const allWikilinks = wikilinkRanges(value);
    let wikilinks = allWikilinks.filter(
      ([start]) => !spansFirst.some(([from, to]) => from < start && start < to),
    );
    let unlinked = value;
    for (const [from, to] of wikilinks)
      unlinked =
        unlinked.slice(0, from) + " ".repeat(to - from) + unlinked.slice(to);
    // A construct opening first takes the backtick: `[^1]:` / `%%$\`$[^1]\`` reads `$\`$` as
    // math and `%%*\`[^1]*\`` reads `*\`[^1]*` as emphasis, and both index `1`, where the
    // backticks alone would pair round it (recorded, 1.15.0; the nightly `pool` sweep,
    // 2026-12-13). Its backtick then pairs with nothing: `%%$\`$\`[^1]\`` holds the code span
    // `` `[^1]` `` and indexes nothing. Found from the comment's parsed body, each construct by
    // its own source spelling, in order, so a container's prefixes on later lines do not
    // matter (`1. %%*\`*[^1]` / ` \`` indexes `1`).
    const constructRanges: [number, number][] = [];
    /** Formulas located in the value, by position, and the nodes so located. */
    const formulaSpans: [number, number][] = [];
    const locatedFormulas = new WeakSet<Node>();
    /**
     * Emphasis-like constructs nested inside a located one, for the note-opener rule only: in
     * `[^2]:` / `%%~~==^[==[^2]]~~` the highlight inside the strikethrough takes the note's
     * opener and `2` is indexed (recorded, 1.15.0; the nightly `structure` sweep, 2026-12-17).
     */
    const nestedRanges: [number, number][] = [];
    const nestedFormulas: [number, number][] = [];
    {
      const attention = (child: Node): boolean =>
        child.type === "emphasis" ||
        child.type === "strong" ||
        child.type === "delete" ||
        child.type === "highlight";
      /** The pattern matching `child` as the source spells it, or nothing unplaced. */
      const spelling = (child: Node): RegExp | undefined => {
        const from = child.position?.start?.offset;
        const to = child.position?.end?.offset;
        if (from === undefined || to === undefined) return undefined;
        // Over lines too, where the value spells it as the source does: `[^1]:` / `%%$\`` /
        // `$[^1]\`` and `1. %%*\`` / `*[^1]\`` index `1` (recorded, 1.15.0; the nightly sweeps).
        // Each later line past its container prefix, which the value does not hold:
        // `[^1]:` / `>%%$\`` / `>$[^1]\`` and `1. %%*\`` / `·*[^1]\`` index `1` (recorded, 1.15.0;
        // the nightly sweeps, 2026-12-14).
        const lines = source
          .slice(from, to)
          .split(/\r\n?|\n/u)
          .map((line, index) =>
            // Any whitespace between the markers: `>  >` (the nightly `structure` sweep, 2026-12-14).
            index === 0 ? line : line.replace(/^[ \t]*(?:>[ \t]*)*/u, ""),
          );
        return new RegExp(
          lines
            .map((line) => line.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"))
            .join("(?:\\r\\n?|\\n)[ \\t>]*"),
          "gu",
        );
      };
      let cursor = 0;
      visit(node, (child: Node) => {
        if (child === node) return;
        const isCode = child.type === "inlineCode";
        if (child.type !== "inlineMath" && !isCode && !attention(child)) return;
        const pattern = spelling(child);
        if (!pattern) return SKIP;
        pattern.lastIndex = cursor;
        const found = pattern.exec(value);
        if (!found) return SKIP;
        // A code span only moves the search past it: ``%%`*x[^*` *x[^*`a] [^b] `%%`` spells the
        // emphasis once inside the code first (recorded, 1.16.2, indexing nothing).
        if (isCode) {
          cursor = found.index + found[0].length;
          return SKIP;
        }
        constructRanges.push([found.index, found.index + found[0].length]);
        if (child.type === "inlineMath") {
          formulaSpans.push([found.index, found.index + found[0].length]);
          locatedFormulas.add(child);
        }
        cursor = found.index + found[0].length;
        if (attention(child)) {
          let inner = found.index + 1;
          visit(child, (descendant: Node) => {
            if (descendant === child) return;
            const formula = descendant.type === "inlineMath";
            const code = descendant.type === "inlineCode";
            if (!formula && !code && !attention(descendant)) return;
            const nested = spelling(descendant);
            if (!nested) return SKIP;
            nested.lastIndex = inner;
            const at = nested.exec(value);
            if (!at || at.index >= cursor) return SKIP;
            if (code) {
              inner = at.index + at[0].length;
              return SKIP;
            }
            // A formula there too: `[^2]:` / `%%~~$^[$[^2]]~~` indexes `2`.
            (formula ? nestedFormulas : nestedRanges).push([
              at.index,
              at.index + at[0].length,
            ]);
            if (formula) {
              inner = at.index + at[0].length;
              return SKIP;
            }
            inner = at.index + 1;
          });
        }
        return SKIP;
      });
    }
    closed.push(...constructRanges, ...nestedRanges, ...nestedFormulas);
    // A web address takes a backtick glued to it, which then opens no code span:
    // `%%http://e.a\` [^3]\`%%` indexes `3`, while `%%http://e\` [^3]\`%%` (no dot),
    // `%%a@b.c\` [^3]\`%%` and `%%http://e.a \` [^3]\`%%` do not (recorded, 1.15.0; the nightly
    // `structure` sweep, 2026-12-16). Not a link's destination, which its `)` closes:
    // `[^note]:` / `%%[](http://e.)\`\`\` \`\`\`[^note]\`` indexes `note` (the nightly `wide` sweep).
    const blankAddressBackticks = (text: string): string => {
      let blanked = text;
      for (let index = 0; index < blanked.length; index++) {
        if (
          blanked[index] === "`" &&
          bareAddressBefore(blanked.slice(0, index)) &&
          !/\[[^[\]]*\]\((?:<[^<>\n]*>|[^\s()]*)\)`*$/u.test(
            blanked.slice(0, index),
          )
        )
          blanked = blanked.slice(0, index) + " " + blanked.slice(index + 1);
      }
      return blanked;
    };
    /** The code spans the construct at `from` pairs inside itself, in `slice`, its text. */
    const ownCode = (slice: string, from: number): [number, number][] =>
      codeSpanRanges(
        blankLabelBackticks(
          slice,
          closed.map(([start, end]): [number, number] => [
            start - from,
            end - from,
          ]),
        ),
      ).map(([start, end]): [number, number] => [from + start, from + end]);
    // A note opener a formula took is no note: `>%%$^[$[^3]]` indexes `3` (recorded, 1.15.0; the
    // nightly `structure` sweep, 2026-12-14).
    // So is one an emphasis-like construct takes, closing inside the note: `[^2]:` /
    // `%%*^[*[^2]]` reads `*^[*` as emphasis and indexes `2`, while `%%*x*^[*[^2]]` does not
    // (recorded, 1.15.0; the nightly `structure` sweep, 2026-12-16).
    notes = notes.filter(
      ([from, to]) =>
        ![...formulaSpans, ...nestedFormulas].some(
          ([start, end]) => start < from && from < end,
        ) &&
        ![...constructRanges, ...nestedRanges].some(
          ([start, end]) => start < from && from < end && end < to,
        ),
    );
    // A code span whose opening backtick a construct took holds no wikilink: `[^1]:` /
    // `%%*\`*[[^1]]\`` reads `*\`*` as emphasis and `[[^1]]` as a wikilink, indexing nothing, as
    // `%%_\`_[[^1]]\`` and `%%*\`x*[[^1]]\`` do (recorded, 1.15.0; the nightly `structure` sweep,
    // 2026-12-19).
    if (constructRanges.length > 0) {
      let masked = value;
      for (const [from, to] of constructRanges)
        masked =
          masked.slice(0, from) +
          masked.slice(from, to).replace(/`/gu, " ") +
          masked.slice(to);
      // The construct's own code spans hold none either: ``%%*[^`a] `[[b`]] [^1] `*%%`` indexes
      // `` `a `` and `1` (recorded, 1.16.2).
      const spansAfter = [
        ...codeSpanRanges(blankLabelBackticks(masked, closed)),
        ...constructRanges.flatMap(([from, to]) => {
          // Left to right, a wikilink that opens first keeping its backticks: `` %%*[[a`]] [[[^1]`]]*%% ``
          // indexes nothing (recorded, 1.16.2).
          let slice = blankAddressBackticks(value.slice(from, to));
          for (const [start, end] of allWikilinks) {
            if (start < from || end > to) continue;
            if (ownCode(slice, from).some(([a, b]) => a < start && start < b))
              continue;
            slice =
              slice.slice(0, start - from) +
              " ".repeat(end - start) +
              slice.slice(end - from);
          }
          return ownCode(slice, from);
        }),
      ];
      wikilinks = allWikilinks.filter(
        ([start]) =>
          !spansAfter.some(([from, to]) => from < start && start < to),
      );
      unlinked = value;
      for (const [from, to] of wikilinks)
        unlinked =
          unlinked.slice(0, from) + " ".repeat(to - from) + unlinked.slice(to);
    }
    // A `[[` inside a construct that closes before the `]]` opens no wikilink: `[^1]:` /
    // `%%_[[]]_ [^1]]%%` and `%%*[[a* [^1]]%%` index `1`, where `%%x [[a [^1]]%%` does not (recorded,
    // 1.15.0; the nightly `structure` sweep, 2026-12-17).
    {
      const kept = wikilinks.filter(
        ([start, end]) =>
          ![...constructRanges, ...nestedRanges].some(
            ([from, to]) => from < start && start < to && to < end,
          ),
      );
      if (kept.length !== wikilinks.length) {
        wikilinks = kept;
        unlinked = value;
        for (const [from, to] of wikilinks)
          unlinked =
            unlinked.slice(0, from) +
            " ".repeat(to - from) +
            unlinked.slice(to);
      }
    }
    // Only a backtick the construct does not pair inside itself: `[^1]:` / `%%~~\`[^1]\`~~` holds the
    // code span `` `[^1]` `` and indexes nothing (recorded, 1.15.0; the nightly grammar sweep,
    // 2026-12-14).
    // The construct's own code spans are code, and none of its backticks pairs with one outside it:
    // `[^2]:` / `%%~~\`\`e\`~~[^2]\`\`%%` indexes `2`, the strikethrough's runs pairing each other
    // and the doubled run after the label nothing (recorded, 1.15.0; the nightly `structure` sweep,
    // 2026-12-17).
    let unticked = unlinked;
    const constructCode: [number, number][] = [];
    for (const [from, to] of constructRanges) {
      const slice = unticked.slice(from, to);
      // Its labels keep their backticks too: ``%%*[^`a] [^`b]*%%`` indexes both (recorded, 1.16.2).
      constructCode.push(...ownCode(slice, from));
      unticked =
        unticked.slice(0, from) +
        slice.replace(/`/gu, " ") +
        unticked.slice(to);
    }
    unticked = blankAddressBackticks(unticked);
    unticked = blankLabelBackticks(unticked, closed);
    const code = [
      ...codeSpanRanges(unticked),
      ...constructCode,
      ...wikilinks,
      ...htmlComments,
    ];
    // A note opener a code span holds is no note: `[^2]:` / `%%\`^[\`e\`[^2]]` reads `\`^[\`` as
    // code and indexes `2` (recorded, 1.15.0; the nightly `structure` sweep, 2026-12-17).
    const spans = codeSpanRanges(unticked);
    notes = notes.filter(
      ([from]) => !spans.some(([start, end]) => start < from && from < end),
    );
    // Nor what a formula holds: `%%$a [^1] b$%%` and `%%$a ^[] b$%%` report nothing, `%%$a$ ^[]%%`
    // reports `""` (recorded, 1.15.0; the `structure` differential trial, 2026-12-11). Read off
    // the comment's parsed formulas, one skip per label found in one.
    const inFormulas = new Map<string, number>();
    // By position where the formula was located: counted, a label inside one skipped the same label
    // written before it, and `[^1]:` / `%%[^1]$[[^1]]$` indexed nothing (recorded, 1.15.0; the
    // nightly `structure` sweep, 2026-12-14).
    visit(node, (child: Node) => {
      if (child.type !== "inlineMath" && child.type !== "math") return;
      if (locatedFormulas.has(child)) return;
      for (const label of String((child as ValueNode).value).matchAll(
        /\[\^([^\]\t\n\r ]+)\]|\^\[\]/gu,
      ))
        inFormulas.set(label[0], (inFormulas.get(label[0]) ?? 0) + 1);
    });
    // An empty inline note too, in order with them: `%%[^1] ^[]%%` over `[^1]: d` reports
    // `1` then `""` (recorded, 1.15.0; the differential fuzz, 2026-11-07).
    // A label may hold `[`, so `[^^[]` is one label (`^[`), not a `^[]` inside one (recorded,
    // 1.15.0; the nightly `structure` sweep, 2026-12-11).
    /** Labels an emphasis-like construct crosses, whose marker therefore closed it. */
    const crossed = new Set<number>();
    // Only a space, a tab or a line ending ends a label: `%%[^⍽]%%`, a no-break space, indexes it, as
    // every other Unicode space, a vertical tab and a form feed do (recorded, 1.16.2).
    for (const match of value.matchAll(/\[\^([^\]\t\n\r ]+)\]|\^\[\]/gu)) {
      // Nothing inside an inline note is indexed, in a comment as outside one:
      // `%%^[b [^1]]%%` and `%%^[a \] [^1]]%%` report no `1`, `%%^[a] [^1]%%` and an unclosed
      // `%%^[a [^1]%%` do (recorded, 1.15.0; the differential fuzz, 2026-12-11).
      // An empty note too: `%%^[a ^[]]%%` reports nothing (recorded, 1.15.0; the nightly
      // `structure` sweep, 2026-12-14).
      if (notes.some(([from, to]) => from < match.index && match.index < to))
        continue;
      // Nor one inside a closed link's or image's destination: `%%![alt](img-[^1].png)%%`,
      // `%%[alt](img-[^1].png)%%` and `%%![alt](<img-[^1].png>)%%` index nothing, while a space
      // in it, an unclosed one or a bare `(img-[^1].png)` leave `1` (recorded, 1.15.0; the nightly
      // `pool` sweep, 2026-12-18).
      if (
        [...value.matchAll(/!?\[[^[\]]*\]\((?:<[^<>\n]*>|[^\s()]*)\)/gu)].some(
          (link) => {
            const from = link.index + link[0].indexOf("](") + 2;
            return (
              from <= match.index &&
              match.index + match[0].length <= link.index + link[0].length - 1
            );
          },
        )
      )
        continue;
      // Nor a label an emphasis-like construct crosses, opening before its `[` and closing
      // inside it: `[^a*]:` / `%%**[^a*]` reads `*[^a*` as emphasis and indexes nothing, as
      // `%%~~[^a~~]` does, where `%%**[^a]` indexes `a` (recorded, 1.15.0; the nightly `structure`
      // sweep, 2026-12-17).
      if (
        match[1] !== undefined &&
        [...constructRanges, ...nestedRanges].some(
          ([from, to]) =>
            from <= match.index &&
            match.index < to &&
            to < match.index + match[0].length,
        )
      ) {
        crossed.add(match.index);
        continue;
      }
      // Nor inside a code span or a closed wikilink: `%%`[^1]`%%`, `%%[[[^1]]]%%` and
      // `%%[[a [^1] b]]%%` report nothing, while an unpaired backtick or an unclosed `[[`
      // changes nothing (recorded, 1.15.0; the `structure` differential trial, 2026-12-11).
      if (code.some(([from, to]) => from < match.index && match.index < to))
        continue;
      // Nor a `[^x]` straight after a bracket pair that is no footnote label: `%%[i][^1]%%` holds
      // no reference, as `[x][^9]` holds none outside a comment (recorded, 1.15.0; the nightly
      // `structure` sweep, 2026-12-11).
      // A wikilink's closer is no such pair: `%%[[a\]][^1]b]]%%` indexes `1` (recorded, 1.15.0;
      // the nightly `structure` sweep, 2026-12-12).
      // An empty `[[]]` is no wikilink, only a pair: `%%a [[]][^1]%%` indexes nothing (recorded,
      // 1.15.0; the nightly `structure` sweep, 2026-12-12).
      const afterWikilink = code.some(
        ([from, to]) => to === match.index && value.slice(from, to) !== "[[]]",
      );
      if (
        match[1] !== undefined &&
        value[match.index - 1] === "]" &&
        !afterWikilink
      ) {
        // The `[` that `]` closes, matched by depth: a stray `]` closes nothing, and the `[^x]` after
        // it is a reference (`%%[l](u)` / `]` / `]][^1]%%` indexes `1`; recorded, 1.15.0; the probe
        // sweep, 2026-12-12).
        // An escaped bracket pairs with nothing (`%%[[[[a|b\]]]][^1]%%` indexes `1`).
        let opener = -1;
        for (let depth = 0, back = match.index - 1; back >= 0; back--) {
          let slashes = 0;
          while (value[back - 1 - slashes] === "\\") slashes += 1;
          if (slashes % 2 === 1) continue;
          if (value[back] === "]") depth += 1;
          else if (value[back] === "[" && --depth === 0) {
            opener = back;
            break;
          }
        }
        // Nor a pair a wikilink opens: `%%[[[[a|b]]][^1]%%` indexes `1`, that `]` closing the
        // `[` of the wikilink to `[a`, while `%%[[[[a|b]]]][^1]%%` does not. Over 2-8 openers and
        // closers, escaped or not, the cache drops the label exactly where the `]` closes a `[`
        // before the wikilink (recorded, 1.15.0; 98 probes, 2026-12-14).
        // A `[` inside the wikilink too, whose closer took an escaped `]`: `%%[[[a|b\]]][^1]%%`
        // links to `[a|b\` and indexes `1`.
        if (wikilinks.some(([from, to]) => from <= opener && opener < to))
          opener = -1;
        // Unless that pair is a reference's second half: `%%[x][][^1]: x%%` indexes `1`
        // (recorded, 1.15.0; the probe sweep, 2026-12-12), as `[x][][^1]` does outside one.
        // Nor an inline note's: `%%^[n][^1]: x%%` indexes `1` too (recorded, 1.15.0; the probe
        // sweep, 2026-12-12).
        if (
          opener !== -1 &&
          value[opener + 1] !== "^" &&
          value[opener - 1] !== "]" &&
          !(
            value[opener - 1] === "^" &&
            value[opener - 2] !== "\\" &&
            notes.some(([from]) => from === opener - 1)
          )
        ) {
          // An empty note the label holds is indexed all the same: `%%[a][^[]]` and
          // `%%[a][^b^[]](u)` report `""`, where `%%[a][^[x]]` reports nothing (recorded, 1.15.0;
          // the nightly sharded sweep, 2026-12-20).
          for (const _ of match[0].matchAll(/(?<!\\)\^\[\]/gu))
            footnotes.push("");
          continue;
        }
      }
      // A label holding `[` whose pair closes one bracket later, before a destination, is a link's
      // text, and an empty note in it is indexed: `%%[^[]](u)%%` reports `""` where `%%[^[]]%%`
      // reports nothing (recorded, 1.15.0; the nightly `structure` sweep, 2026-12-13).
      {
        const after = match.index + match[0].length;
        if (
          match[1] !== undefined &&
          // Only where a `[` the label holds or one before it could be what that `]` closes:
          // `%%[^1]](u)%%` indexes `1`, its second `]` closing nothing, while `%%[[]], [^1]](u)%%`
          // indexes nothing (recorded, 1.15.0; the nightly `structure` sweep, 2026-12-13).
          (match[1].includes("[") ||
            value.slice(0, match.index).includes("[")) &&
          value[after] === "]" &&
          // A label holding `[` makes link text only where its brackets pair, escapes honoured as
          // link text honours them: `%%[^[\]](u)%%` indexes `[\`, its `\]` closing nothing (recorded,
          // 1.16.2, which indexes undefined references; the same text outside a comment too).
          (!match[1].includes("[") || closesAt(value, match.index, after)) &&
          LINK_DESTINATION.test(value.slice(after + 1)) &&
          // Not inside a formula, which shows none of it: `%%` / `$[^[]](u)$](` reports nothing
          // (recorded, 1.15.0; the nightly `structure` sweep, 2026-12-15).
          !formulaSpans.some(
            ([from, to]) => from <= match.index && match.index < to,
          ) &&
          // Nor inside a bare web address, which takes the brackets: `%%http://e.[^[]]()` reports
          // nothing (recorded, 1.15.0; the nightly sharded sweep, 2026-12-20).
          !bareAddressBefore(value.slice(0, match.index), [
            ...wikilinks,
            ...constructRanges,
          ])
        ) {
          const text = value.slice(match.index + 1, after + 1);
          for (const _ of text.matchAll(/(?<!\\)\^\[\]/gu)) footnotes.push("");
          continue;
        }
      }
      // Nor one an inline link's destination follows, which makes it a link: `%%[^1](u)%%` and
      // `%%[^1](<u>)%%` index nothing, `%%[^1] (u)%%` and `%%[^1](u%%` index `1` (recorded,
      // 1.15.0; the probe sweep, 2026-12-12).
      // Only where the label's `]` closes its own `[`: `%%[^[link](u)]%%` and `%%[^x[link](u)%%` index
      // `[link` and `x[link`, that `]` closing the inner one (recorded, 1.16.2, as outside a comment).
      if (
        match[1] !== undefined &&
        LINK_DESTINATION.test(value.slice(match.index + match[0].length)) &&
        closesAt(value, match.index, match.index + match[0].length - 1)
      )
        continue;
      // Nor inside a bare web address, which takes it: `%%https://e.test/p]([^1]%%` and
      // `%%www.e.test/[^1]%%` index nothing (recorded, 1.15.0; the nightly `structure` sweep,
      // 2026-12-11).
      // An empty inline note too: `%%` / `https://e.test/p^[]` indexes nothing (the probe sweep).
      // An address in angle brackets ends at its `>`: `%%<https://e.test/q>[^1]: x%%` indexes `1`
      // (recorded, 1.15.0; the probe sweep, 2026-12-12).
      // Not an address that is a link's text, which the link closes first:
      // `[^1]: %%` / `[https://e.test/p](u)[^1]` indexes `1` (recorded, 1.15.0; the nightly
      // `wide` sweep, 2026-12-13).
      // Only an address whose domain GFM takes, holding a dot, none first and no `_` in its last
      // two segments: `%%http://a[^1]%%`, `%%http://.a[^1]%%` and `%%http://a_b.c[^1]%%` index `1`,
      // `%%http://a.b/[^1]%%` nothing (recorded, 1.15.0; the nightly `structure` sweep, 2026-12-14).
      // In angle brackets any address, up to its `>`: `%%<http://a[^1]>%%` indexes nothing.
      // Not one a closed emphasis-like construct holds either, as a closed wikilink: `%%` /
      // `**https://e.test/p**#tag]([^1]` indexes `1` (recorded, 1.15.0; the nightly `structure`
      // sweep, 2026-12-16).
      if (
        bareAddressBefore(value.slice(0, match.index), [
          ...wikilinks,
          ...constructRanges,
        ]) &&
        !/\[[^[\]]*\]\((?:<[^<>\n]*>|[^\s()]*)\)$/u.test(
          value.slice(0, match.index),
        )
      )
        continue;
      // So does an angle-bracket span holding an `@` with something before it, closed by `>`
      // with no whitespace: `%%<a@b[^1]>%%`, `%%<xmpp:a@[^1]>%%` and `%%<a@b[^1]]>%%` index
      // nothing, while `%%<@b[^1]>%%`, an unclosed `%%<a@b[^1]%%`, `%%<a@b [^1]>%%` and
      // `%%<mailto:a[^1]>%%` index `1` (recorded, 1.15.0; the nightly `pool` sweep, 2026-12-16).
      if (
        /<[^\s<>@]+@[^\s<>]*$/u.test(value.slice(0, match.index)) &&
        /^[^\s<>]*>/u.test(value.slice(match.index))
      )
        continue;
      // So does one remark-parse 8 reads as an autolink, any scheme before its first `://`:
      // `%%<a://b[^1]>%%`, `%%<x://[^1]>%%` and `%%<1+.://y[^1]>%%` index nothing, while an
      // unclosed `%%<a://b[^1]%%`, `%%<a:/b[^1]>%%`, `%%<ab:/b[^1]>%%` and whitespace inside
      // (`%%<a b://c[^1]>%%`, `%%<a://[^1]] >%%`) index `1` (recorded, 1.15.0; the fuzz chain,
      // 2026-12-23).
      if (
        /<(?:[^\s<>@:]|:(?!\/))+:\/\/[^\s<>]*$/u.test(
          value.slice(0, match.index),
        ) &&
        /^[^\s<>]*>/u.test(value.slice(match.index))
      )
        continue;
      if (
        formulaSpans.some(
          ([from, to]) => from <= match.index && match.index < to,
        )
      )
        continue;
      const formulas = inFormulas.get(match[0]) ?? 0;
      if (formulas > 0) {
        inFormulas.set(match[0], formulas - 1);
        continue;
      }
      // Nor one whose `*` or `_` closes emphasis an unpaired one opened earlier in the comment:
      // `%%x*y [^a*]%%` indexes nothing, the emphasis taking `[^a` (recorded, 1.15.0; the nightly
      // `structure` sweep, 2026-12-13). Across blank lines too, the comment read as one run:
      // `%%x*y` / blank / `z [^a*]%%` indexes nothing (the nightly `pool` sweep, 2026-12-14).
      if (match[1] !== undefined) {
        const paragraphStart = 0;
        // An earlier label's marker is that reference's, opening nothing: two lines each holding
        // `[text][[^ch2*]]` index `ch2*` twice (recorded, 1.15.0; the nightly `pool` sweep,
        // 2026-12-13).
        // Not one an emphasis took, whose marker closed it: `%%` / `x*y` / `z [^a*] w` / blank /
        // `[^a*]: d` indexes the second `a*`, the first having closed `*y` (recorded, 1.16.2,
        // which indexes undefined references).
        const before = value
          .slice(paragraphStart, match.index)
          .replace(/(?<!\\)\[\^[^\]\t\n\r ]+\]/gu, (label, at: number) =>
            crossed.has(paragraphStart + at) ? label : "",
          );
        const unpaired = (marker: string): boolean => {
          let count = 0;
          for (let at = 0; at < before.length; at++) {
            if (before[at] === "\\") at += 1;
            else if (before[at] === marker) count += 1;
          }
          return count % 2 === 1;
        };
        if (
          (match[1].includes("*") && unpaired("*")) ||
          (match[1].includes("_") && unpaired("_"))
        )
          continue;
      }
      // An escaped bracket opens nothing: `[^1]: %%\[^1]%%` indexes no reference (recorded,
      // 1.15.0; the differential fuzz, 2026-11-15).
      let slashes = 0;
      while (value[match.index - 1 - slashes] === "\\") slashes += 1;
      if (slashes % 2 === 1) continue;
      if (match[1] === undefined) {
        footnotes.push("");
        continue;
      }
      footnotes.push(match[1].toLowerCase());
    }
    // The body is also parsed into children, so walking on would find the same
    // references a second time through their real nodes.
    return SKIP;
  });

  // Only the document's own headings. Obsidian renders one inside a container
  // -- `> # Foo` paints a heading, and so does `- $x` over `===` -- but does
  // not index it, which four independent cases agree on while every indexed
  // heading sits at the top level, indented or not.
  const topLevel: string[] = [];
  for (const child of tree.children) {
    const node = child as Node;
    if (!isType<HeadingNode>(node, "heading")) continue;
    topLevel.push(`${node.depth}:${headingName(node, source)}`);
  }

  return {
    headings: topLevel,
    links: projected.links.filter((l) => !l.embedded).map(target),
    embeds: projected.links.filter((l) => l.embedded).map(target),
    tags: projected.tags,
    footnotes,
  };
}

/**
 * `^id` at the end of a block.
 *
 * Alphanumerics and hyphens only, which is narrower than the `[^\s^]+` a
 * permissive reading suggests, and the corpus is what narrowed it: Obsidian
 * keeps `x ^a_b` as text, so an underscore is not a block identifier at all.
 * The tight class also keeps the pattern off `^[`, which opens an inline
 * footnote -- the first attempt ate `^[[note]` and three other footnote cases.
 */
// Any whitespace JavaScript counts may stand before the caret, a line ending aside: `a⍽^blk`,
// `a\u2003^blk` and `a\u3000^blk` render `a` (recorded, 1.15.0; the differential fuzz, 2026-12-11).
const TRAILING_BLOCK_ID = /(?:^|[^\S\r\n])\^[A-Za-z0-9-]+$/u;
// A paragraph of an identifier alone goes only behind spaces and tabs: `⍽^blk` keeps an empty
// paragraph (recorded, 1.15.0).
const ONLY_BLOCK_ID = /^[ \t]*\^[A-Za-z0-9-]+[ \t]*$/u;
/**
 * The same identifier behind a bracket, which only counts when the bracket is escaped.
 *
 * `\[^1` renders `[`, so the caret is a block identifier; `[^1` renders in full,
 * because there the bracket opens a footnote reference that claims the caret. The two
 * are indistinguishable in a node's value and differ by one character in the source,
 * so the caller checks the span rather than the text.
 *
 * Closing brackets may follow the identifier and are kept: `[[\[^1]` renders `[[[]`
 * and `[\[^1]]]` renders `[[]]]`, so only the `^1` goes. That is why the identifier is
 * captured separately instead of the whole match being sliced off, and why this is not
 * anchored the way `TRAILING_BLOCK_ID` is -- four cases carry a `]` run behind it.
 */
const BRACKETED_BLOCK_ID = /\[(\^[A-Za-z0-9-]+)\]*$/u;
/**
 * A `mailto:` scheme in any case, which Obsidian strips from the displayed text.
 *
 * `<MAILTO:FOO@BAR.BAZ>` renders `FOO@BAR.BAZ` exactly as `<mailto:a@e.test>` renders
 * `a@e.test` -- the recorded html shows the prefix gone from the anchor text and kept
 * in the href for both. A case-sensitive `startsWith` matched only the lowercase one.
 */
const MAILTO_PREFIX = /^mailto:/iu;

/** A link label that is nothing but a footnote marker. */
const FOOTNOTE_ONLY_LABEL = /^\^[A-Za-z0-9-]+$/u;

/**
 * A caret straight after a label opener the renderer drops, behind a closed pair, is free: `[x][^1`
 * renders `[x]` and registers `1`, in emphasis and highlights too, while `[x][^1 b` keeps it
 * (recorded, 1.15.0; the probe sweep, 2026-12-12).
 */
// Not behind a reference's second half, where the `[` after it is kept: `*[x][][^1*` shows
// `[x][][^1` (recorded, 1.15.0; the probe sweep, 2026-12-12).
/**
 * A block identifier straight after a bracket pair, with a collapsed or full label after it. The
 * pair may hold escaped brackets of either kind: `[a\]b]^blk` and `x [a [b\] c]^blk` strip `^blk`
 * (recorded, 1.15.0; the nightly grammar sweep, 2026-12-16).
 */
const AFTER_PAIR_PATTERN =
  /(?<!\\)!?\[(?!\^)(?:(?:[^[\]\\]|\\[[\]])+\\?|\\)\](?:\[[^[\]\\]*\])?(\^[A-Za-z0-9-]+)$/u;

/**
 * Not from a pair's second half: bracket groups pair left to right, so `[x][x][]^A1` reads `[x][x]`
 * as a full reference, leaving the empty `[]`, which keeps the caret (recorded, 1.15.0; the nightly
 * `wide` sweep, 2026-12-14), while `![a][Ref][a][]^x` pairs `![a][Ref]` first and `[a][]` strips
 * it (the nightly `wide` sweep, 2026-12-15). After a stray `]` it may: `][Ref]^A1` renders `][Ref]`.
 */
const AFTER_PAIR = {
  exec(text: string): RegExpExecArray | null {
    const match = AFTER_PAIR_PATTERN.exec(text);
    if (!match) return null;
    // The chain of bracket groups ending at the caret, nearest first.
    const starts: number[] = [];
    for (
      let at = text.length - match[1]!.length;
      at > 0 && text[at - 1] === "]";
    ) {
      // Its opener, stepping over escaped brackets (`[\\[]^1` is one group).
      let open = at - 2;
      while (open >= 0) {
        let slashes = 0;
        while (text[open - 1 - slashes] === "\\") slashes += 1;
        if (slashes % 2 === 0 && (text[open] === "[" || text[open] === "]"))
          break;
        open -= 1;
      }
      if (open < 0 || text[open] !== "[") break;
      // A footnote label, empty or not, is no group: the chain starts after it, so `[^1][x]^a`
      // and `[^][x]^a` strip `^a` (recorded, 1.15.0; the nightly `wide` sweep, 2026-12-16).
      if (text[open + 1] === "^") break;
      // Nor an inline note: `^[a][x][]^x` pairs `[x][]` and strips `^x`, where an escaped `\^[a]` is
      // a plain group and `\^[a][x][]^x` keeps it (recorded, 1.15.0; the nightly `wide` sweep,
      // 2026-12-17).
      // Only one that forms: an unpaired backtick leaves `^[code\`]` text, a plain group, and
      // `^[code\`]^blk` strips `^blk` (recorded, 1.15.0; the nightly grammar sweep, 2026-12-18).
      if (
        text[open - 1] === "^" &&
        inlineNoteSpans(text).some(([from]) => from === open - 1)
      )
        break;
      at = text[open - 1] === "!" ? open - 1 : open;
      starts.push(at);
    }
    // Paired from the left, the last unit is one group or two; only it can carry the caret.
    const unit = starts[starts.length % 2 === 1 ? 0 : 1];
    if (unit === undefined || text[unit - 1] === "\\") return null;
    const own = AFTER_PAIR_PATTERN.exec(text.slice(unit));
    return own?.index === 0 ? match : null;
  },
  test(text: string): boolean {
    return this.exec(text) !== null;
  },
};

// Not behind a footnote's `[^]`, which opens no label: `[^][^1` renders as written (recorded,
// 1.15.0; the nightly `structure` sweep, 2026-12-16).
const AFTER_DROPPED_OPENER =
  /(?<![\\\]])\[(?!\^)(?:[^[\]\\]|\\[^])*(?<!\\)\]\[\^[A-Za-z0-9-]+$/u;

/**
 * Whether a trailing `^id` follows an escaped punctuation character, read off the source with the
 * backslashes counted: the caret must not be escaped itself and the character before it must be.
 * `a\}^blk` and `a \\^blk` free it; `a \\\^blk` shows `\^blk` and `a \\[^1` shows `\[^1`
 * (recorded, 1.15.0; the probe sweep, 2026-12-12).
 */
function freedByEscape(spelled: string): boolean {
  const caret = spelled.search(/\^[A-Za-z0-9-]+$/u);
  if (caret < 2 || !/[!-/:-@[-`{-~]/u.test(spelled[caret - 1]!)) return false;
  const run = (at: number): number => {
    let slashes = 0;
    while (spelled[at - 1 - slashes] === "\\") slashes += 1;
    return slashes;
  };
  // A backslash before the caret is either the caret's escape or an escaped backslash: an even run
  // of two or more frees it, an odd one escapes the caret.
  if (spelled[caret - 1] === "\\")
    return run(caret) > 0 && run(caret) % 2 === 0;
  return run(caret - 1) % 2 === 1;
}

/**
 * Whether a link's label is only a footnote marker, which renders as nothing (see `mdastText`).
 * Spelled `[^`: an escaped caret is plain link text, `[\^1](u)` reads `^1` (recorded, 1.15.0; the
 * nightly `pool` sweep, 2026-12-11). A reference rendered as a link may keep no position on its
 * text, so the link's own `[` locates the label then.
 */
function footnoteOnlyLabel(link: Node, source: string | undefined): boolean {
  const children = (link as { children?: Node[] }).children ?? [];
  const only = children.length === 1 ? children[0] : undefined;
  if (
    only?.type !== "text" ||
    !FOOTNOTE_ONLY_LABEL.test((only as ValueNode).value)
  )
    return false;
  const linkStart = link.position?.start?.offset;
  const labelStart =
    only.position?.start.offset ??
    (linkStart === undefined ? undefined : linkStart + 1);
  return !(
    source !== undefined &&
    labelStart !== undefined &&
    source[labelStart] === "\\"
  );
}

/**
 * Drop block identifiers before projecting.
 *
 * `^block-id` is an anchor, not content: Obsidian renders neither the trailing
 * form `A paragraph. ^id` nor the standalone one, where a `^id` on its own
 * line names the block above it and produces no block of its own.
 *
 * The tree keeps it, which is the same split used for an undefined footnote
 * reference and a surplus table cell -- the source said `^id`, so removing it
 * from the tree would let a formatter delete an anchor other notes link to.
 * `rehype-obsidian` strips it when rendering, and this mirrors that so the
 * comparison measures the parse rather than the anchor.
 */
/** A node's start or end offset, if it has one. */
function pointOf(
  node: Node | undefined,
  which: "start" | "end",
): number | undefined {
  return (
    node as
      | {
          position?: { start?: { offset?: number }; end?: { offset?: number } };
        }
      | undefined
  )?.position?.[which]?.offset;
}

/** Whether the next sibling block begins on the line straight after this one. */
function adjacentBlockFollows(
  children: readonly Node[],
  index: number,
  source: string,
): boolean {
  const here = pointOf(children[index], "end");
  const next = pointOf(children[index + 1], "start");
  if (here === undefined || next === undefined) return false;
  // A blank line under any line ending: `^x` / `\r\r` / `[x` drops the identifier's paragraph
  // as `\n\n` does (recorded, 1.15.0; the `wide` differential trial, 2026-12-11).
  // One `\r\n` is one line ending, not `\r` then `\n`: `^abc-123` / `> >` under `\r\n` keeps the
  // identifier's paragraph (the nightly `wide` sweep, 2026-12-11).
  return !source.slice(here, next).replace(/\r\n?/gu, "\n").includes("\n\n");
}

/** Inline wrappers an identifier scan reads straight through. */
const ID_WRAPPERS = new Set(["emphasis", "strong", "delete", "highlight"]);

/** Whether a host candidate's last text node actually ends in an identifier. */
/** Whether the source frees a caret ending `node`'s text: after an escape or a dropped opener. */
function freedInSource(node: Node, source?: string): boolean {
  const from = node.position?.start?.offset;
  const to = node.position?.end?.offset;
  if (source === undefined || from === undefined || to === undefined)
    return false;
  const spelled = source.slice(from, to);
  return freedByEscape(spelled) || AFTER_DROPPED_OPENER.test(spelled);
}

function hostHasIdentifier(
  host: { inner: Node[]; chain: unknown[] },
  source?: string,
): boolean {
  const last = host.inner[host.inner.length - 1];
  if (!last || last.type !== "text") return false;
  const value = (last as ValueNode).value;
  if (TRAILING_BLOCK_ID.test(value) || BRACKETED_BLOCK_ID.test(value))
    return true;
  // Or one the source frees, read as the strip reads it: `*s*` / `\^^blk` strips `^blk` from the
  // last line, not the emphasis on the first (recorded, 1.15.0; the probe sweep, 2026-12-12).
  const from = last.position?.start?.offset;
  const to = last.position?.end?.offset;
  if (source === undefined || from === undefined || to === undefined)
    return false;
  const spelled = source.slice(from, to);
  // And one a bracket pair frees: `_w_` / `[Ref]^A1` strips `^A1` from the last line, not the
  // emphasis on the first (recorded, 1.15.0; the nightly `pool` sweep, 2026-12-13).
  return (
    freedByEscape(spelled) ||
    AFTER_DROPPED_OPENER.test(spelled) ||
    AFTER_PAIR.test(spelled) ||
    pairFreed(host.inner, source)
  );
}

/**
 * Whether a bracket pair frees the caret ending `kids`, read off the source from the run's first
 * node: a pair holding a construct leaves its `]` in a text of its own, `[*a*]^x` and
 * `[~~a~~]^x` render `[a]` (recorded, 1.15.0; the nightly sharded sweep, 2026-12-19).
 */
function pairFreed(kids: readonly Node[], source?: string): boolean {
  const from = kids[0]?.position?.start?.offset;
  const to = kids[kids.length - 1]?.position?.end?.offset;
  if (source === undefined || from === undefined || to === undefined)
    return false;
  return AFTER_PAIR.test(source.slice(from, to));
}

/**
 * The node actually holding a trailing identifier, descending through wrappers.
 *
 * Returns the children array to read the last text from, plus the chain of
 * wrappers walked, innermost first, so an emptied one can be pruned afterwards.
 */
function trailingIdHost(
  inner: Node[],
  /** The source, so a caret an escape frees keeps its text as the host. */
  source?: string,
):
  | {
      inner: Node[];
      chain: { node: Node; parent: Node[]; index: number }[];
    }
  | undefined {
  const chain: { node: Node; parent: Node[]; index: number }[] = [];
  let kids = inner;
  for (let depth = 0; depth < 4; depth++) {
    const last = kids[kids.length - 1];
    if (!last) return undefined;
    if (last.type === "text") {
      const value = (last as ValueNode).value;
      const before = kids[kids.length - 2];
      // Step over any tail into the wrapper behind it, but only when this text
      // could not be the identifier's own host. The tail used to have to be free of
      // word characters, which was as far as the evidence went at the time -- probes
      // since recorded show `*^blk* word` and `*^blk*, word` both registering `blk`
      // and rendering only the tail, so what follows the wrapper is unrestricted.
      //
      // Widening is safe because the real gate is downstream: whatever this descends
      // into must still *end* with an identifier for `TRAILING_BLOCK_ID` to match, so
      // `*em* word` descends, finds `em`, and changes nothing.
      // `BRACKETED_BLOCK_ID` too, or this descends past its own host: `*x* \[^1`
      // leaves the identifier in a text node whose value is ` [^1`, which the
      // whitespace-anchored pattern cannot match, so the walk stepped into the
      // emphasis behind it and found nothing to strip.
      // Or one a bracket pair frees: `*a* [Ref][]^abc` strips `^abc` from the tail, where the
      // walk stepped into the emphasis and found nothing (recorded, 1.15.0; the nightly `wide`
      // sweep, 2026-12-12).
      if (
        TRAILING_BLOCK_ID.test(value) ||
        BRACKETED_BLOCK_ID.test(value) ||
        AFTER_PAIR.test(value) ||
        // And one an escape frees, read off the source: `*a* \}^x` and `~~a~~ \"^A1` strip the
        // identifier from the tail (recorded, 1.15.0; the nightly `wide` sweep, 2026-12-12).
        freedInSource(last, source) ||
        pairFreed(kids, source) ||
        !before ||
        !ID_WRAPPERS.has(before.type)
      ) {
        return { inner: kids, chain };
      }
      const behind = (before as ParentNode).children;
      if (!Array.isArray(behind)) return { inner: kids, chain };
      chain.unshift({ node: before, parent: kids, index: kids.length - 2 });
      kids = behind;
      continue;
    }
    if (!ID_WRAPPERS.has(last.type)) return undefined;
    const next = (last as ParentNode).children;
    if (!Array.isArray(next)) return undefined;
    chain.unshift({ node: last, parent: kids, index: kids.length - 1 });
    kids = next;
  }
  return undefined;
}

/**
 * Identifiers ending a text node inside an inline wrapper or a table cell, wherever it sits.
 *
 * Obsidian's renderer strips `^id` from the end of every such text node, not only the block's
 * last: `x **^blk** y` renders `x <strong></strong> y`, `x **^blk** ^two` empties the strong and
 * drops `^two` (registering only `two`), and `| a ^blk |` renders `a ` in its cell, header row
 * included (recorded live, 1.15.0). `stripBlockIds` below walks only the trailing wrapper chain,
 * so `**^blk**, ![[i.png]]` and every table kept the text. Each node is stripped once, as there:
 * the nodes taken here are returned so the trailing walk does not strip them a second time.
 */
function stripWrappedBlockIds(tree: Root, sourceText?: string): WeakSet<Node> {
  const taken = new WeakSet<Node>();
  // Nodes inside a link's text, where a bracket pair is content and frees no caret:
  // `[[x]^blk](u)` and `[*[x]^blk*](u)` keep `^blk` (recorded, 1.15.0; the probe sweep).
  const inLabel = new WeakSet<Node>();
  visit(tree, (node: Node) => {
    if (node.type !== "link" && node.type !== "linkReference") return;
    visit(node, (inner: Node) => {
      if (inner !== node) inLabel.add(inner);
    });
  });
  visit(tree, (node: Node, _index, parent) => {
    const host = (parent as Node | undefined)?.type;
    if (node.type !== "text" || host === undefined) return;
    if (
      !ID_WRAPPERS.has(host) &&
      host !== "tableCell" &&
      host !== "link" &&
      host !== "linkReference"
    )
      return;
    // Only the host's last child: `| ^blk[[w]] |`, `| x ^blk *y* |` and `==a ^blk [[w]]==`
    // keep their `^blk`, while `==a ^blk== b` strips it (recorded, 1.15.0; the differential
    // fuzz, 2026-10-31).
    const siblings = (parent as { children?: Node[] } | undefined)?.children;
    if (siblings?.[siblings.length - 1] !== node) return;
    const value = (node as ValueNode).value;
    // Not a bare web address, which is its own text, brackets and carets included:
    // `https://e.test/a[x][^L l]` renders in full (recorded, 1.15.0; the nightly `wide` sweep,
    // 2026-12-13).
    if (
      host === "link" &&
      siblings.length === 1 &&
      value === String((parent as { url?: string }).url ?? "")
    )
      return;
    // A highlight's colour marker goes first, so a caret straight after it is free:
    // `==🔴^x==` renders an empty highlight (recorded, 1.15.0; the `wide` trial, 2026-12-11).
    const marker =
      host === "highlight" && siblings[0] === node
        ? value.length - stripColourMarker(value).length
        : 0;
    let match = TRAILING_BLOCK_ID.exec(value.slice(marker));
    // A link's or a reference's text frees the caret after an escaped character too, read off
    // the source: `[a \[^b][c]` renders `[a [][c]`, `[a \[^b](u)` displays `a [` (recorded,
    // 1.15.0; the nightly `pool` sweep, 2026-12-11).
    // Any wrapper's too: `*] \[^ch2*]` renders an emphasis of `] [` (the nightly `pool` sweep).
    if (!match) {
      const from = node.position?.start?.offset;
      const to = node.position?.end?.offset;
      const spelled =
        from === undefined || to === undefined || sourceText === undefined
          ? ""
          : sourceText.slice(from, to);
      // And straight after a bracket pair, as in a block's own text: `| ==%%[x][]^blk== |`
      // reports the highlight `%%[x][]` (recorded, 1.15.0; the probe sweep, 2026-12-12).
      if (
        freedByEscape(spelled) ||
        AFTER_DROPPED_OPENER.test(spelled) ||
        (AFTER_PAIR.test(spelled) && !inLabel.has(node))
      )
        match = /\^[A-Za-z0-9-]+$/u.exec(value);
    }
    if (!match) return;
    // A link's text too, after whitespace or a line ending: `[x ^blk](u)` and `[x` / `^blk](u)`
    // render `x` (recorded, 1.15.0; the differential fuzz, 2026-12-11), and straight after any
    // construct: `[*e*^blk](u)`, `[<br>^blk](u)` and `[^[n]^blk](u)` render without it (the probe
    // sweep, 2026-12-12). Only a caret opening the link's text keeps it, `[\^1]` under `[\^1]: def`
    // reading `^1` (the nightly `pool` sweep).
    if (
      (host === "link" || host === "linkReference") &&
      match.index === 0 &&
      value[0] === "^" &&
      siblings.length === 1
    )
      return;
    if (!spelledFree(node, match, sourceText)) return;
    // The whitespace before the `^` stays: `==a ^blk==` renders `a `.
    (node as ValueNode).value = value.slice(0, value.lastIndexOf("^"));
    if (marker > 0 && (node as ValueNode).value.length < marker)
      (node as ValueNode).value = value.slice(0, marker);
    taken.add(node);
  });
  return taken;
}

/**
 * A highlight's text opening a continuation line, as the renderer shows it: the whitespace written
 * there goes, and where none was written past the containers, one whitespace character a reference
 * spelled. `==a` / `\u00a0\u00a0b==` reads `a\nb`, `&nbsp;&nbsp;b` keeps one no-break space and
 * `&nbsp; b` its space, while `\t&nbsp;b`, `·&nbsp;b` and `\u00a0&nbsp;b` keep the spelled one,
 * as does `- ==a` / `···&nbsp;&nbsp;b==` where `··&nbsp;&nbsp;b` keeps one (recorded, 1.15.0; the
 * probe sweep, 2026-12-12). Without the source, all of it.
 */
function lineOpenerShown(
  value: string,
  from: number | undefined,
  to: number | undefined,
  source: string | undefined,
  indent = "",
): string {
  if (source === undefined || from === undefined || to === undefined)
    return value.trimStart();
  // Counted off the value, whose span may start at an indent the parser already stripped: the
  // references opening the line, after its written whitespace, are the spelled part.
  const spelled = source.slice(from, to);
  let at = /^[^\S\r\n]*/u.exec(spelled)![0].length;
  let references = 0;
  for (
    let reference = referenceAt(spelled, at);
    reference !== undefined && /^[^\S\r\n]+$/u.test(reference.decoded);
    reference = referenceAt(spelled, at)
  ) {
    references += reference.decoded.length;
    at += reference.length;
  }
  // Whitespace written after the references stays.
  const after = /^[^\S\r\n]*/u.exec(spelled.slice(at))![0].length;
  const leading = /^[^\S\r\n]*/u.exec(value)![0].length;
  const written = Math.max(0, leading - references - after);
  const spent = references > 0 && written === 0 && indent === "";
  return value.slice(written + (spent ? 1 : 0));
}

/** Whether a whitespace-only text is spelled as a character reference rather than written. */
function spelledReference(node: Node, source: string | undefined): boolean {
  const value = (node as ValueNode).value;
  if (!/^[^\S\r\n]+$/u.test(value)) return false;
  const from = node.position?.start?.offset;
  const to = node.position?.end?.offset;
  if (source === undefined || from === undefined || to === undefined)
    return false;
  return source.slice(from, to).includes("&");
}

/**
 * Whether the whitespace a block identifier's match opens with is written as whitespace. Spelled
 * as a reference it frees nothing: `a &nbsp;^blk`, `a &#32;^blk` and `a &#9;^blk` keep `^blk`,
 * where a literal no-break space strips it (recorded, 1.15.0; the probe sweep, 2026-12-12).
 * Without the source, as before.
 */
function spelledFree(
  node: Node,
  match: RegExpExecArray,
  source: string | undefined,
): boolean {
  const from = node.position?.start?.offset;
  const to = node.position?.end?.offset;
  if (source === undefined || from === undefined || to === undefined)
    return true;
  const spelled = source.slice(from, to);
  if (!spelled.endsWith(match[0])) return false;
  // Nor is an escaped caret an identifier: `*a` / `\^blk*` keeps `^blk`, though the text it
  // leaves opens with the caret (recorded, 1.15.0; the probe sweep, 2026-12-12).
  let slashes = 0;
  const caret = spelled.length - match[0].length + match[0].indexOf("^");
  while (spelled[caret - 1 - slashes] === "\\") slashes += 1;
  return slashes % 2 === 0;
}

/**
 * A block identifier ending a bracket pair remark-parse 8 reads as a reference is stripped from
 * it, defined or not: `[x ^blk] y`, `a [x ^blk] b`, `[[x ^blk]([^1]` and `![[x ^blk]` render
 * `[x ]` and register `blk` (recorded, 1.15.0; the differential fuzz, 2026-11-15). Obsidian keeps
 * an undefined reference as a node, and an identifier ending text inside a wrapper is stripped;
 * this package reverts it to text (`keepUndefinedReferences`), so the pair is found in the text.
 * Not an image's `![x ^blk]`, nor `[x^blk]` or `[x ^blk z]`, which keep theirs.
 */
// Any whitespace but a line ending frees the caret, a no-break or ideographic space too: `a [x⍽^b] c`
// renders `a [x ] c` (recorded, 1.15.0; the nightly `pool` sweep, 2026-12-12).
// An escaped backslash before the `[` leaves it a bracket: `\\[` / `^1]` renders `\[ ]` (recorded,
// 1.15.0; the nightly `pool` sweep, 2026-12-13).
// An unclosed inline note's `^[` opens one too: `^[a \`` / `^blk] y` renders `^[a \` ] y` (recorded,
// 1.15.0; the nightly `structure` sweep, 2026-12-14). In `^[inl` / `%%^[inline%%` / `^blk](_` it is
// the comment's own `[` that breaks the label, as a code span's does.
const LABEL_BLOCK_ID =
  /(?<!!)(?<!(?<!\\)\\(?:\\\\)*)\[(?!\^)((?:[^[\]\\\u0002]|\\[!-/:-@[-`{-~]|\\(?![!-/:-@[-`{-~]))*?(?:[^\S\r\n]|\\[!-/:-@[-`{-~]))\^[A-Za-z0-9-]+\]/gu;

/** A source slice with its backslash escapes decoded, as the reader decodes them. */
const decodeEscapes = (value: string): string =>
  value.replace(/\\([!-/:-@[-`{-~])/gu, "$1");

function stripLabelBlockIds(tree: Root, source: string): void {
  // Nothing inside a link's text, where brackets are content: `[[\` / `·^blk]](u)` keeps `^blk`
  // (recorded, 1.15.0; the probe sweep, 2026-12-12), as `[[x]^blk](u)` does.
  const inLabel = new WeakSet<Node>();
  visit(tree, (node: Node) => {
    if (node.type !== "link" && node.type !== "linkReference") return;
    visit(node, (inner: Node) => {
      if (inner !== node) inLabel.add(inner);
    });
  });
  visit(tree, "text", (node: Node) => {
    if (inLabel.has(node)) return;
    const text = node as ValueNode;
    const from = text.position?.start?.offset;
    const to = text.position?.end?.offset;
    if (from === undefined || to === undefined) return;
    // Matched on the source, so a bracket is a real one and an escaped one frees the caret as
    // whitespace does (`[[a|b\]]]([\[^1]](u)` renders `]([[]](u)` and registers `1`); only
    // where the value is that source with its escapes decoded.
    const slice = source.slice(from, to);
    // References decoded too, as the run below reads them: `&#1 [ ^blk]` renders `\u0001 [ ]`
    // (recorded, 1.15.0; the probe sweep, 2026-12-12).
    const read = [
      decodeEscapes,
      (spelled: string) => decodeHtml(decodeEscapes(spelled)),
    ].find((reads) => reads(slice) === text.value);
    if (read === undefined) return;
    const stripped = slice.replace(LABEL_BLOCK_ID, "[$1]");
    if (stripped !== slice) text.value = read(stripped);
  });
  // Across line endings, which split the text at each `break`: `[x` / `^blk] y` renders
  // `[x ] y`, `[!` / `\[^a]x` renders `[! []x` and `[a` / `b` / `^x] y` renders `[a b ] y`, while
  // `[x` / `^blk z] y`, `![x` / `^blk] y` and `[x` / `\^blk] y` keep it (recorded, 1.15.0; the
  // differential fuzz and the nightly sweeps, 2026-12-11). A run of texts and breaks is read as
  // one text, each line ending as a space.
  visit(tree, (host: Node) => {
    if (
      host.type === "link" ||
      host.type === "linkReference" ||
      inLabel.has(host)
    )
      return;
    const siblings = (host as { children?: Node[] }).children;
    if (!siblings) return;
    let run: {
      node: ValueNode;
      slice: string;
      at: number;
      read: (spelled: string) => string;
    }[] = [];
    let joined = "";
    const flush = (): void => {
      if (
        run.length > 1 ||
        (run.length === 1 && joined.length > run[0]!.slice.length)
      ) {
        for (const match of joined.matchAll(LABEL_BLOCK_ID)) {
          const idAt = match.index + 1 + match[1]!.length;
          const owner = run.filter((part) => part.at <= idAt).at(-1);
          if (!owner || owner.at <= match.index) continue;
          const valueAt = owner.read(
            owner.slice.slice(0, idAt - owner.at),
          ).length;
          const id = /^\^[A-Za-z0-9-]+/u.exec(owner.node.value.slice(valueAt));
          if (!id) continue;
          owner.node.value =
            owner.node.value.slice(0, valueAt) +
            owner.node.value.slice(valueAt + id[0].length);
        }
      }
      run = [];
      joined = "";
    };
    for (const child of siblings) {
      if (child.type === "break") {
        if (joined !== "") joined += " ";
        continue;
      }
      const from = child.position?.start?.offset;
      const to = child.position?.end?.offset;
      const slice =
        from === undefined || to === undefined
          ? undefined
          : source.slice(from, to);
      // An emphasis-like wrapper keeps the run going, its spelling counted but nothing in it
      // stripped: `[[ta` / `==mark== \[^1]]` renders `[[ta mark []]` (recorded, 1.15.0; the
      // nightly `structure` sweep, 2026-12-11).
      if (
        joined !== "" &&
        slice !== undefined &&
        (child.type === "emphasis" ||
          child.type === "strong" ||
          child.type === "delete" ||
          child.type === "highlight" ||
          // A comment too: `[[a#` / `%%note%%` / `^blk](~~%` renders `[[a# ](~~%` (recorded,
          // 1.15.0; the nightly `structure` sweep, 2026-12-12).
          child.type === "comment" ||
          // And math and code, whose brackets still count: `[x $y$ ^blk] z` and `[x \`c\` ^blk] z`
          // render `[x ⟨math⟩ ] z` and `[x c ] z`, `[x $[a]$ ^blk] z` keeps it (the probe sweep).
          child.type === "inlineMath" ||
          child.type === "inlineCode" ||
          // And a tag: `[x #t ^blk] y` renders `[x #t ] y`, over lines too (the probe sweep).
          child.type === "tag" ||
          // And inline HTML: `| [link\](u) \ <br>  \[^1] | c |` renders `[]` there and registers
          // `1` (recorded, 1.15.0; the nightly grammar sweep, 2026-12-12).
          child.type === "html")
      ) {
        // The caret straight after HTML is free, as after whitespace: `[x <br>^blk] y` renders
        // `[x ] y` (recorded, 1.15.0).
        // A code span's own `[` opens nothing, the span being atomic, though its `]` still closes:
        // `e` / `` `[a` ``⇥`\[^1] z` keeps `^1` (recorded, 1.15.0; the nightly `pool` sweep,
        // 2026-12-13), as `[x $[a]$ ^blk] z` does.
        // And straight after any of these constructs, as after HTML: `[x #t^blk] y`, `[x $m$^blk] y`,
        // `[x \`c\`^blk] y` and `[x *e*^blk] y` render without it (recorded, 1.15.0; the nightly
        // `pool` sweep, 2026-12-13).
        // So does a wrapper's, closing before the identifier: `a _[a_ \[^1]` keeps `^1` (recorded,
        // 1.15.0; the nightly grammar sweep, 2026-12-13), as `bracketStillOpen` reads it.
        // A formula's too: `It[$^x-y]$` after `$$` reads its `]` as text, `^x-y` kept (recorded,
        // 1.15.0; the nightly `pool` sweep, 2026-12-13).
        joined +=
          child.type === "inlineCode" ||
          child.type === "inlineMath" ||
          // And a comment's: `t>. %%[link%%` / `\[^1]` keeps `^1` (recorded, 1.15.0; the nightly
          // grammar sweep, 2026-12-13).
          child.type === "comment" ||
          child.type === "emphasis" ||
          child.type === "strong" ||
          child.type === "delete" ||
          child.type === "highlight"
            ? // A code span's `[` as `\u0002`, which no label holds: it breaks a label it stands in,
              // `[a \`[\` \[^1]` keeping `^1` (recorded, 1.15.0; the nightly sweeps, 2026-12-13).
              // An emphasis-like wrapper's `[` too: `[x *[e* ^blk] y` keeps `^blk` (recorded, 1.15.0; the
              // nightly grammar sweep, 2026-12-14).
              // A formula's too: `[$[$^1]` keeps `^1` where `[$x$^1]` does not (recorded, 1.15.0; the
              // nightly `structure` sweep, 2026-12-17).
              `${slice.replaceAll("[", "\u0002")} `
            : `${slice} `;
        continue;
      }
      // A text spelled other than it reads, a reference's, still carries the pair on, though
      // nothing is stripped from it: `^[[[&copy` / `*e*\` / `^blk]` renders `^[[[© e ]` (recorded,
      // 1.15.0; the probe sweep, 2026-12-12).
      if (child.type !== "text" || slice === undefined) {
        flush();
        continue;
      }
      // Its value read off the source, escapes and then references decoded: `[x` / `&amp; ^blk] y`
      // renders `[x & ] y` (the probe sweep).
      const value = (child as ValueNode).value;
      const read = [
        decodeEscapes,
        (spelled: string) => decodeHtml(decodeEscapes(spelled)),
      ].find((reads) => reads(slice) === value);
      if (read === undefined) {
        joined += slice;
        continue;
      }
      run.push({ node: child as ValueNode, slice, at: joined.length, read });
      joined += slice;
    }
    flush();
  });
}

function stripBlockIds(tree: Root, source: string): Root {
  stripLabelBlockIds(tree, source);
  const taken = stripWrappedBlockIds(tree, source);
  visit(tree, (node: Node) => {
    const parent = node as Partial<{ children: Node[] }>;
    if (!Array.isArray(parent.children)) return;

    for (let index = parent.children.length - 1; index >= 0; index--) {
      const child = parent.children[index]!;
      // A heading carries one as readily as a paragraph: `## Heading ^id`, and so
      // does a callout title: `> [!note] ^blk` registers `blk` and renders a title
      // with nothing in it. The emptied `calloutTitle` has to stay, because its
      // presence is what suppresses the capitalised type a title-less callout shows
      // -- strip the node and the title reads `Note` instead of nothing.
      if (
        child.type !== "paragraph" &&
        child.type !== "heading" &&
        child.type !== "calloutTitle"
      ) {
        continue;
      }
      const inner = (child as ParentNode).children;
      // Through a trailing inline wrapper, because the identifier is recognised
      // from the raw line and emphasis around it is invisible to that scan:
      // `*^blk*` renders nothing, `x *^blk*` renders `x`, and `*x ^blk*` renders
      // `x` with the emphasis kept. A code span or a math span *does* shield one --
      // `` `^blk` `` and `$^blk$` keep their text -- so those are not descended.
      // An identifier may sit at the end of the paragraph's FIRST line rather than
      // its last: `*^blk*` over `next` is one paragraph whose rendered text is just
      // `next`, with the emphasis still reported as an empty `em:`. The host walk
      // only ever looks at the final segment, so the segment before the first
      // `break` is offered to it too -- and only when the final one found nothing,
      // so a paragraph with identifiers on both lines keeps the recorded last-wins
      // behaviour.
      // Wrapped only, which `^blk` over `para` is what forces: that one keeps its
      // identifier as text (`^blk para`), while `*^blk*` over `next` strips it. Same
      // asymmetry the paragraph-removal branch below already records -- an unwrapped
      // identifier on its own line has nothing to attach to, and a wrapped one does.
      const firstBreak = inner.findIndex((node) => node.type === "break");
      const tailHost = trailingIdHost(inner, source);
      let host = tailHost;
      if (!tailHost || !hostHasIdentifier(tailHost, source)) {
        const headHost =
          firstBreak > 0
            ? trailingIdHost(inner.slice(0, firstBreak), source)
            : undefined;
        if (headHost && headHost.chain.length > 0) host = headHost;
      }
      if (!host) continue;
      const last = host.inner[host.inner.length - 1];
      if (!last || last.type !== "text" || taken.has(last)) continue;
      const value = (last as ValueNode).value;

      // A paragraph that is only an identifier is usually not a block at all --
      // `^blk` alone reports no section and no identifier, so there was nothing for
      // it to attach to. But that only holds when nothing follows it on the next
      // line. Measured across four forms:
      //
      //     ^blk              no section      nothing to attach to
      //     ^blk ⏎⏎ para      no section      blank line, same case
      //     ^blk ⏎ - item     *a* paragraph   the next block is adjacent
      //      ^blk             *a* paragraph   indented, so not an identifier line
      //
      // Dropping all four cost the paragraph in the latter two.
      if (
        child.type === "paragraph" &&
        inner.length === 1 &&
        // Only an *unwrapped* identifier takes the paragraph with it. `*^blk*`
        // keeps its paragraph and its emphasis, reported as an `em:` with no
        // content, so dropping the block here cost six cases on `sections`.
        host.chain.length === 0 &&
        ONLY_BLOCK_ID.test(value) &&
        // Not an escaped caret: `\^blk` alone is a paragraph holding `^blk` (recorded, 1.15.0;
        // the probe sweep, 2026-12-12).
        source[pointOf(last, "start") ?? -1] !== "\\" &&
        // Nor with whitespace after it, which keeps it text as for a longer paragraph: `^blk ⇥`
        // alone is a paragraph holding `^blk` (recorded, 1.15.0; the probe sweep, 2026-12-12).
        !/[ \t]/u.test(source[(pointOf(child, "end") ?? 0) - 1] ?? "") &&
        // Nor with anything spelled after it: `^blk&#9;` alone is a paragraph too (the probe sweep).
        ONLY_BLOCK_ID.test(
          source.slice(
            pointOf(last, "start") ?? 0,
            pointOf(child, "end") ?? source.length,
          ),
        ) &&
        ((child as { position?: { start?: { column?: number } } }).position
          ?.start?.column === 1 ||
          // Or straight after a comment's closer, which it then names: `%%note` / `note%%^blk`
          // reports the comment alone, `blk` spanning it (recorded, 1.15.0; the nightly
          // `structure` sweep, 2026-12-15). With a space between, ` ^blk` is a paragraph.
          (parent.children[index - 1]?.type === "comment" &&
            pointOf(parent.children[index - 1]!, "end") ===
              pointOf(child, "start"))) &&
        // Obsidian starts an indented paragraph at its line (` ^blk` is `paragraph@0:0`),
        // where micromark starts it at the content, so column 1 alone is not "unindented".
        !/[ \t]/u.test(source[pointOf(child, "start") ?? 0] ?? "") &&
        !adjacentBlockFollows(parent.children, index, source) &&
        // Nor with a line of spaces straight after it: `^b` / `·` and `^b` / `··` keep the
        // paragraph, where `^b` / blank drops it (recorded, 1.15.0; the nightly `pool` sweep,
        // 2026-12-17).
        !/^(?:\r\n?|\n)[ \t]+(?:\r\n?|\n|$)/u.test(
          source.slice(pointOf(child, "end") ?? source.length),
        )
      ) {
        // Except as the note's first block, where it has no block before it to name, and since
        // 1.16 stays text: `^blk` and `^blk` / blank / `para` render `^blk` and register nothing,
        // and `^blk` / blank / `^two` names that paragraph `two` (recorded, 1.16.2; 1.15 dropped
        // it). Blank lines before it do not count; frontmatter does, which the identifier names.
        if (node.type === "root" && index === 0) continue;
        parent.children.splice(index, 1);
        continue;
      }
      // Not when a space follows the identifier. `text ^blk ` keeps its `^blk` to
      // Obsidian and records no identifier at all, so stripping it dropped text the
      // source still holds.
      // Only for an unwrapped identifier. `text ^blk ` keeps its `^blk` because the
      // space sits straight after the identifier, but in `*^blk* ` the `*` does, and
      // Obsidian strips that one -- so the closing marker is what the scan sees, not
      // the whitespace beyond it.
      // Not in a heading, whose line's trailing whitespace is trimmed: `# word ^A1···` strips
      // `^A1` (recorded, 1.15.0; the nightly `wide` sweep, 2026-12-17).
      const end = pointOf(child, "end");
      if (
        child.type !== "heading" &&
        host.chain.length === 0 &&
        end !== undefined &&
        /[ \t]/u.test(source[end - 1] ?? "")
      ) {
        continue;
      }
      const trailing = TRAILING_BLOCK_ID.exec(value);
      const match =
        trailing && spelledFree(last, trailing, source) ? trailing : null;
      // After an escaped character the caret is free too, read off the source as for a link's
      // text: ` \}^x` renders `}` and `*] \[^ch2*]` an emphasis of `] [` (recorded, 1.15.0; the
      // nightly sweeps, 2026-12-11).
      if (!match) {
        const from = pointOf(last, "start");
        const to = pointOf(last, "end");
        const id = /\^[A-Za-z0-9-]+$/u.exec(value);
        if (
          id &&
          from !== undefined &&
          to !== undefined &&
          (freedByEscape(source.slice(from, to)) ||
            AFTER_DROPPED_OPENER.test(source.slice(from, to)))
        ) {
          (last as ValueNode).value = value.slice(0, id.index);
          continue;
        }
      }
      // Straight after a bracket pair Obsidian reads as a reference, the caret is free:
      // `[a]^x`, `a [b]^x` and `![a]^x` render without it, `[]^x` keeps it (recorded, 1.15.0;
      // the `wide` differential trial, 2026-12-11). Read off the source, so an escaped bracket
      // is no pair.
      if (!match) {
        // From the block's start, so a pair spanning lines counts: `[a` / `b]^x` renders `[a b]`
        // (recorded, 1.15.0; the nightly `pool` sweep, 2026-12-11).
        const start = pointOf(child, "start") ?? pointOf(last, "start");
        const stop = pointOf(last, "end");
        // Texts a reverted reference left unplaced are read as the block's text instead.
        const spelled =
          start === undefined || stop === undefined
            ? plainText(child)
            : source.slice(start, stop);
        // The closer may be escaped, and a collapsed or full label may follow: `[a\]^x` renders
        // `[a]`, `[\\]^x` renders `[]` and `[a b][]^x` renders `[a b][]` (recorded, 1.15.0; the nightly sweeps).
        const pair = AFTER_PAIR.exec(spelled);
        // Not a pair whose `[` a construct holds, closing before the `]`: in `(https://e.test)^[two
        // words]^A1` GFM's literal takes `https://e.test)^[two`, and `^A1` stays (recorded, 1.15.0;
        // the nightly `wide` sweep, 2026-12-17).
        // The `[` of the group straight before the caret: in `[a][b][c]^x` that is `[c]`'s, though
        // the pattern's match starts at `[b`.
        let opener: number | undefined;
        if (pair !== null && start !== undefined) {
          let at = spelled.length - pair[1]!.length - 2;
          while (at >= 0) {
            let slashes = 0;
            while (spelled[at - 1 - slashes] === "\\") slashes += 1;
            if (spelled[at] === "[" && slashes % 2 === 0) break;
            at -= 1;
          }
          if (at >= 0) opener = start + at;
        }
        const held =
          opener !== undefined &&
          stop !== undefined &&
          constructSpans(child).some(
            ([from, to]) => from <= opener && opener < to && to < stop,
          );
        if (pair && !held && value.endsWith(pair[1]!)) {
          (last as ValueNode).value = value.slice(0, -pair[1]!.length);
          continue;
        }
      }
      if (!match) {
        // An escaped bracket leaves a literal `[` with the caret free behind it, so
        // `\[^1` renders `[` alone. The value cannot tell that apart from an
        // unescaped `[^1`, which renders in full -- both resolve to the text `[^1` --
        // so the source decides, which is why the spans differ by the backslash.
        const bracketed = BRACKETED_BLOCK_ID.exec(value);
        // The text's own span: a setext heading ends past its underline, so `([\[^1]` over
        // `===` never ended in the identifier (recorded, 1.15.0: `([[]`, block `1`).
        const start = pointOf(last, "start") ?? pointOf(child, "start");
        const stop = pointOf(last, "end") ?? pointOf(child, "end");
        if (!bracketed || start === undefined || stop === undefined) continue;
        if (!source.slice(start, stop).endsWith(`\\${bracketed[0]}`)) continue;
        // The bracket's own backslash, not an escaped one before it: `\\[^1` keeps `^1` (recorded,
        // 1.15.0; the probe sweep, 2026-12-12).
        {
          const spelled = source.slice(start, stop);
          let slashes = 0;
          const bracketAt = spelled.length - bracketed[0].length;
          while (spelled[bracketAt - 1 - slashes] === "\\") slashes += 1;
          if (slashes % 2 === 0) continue;
        }
        // A `]` run behind the identifier needs an opener still outstanding.
        const closers = bracketed[0].length - 1 - (bracketed[1]?.length ?? 0);
        const idAt = stop - closers - (bracketed[1]?.length ?? 0);
        const blockFrom = pointOf(child, "start") ?? start;
        if (closers > 0 && !bracketStillOpen(source, blockFrom, idAt, child))
          continue;
        // So does an unclosed `[^` before it on the block: ` [^1. \[^1]` and `a [^x \[^1]` keep `^1`,
        // where `a [x. \[^1]` does not (recorded, 1.15.0; the nightly grammar sweep, 2026-12-14).
        if (
          /(?<!\\)\[\^[^\]]*$/u.test(
            source.slice(blockFrom, idAt - (bracketed[1]?.length ?? 0) - 2),
          )
        )
          continue;
        // A code span holding `[` before it keeps it, closers or not: `[a \`[\` \[^1]` and
        // `[\`[\` \[^1]]` keep `^1`, `[a \`x\` \[^1]]` does not (recorded, 1.15.0; the nightly sweeps,
        // 2026-12-13). A formula's too: `[a $[$ \[^1]` keeps it, `[a $x$ \[^1]` does not (recorded,
        // 1.15.0; the nightly `structure` sweep, 2026-12-18).
        if (
          constructSpans(child).some(
            ([from, to, type]) =>
              (type === "inlineCode" || type === "inlineMath") &&
              to <= idAt &&
              source.slice(from, to).includes("["),
          )
        )
          continue;
        // Drop the identifier and keep everything either side of it, brackets
        // included: `[\[^1` renders `[[` and `[\[^1]]]` renders `[[]]]`.
        const kept = bracketed.index + 1;
        (last as ValueNode).value =
          value.slice(0, kept) +
          value.slice(kept + (bracketed[1]?.length ?? 0));
        continue;
      }
      (last as ValueNode).value = value.slice(0, value.lastIndexOf("^"));
      // The emptied wrapper stays. Obsidian still reports an emphasis for
      // `*^blk*` -- an `em:` with no content -- and still reports the paragraph
      // section, so pruning it cost nine cases on `sections` and `emphasis` while
      // the text was already right.
    }
  });

  return tree;
}

/**
 * The whitespace a line ending's next line opens with past what its containers strip, for each
 * `break` in a tree: what stands in for the line ending display math swallows. Recorded (1.15.0):
 * `- a $$x$$` / `··b` reads `a ⟨math⟩b` and `···b` keeps a space, a quote strips its `>` and one
 * space (`>··b` keeps one), and a one-digit `N.` item strips four columns, one more than its
 * width, as remark-parse 8 strips them (`1. a $$x$$` / `····b` reads `a ⟨math⟩b`). Read from the
 * raw line, the item's own indent counted, and a quote's `>` hid what followed it.
 */
const BREAK_INDENT = new WeakMap<Node, string>();

/**
 * The whitespace opening the line that starts at `lineStart`, past what its containers strip: a
 * quote's `>` and one space, a list item's content width (four for a one-digit `N.` item).
 */
function indentPastContainers(
  source: string,
  lineStart: number,
  ancestors: readonly Node[],
): string {
  let cursor = lineStart;
  let column = 0;
  const skipColumns = (width: number): void => {
    let taken = 0;
    while (taken < width) {
      const char = source[cursor];
      if (char === " ") {
        taken += 1;
        column += 1;
      } else if (char === "\t") {
        const stop = 4 - (column % 4);
        taken += stop;
        column += stop;
      } else break;
      cursor += 1;
    }
  };
  for (const [level, container] of ancestors.entries()) {
    if (container.type === "blockquote" || container.type === "callout") {
      // Any spaces and tabs before the `>`, as remark-parse 8 reads a quote's line: `> $$y$$` /
      // `⇥> b` and `> $$y$$` / `····> b` continue the quote and read `⟨math⟩b` (recorded,
      // 1.15.0; the `structure` differential trial, 2026-12-11). Not a marker, nothing is taken.
      const before = cursor;
      const beforeColumn = column;
      while (source[cursor] === " " || source[cursor] === "\t") {
        column += source[cursor] === "\t" ? 4 - (column % 4) : 1;
        cursor += 1;
      }
      // A lazy line has no `>`, but the containers inside the quote still strip theirs: `> - a
      // $$x$$` / `·b` reads `a ⟨math⟩b` (recorded, 1.15.0; the nightly `wide` sweep, 2026-12-11).
      if (source[cursor] !== ">") {
        cursor = before;
        column = beforeColumn;
        continue;
      }
      cursor += 1;
      if (source[cursor] === " ") cursor += 1;
      // remark-parse 8 reads what follows the marker as content of its own, so tab stops restart
      // there: `···> > - - a $$x$$` / `···> > ⇥⇥⇥b` reads `a ⟨math⟩ b`, where counted from the line's
      // start the tabs reached the item's content exactly (recorded, 1.15.0; the nightly
      // `structure` sweep, 2026-12-12).
      column = 0;
    } else if (container.type === "listItem") {
      const start = container.position?.start?.offset;
      const first = (container as { children?: Node[] }).children?.[0]?.position
        ?.start?.offset;
      if (start === undefined || first === undefined) continue;
      // In columns, a tab after the marker reaching the next stop: `*⇥$$-  $$` / `···[^` reads
      // `⟨math⟩[^`, the item's content at column 4 (recorded, 1.15.0; the nightly `pool` sweep,
      // 2026-12-12).
      let width = 0;
      {
        const lineStart =
          Math.max(
            source.lastIndexOf("\n", start - 1),
            source.lastIndexOf("\r", start - 1),
          ) + 1;
        // Only to the marker line's end: an item empty on its marker line starts its content
        // below, and counted across the line ending its width took that line's indent too,
        // `* [>] -` / `··a` / `c $$x$$··` / `······b` reading `⟨math⟩b` where Obsidian keeps the
        // space (recorded, 1.15.0; the nightly `wide` sweep, 2026-12-15). Its width is then the
        // marker's alone: `-` strips one column, `1.` two (`-` / `··a $$x$$··` / `·b` drops the
        // space, `··b` keeps it).
        const crossed = source.slice(start, first).search(/[\r\n]/u);
        const until =
          crossed === -1
            ? first
            : start + source.slice(start, start + crossed).trimEnd().length;
        let column = 0;
        for (let at = lineStart; at < until; at++) {
          const char = source[at];
          const next = char === "\t" ? column + 4 - (column % 4) : column + 1;
          if (at >= start) width += next - column;
          column = next;
        }
      }
      // A task's box is not part of the indent: `- [x] a $$y$$` / `····b` keeps a space (recorded,
      // 1.15.0; the `wide` differential trial, 2026-12-11).
      const box = /\[[^\]]\][ \t]+$/u.exec(source.slice(start, first));
      if (box && (container as { checked?: boolean | null }).checked != null)
        width -= box[0].length;
      if (width === 3 && /^\d\./u.test(source.slice(start, start + 2)))
        width = 4;
      // remark-parse 8 strips the smallest indent among the item's lines, where one is below its
      // width: a lazy `·x $$y$$` under `- a` leaves `··b` one space, so `- a` / `·x $$y$$` / `··b`
      // reads `a x ⟨math⟩ b` (recorded, 1.15.0; the nightly `structure` sweep, 2026-12-12). A line
      // with no indent at all changes nothing here (`- a` / `x $$y$$` / `··b` reads `⟨math⟩b`).
      width = Math.min(
        width,
        smallestItemIndent(source, container, ancestors.slice(0, level)),
      );
      skipColumns(width);
    } else if (container.type === "footnoteDefinition") {
      // A definition's continuation lines lose four columns: `[^2]` over `[^2]: a` /
      // `····$$⍽$$ | b` renders the formula with nothing in it (recorded, 1.15.0; the nightly
      // `structure` sweep, 2026-12-13).
      skipColumns(4);
    }
  }
  let end = cursor;
  while (source[end] === " " || source[end] === "\t") end += 1;
  // On a line of whitespace alone, two or more spaces ending it are its hard break, not indent:
  // `==$$x$$` / `\t··` reports `⟨math⟩\t` (recorded, 1.15.0; the probe sweep, 2026-12-12).
  const indent = source.slice(cursor, end);
  if (end === source.length || source[end] === "\n" || source[end] === "\r")
    return indent.replace(/ {2,}$/u, "");
  return indent;
}

/** The smallest positive indent among a list item's later lines, past its outer containers. */
function smallestItemIndent(
  source: string,
  item: Node,
  outer: readonly Node[],
): number {
  const from = item.position?.start?.offset;
  const to = item.position?.end?.offset;
  if (from === undefined || to === undefined) return Infinity;
  let smallest = Infinity;
  for (
    let line = nextLineStart(source, from);
    line !== -1 && line < to;
    line = nextLineStart(source, line)
  ) {
    const end = /\r|\n|$/u.exec(source.slice(line))!.index + line;
    if (source.slice(line, end).trim() === "") continue;
    const indent = indentPastContainers(source, line, outer);
    let columns = 0;
    for (const char of indent) columns += char === "\t" ? 4 - (columns % 4) : 1;
    if (columns > 0) smallest = Math.min(smallest, columns);
  }
  return smallest;
}

function indexBreakIndents(tree: Node, source: string): void {
  visitParents(tree, "break", (node: Node, ancestors: Node[]) => {
    const at = node.position?.start?.offset;
    if (at === undefined) return;
    const next = nextLineStart(source, at);
    if (next === -1) return;
    BREAK_INDENT.set(node, indentPastContainers(source, next, ancestors));
  });
}

/**
 * Whether a `break` is spelled with a backslash. Display math swallows the line ending a
 * two-space break or a soft one leaves, but not a backslash break's: `$$y$$\\` / `b` reads
 * `⟨math⟩ b` (recorded, 1.15.0; the `wide` differential trial, 2026-12-11).
 */
function backslashBreak(node: Node, source: string): boolean {
  const at = node.position?.start?.offset;
  return at !== undefined && source[at] === "\\";
}

/** The whitespace after `node`'s line ending past its containers, where it was indexed. */
function breakIndent(node: Node, source: string): string | undefined {
  const indexed = BREAK_INDENT.get(node);
  if (indexed !== undefined) return indexed;
  const at = node.position?.start?.offset;
  const next = at === undefined ? -1 : nextLineStart(source, at);
  if (next === -1) return undefined;
  let end = next;
  while (source[end] === " " || source[end] === "\t") end += 1;
  return source.slice(next, end);
}

/**
 * Where the line after the one holding `at` starts, after `\r\n`, `\r` or `\n`; -1 at the last
 * line. A `\r` document's display math swallows its line ending too (recorded, 1.15.0; the
 * `wide` differential trial, 2026-12-11).
 */
function nextLineStart(source: string, at: number): number {
  const ending = /\r\n?|\n/gu;
  ending.lastIndex = at;
  const match = ending.exec(source);
  return match ? match.index + match[0].length : -1;
}

export function projectOurs(
  markdown: string,
  profile: ProfileName,
): Projections {
  const source = applyTextTransform(markdown);
  const tree = stripBlockIds(
    renderReferences(alignTableCells(parseOurs(markdown, profile)), source),
    source,
  );
  indexBreakIndents(tree, source);
  indexLineOpeners(tree, source);
  return {
    ...projectMdast(tree, source),
    text: mdastText(tree, definedFootnotes(tree), source),
    sections: mdastSections(tree, source),
  };
}

/**
 * Our side of the positioned oracle, in `computeMetadataAsync`'s own shape.
 *
 * Separate from `metaOurs` because the two answer different questions. That one
 * mirrors `getFileCache`, which names identifiers; this one mirrors the parser
 * called on a string, which also says where each sits -- so it is the only
 * projection that can catch a node placed on the wrong line.
 *
 * Every rule here was measured against recorded answers, and the inline
 * footnote is the subtle one. `^[body]` is reported as a *definition* named
 * `[inline<n>` spanning the body alone, never the `^[` or the `]`; `^[]` is
 * reported as a *reference* with an empty name at the caret. The index counts
 * both kinds in document order and does not restart in a new block, which is
 * why `^[] and ^[x]` names its definition `[inline1`.
 */
/**
 * Whether a frontmatter body is YAML Obsidian would actually accept.
 *
 * Obsidian reports no `frontmatterPosition` at all unless the block parses as a
 * non-empty mapping, and the corpus exercises four separate ways to fail that:
 *
 *     '---' / '---'                                   empty
 *     '---' / 'Title' / '---'                         a bare scalar, not a mapping
 *     '---' / 'title: "unterminated' / '---'          unterminated quote
 *     '---' / 'k: 2.' / 'k: 3.' / '---'               duplicate keys
 *
 * The node stays in the tree either way, which is the governing rule: the source really
 * does hold a `---` block, and whether the YAML parses is the consumer's concern --
 * Quartz's own FrontMatter plugin owns it, and `remark-frontmatter` is not even in the
 * pinned chain. So the drop belongs here in the projection rather than in the parse.
 *
 * `js-yaml` throws on both of the last two, which is why this is a parse rather than a
 * pattern: duplicate keys cannot be detected by inspection.
 */
function parsesAsMapping(body: string): boolean {
  let parsed: unknown;
  try {
    parsed = load(body);
  } catch {
    // Obsidian's YAML is more tolerant than `js-yaml` about an unterminated quoted
    // scalar, and probing it settled exactly how. A quote counts as CLOSED when its
    // character reappears on the line, escaping ignored:
    //
    //     'title: "unterminated'   no second `"`     -> no position reported
    //     'footnote-prefix: "2.\"'  a second `"`      -> position reported
    //     "x: '1''"                further `'`       -> position reported
    //
    // So this is not the parser difference it was recorded as. Every line that opens a
    // quoted scalar must show that quote at least twice, and there must be a mapping key
    // to find at all -- which is what still rejects an empty block and a bare scalar.
    // The leniency is about quotes ONLY. A DUPLICATE KEY still reports nothing:
    // `footnote-prefix: 2.` over `footnote-prefix: 3.` yields no position, where every one
    // of the 48 unique-key documents that reach here yields one. `js-yaml` throws on the
    // duplicate exactly as it throws on the unterminated quote, so without this the
    // fallback rescued both and only one of them should be rescued.
    const lines = body.split("\n").filter((line) => line.trim() !== "");
    if (lines.length === 0) return false;
    const seen = new Set<string>();
    for (const line of lines) {
      const key = /^\s*([^:#]+):/u.exec(line);
      if (!key) return false;
      const name = key[1]!.trim();
      if (seen.has(name)) return false;
      seen.add(name);
      const opener = /^\s*[^:#]+:\s*(['"])/u.exec(line);
      if (!opener) continue;
      const quote = opener[1]!;
      if (line.split(quote).length - 1 < 2) return false;
    }
    return seen.size > 0;
  }
  return (
    typeof parsed === "object" &&
    parsed !== null &&
    !Array.isArray(parsed) &&
    Object.keys(parsed).length > 0
  );
}

export function computeOurs(tree: Root, source: string): ComputedMeta {
  const defined = definedFootnotes(tree);
  const lineStarts = [0];
  for (let index = 0; index < source.length; index++) {
    if (source[index] === "\n") lineStarts.push(index + 1);
  }
  /** `line:col`, both counting from zero as the cache reports them. */
  const atOffset = (offset: number): string => {
    let line = 0;
    while (line + 1 < lineStarts.length && lineStarts[line + 1]! <= offset) {
      line++;
    }
    return `${line}:${offset - lineStarts[line]!}`;
  };

  // Obsidian reports a top-level block's section from the start of its *line*, so a
  // block indented one to three spaces begins at column 0 while mdast quite correctly
  // begins it at the content. Measured across 87 cases whose only disagreement is
  // exactly that, among them ` [^1]: def`, ` ^blk` and `  $$y^2$$`.
  //
  // Four spaces is not this family and must not be folded into it: that is indented
  // code, a different construct, which is why `    [^12]:` reports column 2 rather
  // than 0. Keying on "the prefix is only whitespace" rather than on a width keeps
  // them apart, since the four-space case is not a top-level paragraph at all.
  //
  // The clamp lives here, in the harness's mirror of Obsidian's reporting, and not in
  // the tree: a paragraph's position has to keep pointing at its content, or a
  // formatter editing around it would consume the author's indentation.
  const lineStartOf = (line: number): number | undefined =>
    lineStarts[line - 1];
  const sectionStart = (start: {
    line: number;
    column: number;
    offset?: number;
  }): string => {
    const lineStart = lineStartOf(start.line);
    if (
      start.offset !== undefined &&
      lineStart !== undefined &&
      source.slice(lineStart, start.offset).trim() === ""
    ) {
      return `${start.line - 1}:0`;
    }
    return atPoint(start);
  };
  const atPoint = (point: { line: number; column: number }): string =>
    `${point.line - 1}:${point.column - 1}`;

  const footnotes: string[] = [];
  const footnoteRefs: string[] = [];
  const headings: string[] = [];
  /**
   * The number of footnote markers seen so far, which is what names an inline
   * footnote's synthetic definition.
   *
   * Shared between references and inline footnotes rather than counted per
   * kind, and advanced only by a reference something *defines*. Four probes
   * pin each half: `a[^1] and ^[x]` with `[^1]` defined names the inline
   * `[inline1`, while `a[^nodef] and ^[x]` names it `[inline0`; and
   * `^[a] b[^1] ^[c]` names them `[inline0` and `[inline2`, the reference
   * between taking 1.
   *
   * ONCE PER FOOTNOTE, at its first reference, as rendered footnotes are numbered: `a[^1]
   * b[^1] ^[x]` names it `[inline1` and `a[^1] b[^2] ^[x]` `[inline2` (live, 1.15.0). The
   * four probes above never repeat a label, so they could not tell the two apart; counting
   * every reference named 12 of the referee's 971 inline footnotes one or two too high, and
   * counting once names all 971.
   */
  let markerIndex = 0;
  const numbered = new Set<string>();

  visit(tree, (node: Node, _index, parent) => {
    if (node.type === "footnote") {
      const start = node.position?.start?.offset;
      const end = node.position?.end?.offset;
      if (start === undefined || end === undefined) return SKIP;
      // The body, which is what the reported span covers.
      const from = start + 2;
      const to = end - 1;
      const name = `[inline${markerIndex}`;
      markerIndex++;
      if (source.slice(from, to) === "") {
        footnoteRefs.push(`@${atOffset(start)}`);
      } else {
        footnotes.push(`${name}@${atOffset(from)}-${atOffset(to)}`);
      }
      // A nested `^[...]` is part of the outer body, not a second footnote:
      // `^[^[note]]]` is reported once, as `[inline0` spanning `^[note]`.
      return SKIP;
    }

    if (node.type === "footnoteDefinition" && node.position) {
      const id = String((node as unknown as { identifier: string }).identifier);
      // A definition ends at its last CONTENT character, but only where mdast ran the span
      // into the NEXT BLOCK's line. `> [^9]: stray` / `> [^a]: kept` ends at `3:2` here and
      // `2:13` to Obsidian. The `sections` projection already clamps a `footnoteDefinition`;
      // this collector never got it.
      //
      // The guard is the whole rule. Stripping trailing whitespace unconditionally costs
      // 7 -> 11: `[^1]: ` ends at `0:6` to Obsidian with the trailing space INCLUDED, and
      // `[^1]:` / `      ` keeps its entire blank continuation line. So a definition owns
      // the horizontal whitespace on its own last line, and only a CROSSED line boundary is
      // surplus -- which is exactly "is there content after us on this line".
      //
      // A `>` is surrendered only as part of such a crossed line, never scanned off the
      // content itself, so a definition whose body genuinely ends in one keeps it.
      let at = node.position.end.offset;
      const tail =
        at === undefined ? "" : /^[^\r\n]*/u.exec(source.slice(at))![0];
      if (/[^ \t]/u.test(tail)) {
        while (at !== undefined && at > 0) {
          let k = at;
          while (k > 0 && source[k - 1] !== "\n" && source[k - 1] !== "\r")
            k -= 1;
          if (k === 0) break;
          if (/^[ \t>]*$/u.test(source.slice(k, at))) at = k - 1;
          else break;
        }
      }
      const shownEnd =
        at !== undefined && at !== node.position.end.offset
          ? atOffset(at)
          : atPoint(node.position.end);
      footnotes.push(`${id}@${atPoint(node.position.start)}-${shownEnd}`);
      return;
    }

    if (node.type === "footnoteReference" && node.position) {
      const id = String((node as unknown as { identifier: string }).identifier);
      // The cache records every reference since 1.16, defined or not (recorded, 1.16.2), but
      // only one something defines is numbered, so only it advances the counter.
      footnoteRefs.push(`${id}@${atPoint(node.position.start)}`);
      if (defined.has(id)) {
        if (!numbered.has(id)) {
          numbered.add(id);
          markerIndex++;
        }
      }
      return;
    }

    // A reference written inside a `%%` comment is indexed even though nothing
    // renders it, and our tree keeps the comment as one opaque value rather
    // than nodes -- so the references have to be read out as text.
    //
    // Read from the comment's *source slice*, not its value: inside a
    // container the value has each line's `> ` stripped, so a value index no
    // longer tells you where the match sits and the reference lands at the
    // wrong column. A match in the slice is at a real offset by construction.
    // Guarded on the type alone, so a comment without offsets still stops the
    // walk. Requiring them meant one could fall through and have its children
    // counted -- a definition inside a `%%` comment reported as defining, which
    // is the opposite of the rule.
    //
    // An inline footnote inside one is indexed too, as `[inline<n>` -- 48 of the referee's
    // recorded inline footnotes sit in a comment -- and both kinds are markers, so they number
    // the ones after them. Taken from the comment's own `footnote` nodes, outermost only, and
    // in document order with the references; a label inside one is dead, as everywhere else
    // (inline-footnote inertness beats `%%`, settled live).
    if (node.type === "comment") {
      const from = node.position?.start?.offset;
      const to = node.position?.end?.offset;
      if (from === undefined || to === undefined) return SKIP;
      const inline: Array<{ start: number; end: number }> = [];
      visit(node, "footnote", (note: Node) => {
        const start = note.position?.start?.offset;
        const end = note.position?.end?.offset;
        if (start !== undefined && end !== undefined)
          inline.push({ start, end });
        return SKIP;
      });
      const marks: Array<{
        at: number;
        ref?: string;
        note?: { start: number; end: number };
      }> = inline.map((note) => ({ at: note.start, note }));
      const slice = source.slice(from, to);
      for (const match of slice.matchAll(/\[\^([^[\]\s]+)\]/gu)) {
        const at = from + match.index;
        if (inline.some((note) => note.start <= at && at < note.end)) continue;
        marks.push({ at, ref: match[1]!.toLowerCase() });
      }
      marks.sort((a, b) => a.at - b.at);
      for (const mark of marks) {
        if (mark.ref !== undefined) {
          footnoteRefs.push(`${mark.ref}@${atOffset(mark.at)}`);
          if (defined.has(mark.ref)) {
            if (!numbered.has(mark.ref)) {
              numbered.add(mark.ref);
              markerIndex++;
            }
          }
          continue;
        }
        const { start, end } = mark.note!;
        const name = `[inline${markerIndex}`;
        markerIndex++;
        if (source.slice(start + 2, end - 1) === "") {
          footnoteRefs.push(`@${atOffset(start)}`);
        } else {
          footnotes.push(`${name}@${atOffset(start + 2)}-${atOffset(end - 1)}`);
        }
      }
      return SKIP;
    }

    // Only the document's own headings, as `metaOurs` explains.
    if (
      isType<HeadingNode>(node, "heading") &&
      parent === tree &&
      node.position
    ) {
      // A setext heading whose content starts on a LATER line than the node does: the
      // definition above it is a separate node and micromark still begins the heading at
      // the definition's line, so the two overlap. `[ref]: /url` / `para` / `===` gives
      // `definition@0:0-0:11` and `heading@0:0-2:3` on bare `remark-parse` + `remark-gfm`
      // as well, so it is upstream, and Obsidian reports `1:para@1:0`.
      //
      // The first child's line is a perfect discriminator here, measured both ways: of
      // the 225 heading nodes in cases that already agree, NONE has a child on a
      // different line, and all 5 position divergences do.
      const head = (node as unknown as { children?: Node[] }).children?.[0];
      const start =
        head?.position && head.position.start.line !== node.position.start.line
          ? head.position.start
          : node.position.start;
      headings.push(
        `${node.depth}:${headingName(node, source)}@${sectionStart(start)}`,
      );
    }
    return;
  });

  // Obsidian reports only top-level blocks as sections -- a list inside a
  // quote is part of the quote's section, not one of its own -- so the
  // document's own children are the whole projection.

  /**
   * A root paragraph that is nothing but a block identifier.
   *
   * Obsidian treats it two ways, and `probe/block-id-extent/*` settles which:
   *
   *     '^blk'                blocks []            sections []
   *     '^blk' / '' / 'para'  blocks []            sections [paragraph@2:0-2:4]
   *     '^blk' / '- item'     blocks [blk@0:0-0:4] sections [paragraph@0:0-0:4, list]
   *     'x' / '' / '^b'       blocks [b@0:0-0:1]   sections [paragraph@0:0-0:1]
   *     '- x' / '' / '^b'     blocks [b@0:0-0:3]   sections [list@0:0-0:3]
   *
   * When the next block ABUTS it -- starts on the very next line, which only a
   * construct that interrupts a paragraph can do -- the identifier's own paragraph
   * survives as a section and names itself. Otherwise the paragraph is CONSUMED: it
   * leaves `sections` entirely and names the block before it, or nothing when there is
   * none.
   */
  const standalone = new Map<
    Node,
    { readonly names: Node | undefined; readonly consumed: boolean }
  >();
  tree.children.forEach((child, index) => {
    if (child.type !== "paragraph" || !child.position) return;
    const from = child.position.start.offset;
    const to = child.position.end.offset;
    if (from === undefined || to === undefined) return;
    if (!/^\^[A-Za-z0-9-]+$/u.test(source.slice(from, to).trim())) return;
    // A leading space keeps it prose: `^blk` alone is reported as no section at all,
    // while ` ^blk` is reported as `paragraph@0:0-0:5`. The space sits BEFORE the
    // paragraph's start offset, so trimming the node's own slice never sees it and the
    // line prefix has to be checked instead.
    // remark-parse 8 starts the paragraph AT its line, indentation included -- where Obsidian
    // reports it -- so the space can sit inside the node's own slice instead.
    if (
      source.slice(lineStarts[child.position.start.line - 1] ?? 0, from) !==
        "" ||
      /^[ \t]/u.test(source.slice(from, to))
    ) {
      return;
    }

    const next = tree.children[index + 1];
    const abutted =
      next?.position !== undefined &&
      next.position.start.line === child.position.end.line + 1;
    if (abutted) {
      standalone.set(child, { names: child, consumed: false });
      return;
    }
    const before = tree.children[index - 1];
    // With no block before it, it stays a paragraph and names nothing: `^blk` alone reports
    // `paragraph@0:0-0:4` and no identifier (recorded, 1.16.2; 1.15 reported no section).
    if (!before?.position) {
      standalone.set(child, { names: undefined, consumed: false });
      return;
    }
    standalone.set(child, { names: before, consumed: true });
  });

  const sections = tree.children
    .filter((child) => child.position)
    .filter((child) => standalone.get(child)?.consumed !== true)
    .map((child) => {
      // A section's end is clamped to its last CONTENT character only for the container
      // types whose mdast span runs past it. Measured by dumping the divergences by type
      // rather than reasoned from a sample, which is what two earlier attempts did:
      //
      //   clamp      list (14 rows), footnoteDefinition (1), paragraph (2)
      //   keep       code (18 rows), html (2), math, comment -- an UNCLOSED delimited
      //              construct runs to end of input and Obsidian reports that end
      //
      // `heading`, `blockquote` and a closed `code` need nothing: mdast already ends them
      // at their content, which is why clamping every type cost 44 and excluding only
      // `math` and `comment` still cost 3.
      const CLAMPED = ["list", "footnoteDefinition", "paragraph"];
      const end = child.position!.end;
      let at = end.offset;
      // `math` is clamped only when its closing `$$` shares a line with CONTENT. Measured
      // by cross-tabbing every math row where clamping changes the answer, after two
      // cheaper predicates failed:
      //
      //   math in CLAMPED outright                      3 -> 34
      //   math clamped when its SPAN ends in `$$`       3 -> 4
      //   math clamped when its LAST LINE ends in `$$`  this
      //                      and is not all dollars
      //
      // The span test fails on a bare closer line: `tail $$` / `x` / `$$` ends in `$$` and
      // wants mdast's end, as does `$$$$`. The last-line test separates those from
      // `$$` / `Math$$`, which is `1:6` to Obsidian against mdast's `2:0`. `meta` is NOT
      // the signal -- it is empty on all 54 math rows, so the `mathFlow` info-string quirk
      // does not discriminate here.
      const lastLine = /[^\r\n]*$/u.exec(
        source.slice(0, at).replace(/[\r\n]+$/u, ""),
      )![0];
      // And only when that `$$` CLOSED it: `$$` / `$2$$` is unclosed (its value keeps the
      // `$$`) and runs to the end of the note, `2:0` to Obsidian (live differential, 1.15.0).
      const contentClosedMath =
        child.type === "math" &&
        /\$\$[ \t]*$/u.test(lastLine) &&
        !/^[ \t]*\$+[ \t]*$/u.test(lastLine) &&
        !/\$\$[ \t]*$/u.test(String((child as { value?: string }).value ?? ""));
      if (
        (CLAMPED.includes(child.type) || contentClosedMath) &&
        at !== undefined
      ) {
        while (at > 0 && (source[at - 1] === "\n" || source[at - 1] === "\r"))
          at -= 1;
      }
      const shownEnd =
        at !== undefined && at !== end.offset ? atOffset(at) : atPoint(end);
      // A setext heading that upstream overlaps with the definition above it begins at its
      // CONTENT's line: `[ref]: /url` / `para` / `===` is `heading@1:0` to Obsidian while
      // the node claims `0:0`, overlapping the definition's own `0:0-0:11`.
      //
      // Restricted to `heading` deliberately. Applied to every type this is REFUTED at
      // 9 -> 83, because a heading's children are inline and sit on its own line -- making
      // "first child on a different line" a safe test, already measured across 225
      // agreeing nodes with none -- while a block container's first child legitimately
      // begins later and ~74 agreeing sections move.
      const head =
        child.type === "heading"
          ? (child as unknown as { children?: Node[] }).children?.[0]
          : undefined;
      const startPoint =
        head?.position &&
        head.position.start.line !== child.position!.start.line
          ? head.position.start
          : child.position!.start;
      return `${child.type}@${sectionStart(startPoint)}-${shownEnd}`;
    });

  const spanOf = (node: Node): string =>
    `${atPoint(node.position!.start)}-${atPoint(node.position!.end)}`;

  // The columns each link's containers strip from its continuation lines: a footnote
  // definition four, a list item its content column, at least four for a one-digit `N.`, which
  // remark-parse 8 widens (as the writer's `wide` rule has it).
  const linkStrip = new Map<Node, number>();
  visitParents(tree, "link", (node: Node, ancestors: Node[]) => {
    let width = 0;
    for (const ancestor of ancestors) {
      if (ancestor.type === "footnoteDefinition") width += 4;
      if (ancestor.type === "listItem" && ancestor.position) {
        const from = ancestor.position.start.offset!;
        const marker = /^([ \t]*)([-*+]|\d{1,9}[.)])([ \t]*)/u.exec(
          source.slice(from),
        );
        if (marker) {
          const own = marker[2]!.length + Math.max(1, marker[3]!.length);
          width += /^\d\.$/u.test(marker[2]!) ? Math.max(own, 4) : own;
        }
      }
    }
    if (width > 0) linkStrip.set(node, width);
  });
  const links: string[] = [];
  const embeds: string[] = [];
  const tags: string[] = [];
  visit(tree, (node: Node) => {
    // A `%%` comment hides its body when rendering and still indexes what is inside it,
    // which is the recorded asymmetry from the other direction: a DEFINITION inside a
    // comment does not define, while a reference does. Links, embeds and tags behave
    // like references -- all eight corpus cases holding one inside a comment report it,
    // and six of the eight reported nothing here, with not one case of us inventing an
    // entry. `%%[[target]]%%` is indexed `[[target]]=>target|target`.
    if (!node.position) return;
    if (isType<ValueNode>(node, "tag")) {
      tags.push(`#${node.value}@${spanOf(node)}`);
      return;
    }
    // An ordinary markdown link is in `metadataCache.links` too, and this projection
    // only ever collected wikilinks -- so every one of them read as a link we failed to
    // index. 94 of the 116 divergences on this key were that, with not one case of us
    // inventing a link, which is the shape of a missing collector rather than a parse
    // bug. `[a](u)` is indexed `[a](u)=>u|a`.
    //
    // `url` is taken from the node rather than the source because mdast has already
    // resolved what the cache reports resolved: `<u>` loses its brackets, `<u v>` keeps
    // its space, and `u\(v\)` becomes `u(v)`.
    // The same gap one surface along: `embeds` only ever received an embedded
    // *wikilink*, so a markdown image was never indexed either. `![a](u)` is an embed to
    // Obsidian exactly as `![[a]]` is.
    if (isType<ImageNode>(node, "image")) {
      const url = node.url ?? "";
      if (!isVaultTarget(url)) return;
      const original = source.slice(
        node.position.start.offset!,
        node.position.end.offset!,
      );
      // The cache reports the alt as WRITTEN, not as rendered, so it keeps a nested
      // construct's own brackets: `![foo [bar](u)](v)` displays `foo [bar](u)`, and
      // `![alt [^9]](/url)` displays `alt [^9]`. mdast's `alt` is already flattened to
      // `foo bar` and `alt `, so it is sliced out of the source between the opener and
      // the LAST `](` -- the last, because the alt may itself contain one.
      const close = original.lastIndexOf("](");
      const alt =
        close > 1
          ? original.slice(2, close)
          : String((node as unknown as { alt?: string }).alt ?? "");
      embeds.push(`${original}=>${url}|${alt}@${spanOf(node)}`);
      return;
    }
    if (isType<LinkNode>(node, "link")) {
      const url = node.url ?? "";
      if (!isVaultTarget(url)) return;
      const original = source.slice(
        node.position.start.offset!,
        node.position.end.offset!,
      );
      // A percent escape in the destination is decoded: `[link](foo%20b&auml;)` resolves
      // to `foo bä`. THIN EVIDENCE and the pass says so -- exactly one corpus entry holds
      // a `%XX` in its written form, so there are no controls and the blast radius is
      // that one entry by construction. Kept because decoding a destination is standard
      // and Obsidian is unambiguous here; a malformed escape falls back to the raw url
      // rather than throwing.
      let resolved = url;
      if (/%[0-9A-Fa-f]{2}/u.test(url)) {
        try {
          resolved = decodeURIComponent(url);
        } catch {
          resolved = url;
        }
      }
      links.push(
        // A footnote marker inside the label is NOT part of a link's display text:
        // `[x[^1]](url)` displays `x`, where the same document's `text` projection is
        // `x⟨fn⟩`. Measured on both sides -- of 554 recorded link and embed displays ZERO
        // hold the marker, while 341 `text` projections do -- so it belongs to `text`
        // alone. The renderer makes the marker its own anchor beside the link rather than
        // content of it, which is why `mdastText` is right to emit it and wrong here.
        `${original}=>${resolved}|${/^\[\^[A-Za-z0-9-]+\]/u.test(original) ? "" : linkDisplay(node, source, linkStrip.get(node)).replace(/[\r\n]+$/u, "")}@${spanOf(node)}`,
      );
      return;
    }
    if (!isType<WikilinkNode>(node, "wikilink")) return;
    // `original` is the source as written, which is what the cache reports and
    // what no field of the node reproduces on its own.
    const original = source.slice(
      node.position.start.offset!,
      node.position.end.offset!,
    );
    // A trailing `#` with no heading after it stays in the TARGET: `[[page#]]` resolves
    // to `page#`, not `page`. Tested before the first `|`, because a `#` inside an alias
    // belongs to the display and not the target -- `[[a|b#c]]` and `[[a|#b]]` both
    // resolve to `a`, and a predicate over the whole inner text would have moved them.
    const inner = original.replace(/^!?\[\[/u, "").replace(/\]\]$/u, "");
    const beforeAlias = inner.split("|", 1)[0] ?? "";
    // So does a `#` whose heading is backslashes alone, which resolve away: `[[#\]]` links to
    // `#` and displays `\` (live differential, 1.15.0).
    // Whitespace before them too, kept in the display (`[[a#·\]]` displays `a > ·\`) unless no
    // path precedes (`[[#·\]]` displays `\`).
    const slashRun =
      node.heading === "" ? /#([ \t]*\\+)$/u.exec(beforeAlias) : null;
    const slashHeading = slashRun
      ? inner.startsWith("#")
        ? slashRun[1]!.trimStart()
        : slashRun[1]
      : undefined;
    const target =
      node.heading === ""
        ? beforeAlias.trimEnd().endsWith("#") || slashHeading !== undefined
          ? `${node.path}#`
          : node.path
        : `${node.path}#${node.heading}`;
    // The cache joins a path and a fragment with ` > `, as `mdastText` does
    // for the rendered text: `[[page#heading]]` displays `page > heading`, not
    // the fragment alone. An alias replaces the whole thing.
    // A trailing backslash in the heading survives into the DISPLAY text but not into
    // the target: `[[a#h\]]` resolves to `a#h` and displays `a > h\`. The tokenizer
    // resolves the escape, so the node's `heading` has already lost it and only the
    // source still knows. Counted rather than matched, because an anchored `/\\*$/` is
    // a second-degree polynomial to the ReDoS lint.
    const rawHeading = original.slice(
      original.indexOf("#") + 1,
      original.lastIndexOf("]]"),
    );
    let slashes = 0;
    while (
      node.heading !== "" &&
      original.includes("#") &&
      slashes < rawHeading.length &&
      rawHeading[rawHeading.length - 1 - slashes] === "\\"
    ) {
      slashes += 1;
    }
    // The cache reports the resolved heading NFC (`a#cafe\u0301` resolves to the composed
    // form) and DISPLAYS it as written, so the written spelling is kept wherever it is the same
    // heading.
    const writtenHeading = rawHeading.slice(0, rawHeading.length - slashes);
    // Before trailing backslashes its whitespace stays in the display too, as the path's does:
    // `[[a#^⇥\]]` displays `a > ^⇥\` (live differential, 1.15.0).
    const headingText =
      writtenHeading.normalize("NFC") === node.heading ||
      (slashes > 0 &&
        writtenHeading.trimEnd().normalize("NFC") === node.heading)
        ? writtenHeading
        : node.heading;
    const heading =
      slashes > 0 && !headingText.endsWith("\\")
        ? headingText + "\\".repeat(slashes)
        : headingText;
    // The same asymmetry one segment along: when the PATH is the last segment, a
    // trailing backslash in it survives into the display and not into the target.
    // `[[target\]]` resolves to `target` and displays `target\`, unanimously across the
    // four corpus cases that have one -- all four keep it, none drops it.
    let pathSlashes = 0;
    if (node.heading === "" && node.alias === "") {
      const rawPath = inner.split(/[#|]/u, 1)[0] ?? "";
      while (
        pathSlashes < rawPath.length &&
        rawPath[rawPath.length - 1 - pathSlashes] === "\\"
      ) {
        pathSlashes += 1;
      }
    }
    // The display keeps the path's WRITTEN whitespace where the target normalises it:
    // `![[*\u00a0*]]` resolves to `* *` with a plain space and displays `*\u00a0*` with
    // the no-break space intact. Only whitespace is restored, not the whole written
    // segment -- `node.path` is trimmed and carries other resolutions the display wants,
    // and taking the segment wholesale was refuted once on exactly that.
    const writtenPath = inner.split(/[#|]/u, 1)[0] ?? "";
    const resolvedPath =
      writtenPath.replace(/[^\S ]/gu, " ").normalize("NFC") === node.path ||
      // NBSP alone resolves as a space; other whitespace, U+2000 among them, only NFC's own
      // mapping (U+2000 -> U+2002) -- and is displayed as written either way.
      writtenPath.replace(/\u00a0/gu, " ").normalize("NFC") === node.path
        ? writtenPath
        : node.path;
    // Where backslashes end the path, the display is the path as written, whitespace before
    // them included: `[[a ·\]]` resolves to `a` and displays `a ·\`, `[[^⇥\]]` displays `^⇥\`
    // (live differential, 1.15.0), leading whitespace aside (`[[⇥\]]` displays `\`). And a
    // path before an empty trailing `#` displays trimmed:
    // `[[h #]]` links to `h #` and displays `h`.
    const shownPath =
      pathSlashes > 0
        ? writtenPath.trimStart()
        : node.heading === "" && beforeAlias.trimEnd().endsWith("#")
          ? resolvedPath.trimEnd()
          : resolvedPath;
    // An EMPTY alias displays empty rather than falling back to the path: `[[a|]]`
    // resolves to `a` and displays nothing at all. `node.alias` is `""` either way, so
    // the written form is what distinguishes "no alias" from "an alias that is empty".
    const hasAlias = inner.includes("|");
    // A vault heading search strips its whole `#` run from the display. `[[#H2]]` already
    // displays `H2` because the single `#` is the separator, and `[[## heading text]]`
    // displays `heading text` where the second `#` survived into the heading.
    // EVERY `#` is a heading separator in the display, not just the one the node split on.
    // `[[a#^blk a#^blk]]` displays `a > ^blk a > ^blk`, and the node carries only the first
    // split, so the rest have to be converted here.
    //
    // Measured on both sides, which is what distinguishes this from the blanket version
    // refuted earlier at 7 -> 9: of the entries whose target holds two or more `#`, FOUR
    // convert all of them and ZERO convert only the first. The two that match neither
    // shape are not counter-examples -- `[[a#b#c|d]]` has an alias so it never reaches
    // this join, and `[[## heading text]]` takes the strip branch above.
    // A heading of `#` alone displays nothing: `[[a##]]` links to `a##` and displays `a`. And
    // one of whitespace alone is no heading, its `#` staying in the link: `[[a#·]]` links to
    // `a#` (live differential, 1.15.0).
    // A `#` run opening the heading goes from the display after a path too (`[[a##\]]` displays
    // `a > \`).
    const bareHeading = inner.startsWith("#")
      ? heading.replace(/^#+[ \t]*/u, "")
      : heading.replace(/^#+/u, "");
    const shownHeading = /^\s*$/u.test(bareHeading)
      ? ""
      : bareHeading.replaceAll("#", " > ");
    // An EMPTY path with a pipe is not an alias at all: `[[|b]]` displays `|b`, the whole
    // inner verbatim, because there is no note for the pipe to separate an alias from.
    //
    // The test is the written form, not the parsed path: the tokenizer does NOT split on a
    // leading pipe, so `node.path` is the whole `|b` and a `shownPath === ""` guard is
    // silently inert -- which is exactly how it first went in.
    //
    // THIN EVIDENCE and the pass says so -- this is the only corpus entry whose inner
    // starts with a pipe, so there are no controls and the blast radius is that one entry
    // by construction.
    const shown = inner.trim().startsWith("|")
      ? inner.trim()
      : hasAlias
        ? node.alias
        : [shownPath, slashHeading ?? shownHeading].filter(Boolean).join(" > ");
    // So does its target, the body trimmed (`[[·|]]` and `[[|·]]` link to `|`, as `[[|]]` does).
    (node.embedded ? embeds : links).push(
      `${original}=>${inner.trim().startsWith("|") ? inner.trim() : target}|${shown}@${spanOf(node)}`,
    );
  });
  // What an inline footnote holds is indexed after everything else: `^[#a]#b` lists `#b`
  // first, `^[[[b]]] [[c]]` `c` first (live differential, 1.15.0; the largest ordering
  // family left, links, embeds and tags alike). The note's own order is kept.
  const notes: Array<readonly [number, number]> = [];
  visit(tree, "footnote", (node: Node) => {
    const { start, end } = node.position ?? {};
    if (start?.offset !== undefined && end?.offset !== undefined) {
      notes.push([start.offset, end.offset]);
    }
  });
  if (notes.length > 0) {
    const inNote = (entry: string): boolean => {
      const at = /@(\d+):(\d+)(?:-\d+:\d+)?$/u.exec(entry);
      if (!at) return false;
      const offset = (lineStarts[Number(at[1])] ?? 0) + Number(at[2]);
      return notes.some(([from, to]) => from <= offset && offset < to);
    };
    for (const list of [links, embeds, tags]) {
      const later = list.filter(inNote);
      if (later.length === 0) continue;
      const first = list.filter((entry) => !inNote(entry));
      list.length = 0;
      list.push(...first, ...later);
    }
  }

  /**
   * A block identifier names the block it trails, and twelve probes fix every
   * part of the rule.
   *
   * It is read from the block's own *lines*, not from the node's span: ` ^blk`
   * registers while `^blk` does not, and the only difference is a leading space
   * the paragraph's position excludes. That also makes the reported span start
   * at the line, as Obsidian reports it.
   *
   * The identifier must trail at least one character, hold only alphanumerics
   * and hyphens (`^a_b` registers nothing at all), and end its line exactly
   * (`^blk ` registers nothing). Where a line holds two, the last wins. A
   * setext underline is dropped first, since `^blk` over `---` registers from
   * the content line above it.
   */
  /**
   * Where a `tag` node ends, so the identifier gate can ask whether one ends at the caret.
   *
   * A tag's end frees the caret exactly as a closing delimiter does -- `#tag^blk` registers
   * `blk` in Obsidian where `word^blk` registers nothing, so it is the TAG and not merely a
   * word character before the caret. Six controls, and the coupling is tight:
   *
   *     #tag^blk          tags ["#tag"]          blocks ["blk"]
   *     word^blk          tags []                blocks []       no tag, no block
   *     a#tag^blk         tags []                blocks []       no boundary, so no tag
   *     #1^blk            tags []                blocks []       `#1` is not a tag either
   *     #tag-1_a/b^blk    tags ["#tag-1_a/b"]    blocks ["blk"]  `-` `_` `/` are tag chars
   *     #tag^blk more     tags ["#tag"]          blocks []       the existing tail gate
   *
   * Read from the TREE rather than matched with a pattern here. Our tag detection already
   * agrees with Obsidian on all six, so asking the nodes reuses that decision exactly --
   * including the two NEGATIVE rows, which a hand-rolled `#[\w/-]+` would get wrong in both
   * directions. A second copy of the tag rule is the duplication this harness keeps
   * removing.
   */
  const tagEnds = new Set<number>();
  visit(tree, "tag", (node: Node) => {
    const at = node.position?.end?.offset;
    if (at !== undefined) tagEnds.add(at);
  });

  const blocks: string[] = [];
  for (const child of tree.children) {
    // A standalone identifier never reaches the line scan below, which requires
    // something to precede the caret on its own line. It is registered here instead,
    // against whichever block it names.
    const alone = standalone.get(child);
    if (alone) {
      const target = alone.names;
      if (target?.position) {
        const name = source
          .slice(child.position!.start.offset!, child.position!.end.offset!)
          .trim()
          .slice(1);
        blocks.push(
          `${name}@${sectionStart(target.position.start)}-${atPoint(target.position.end)}`,
        );
      }
      continue;
    }
    // Code holds no identifier, indented or fenced. `    ^blk` at four columns registers
    // nothing where `   ^blk` at three registers, and the node type is what separates them
    // exactly -- the first is a `code` child and the second a paragraph. Deriving the
    // column here instead would have to re-answer the container-relative indent question
    // that `quote-indented-code.ts` exists for.
    if (child.type === "code") continue;
    // Nor does an html line, which `compose.mts --inline-block` found: `<div> ^blk` registers
    // NOTHING in Obsidian while we invented `blk`. Separated by a blank line it registers
    // normally, and the same identifier after prose registers too, so it is the html host
    // and not the caret:
    //
    //     <div> ^blk            blocks []               the identifier is swallowed
    //     <div> / '' / ^blk     blocks [blk@0:0-0:5]    its own block, so it names <div>
    //     para ^blk             blocks [blk@0:0-0:9]    ordinary
    //
    // Excluded by node TYPE for the same reason `code` is: the host is what decides, and
    // re-deriving it from the line would have to re-answer which `<` runs are html blocks,
    // which `legacy-html-blocks` and `textarea-not-raw.ts` exist for.
    if (child.type === "html") continue;
    // A list at root registers an identifier PER ITEM, which the line scan below cannot: it
    // reads a block as one run and keeps the identifier ending it, so `- Item ^one` /
    // `  - Sub ^two` lost `one`, and `- a ^x` / `- b ^y` reported `y` spanning both items.
    // Asked of 1.15.0 across ten shapes: an item whose FIRST paragraph ends in `^id`
    // registers it, from the item's marker to the end of its own content short of a nested
    // list -- `- a ^x` / blank / `  para ^p` is `x@0:0-2:9` and no `p`; a continuation line
    // after the identifier registers nothing; and inside a quote the quote is the block,
    // which the scan below already reads.
    //
    // The scan still runs, for the identifiers this does not read -- escaped (`- \[^1`),
    // wrapped (`1. ==^blk==`) and on a line of their own (`- a` / blank / `  ^id`) -- except
    // inside an item registered here, which holds one identifier.
    const registered: Array<readonly [number, number]> = [];
    if (child.type === "list") {
      const listIds = (list: Node): void => {
        for (const item of (list as ParentNode).children) {
          if (item.type !== "listItem" || !item.position) continue;
          const kids = (item as ParentNode).children;
          const first = kids[0];
          const own = kids
            .filter((kid) => (kid.type as string) !== "list")
            .at(-1);
          const from = first?.position?.start?.offset;
          const to = first?.position?.end?.offset;
          if (
            first?.type === "paragraph" &&
            from !== undefined &&
            to !== undefined &&
            own?.position
          ) {
            // Or one ending the paragraph's last text through the wrappers closing it:
            // `- *^a*` / `-` registers `a` for the item, not the list (live differential,
            // 1.15.0), as `1. ~~^a~~` / `1.` does.
            let tail = first as Node | undefined;
            while (
              tail &&
              (tail.type === "paragraph" ||
                tail.type === "emphasis" ||
                tail.type === "strong" ||
                tail.type === "delete" ||
                (tail.type as string) === "highlight")
            ) {
              tail = (tail as ParentNode).children.at(-1);
            }
            const match =
              /(?:^|\s)\^([A-Za-z0-9-]+)[ \t]*$/u.exec(
                source.slice(from, to),
              ) ??
              (tail?.type === "text"
                ? /(?:^|\s)\^([A-Za-z0-9-]+)[ \t]*$/u.exec(
                    String((tail as { value?: unknown }).value),
                  )
                : null);
            if (match) {
              blocks.push(
                `${match[1]}@${atPoint(item.position.start)}-${atPoint(own.position.end)}`,
              );
              registered.push([
                item.position.start.offset!,
                own.position.end.offset!,
              ]);
            }
          }
          for (const kid of kids) {
            if ((kid.type as string) === "list") listIds(kid);
          }
        }
      };
      listIds(child);
    }
    const from = child.position?.start?.offset;
    const to = child.position?.end?.offset;
    if (from === undefined || to === undefined) continue;
    const lineStart = source.lastIndexOf("\n", from - 1) + 1;
    // The identifier is read off the TREE: a text node ending in `^id`, where the caret starts
    // the text node or follows whitespace (live differential, 1.15.0, against the raw-line scan
    // this replaced). A construct ending at the caret frees it -- `[x](u)^a`, `[[w]]^a`,
    // `` `c`^a ``, `$x$^a`, `#tag^a`, `[^1]^a` -- because the text after it is a node of its
    // own, and so does an escape (`\[^1`), read off the source since the tree joins the text
    // across it. So do a quote's prefix (`>^a`), a table cell's start (`|^a|`), a link's label
    // (`[^1](u)`), a wrapper's (`*^a*`) and a comment's body (`%%^a%%`), all of them a text node
    // starting at the caret. Text the caret sits in the middle of registers nothing: `~^a`,
    // `[]^a`, `word^a`, `[^a](` with no link formed. Code, HTML and a link definition hold no
    // text node. The caret starting a root paragraph is the standalone identifier, read above;
    // only a setext heading registers it from there (`^blk` over `---`). The last one wins.
    let id: { name: string; index: number } | undefined;
    visit(child, (node: Node, index, parent) => {
      if (
        node.type === "code" ||
        node.type === "html" ||
        node.type === "definition" ||
        node.type === "wikilink"
      ) {
        return SKIP;
      }
      if (node.type !== "text" || !node.position) return;
      // The text ends its parent: `^blk$x^2$` registers nothing, `*^blk* word` registers.
      const siblings = (parent as ParentNode | undefined)?.children;
      if (siblings && index !== undefined && index !== siblings.length - 1) {
        return;
      }
      const value = String((node as ValueNode).value ?? "");
      // A `]` run may follow an escaped bracket's identifier while it closes a bracket still
      // open: `[\[^1]]]` and `[^[[a#` / `\[^1]` register `1`, `\[^1]` alone does not.
      const match = /\^([A-Za-z0-9-]+)(\]*)$/u.exec(value);
      if (!match) return;
      const closers = match[2]!.length;
      const end = node.position.end.offset! - closers;
      const caret = end - match[0].length + closers;
      // An escaped caret (`\^a`) is a literal one.
      if (
        source.slice(caret, end) !==
          match[0].slice(0, match[0].length - closers) ||
        source[caret - 1] === "\\"
      )
        return;
      const before = value[match.index - 1];
      const startsText = match.index === 0;
      const escaped =
        !startsText &&
        source[caret - 2] === "\\" &&
        source[caret - 1] === before &&
        /[!-/:-@[-`{-~]/u.test(before ?? "");
      if (
        closers > 0 &&
        !(
          escaped &&
          before === "[" &&
          bracketStillOpen(source, from, caret - 2, child)
        )
      ) {
        return;
      }
      if (!(startsText || escaped || (before && /\s/u.test(before)))) return;
      if (
        startsText &&
        child.type === "paragraph" &&
        source.slice(lineStart, caret).trim() === "" &&
        caret === node.position.start.offset &&
        caret === child.position!.start.offset
      ) {
        return;
      }
      id = { name: match[1]!, index: caret - lineStart };
    });
    if (!id) continue;
    // An identifier inside a NESTED list item names that item, not the root block.
    // Probed, because one corpus case could not say whether it was a rule or an outlier:
    //
    //   `- a` / `  - b` / `    ^id`  ->  id@1:2-2:7   the nested item
    //   `- a` / `  - b ^id`          ->  id@1:2-1:9   the nested item
    //   `- a` / blank / `  ^id`      ->  id@0:0-2:5   root: the OUTER item is not nested
    //   `> - a` / `> - b ^id`        ->  id@0:0-1:9   root: a sibling item is not nested
    //
    // The column is the parent's content column, the same one `listItems` projects, which
    // is why matching the identifier's span against raw tree nodes found nothing and made
    // this look like an outlier: 64 of 68 entries name a root child and NONE names an
    // inner node at its own tree column.
    let span = `${atOffset(lineStart)}-${atPoint(child.position!.end)}`;
    if (child.type === "list") {
      // The marker scan is inlined because `itemContentColumn` is declared below this
      // pass, and hoisting it would reorder a file the rest of which reads top-down.
      const contentColumnOf = (host: Node): number | undefined => {
        const from = host.position?.start?.offset;
        if (from === undefined) return undefined;
        const bol = lineStarts[host.position!.start.line - 1] ?? 0;
        const nl = source.indexOf("\n", from);
        const text = source.slice(bol, nl === -1 ? undefined : nl);
        const opener = /^[ \t]*(?:>[ \t]?)*(?:[-*+]|\d{1,9}[.)])[ \t]*/u.exec(
          text,
        );
        return opener ? opener[0].length : undefined;
      };
      // The identifier's own line, not the child's first one. `lineStart` is where the
      // block begins and `id.index` is an offset into its whole text, so using the former
      // alone made this pass INERT -- it compared the list's opening line against every
      // item's range and matched the outer item every time.
      const idOffset = lineStart + id.index;
      let line = 0;
      for (let at = 0; at < lineStarts.length; at++) {
        if (lineStarts[at]! <= idOffset) line = at;
        else break;
      }
      let found: { item: Node; column: number } | undefined;
      visit(child, "list", (inner: Node, _i, host) => {
        if ((host as Node | null)?.type !== "listItem") return;
        for (const item of (inner as ParentNode).children) {
          const at = item.position;
          if (!at || at.start.line - 1 > line || at.end.line - 1 < line)
            continue;
          const column = contentColumnOf(host as Node);
          if (column !== undefined) found = { item, column };
        }
      });
      if (found) {
        span = `${found.item.position!.start.line - 1}:${found.column}-${atPoint(found.item.position!.end)}`;
      }
    }
    const idAt = lineStart + id.index;
    if (registered.some(([from, to]) => from <= idAt && idAt <= to)) continue;
    blocks.push(`${id.name}@${span}`);
  }

  // A repeated block identifier: the LAST one wins. `x ^b` / '' / `y ^b` registers only
  // `b@2:0-2:4`, which is the same rule already measured for a duplicate footnote
  // definition -- the earlier one's content is never indexed.
  //
  // THIN EVIDENCE, stated here because the corpus cannot adjudicate it: exactly one case
  // holds a repeated identifier and there are no controls. Obsidian is unambiguous on
  // that one, and the footnote-definition precedent is what makes it a rule rather than a
  // fit, but a second shape would be worth recording if one turns up.
  const lastBlock = new Map<string, string>();
  for (const entry of blocks) {
    const name = /^(.*)@\d+:\d+-\d+:\d+$/u.exec(entry)?.[1];
    if (name !== undefined) lastBlock.set(name, entry);
  }
  blocks.length = 0;
  blocks.push(...lastBlock.values());

  /**
   * List items, as `listItems` reports them.
   *
   * `parent` is a real line number for a nested item -- its parent's -- and
   * the negative of the line its list begins on for a root item, with a list
   * on line 0 reported as -1 rather than -0. Seven probes agree, including one
   * list starting on line 2 reported as -2.
   *
   * `task` is the character between the brackets rather than a boolean, so a
   * custom marker survives; an item that is not a task has none.
   */
  const listItems: string[] = [];
  // An item's span covers its own content only: `- a` over `  - b` ends at the
  // `a`, not after the nested list, so the end comes from the last child that
  // is not itself a list.
  //
  // A blank or space-only line separating the item from the NEXT ITEM OF THE SAME LIST
  // extends it to the start of that line: `-` / '' / `- b` ends at 1:0, and so does
  // `- a` / ' ' / `- b`, while `- a` / `- b` ends at the `a` because no blank intervenes.
  //
  // The sibling is the trigger, not the blank. Testing "a blank with anything after it"
  // instead takes this ceiling 64 -> 97, because `- a` / '' / `para` has a blank and a
  // following BLOCK, and a following block does not move the end. `-  ` / ' ' has no
  // sibling either, which is why it stays at 0:3 with a blank line beneath it.
  const blankBefore = (line: number): number | undefined => {
    const from = lineStarts[line];
    if (from === undefined) return undefined;
    const to = lineStarts[line + 1] ?? source.length;
    return source.slice(from, to).trim() === "" ? from : undefined;
  };
  const itemEnd = (item: Node, hasSibling: boolean) => {
    const children = (item as unknown as { children: Node[] }).children;
    let base = item.position!.end;
    for (let index = children.length - 1; index >= 0; index--) {
      const child = children[index]!;
      if (child.type !== "list" && child.position) {
        base = child.position.end;
        break;
      }
    }
    // The blank-line end belongs to a SINGLE-LINE item only. Measured on both sides by
    // dumping which ids need this branch and which want the content end:
    //
    //   needs the blank line   `- foo` / blank / `- bar` ends at 1:0, and 7 more -- every
    //                          one an item whose content is one line
    //   wants content end      `- a` / blank / `  b` ends at 2:3, `- $$` / `  x` at 1:3,
    //                          `-   foo` / blank / `    notcode` at 2:11 -- every one an
    //                          item spanning several lines
    //
    // Removing the branch outright costs 14 -> 17, which is what kept it unconditional;
    // the line count is what separates the two groups, and `base` already carries it.
    // An EMPTY item that remark-parse 8 ends at the start of a later line has already been
    // given Obsidian's end -- `*` / blank / `* c` is `1:0-2:0` on both -- which is what the
    // blank-line rule below rebuilds for micromark's tree.
    if (
      children.length === 0 &&
      item.position!.end.column === 1 &&
      item.position!.end.line > item.position!.start.line
    ) {
      return item.position!.end;
    }
    // A whitespace line the item's own reader took in, as wide as its content column or wider,
    // is the item's: remark-parse 8 ends the item past it, and so does the cache (`- a` / `··`
    // is `0:0-1:2`, `- a` / `⇥` `0:0-1:1`, `- a` / `··` / `- b` `0:0-1:2`; a line narrower
    // than the column is not taken, `- a` / `·` is `0:0-0:3`). Asked of 1.15.0 through the
    // live differential, its largest `listItems` family. Not where the item ends in a nested
    // list (`- a` / `··- b` / `····` ends `a` at `0:3`), and not at a line start, which the
    // rules below decide.
    const end = item.position!.end;
    if (
      children.at(-1)?.type !== "list" &&
      end.offset !== undefined &&
      base.offset !== undefined &&
      end.offset > base.offset &&
      // Quote markers too, the only text outside every node there (`> - a` / `>···`).
      /^[\s>]*$/u.test(source.slice(base.offset, end.offset)) &&
      // At a line start only before a sibling and over a line holding whitespace
      // (`- a` / `··` / blank / `- b` is `0:0-2:0`): over blank lines alone the rules below
      // decide (`- a` / blank / `··b` / blank / `- c` ends at the `b`).
      // Or over blank lines where the item holds one paragraph, fence or quote (`-` / `a` / blank / `-`
      // and `- a` / `··b` / blank / `- c` are `…-2:0`; 13 seeds of the live differential). Not
      // a table, which ends at its last row (`0. [ ] ||` / `|-|` / blank / `0.`). With two blocks it ends at the last (`- a` / blank / `··b` / blank / `- c`
      // ends at the `b`), which the rules below give.
      (end.column > 1 ||
        (hasSibling &&
          (/[ \t]/u.test(source.slice(base.offset, end.offset)) ||
            (children.length === 1 &&
              (children[0]!.type === "paragraph" ||
                children[0]!.type === "code" ||
                children[0]!.type === "blockquote")))))
    ) {
      return end;
    }
    const oneLine = base.line === item.position!.start.line;
    const blank = hasSibling && oneLine ? blankBefore(base.line) : undefined;
    if (blank !== undefined) {
      return { line: base.line + 1, column: 1, offset: blank };
    }
    // Otherwise the end is the item's last CONTENT character. mdast lets a construct
    // that outlives its item push the end onto the next line -- `- $$y` ends at 1:0 here
    // and 0:5 in Obsidian, and `- a` / `    %%` / `    b` ends at 3:0 against 2:5.
    //
    // Scoped to this fallback deliberately. Of the entries whose end we report at column
    // 0, nine agree with Obsidian and nineteen do not, so clamping all of them would fix
    // 19 and break 9 -- and the nine are exactly the blank-separated ones returned above,
    // where column 0 is the right answer.
    let at = base.offset;
    if (at === undefined) return base;
    while (at > 0 && (source[at - 1] === "\n" || source[at - 1] === "\r"))
      at -= 1;
    if (at === base.offset) return base;
    const line = source.lastIndexOf("\n", at - 1) + 1;
    return { line: base.line - 1, column: at - line + 1, offset: at };
  };
  /**
   * The column an item's own content starts at, past its marker and the whole separator.
   *
   * The separator run matters: `1.  foo` puts content at column 4, not 3, and getting
   * that wrong is what made an earlier measurement of this rule look inconsistent.
   */
  const itemContentColumn = (item: Node): number | undefined => {
    const from = item.position?.start?.offset;
    if (from === undefined) return undefined;
    const bol = lineStarts[item.position!.start.line - 1] ?? 0;
    const nl = source.indexOf("\n", from);
    const line = source.slice(bol, nl === -1 ? undefined : nl);
    // A quote prefix is stepped over, or an item inside one has no content column at all
    // and its child falls back to the bracket. `> - a` over `>    - b` is 1:4 to Obsidian,
    // which is `> - `; the 3-space spelling already matched at 1:4 for the same reason,
    // and that pair is what shows the parent's content column explains both indents.
    const opener = /^[ \t]*(?:>[ \t]?)*(?:[-*+]|\d{1,9}[.)])[ \t]*/u.exec(line);
    return opener ? opener[0].length : undefined;
  };

  // A NESTED item reports its PARENT'S content column, not its own marker's.
  // `- Item one` over `    - Nested item` is `1:2` with the marker at column 4.
  //
  // Measured on both sides rather than inferred, which an earlier attempt at this did
  // not do: of the 44 nested entries Obsidian reports, 37 have the start equal to the
  // parent's content column. All 7 exceptions are accounted for and excluded here --
  // 4 are a same-line task re-parse (`- [ ] 1.`, where Obsidian reports the marker
  // column 6 and not the parent's 2) and 2 are tab-indented, where the column is counted
  // in characters. The seventh was this function's own separator bug, now fixed.
  const walkList = (
    list: Node,
    parent: number,
    hostColumn?: number,
    /** A list inside a footnote definition starts at its own column, with no root clamp. */
    inDefinition = false,
  ): void => {
    const kids = (list as unknown as { children: Node[] }).children;
    for (const [at, item] of kids.entries()) {
      if (item.type !== "listItem" || !item.position) continue;
      const hasSibling = at + 1 < kids.length;
      // A checkbox that ends its line is not a task: `- [ ]` over `![[*` reports the plain
      // marker `-`, not `" "`. Measured on both sides of the predicate rather than inferred
      // -- all 5 corpus entries whose line ends right after the checkbox report a plain
      // marker, and of the 86 with content after it, 76 report a task. Whitespace after the
      // box is enough, though: `- [ ] ` and `- [ ]\t` are tasks (live differential, 1.15.0).
      const itemLineEnd = source.indexOf("\n", item.position.start.offset!);
      const itemLine = source.slice(
        item.position.start.offset!,
        itemLineEnd === -1 ? undefined : itemLineEnd,
      );
      // The box character may not be `[`, or a wikilink reads as a task: `1. [[]]`
      // captures `[` from `[[]` and Obsidian reports the plain marker `-`.
      //
      // And the box must be FOLLOWED by whitespace, which is the same requirement seen
      // from the other side: `- [ ]` with its line ending there is not a task, and
      // `- [ ]x` with no separator is not one either -- Obsidian reports `-` for both.
      // So a task is a box delimited on both sides, not merely a bracket pair.
      //
      // The box holds ONE UTF-16 unit that is not a line terminator, which is `.` without
      // the `u` flag: asked of the app, `- [[] x` is a task with `[`, a tab or U+0085 is one,
      // and an astral character such as an emoji, U+2029 or two spaces is not. The `[`
      // exclusion this used to carry is the trailing-whitespace rule's job: `1. [[]]` is
      // no task because `]` follows the box. (Found by `fuzz/charclass-sweep.ts`.)
      // After any indent the item's span starts at: ` 1. [x] ` is a task (live differential).
      const marker = /^[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]*\[.\]$/.test(itemLine)
        ? null
        : /^[ \t]*(?:[-*+]|\d{1,9}[.)])\s*\[(.)\](?=[ \t])/.exec(
            source.slice(item.position.start.offset!),
          );
      // A ROOT item takes the same line-start clamp `sections` and `headings` already
      // use: an item indented one to three spaces begins at column 0, so ` - a` is
      // `0:0` and not `0:1`. 19 of the 31 remaining divergences on this key are that,
      // tab-indented ones included (`  - foo` is `0:0` against our `0:2`).
      //
      // A NESTED item keeps the parent's content column instead, which is a separate
      // measured rule and must not be clamped to zero.
      // A TAB-indented item begins just past its tab run, which four cases now agree on
      // and two of them were long-standing divergences: `- parent` / `\t- child` and
      // `- a` / `\t - b` are both 1:1, as are `- [ ] parent` / `\t- [ ] child` and
      // ` - foo` / `   - bar` / `\t - baz`. So a tab contributes ONE column however many
      // spaces follow it, and the line-start clamp -- which reports 0 -- is wrong here.
      //
      // Only a run of one is measured: `- a` / `\t\t- b` reports no second item at all, so
      // two tabs stop being an item rather than moving the column.
      const bol = lineStarts[item.position.start.line - 1] ?? 0;
      // Only where the marker follows that run, spaces aside: in `-` / `⇥>- a` the item sits in a
      // quote the tab opens, and starts at its own column (`1:2`; live differential, 1.15.0).
      const tabMatch = /^\t+/u.exec(source.slice(bol));
      const tabRun =
        tabMatch &&
        !/[^ ]/u.test(
          source.slice(bol + tabMatch[0].length, item.position.start.offset!),
        )
          ? tabMatch[0].length
          : undefined;
      // A quote-content-column clamp is REFUTED at 15 -> 25. `> - a` / `>  - b` reports
      // the second item at 1:2, which is `> ` and reads exactly like the root clamp where
      // one to three spaces give 0 -- but applying it to every quoted item indented past
      // its prefix moves 10 that agree at the marker today. So the quote prefix is not a
      // clamping context the way the start of a line is, and this one case wants its own
      // evidence rather than the analogy.
      const startAt = inDefinition
        ? atPoint(item.position.start)
        : tabRun !== undefined
          ? `${item.position.start.line - 1}:${tabRun}`
          : hostColumn === undefined
            ? sectionStart(item.position.start)
            : `${item.position.start.line - 1}:${hostColumn}`;
      listItems.push(
        `${marker ? JSON.stringify(marker[1]) : "-"}|parent:${parent}@${startAt}-${atPoint(itemEnd(item, hasSibling))}`,
      );
      const own = item.position.start.line - 1;
      for (const nested of (item as unknown as { children: Node[] }).children) {
        if (nested.type !== "list") continue;
        // `*\t*\t*` is three items all on line 0 and Obsidian reports `parent:-1` for
        // all three, where tree nesting would make the last two children of the first.
        // The legacy arbiter nests it exactly as we do, three levels deep.
        //
        // The ORIGINAL EXPLANATION FOR THIS IS REFUTED and the rule is kept only because
        // it measures better. It said `parent` is a line number so nesting within one
        // line cannot be expressed -- but `- [ ] 1.` is the same shape in our tree,
        // `listItem@0:0 > list@0:6 > listItem@0:6`, and Obsidian reports `parent:0` for
        // the inner one. A same-line parent on line 0 IS expressible, so the field is not
        // the constraint.
        //
        // So the discriminator is unknown and these two cases contradict each other on
        // identical structure. Obsidian's own parse is probably flat for `*\t*\t*` and
        // nested for `- [ ] 1.`, which this projection cannot see. Keeping the rule costs
        // 4 cases (`task/reparse-ordered`, `-paren`, `-bullet`,
        // `probe/straddle-fold/task-r*`, all of them `- [ ] <marker>`) and closes 5, so it
        // stays until probes settle which side is which -- not because it is understood.
        const at = nested.position?.start?.line;
        // A same-line child nests only when the parent is a TASK, which probing settled:
        // `- [x] 1.` and `1. [ ] 2.` both report the child as `parent:0`, while `*\t*`
        // reports both items at the root. The checkbox is the discriminator -- the
        // reading view re-parses a task's content into a nested list and reports that
        // nesting, where an ordinary same-line split is left flat.
        const onOwnLine = at !== undefined && at - 1 === own;
        // The PARENT value and the START column answer the same-line case differently.
        // A task's child NESTS -- `- [ ] 1.` is `parent:0` -- while still reporting its
        // OWN marker column, `0:6` and not the parent's content column 2.
        const sameLine = onOwnLine && marker === null;
        // Excluded: a same-line child reports its own marker column, and a tab-indented
        // one is counted in characters rather than columns.
        const firstKid = (nested as unknown as { children?: Node[] })
          .children?.[0];
        const kidFrom = firstKid?.position?.start?.offset;
        const kidBol =
          kidFrom === undefined
            ? undefined
            : (lineStarts[firstKid!.position!.start.line - 1] ?? 0);
        const tabbed =
          kidFrom !== undefined &&
          kidBol !== undefined &&
          source.slice(kidBol, kidFrom).includes("\t");
        // A nested list does NOT nest when its parent item carries content after it.
        // PROBED AND CERTAIN as a fact, and three predicates for it are refuted:
        //
        //   the item has a child at or after the nested list's end   19 -> 21
        //   ...and a blank line separates them                       15 -> 16
        //   ...and that child is not itself a list                   15 -> 16
        //
        // Each fixes the same 3 rows -- `probe/nest-parent/blank-then-indented`,
        // `commonmark/lists/325` and `document/tab-indentation`, all of them a nested item
        // followed by a blank line and a block still inside the parent -- and breaks 4
        // others, so the trailing content is not what Obsidian is keying on. The control
        // probe pins the fact down: `- a` / `  - b` / blank / `c` puts the paragraph at
        // ROOT and reports `parent:0`, so moving that one line changes the answer.
        //
        // Three strikes, so this stops here rather than taking a fourth guess. What it
        // wants is a probe varying the TRAILING BLOCK's kind and indent against a fixed
        // nested list, which is the axis none of the three predicates could see.
        // A nested list does not nest when its own parent ITEM carries a further block
        // after it behind a blank line. Probed on the axis three earlier predicates
        // missed, and the answer is the trailing block's INDENT, not its kind:
        //
        //   `- a` / `  - b` / blank / `  c`      indent 2  ->  parent:-1
        //   `- a` / `  - b` / blank / `  # c`    indent 2  ->  parent:-1
        //   `- a` / `  - b` / blank / `  > c`    indent 2  ->  parent:-1
        //   `- a` / `  - b` / blank / `    c`    indent 4  ->  parent:0
        //   `- a` / `  - b` / `  c`   (no blank) indent 2  ->  parent:0
        //
        // Paragraph, heading, quote and fence all un-nest at indent 2, so the kind is
        // irrelevant -- and mdast already draws the line in the right place, since an
        // indent-4 block becomes a child of `- b` while an indent-2 one is a sibling of
        // the nested list inside the outer item. So the test is simply whether THIS ITEM
        // has a later child, and the earlier attempts read the LIST's children (the
        // sibling items) rather than the item's own, which is why they measured as
        // refutations without ever exercising the rule.
        const nestedEnd = nested.position?.end?.offset;
        const unnested =
          nestedEnd !== undefined &&
          ((item as ParentNode).children ?? []).some((sibling) => {
            const from = sibling.position?.start?.offset;
            if (from === undefined || from < nestedEnd) return false;
            return /\n[ \t>]*\n/u.test(source.slice(nestedEnd, from));
          });
        // The un-nested VALUE is `-(the nested list's own line)`, which is the same
        // convention a root list uses -- not the parent item's line. The two coincide
        // whenever the nested list sits on the line after its item, which is every case
        // that drove the rule, so `-own` read as correct. A blank line BEFORE the nested
        // list separates them: `- a` / blank / `  - b` / blank / `  c` reports
        // `parent:-2`, and the nested list is on line 2 while the item is on line 0.
        const nestedLine = (nested.position?.start?.line ?? 1) - 1;
        walkList(
          nested,
          sameLine || unnested ? (nestedLine === 0 ? -1 : -nestedLine) : own,
          onOwnLine || tabbed ? undefined : itemContentColumn(item),
        );
      }
    }
  };
  // A `%%` comment hides its body, so nothing inside one is indexed. The `links`,
  // `tags` and `blocks` collectors above already `return SKIP` on a `comment`; this walk
  // is a separate pass and counted them -- `%%` / `- [ ] Hidden` reported two items where
  // Obsidian reports none. Collected as a set because `visit` reaches a list directly
  // rather than descending to it, so there is no ancestor chain to test here.
  const inComment = new Set<Node>();
  visit(tree, "comment", (node: Node) => {
    visit(node, (inner: Node) => {
      inComment.add(inner);
    });
  });

  // Any list that is not itself inside an item, so a list in a blockquote is
  // reached too -- looking only at the document's own children reported nothing
  // at all for `> - a`.
  visit(tree, "list", (node: Node, _index, parent) => {
    if ((parent as Node | null)?.type === "listItem") return;
    if (inComment.has(node)) return;
    if (!node.position) return;
    // A list inside a footnote definition is indexed as a root list, `parent` the negative of
    // its own line: `[^1]: a` / `····- b` is `-|parent:-1@1:4-1:7` (live differential,
    // 1.15.0; 69 of 3,000 `mutant` seeds). This collector skipped any list on a line after
    // its definition's, for a micromark-era pass that left a folded `2.` list behind; under
    // remark-parse 8 `[^1]: body` / `2. item` holds no list at all.
    const line = node.position.start.line - 1;
    walkList(
      node,
      line === 0 ? -1 : -line,
      undefined,
      (parent as Node | null)?.type === "footnoteDefinition",
    );
  });

  const yaml = tree.children.find((child) => child.type === "yaml");
  const frontmatterPosition =
    yaml?.position &&
    yaml.position.start.offset !== undefined &&
    parsesAsMapping(String((yaml as unknown as { value: unknown }).value))
      ? spanOf(yaml)
      : undefined;

  // Obsidian's own answer for link reference definitions, which was RECORDED on every case
  // from the first run and never compared. `referenceLinks` sits in `computeMetadataAsync`'s
  // output beside `sections` and `listItems`, the recorder has always stored it, and
  // `compute.test.ts`'s `KEYS` list simply did not name it -- so 111 non-empty answers about
  // a construct family these notes call hard were dormant in the goldens.
  //
  // Measured before being wired in: 110 of 111 agreed already, and the two that disagreed
  // either way settled the rule rather than needing a clamp here.
  // `commonmark/link-reference-definitions/193` indents a definition three spaces and is
  // reported at column 0; `commonmark/lists/317` puts one inside a list item and is reported
  // at column 2, the item's content column. That is `definitionColumnTransform`'s rule
  // exactly -- `min(indent, hostContentColumn)` -- which had only ever visited
  // `footnoteDefinition`. Extending it to `definition` is the fix, so this projection reads
  // the tree straight and clamps nothing.
  const referenceLinks: string[] = [];
  visit(tree, "definition", (node: Node) => {
    const at = node.position;
    if (!at?.start || !at.end) return;
    const url = (node as unknown as { url?: string }).url ?? "";
    referenceLinks.push(`${url}@${atPoint(at.start)}-${atPoint(at.end)}`);
  });

  return {
    footnotes,
    footnoteRefs,
    headings,
    sections,
    links,
    embeds,
    tags,
    blocks,
    listItems,
    referenceLinks,
    ...(frontmatterPosition === undefined ? {} : { frontmatterPosition }),
  };
}
