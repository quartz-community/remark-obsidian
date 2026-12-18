/**
 * PROTOTYPE: remark-parse 8's tree, reshaped to this package's public node types.
 *
 * Positions are never invented: every node keeps the position the rp8 reader gave it, except
 * that a block's end at column 1 of a later line is pulled back to the end of the line before,
 * which is where mdast places a block's end.
 */
import type { Root } from "mdast";
import { decodeString } from "micromark-util-decode-string";
import { normalizeIdentifier } from "micromark-util-normalize-identifier";

import { countByteOrderMark } from "../lib/byte-order-mark.js";
import { calloutTypeParts } from "../lib/callout-type.js";
import { edgeRun } from "../lib/edge-run.js";
import { calloutMarkerTransform } from "../lib/callout-marker.js";
import { mathDisplayTransform } from "../lib/math-display.js";
import {
  beforeAlias,
  dropClosingBackslash,
  resolveTarget,
  whitespaceTarget,
  spelledTarget,
} from "../lib/wikilink-target.js";
import {
  parse8WithOffsets,
  type Features,
  type Node8,
  type Point8,
} from "./reader.js";

/** The plugin options the remark-parse 8 path honours; each maps onto a reader or a step here. */
export interface LegacyOptions extends Features {
  keepComments: boolean;
  parseComments: boolean;
  lineOffsets: boolean;
  bareFootnoteRefs: boolean;
  inertFootnoteRefs: boolean;
  keepUndefinedReferences: boolean;
  bomOffsets: boolean;
}

/** All on: what `legacy` reads with unless told otherwise. */
export const legacyDefaults: LegacyOptions = {
  wikilinks: true,
  highlights: true,
  comments: true,
  tags: true,
  customTaskChars: true,
  math: true,
  frontmatter: true,
  keepComments: true,
  parseComments: true,
  lineOffsets: true,
  bareFootnoteRefs: true,
  inlineFootnotes: true,
  callouts: true,
  positionedBreaks: true,
  bomOffsets: false,
  readsPastEnd: false,
  keepUndefinedReferences: false,
  inertFootnoteRefs: false,
};

interface Context {
  doc: string;
  definitions: Set<string>;
  footnotes: Set<string>;
  options: LegacyOptions;
}

/**
 * A label as `mdast-util-from-markdown` reports it: escapes and character references decoded.
 * remark-parse 8 keeps the raw source, which the writer then escapes again on every pass --
 * `[ref\\[]` grew a backslash pair per format. The identifier is still made from the raw text.
 */
const decodeLabel = (label: unknown): unknown =>
  typeof label === "string" ? decodeString(label) : label;

// Any whitespace, as remark-parse 8 collapses it (`collapse-white-space`, `\s+`): `[` / `·]` names
// the definition `[⍽` / `·]: /uri` (a no-break space; recorded, 1.15.0; the nightly `pool` sweep,
// 2026-12-14).
const fold = (label: string): string =>
  label.replace(/\s+/gu, " ").toLowerCase().toUpperCase().toLowerCase();

function collectDefinitions(
  node: Node8,
  links: Set<string>,
  footnotes: Set<string>,
): void {
  if (node.type === "definition")
    links.add(fold(String(node.label ?? node.identifier)));
  if (node.type === "footnoteDefinition")
    footnotes.add(String(node.identifier));
  for (const child of node.children ?? [])
    collectDefinitions(child, links, footnotes);
}

/** Adjacent text nodes, as one: the reverts above leave runs a tokenizer would have merged. */
function mergeText(node: Node8): void {
  if (!node.children) return;
  const out: Node8[] = [];
  for (const child of node.children) {
    mergeText(child);
    const prev = out[out.length - 1];
    if (
      prev?.type === "text" &&
      child.type === "text" &&
      prev.position.end.offset === child.position.start.offset
    ) {
      prev.value = String(prev.value) + String(child.value);
      prev.position = { start: prev.position.start, end: child.position.end };
    } else out.push(child);
  }
  node.children = out;
}

function pointAt(doc: string, offset: number): Point8 {
  const bol = doc.lastIndexOf("\n", offset - 1) + 1;
  let line = 1;
  for (
    let at = doc.indexOf("\n");
    at !== -1 && at < offset;
    at = doc.indexOf("\n", at + 1)
  ) {
    line++;
  }
  return { line, column: offset - bol + 1, offset };
}

function pullBack(node: Node8, doc: string): void {
  const { start, end } = node.position;
  if (end.column === 1 && end.line > start.line && end.offset > start.offset) {
    node.position.end = pointAt(doc, end.offset - 1);
  }
}

function at(node: Node8): { start: Point8; end: Point8 } {
  const { start, end } = node.position;
  return {
    start: { line: start.line, column: start.column, offset: start.offset },
    end: { line: end.line, column: end.column, offset: end.offset },
  };
}

function text(doc: string, from: number, to: number): Node8 {
  return {
    type: "text",
    value: doc.slice(from, to),
    position: { start: pointAt(doc, from), end: pointAt(doc, to) },
  };
}

/**
 * A text sliced from the source over lines, less what its containers take from each line after
 * the first: remark-parse 8 records the column each such line's content starts at
 * (`position.indent`, 1-based). An undefined `>![` / `>]` reverts to the text `![` / `]` in
 * Obsidian, where the raw slice kept the `>` (recorded, 1.15.0; the nightly sharded sweep,
 * 2026-12-19).
 */
function unprefixed(node: Node8, indent: readonly number[] | undefined): Node8 {
  const value = String(node.value);
  if (!indent?.length || !/[\r\n]/u.test(value)) return node;
  let line = 0;
  const out = value.replace(
    /(\r\n?|\n)([^\r\n]*)/gu,
    (_, ending: string, rest: string) => {
      const drop = Math.max(0, (indent[line++] ?? 1) - 1);
      return ending + rest.slice(Math.min(drop, rest.length));
    },
  );
  return { ...node, value: out };
}

// No backslash is unescaped in a wikilink. Obsidian keeps one before `]` (`[[a\]b]]` links to
// `a\]b`) and before `#` too: `[[a#b\#c]]` links to `a` under `b\#c` and displays `a > b\ > c`,
// the display still splitting at every `#` (recorded live, 1.15.0; the nightly `wide` sweep,
// 2026-12-13). A trailing backslash, `[[a\]]]`, is the one it drops, handled below.

/**
 * `[[path#heading|alias]]`, split as `syntax/wikilink.ts` splits it and finished as
 * `wikilinkFromMarkdown` finishes it. Inside a wikilink a backslash is an ordinary character:
 * an escaped `|` or `#` splits anyway, and a LEADING `|` is part of the path (`[[|b]]`).
 */
function wikilink(raw: string): { type: "wikilink"; [key: string]: unknown } {
  const embedded = raw.startsWith("!");
  const inner = raw.slice(embedded ? 3 : 2, -2);
  // A body opening with `|` holds no alias: no `|` splits it, while a `#` still opens the
  // heading, which runs to the closer (`[[||b]]` links to `||b`, `[[|a#b|c]]` to `|a` under
  // `b|c`; recorded, 1.15.0).
  const pipeLed = inner.startsWith("|");
  let split = -1;
  for (let i = 0; i < inner.length; i++) {
    if (inner[i] === "#" || (inner[i] === "|" && !pipeLed)) {
      split = i;
      break;
    }
  }
  const parts = { path: !inner.startsWith("#"), heading: false, alias: false };
  const node = { path: inner, heading: "", alias: "" };
  if (split !== -1) {
    node.path = inner.slice(0, split);
    if (inner[split] === "#") {
      parts.heading = true;
      const pipe = pipeLed ? -1 : inner.indexOf("|", split + 1);
      node.heading = inner.slice(split + 1, pipe === -1 ? undefined : pipe);
      if (pipe !== -1) {
        parts.alias = true;
        node.alias = inner.slice(pipe + 1);
      }
    } else {
      parts.alias = true;
      node.alias = inner.slice(split + 1);
    }
  }
  // A target of whitespace alone: the trimmed body reads as the whole wikilink, its leading `|`
  // part of the path (`[[ |a#b]]` links to `|a`, heading `b`).
  if (parts.alias && whitespaceTarget(node.path, parts.heading)) {
    return wikilink(`${embedded ? "!" : ""}[[${inner.trim()}]]`);
  }
  const order = (["path", "heading", "alias"] as const).filter((k) => parts[k]);
  const first = order[0];
  const last = order[order.length - 1];
  // Only the path opens the body: with none, the heading keeps its leading whitespace
  // (`[[# h]]` links to the heading ` h`; recorded, 1.15.0).
  if (first === "path") node[first] = node[first].trimStart();
  if (last) node[last] = node[last].trimEnd();
  const written = node.path;
  const writtenHeading = node.heading;
  // Resolved NFC, as Obsidian resolves it: `[[cafe\u0301]]` links to `caf\u00e9`, and `a#cafe\u0301` to
  // the composed heading. Only the resolved parts: `value` keeps what the author typed.
  node.path = resolveTarget(node.path);
  node.heading = resolveTarget(node.heading);
  if (parts.alias) {
    if (parts.heading) node.heading = beforeAlias(node.heading);
    else node.path = beforeAlias(node.path);
  }
  let spelled = spelledTarget(written, writtenHeading, node);
  const resolved = parts.heading ? "heading" : parts.path ? "path" : undefined;
  let stripped: "path" | "heading" | undefined;
  if (resolved && node[resolved].endsWith("\\")) {
    const kept = node[resolved].slice(0, -1);
    node[resolved] = dropClosingBackslash(node[resolved]);
    stripped = resolved;
    // The whitespace dropped with it is the author's too, kept for the writer.
    if (kept !== node[resolved] && !parts.alias) {
      const key = resolved === "path" ? "spelledPath" : "spelledHeading";
      spelled = {
        ...spelled,
        [key]: resolved === "path" ? written : writtenHeading,
      };
    }
  }
  // An alias is displayed without its leading whitespace: `x[[l| y]]` and `x[[l|⇥·y]]` display
  // `y` (recorded, 1.15.0; the nightly `pool` sweep, 2026-12-13).
  const value = embedded
    ? node.path
    : parts.alias
      ? node.alias.trimStart()
      : // With no path the heading's leading whitespace, which it keeps, is not displayed:
        // `[[#⇥blk\]]` displays `blk\` (recorded, 1.15.0).
        [
          written,
          ...(written === ""
            ? writtenHeading.trimStart()
            : writtenHeading
          ).split("#"),
        ]
          .filter(Boolean)
          .join(" > ");
  return {
    type: "wikilink",
    value,
    embedded,
    ...node,
    // Kept for the writer, which builds from the parts (see `mdast/wikilink.ts`).
    // Only before `]]`, not before an alias's `|`, which is a cell's pipe escape.
    ...(stripped && !parts.alias
      ? { data: { strippedBackslash: stripped, ...spelled } }
      : spelled
        ? { data: spelled }
        : {}),
  };
}

const MATH_DISPLAY = (value: string) => ({
  hName: "pre",
  hChildren: [
    {
      type: "element",
      tagName: "code",
      properties: { className: ["language-math", "math-display"] },
      children: [{ type: "text", value }],
    },
  ],
});

const MATH_INLINE = (value: string) => ({
  hName: "code",
  hProperties: { className: ["language-math", "math-inline"] },
  hChildren: [{ type: "text", value }],
});

/**
 * `convert` over a whole tree, children first, on an explicit stack. A nested list costs two
 * levels per nesting, and recursing here ran out of stack before the reader did. A comment's
 * children are skipped when `convert` would drop them.
 */
function convertTree(root: Node8, ctx: Context): Node8 {
  const { keepComments, parseComments } = ctx.options;
  const stack = [{ node: root, inNote: false, next: 0, kids: [] as Node8[] }];
  for (;;) {
    const top = stack[stack.length - 1]!;
    const { node, inNote } = top;
    const child =
      node.type !== "percentComment" || (keepComments && parseComments)
        ? node.children?.[top.next++]
        : undefined;
    if (child) {
      const under = inNote || node.type === "footnote";
      stack.push({ node: child, inNote: under, next: 0, kids: [] });
      continue;
    }
    stack.pop();
    let made = convert(node, ctx, inNote, top.kids);
    if (!keepComments && made.length === 1) made = edgeWhitespace(node, made);
    const parent = stack[stack.length - 1];
    if (!parent) return made[0]!;
    parent.kids.push(...made);
  }
}

/**
 * Whitespace a dropped comment leaves opening or closing a paragraph or heading renders nothing,
 * and the writer encodes it, which holds off what follows (`# %%%%⇥#a` was written `# &#x9;#a`,
 * no tag). Inside an inline wrapper it moves outside, since `==⇥a==` is no highlight (census
 * examples, `keepComments: false`). As `stripComments` does under `strict`.
 */
function edgeWhitespace(node: Node8, made: Node8[]): Node8[] {
  const block = node.type === "paragraph" || node.type === "heading";
  const original = node.children ?? [];
  const built = made[0]!;
  const kids = built.children;
  if ((!block && !EMPTIED.has(node.type)) || !kids || kids.length === 0)
    return made;
  // The run cut off, as a positioned text: its offsets are the source's, and
  // `normalizePointsTransform` rebuilds lines and columns from them.
  const cut = (side: "start" | "end"): Node8 | undefined => {
    const kid = side === "start" ? kids[0] : kids.at(-1);
    if (kid?.type !== "text" || typeof kid.value !== "string") return undefined;
    const run = edgeRun(kid.value, side);
    if (run === undefined || (run === kid.value && kids.length === 1))
      return undefined;
    // At a block's edge, as under `strict`: a text of whitespace alone, before a tag or not
    // after HTML. Elsewhere its encoding keeps the line from opening a block (`&#x9;~~~~a`).
    if (
      block &&
      (run !== kid.value ||
        (side === "start"
          ? kids[1]?.type !== "tag"
          : kids.at(-2)?.type === "html"))
    )
      return undefined;
    const { start, end } = kid.position;
    const from =
      side === "start"
        ? { ...start }
        : { ...end, offset: end.offset - run.length };
    const to = { ...from, offset: from.offset + run.length };
    if (run === kid.value) kids.splice(side === "start" ? 0 : -1, 1);
    else {
      kid.value =
        side === "start"
          ? kid.value.slice(run.length)
          : kid.value.slice(0, kid.value.length - run.length);
      kid.position =
        side === "start" ? { start: to, end } : { start, end: from };
    }
    return { type: "text", value: run, position: { start: from, end: to } };
  };
  const before =
    original[0]?.type === "percentComment" ? cut("start") : undefined;
  const after =
    original.length > 1 && original.at(-1)?.type === "percentComment"
      ? cut("end")
      : undefined;
  if (block) return made;
  // Moved outside the wrapper, the run has no place in the source, the wrapper's markers lying
  // between: it takes an empty span at the wrapper's edge, where it joins a text beside it.
  const at = (text: Node8, point: Point8): Node8 => ({
    type: "text",
    value: text.value,
    position: { start: { ...point }, end: { ...point } },
  });
  return [
    ...(before ? [at(before, built.position.start)] : []),
    built,
    ...(after ? [at(after, built.position.end)] : []),
  ];
}

/** The node types a dropped comment can leave empty. */
const EMPTIED = new Set([
  "paragraph",
  "emphasis",
  "strong",
  "delete",
  "highlight",
]);

/** Whether `node` holds a `%%` comment anywhere below it. */
function holdsComment(node: Node8): boolean {
  return (node.children ?? []).some(
    (child) => child.type === "percentComment" || holdsComment(child),
  );
}

function convert(
  node: Node8,
  ctx: Context,
  inNote: boolean,
  converted: Node8[],
): Node8[] {
  const { doc } = ctx;
  const position = at(node);
  const kids = () => converted;
  // A paragraph or inline wrapper that held only comments, which `keepComments: false` drops,
  // goes too: left empty it was a node no writing spells (`%%x%%` alone on a line, `*%%x%%*`;
  // found by drawing option sets per census seed). Not an empty one that held nothing:
  // remark-parse 8 reads `~~~~` as empty strikethrough.
  if (
    !ctx.options.keepComments &&
    EMPTIED.has(node.type) &&
    // Or holding only whitespace and line breaks between the comments (`%%%%` / `%%%%`,
    // `\` / `%%%%`): no writing spells that either (`pool` census seeds, drawn options).
    converted.every(
      (kid) =>
        kid.type === "break" ||
        (kid.type === "text" && /^\s*$/u.test(String(kid.value ?? ""))),
    ) &&
    (node.children?.length ?? 0) > 0 &&
    holdsComment(node)
  ) {
    return [];
  }

  switch (node.type) {
    case "footnoteReference":
      if (inNote && ctx.options.inertFootnoteRefs) {
        return [
          {
            type: "footnoteReference",
            identifier: node.identifier,
            label: node.label,
            data: { inert: true },
            position,
          },
        ];
      }
      // E3: nothing inside an inline footnote is a reference.
      // Without `bareFootnoteRefs`, a reference nothing defines stays literal, as in GFM.
      if (
        inNote ||
        (!ctx.options.bareFootnoteRefs &&
          !ctx.footnotes.has(String(node.identifier)))
      )
        return [text(doc, position.start.offset, position.end.offset)];
      return [
        {
          type: "footnoteReference",
          identifier: node.identifier,
          label: node.label,
          position,
        },
      ];
    case "footnoteDefinition": {
      pullBack(node, doc);
      return [
        {
          type: "footnoteDefinition",
          identifier: node.identifier,
          label: node.label,
          children: kids(),
          position: at(node),
        },
      ];
    }
    case "footnote":
      return [{ type: "footnote", children: kids(), position }];
    case "highlight": {
      // Continuation indent is not highlight text (`legacyHighlightQueue`'s `planBody`).
      const strip = (n: Node8): void => {
        if (n.type === "text")
          n.value = String(n.value).replace(/\n[ \t]+/gu, "\n");
        for (const child of n.children ?? []) strip(child);
      };
      const children = kids();
      children.forEach(strip);
      return [{ type: "highlight", children, position }];
    }
    case "percentComment": {
      if (!ctx.options.keepComments) return [];
      return [
        {
          type: "comment",
          // The body as the reader saw it, without container prefixes: `commentToMarkdown`
          // writes this back, and inside a quote the writer adds `> ` itself.
          value: String(node.body),
          data: { hName: "obsidian-comment", hChildren: [] },
          ...(ctx.options.parseComments ? { children: kids() } : {}),
          position,
        },
      ];
    }
    case "wikiLink":
      return [{ ...wikilink(String(node.value)), position }];
    case "yaml": {
      // The body between the fences, as `mdast-util-frontmatter` reports it.
      return [
        {
          type: "yaml",
          value: String(node.value).split("\n").slice(1, -1).join("\n"),
          position,
        },
      ];
    }
    case "math":
      return [
        {
          type: "math",
          value: node.value,
          meta: null,
          data: MATH_DISPLAY(String(node.value)),
          position,
        },
      ];
    case "inlineMath":
      return [
        {
          type: "inlineMath",
          value: node.value,
          data: MATH_INLINE(String(node.value)),
          position,
        },
      ];
    case "linkReference":
    case "imageReference": {
      const { type, label, referenceType, alt } = node;
      // Obsidian neither trims nor collapses a label (rule 18a), but folds case fully (`ẞ`/`SS`).
      const isDefined = ctx.definitions.has(fold(String(label)));
      const keep = ctx.options.keepUndefinedReferences;
      if (referenceType !== "full" && !isDefined && !keep) {
        // Undefined and not full: plain text, as the current tree has it.
        const children = type === "linkReference" ? kids() : [];
        if (children.length === 0)
          return [
            unprefixed(
              text(doc, position.start.offset, position.end.offset),
              (node.position as { indent?: number[] }).indent,
            ),
          ];
        const first = children[0]!.position.start.offset;
        const last = children[children.length - 1]!.position.end.offset;
        return [
          text(doc, position.start.offset, first),
          ...children,
          text(doc, last, position.end.offset),
        ];
      }
      const identifier = normalizeIdentifier(
        String(label ?? node.identifier).replace(/\s+/gu, " "),
      ).toLowerCase();
      const kept = keep && !isDefined;
      // The label as written, where decoding changed it, for the writer: written decoded,
      // `[x][&amp;]` came back `[x][&]`, another identifier (`link-reference-to-markdown.ts`).
      const written =
        (referenceType === "full" || kept) && decodeLabel(label) !== label
          ? { spelledLabel: label }
          : {};
      const spelled =
        kept || "spelledLabel" in written
          ? { data: { ...written, ...(kept ? { defined: false } : {}) } }
          : {};
      // remark-parse 8 takes a `[` that never closes into a shortcut (`[a][`). A kept one gives
      // it back as text, so it renders and survives a format, as it does by default.
      const open =
        kept &&
        referenceType === "shortcut" &&
        doc[position.end.offset - 1] === "[";
      const own = open
        ? {
            start: position.start,
            end: pointAt(doc, position.end.offset - 1),
          }
        : position;
      const tail = open
        ? [text(doc, position.end.offset - 1, position.end.offset)]
        : [];
      return [
        type === "imageReference"
          ? {
              type,
              identifier,
              label: decodeLabel(label),
              referenceType,
              alt,
              position: own,
              ...spelled,
            }
          : {
              type,
              identifier,
              label: decodeLabel(label),
              referenceType,
              children: kids(),
              position: own,
              ...spelled,
            },
        ...tail,
      ];
    }
    case "definition": {
      const { label, url, title } = node;
      const identifier = normalizeIdentifier(
        String(label ?? node.identifier).replace(/\s+/gu, " "),
      ).toLowerCase();
      // The label as written, where the writer would respell it: decoded, or with a `[` it
      // escapes. `[[]:a` came back `[\[]: a`, whose identifier is `\[` (a `structure` census
      // family, `definition-to-markdown` in `link-reference-to-markdown.ts`).
      const respelled =
        decodeLabel(label) !== label || String(label).includes("[");
      return [
        {
          type: "definition",
          identifier,
          label: decodeLabel(label),
          title: title ?? null,
          url,
          position,
          ...(respelled ? { data: { spelledLabel: String(label) } } : {}),
        },
      ];
    }
    case "blockquote": {
      const children = kids();
      const head = node.children?.[0];
      if (head?.type !== "calloutTitle")
        return [{ type: "blockquote", children, position }];
      const marker = /^\[!([^\]\n]+)\]([-+]?)/u.exec(String(head.marker))!;
      const titleBlocks = children[0]!.children ?? [];
      // The title as `calloutTransform` reads it: every value under the title, joined.
      const collect = (nodes: readonly Node8[]): string =>
        nodes
          .map((n) => {
            if ("value" in n) return String(n.value);
            // A kept undefined reference is what it was before it was kept: its brackets are
            // the title's text.
            if (
              (n.data as { defined?: boolean } | undefined)?.defined ===
                false &&
              n.referenceType !== "full"
            ) {
              const { start, end } = n.position;
              const kids = n.children ?? [];
              if (kids.length === 0) return doc.slice(start.offset, end.offset);
              const first = kids[0]!.position.start.offset;
              const last = kids[kids.length - 1]!.position.end.offset;
              return (
                doc.slice(start.offset, first) +
                collect(kids) +
                doc.slice(last, end.offset)
              );
            }
            return collect(n.children ?? []);
          })
          .join("");
      let title = collect(titleBlocks).trim();
      const body = children.slice(1);
      const titleNode: Node8[] = [];
      // One whitespace character after the marker separates the title, and a title of nothing but
      // spaces and tabs past it is none. remark-parse 8 starts the title's paragraph past plain
      // whitespace, so the separator is the paragraph's own first character only when it starts
      // straight after the marker: `> [!note]⍽` and `> [!note]⍽·` display the type, as
      // `> [!note]·` does, while `> [!note]⍽⍽`, `> [!note]·⍽` and `> [!note] &#x20;` display
      // nothing (recorded, 1.15.0; the nightly `pool` sweep, 2026-12-13).
      const titleStart = titleBlocks[0]?.position.start.offset ?? 0;
      const blank =
        titleBlocks.length === 1 &&
        titleBlocks[0]!.type === "paragraph" &&
        /[\]+-]/u.test(doc[titleStart - 1] ?? "") &&
        /^\s[ \t]*$/u.test(
          doc.slice(titleStart, titleBlocks[0]!.position.end.offset),
        );
      if (blank) {
        titleBlocks.length = 0;
      } else if (
        titleBlocks.length === 1 &&
        titleBlocks[0]!.type === "paragraph"
      ) {
        titleNode.push({
          type: "calloutTitle",
          children: titleBlocks[0]!.children,
          position: titleBlocks[0]!.position,
        });
      } else if (titleBlocks.length > 0) {
        // A block on the title line (A4) leaves the title empty, zero-width where the block starts.
        const startAt = titleBlocks[0]!.position.start;
        title = "";
        titleNode.push({
          type: "calloutTitle",
          children: [],
          position: { start: startAt, end: startAt },
        });
        body.unshift(...titleBlocks);
      }
      return [
        {
          type: "callout",
          ...calloutTypeParts(marker[1]!),
          title,
          collapsed:
            marker[2] === "-" ? true : marker[2] === "+" ? false : null,
          children: [...titleNode, ...body],
          position,
        },
      ];
    }
    case "listItem": {
      const out: Node8 = {
        type: "listItem",
        spread: node.spread,
        checked: node.checked ?? null,
        children: kids(),
        position,
      };
      if (node.checked !== null && node.checked !== undefined) {
        const box = /^[ \t]*(?:[-+*]|\d+[.)])[ \t]+\[(.)\]/u.exec(
          doc.slice(position.start.offset),
        );
        const char = box?.[1] ?? (node.checked ? "x" : " ");
        out.checked = char !== " ";
        out.data = { taskChar: char, hProperties: { dataTaskChar: char } };
      }
      return [out];
    }
    case "paragraph": {
      // CommonMark strips a paragraph's leading indentation from its content; remark-parse 8
      // keeps it in the first text value. The paragraph itself keeps Obsidian's column.
      const children = kids();
      const head = children[0];
      if (head?.type === "text") {
        const lead = /^[ \t]+/u.exec(String(head.value))?.[0].length ?? 0;
        if (lead > 0 && lead < String(head.value).length) {
          head.value = String(head.value).slice(lead);
          head.position = {
            start: pointAt(doc, head.position.start.offset + lead),
            end: head.position.end,
          };
        }
      }
      // A line ending that closes the paragraph breaks nothing (CommonMark: "neither syntax for
      // hard line breaks works at the end of a paragraph"); the soft-break reader still sees
      // one before trailing whitespace, as in `> foo` / `>  `.
      while (children[children.length - 1]?.type === "break") children.pop();
      return [{ type: "paragraph", children, position }];
    }
    default: {
      const { position: _p, children: _c, ...rest } = node;
      const out: Node8 = { ...rest, position } as Node8;
      if (node.children) out.children = kids();
      return [out];
    }
  }
}

/**
 * A child never ends after its parent. Pulling a definition's end back to its last content
 * line leaves a final block child (a comment, html or math) ending at column 1 of the next
 * line; it takes the same end, which is the same pull-back applied one level down.
 */
function clampToParent(node: Node8): void {
  for (const child of node.children ?? []) {
    if (node.position && child.position.end.offset > node.position.end.offset) {
      child.position.end = { ...node.position.end };
    }
    clampToParent(child);
  }
}

/**
 * remark-parse 8 reads `\r\n` as `\n`, which moves every later offset; Obsidian reports them in
 * the original text, so each is moved back. A lone `\r` keeps its length and needs nothing.
 */
// A point object can sit in two nodes (an empty callout title and the block on its line), so
// each is shifted once, by identity.
function restoreCrlf(
  node: Node8,
  crlf: readonly number[],
  seen = new Set<object>(),
): void {
  const shift = (offset: number): number => {
    let low = 0;
    let high = crlf.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (crlf[mid]! < offset) low = mid + 1;
      else high = mid;
    }
    return offset + low;
  };
  if (node.position) {
    for (const point of [node.position.start, node.position.end]) {
      if (seen.has(point)) continue;
      seen.add(point);
      point.offset = shift(point.offset);
    }
  }
  for (const child of node.children ?? []) restoreCrlf(child, crlf, seen);
}

export function parseLegacy8(input: string, options: LegacyOptions): Root {
  const source = input.startsWith("\uFEFF") ? input.slice(1) : input;
  const crlf: number[] = [];
  for (
    let at = source.indexOf("\r\n");
    at !== -1;
    at = source.indexOf("\r\n", at + 2)
  ) {
    crlf.push(at - crlf.length);
  }
  const doc = source.replace(/\r\n?/g, "\n");
  const { tree, offsets, readsPastEnd } = parse8WithOffsets(doc, options);
  const definitions = new Set<string>();
  const footnotes = new Set<string>();
  collectDefinitions(tree, definitions, footnotes);
  const root = convertTree(tree, { doc, definitions, footnotes, options });
  mergeText(root);
  clampToParent(root);
  if (options.lineOffsets) root.data = { lineOffsets: offsets };
  if (readsPastEnd !== undefined) {
    root.data = { ...(root.data as object), readsPastEnd };
  }
  if (options.math) mathDisplayTransform(root as unknown as Root, doc);
  if (crlf.length > 0) restoreCrlf(root, crlf);
  if (options.callouts) calloutMarkerTransform(root as unknown as Root, source);
  if (source !== input && options.bomOffsets)
    countByteOrderMark(root as unknown as Root);
  return root as unknown as Root;
}
