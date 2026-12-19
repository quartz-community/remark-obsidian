import type { Node } from "unist";
import { PROFILES, type ProfileName } from "./chain.js";
import { metaOurs, projectOurs } from "./normalize.js";
import { applyTextTransform, parseOurs } from "./chain.js";
import {
  STRUCTURE_KEYS,
  structureFromHtml,
  structureFromMdast,
  type Structure,
} from "./structure.js";
import {
  PINNED_STATES,
  PROJECTION_KEYS,
  type GoldenCase,
  type MetaProjections,
  type Projections,
} from "./types.js";

/** `metadataCache` fields are namespaced, so a report says which oracle spoke. */
export type DivergenceKey =
  | keyof Projections
  | `meta.${keyof MetaProjections}`
  | `html.${keyof Structure}`;

export interface Divergence {
  readonly key: DivergenceKey;
  readonly obsidian: unknown;
  readonly ours: unknown;
}

export interface CaseResult {
  readonly id: string;
  readonly category: string;
  readonly triage: GoldenCase["triage"];
  /** Profile whose output matched, or the closest one when nothing matched. */
  readonly profile: ProfileName;
  readonly matched: boolean;
  readonly divergences: readonly Divergence[];
  /** Our parser threw. Never an acceptable divergence, whatever the triage says. */
  readonly crash?: string;
}

/**
 * Tried in order, and the FIRST with zero divergences wins -- so index 0 is the shipping
 * configuration and any other profile matching means the shipping one diverged.
 *
 * Exported so `parity.test.ts` can gate the masked set against the same array this file
 * iterates, rather than re-deriving it and risking a disagreement with the gate.
 */
export const PROFILE_NAMES = Object.keys(PROFILES) as ProfileName[];

/**
 * Line up the `math` projection with what the recording can actually show.
 *
 * Before 1.14 Obsidian discarded the LaTeX source, so `tex` is dropped from
 * both sides when `mathTex` says the recording could not supply it.
 *
 * Where it can, the formula is compared with its surrounding whitespace
 * normalised. Obsidian reports `$$\nx\n$$` as `"\nx\n"` and keeps a container's
 * indentation out of it, while `remark-math` reports `"x"` and a fragment
 * re-parse can leave the indent in -- three ways of writing a formula that
 * renders identically, since TeX treats a run of whitespace as a single space.
 * Normalising here rather than changing the node value keeps `remark-math`'s
 * own representation intact for every other consumer, and it still fails on a
 * formula whose *characters* differ: `$$\nMath$$` reports `Math` while we
 * report `Math$$`, which is a real divergence and stays one.
 */
function alignMath(projections: Projections, mathTex: boolean): Projections {
  if (!mathTex) {
    return {
      ...projections,
      math: projections.math.map(({ display }) => ({ display })),
    };
  }
  return {
    ...projections,
    math: projections.math.map((item) => ({
      ...item,
      ...(item.tex === undefined
        ? {}
        : {
            tex: item.tex
              .split("\n")
              .map((line) => line.replace(/^[ \t]*(?:>[ \t]*)*/u, ""))
              .join("\n")
              .trim(),
          }),
    })),
  };
}

/**
 * Drop the zero-length `text`/`element` sections Obsidian appends for its rendered
 * footnote list. They carry no source span, so no source-derived projection can
 * produce them, and leaving them in reports a divergence for every document that
 * resolves a footnote reference. Only trailing empty ones go: a `text` section with
 * real source behind it is a genuine block.
 */
function alignSections(projections: Projections): Projections {
  const sections = [...projections.sections];
  while (sections.length > 0) {
    const last = sections[sections.length - 1]!;
    const rendered =
      (last.type === "text" || last.type === "element") && last.text === "";
    if (!rendered) break;
    sections.pop();
  }
  return sections.length === projections.sections.length
    ? projections
    : { ...projections, sections };
}

const META_KEYS = [
  "headings",
  "links",
  "embeds",
  "tags",
  "footnotes",
] as const satisfies ReadonlyArray<keyof MetaProjections>;

/**
 * `metadataCache` is a second oracle, built by Obsidian from its own parse
 * rather than read off the rendered DOM, so it sees what the renderer discards
 * -- a link inside an unreferenced footnote definition, a heading the view
 * never paints. It was recorded into every golden from the start and compared
 * by nothing.
 */
function diffMeta(
  obsidian: MetaProjections,
  ours: MetaProjections,
): Divergence[] {
  const out: Divergence[] = [];
  for (const key of META_KEYS) {
    const a = JSON.stringify(obsidian[key] ?? []);
    const b = JSON.stringify(ours[key] ?? []);
    if (a !== b) {
      out.push({
        key: `meta.${key}`,
        obsidian: obsidian[key],
        ours: ours[key],
      });
    }
  }
  return out;
}

/**
 * Block attributes no projection reads: a table's alignment, a fence's
 * language, a list's starting number. Obsidian's side is recovered from the
 * HTML already stored in every golden, so this needs no re-recording.
 */
function diffStructure(obsidian: Structure, ours: Structure): Divergence[] {
  const out: Divergence[] = [];
  for (const key of STRUCTURE_KEYS) {
    const a = JSON.stringify(obsidian[key]);
    const b = JSON.stringify(ours[key]);
    if (a !== b) {
      out.push({
        key: `html.${key}`,
        obsidian: obsidian[key],
        ours: ours[key],
      });
    }
  }
  return out;
}

function diffProjections(
  obsidian: Projections,
  ours: Projections,
  mathTex: boolean,
): Divergence[] {
  const left = alignSections(alignMath(obsidian, mathTex));
  const right = alignMath(ours, mathTex);
  const out: Divergence[] = [];
  for (const key of PROJECTION_KEYS) {
    const a = JSON.stringify(left[key]);
    const b = JSON.stringify(right[key]);
    if (a !== b) out.push({ key, obsidian: left[key], ours: right[key] });
  }
  return out;
}

/**
 * Whether Obsidian named a heading with a slice of the note rather than the heading: a name that
 * crosses a line break into a quote or list marker, or holds a blank line, which no heading can.
 * Reading view does this for a heading opening a titled callout in a task item
 * (`- [ ] > [!note] T` / `  > ### heading` is named `- [ ] > [!note] T\n  > ### he`; checked live,
 * 1.15.0, reported upstream), and recordings show the same slicing under a callout in a footnote
 * definition (`aïv\n\n>`). Its defect, so the rendered heading names are set aside for such a note.
 */
function slicedHeadingName(golden: GoldenCase): boolean {
  const headings = golden.obsidian.projections.headings;
  return (headings ?? []).some((name) =>
    /\n[ \t]*(?:>|[-*+][ \t]|\d{1,9}[.)][ \t])|\n[ \t]*\n/u.test(name),
  );
}

/**
 * Whether the tree holds the heading of Obsidian's task-callout defect: the first block of a
 * titled callout with a task item among its ancestors. Its slice need not cross a line, so the
 * name check above misses some (`- [?] 2) > [!warning] T` / `> ### a|b]],` is named `]],`).
 */
/**
 * Whether the tree holds a heading opening a titled callout, at any depth: the shape Obsidian
 * slices `data-heading` for. Used only together with names Obsidian cut short (below).
 */
function calloutHeading(tree: Node): boolean {
  let found = false;
  const walk = (node: Node): void => {
    if (found) return;
    const children = (node as { children?: Node[] }).children ?? [];
    if (node.type === "callout" && hasTitleLine(node)) {
      // Nor raw HTML the title line handed to the body: `> [!tip]+ <br>` / `> [^1]` / `> ===` names
      // the heading `1]` (the nightly `structure` sweep, 2026-12-13).
      const body = children.filter(
        (child) =>
          child.type !== "calloutTitle" &&
          child.type !== "comment" &&
          child.type !== "html",
      );
      if (body[0]?.type === "heading") found = true;
    }
    for (const child of children) walk(child);
  };
  walk(tree);
  return found;
}

/**
 * Whether a heading opens a titled callout inside a footnote definition. Reading view names such a
 * heading from a window the definition's label shifts down the note, past the heading's own line:
 * `[^note]: >[!E] x` / `····> # abc` / blank / `z[^note]` names it `z` and `[^note]: >[!E] [` /
 * `····> # _x_` / `[^note]` names it `[^`, while `[^n]:` over the same lines names it as written
 * (recorded, 1.15.0; the nightly `wide` sweep, 2026-12-17). No rule found for the shift, so the
 * rendered heading names are set aside there; `meta.headings` still compares.
 */
function definitionCalloutHeading(tree: Node): boolean {
  let found = false;
  const walk = (node: Node, inDefinition: boolean): void => {
    if (found) return;
    const children = (node as { children?: Node[] }).children ?? [];
    if (inDefinition && node.type === "callout" && hasTitleLine(node)) {
      const body = children.filter(
        (child) =>
          child.type !== "calloutTitle" &&
          child.type !== "comment" &&
          child.type !== "html",
      );
      // Through quotes opening it too: `> > #### _x_` under the title is named `x_`.
      let first: Node | undefined = body[0];
      while (first?.type === "blockquote")
        first = (first as { children?: Node[] }).children?.[0];
      if (first?.type === "heading") found = true;
    }
    for (const child of children)
      walk(child, inDefinition || node.type === "footnoteDefinition");
  };
  walk(tree, false);
  return found;
}

/**
 * Whether every heading name that differs is Obsidian's slice of ours, cut at its start or end:
 * `$$$$y^2$$ ^blk…` named `$$y^2$$ ^blk…` under a callout in a quoted `10.` item (the nightly
 * `structure` sweep, 2026-12-11), the same defect without a line crossed.
 */
function headingNamesCutShort(
  obsidian: readonly string[],
  ours: readonly string[],
  /**
   * The note, for a window SHIFTED along the heading's line rather than cut: `2) [-] >[!o] >` /
   * `···># ] ##` names `#` for `]`, two characters early, and a longer line two late (the nightly
   * `wide` sweep, 2026-12-14). Then Obsidian's name is no longer than ours and sits on a line
   * holding ours.
   */
  markdown = "",
): boolean {
  if (obsidian.length !== ours.length) return false;
  let differs = false;
  for (let index = 0; index < ours.length; index++) {
    const theirs = obsidian[index]!;
    const mine = ours[index]!;
    if (theirs === mine) continue;
    differs = true;
    const level = theirs.slice(0, theirs.indexOf(":") + 1);
    if (!mine.startsWith(level)) return false;
    const a = theirs.slice(level.length);
    const b = mine.slice(level.length);
    const cut = a.length < b.length && (b.endsWith(a) || b.startsWith(a));
    const shifted =
      a.length <= b.length &&
      markdown
        .split(/\r\n?|\n/u)
        .some((line) => line.includes(a) && line.includes(b));
    // Or a window as long, shifted past the line's end: `+ [-] > [!custom-type]+ <br/>` /
    // `··> ### [two word` / `+ [-] *` names `wo word` + line ending + `+` for `[two word`, two
    // characters late (recorded, 1.15.0; the nightly `wide` sweep, 2026-12-17).
    let crossed = false;
    for (
      let at = markdown.indexOf(b);
      at !== -1 && !crossed;
      at = markdown.indexOf(b, at + 1)
    ) {
      for (let shift = -4; shift <= 4 && !crossed; shift++) {
        if (shift === 0 || at + shift < 0) continue;
        crossed = markdown.slice(at + shift, at + shift + b.length) === a;
      }
    }
    if (!cut && !shifted && !crossed) return false;
  }
  return differs;
}

/**
 * Whether an inline note's own text holds an undefined footnote label `[^n]`, `n` a plain
 * number, with at least `n` notes nested in notes after the label anywhere in the document.
 * The renderer numbers the nested notes across every note's body in one pass:
 * `^[[^1]] ^[^[#t]]` and `^[[^1]] ^[x ^[#t]]` render `t` twice, `^[^[#t]] ^[[^1]]` once
 * (recorded, 1.15.0; the nightly `structure` sweep, 2026-12-16).
 */
function noteReferenceRendersNested(tree: Node): boolean {
  const defined = new Set<string>();
  /** The start of every note inside a note, in document order. */
  const nested: number[] = [];
  /** Each undefined label in a note's own text, by its number and offset. */
  const labels: { n: number; at: number }[] = [];
  const walk = (node: Node, notes: number): void => {
    if (node.type === "footnoteDefinition")
      defined.add(String((node as { identifier?: string }).identifier));
    if (node.type === "footnote" && notes > 0)
      nested.push(node.position?.start?.offset ?? Number.POSITIVE_INFINITY);
    const inNote = notes + (node.type === "footnote" ? 1 : 0);
    for (const child of (node as { children?: Node[] }).children ?? []) {
      if (node.type === "footnote" && child.type === "text") {
        const from = child.position?.start?.offset ?? 0;
        for (const match of String(
          (child as { value?: string }).value,
        ).matchAll(/\[\^([1-9]\d*)\]/gu))
          labels.push({ n: Number(match[1]), at: from + match.index });
      }
      walk(child, inNote);
    }
  };
  walk(tree, 0);
  return labels.some(
    ({ n, at }) =>
      !defined.has(String(n)) &&
      nested.filter((start) => start > at).length >= n,
  );
}

/**
 * Whether a callout has a title line, written or not empty: `> [!note] %%` keeps its title line
 * though the comment leaves the title empty, and the defect below slices it the same
 * (`- [ ] > [!note] %%` / `> [[a|]]··` / `> =` names `a|]]`; the probe sweep, 2026-12-12).
 */
function hasTitleLine(node: Node): boolean {
  return (
    ((node as { title?: string }).title ?? "") !== "" ||
    ((node as { children?: Node[] }).children ?? []).some(
      (child) => child.type === "calloutTitle",
    )
  );
}

/**
 * Whether a heading sits in a quote inside a list item, where the cache cuts its name short as it
 * does in a nested callout: `999. [ ] [^` / blank / `·····2) [-] > [!quote]- >` /
 * `········> #### ![](img.png). %%` names `](img.png). %%` (the nightly `wide` sweep, 2026-12-13).
 */
function quotedHeadingInItem(tree: Node): boolean {
  let found = false;
  const walk = (
    node: Node,
    inItem: boolean,
    inQuote: boolean,
    quoted: boolean,
  ): void => {
    if (found) return;
    if (node.type === "heading" && inItem && inQuote) found = true;
    // And an item in a quoted callout holding a heading, the quote opened before the item:
    // `> > #` / `>     > > [!tip] T` / `> > 2) #tag` / `>     > >    ---` names `tag` (the nightly
    // `structure` sweep, 2026-12-13).
    if (node.type === "callout" && quoted && calloutItemHeading(node))
      found = true;
    for (const child of (node as { children?: Node[] }).children ?? [])
      walk(
        child,
        inItem || node.type === "listItem",
        inQuote ||
          (inItem && (node.type === "blockquote" || node.type === "callout")),
        // Or a footnote definition: `[^note]: > [!danger]+ %%日本語%%. … [^note]. [[日本]]` /
        // `····> + ## =` names `` (the nightly `wide` sweep, 2026-12-13).
        quoted ||
          node.type === "blockquote" ||
          node.type === "footnoteDefinition",
      );
  };
  walk(tree, false, false, false);
  return found;
}

/** Whether a heading sits in a list item inside `callout`'s body. */
function calloutItemHeading(callout: Node): boolean {
  let found = false;
  const walk = (node: Node, inItem: boolean): void => {
    if (found) return;
    if (node.type === "heading" && inItem) found = true;
    for (const child of (node as { children?: Node[] }).children ?? [])
      walk(child, inItem || node.type === "listItem");
  };
  walk(callout, false);
  return found;
}

function taskCalloutHeading(tree: Node): boolean {
  let found = false;
  const walk = (node: Node, inTask: boolean): void => {
    if (found) return;
    const children = (node as { children?: Node[] }).children ?? [];
    if (node.type === "callout" && inTask && hasTitleLine(node)) {
      const body = children.filter(
        (child) => child.type !== "calloutTitle" && child.type !== "comment",
      );
      // Or through the quotes opening the body: `> [!note]+ T` / `> > **strong**` / `> > ===`
      // in a task names the heading `rong**` (the nightly `structure` sweep, 2026-12-12).
      // And through lists and their items: `> [!warning]` / `> + 1. ### <mailto:a@e.test>.` in a
      // task names the heading `mailto:a@e.test>.` (the nightly `structure` sweep, 2026-12-13).
      let first: Node | undefined = body[0];
      while (
        first?.type === "blockquote" ||
        first?.type === "list" ||
        first?.type === "listItem"
      )
        first = (first as { children?: Node[] }).children?.[0];
      if (first?.type === "heading") found = true;
    }
    const task =
      inTask ||
      (node.type === "listItem" &&
        (node as { checked?: boolean | null }).checked != null);
    for (const child of children) walk(child, task);
  };
  walk(tree, false);
  return found;
}

/**
 * Whether raw HTML leaves a comment or a raw-text element open before the note's end. The browser
 * then swallows everything after it (`10. <!--` / `+    [^` shows nothing, nor does `l]: <script>`
 * over a quote; recorded, 1.15.0), which is HTML parsing rather than Markdown, so only the cache's
 * facts are compared for such a note.
 */
function unclosedRawHtml(tree: Node, source: string): boolean {
  let found = false;
  let rendersFootnotes = false;
  /** The labels a definition defines, so a reference nothing defines can be told apart. */
  const defined = new Set<string>();
  const notes = (node: Node): void => {
    if (node.type === "footnote" || node.type === "footnoteReference")
      rendersFootnotes = true;
    if (node.type === "footnoteDefinition")
      defined.add(String((node as { identifier?: string }).identifier));
    for (const child of (node as { children?: Node[] }).children ?? [])
      notes(child);
  };
  notes(tree);
  const walk = (node: Node, inNote = false, quoted = false): void => {
    if (found) return;
    // An HTML block in a quote whose text decodes to a `<` before more text renders nothing:
    // `> <!-- c --> &lt;x` and `> > <!-- c --> __&lt;__` show an empty quote, where `&lt;` alone or
    // before a space shows `<`, and the same block at the root shows `__<__` (recorded, 1.15.0;
    // the nightly `structure` sweep, 2026-12-13). The decoded `<` is read as markup.
    if (
      quoted &&
      node.type === "html" &&
      /&(?:lt|#0*60|#x0*3c);?\S/iu.test(
        String((node as { value?: string }).value ?? ""),
      )
    )
      found = true;
    // A raw anchor inside an inline note nests in the note's own anchor, which the browser
    // repairs: a task after it can read unchecked (`***word****$$a$$*⇥![a *b*](<a b.png>)···` /
    // `- [X] a ^[<a href="u">x</a>]`; recorded, 1.15.0; the nightly `wide` sweep, 2026-12-12).
    // So does one inside a link's text, nesting in the link's anchor: `[_<a href="u">x</a>_](u)`
    // renders two emphases, the browser splitting the one around the inner anchor (recorded,
    // 1.15.0; the nightly `pool` sweep, 2026-12-13).
    if (
      inNote &&
      node.type === "html" &&
      /<a\b/iu.test(String((node as { value?: string }).value ?? ""))
    )
      found = true;
    if (node.type === "html") {
      const value = String((node as { value?: string }).value ?? "");
      const end = node.position?.end?.offset ?? source.length;
      // An anchor left open nests what follows in it, so a later task's box reads unchecked
      // (`: <a b>` over `* [>] x`; recorded, 1.15.0) -- closed nowhere later in the note.
      const open =
        /<!--(?!-?>)(?![\s\S]*-->)/u.test(value) ||
        // A bogus comment, `<!` or `<?` with no `>` after it, runs to the next `>` the page holds:
        // `3. <!-- c --> [ref], <![alt` / `···~~~` eats the code block's `<pre>`, showing only
        // `<code></code>` (recorded, 1.15.0; the nightly `wide` sweep, 2026-12-14).
        /<(?:!(?!--)|\?)[^>]*$/u.test(value) ||
        // So does a start tag left unfinished, reading attributes up to that `>`: `<br>` / `it am<t·`
        // and an indented code block below show no code block (recorded, 1.15.0; the nightly `pool`
        // sweep, 2026-12-15).
        // An end tag too: `</div` / blank / `⇥Tex` shows `<code>Tex </code>` with no `<pre>`, and
        // `</div` / blank / `- a` an item with no list (recorded, 1.15.0; the nightly sharded sweep,
        // 2026-12-20).
        /<\/?[A-Za-z][^<>]*$/u.test(value) ||
        // `xmp`, `iframe`, `noembed`, `noframes` and `noscript` hold raw text too: `see <xmp>:a`
        // shows `see` (recorded, 1.15.0; the nightly `pool` sweep, 2026-12-13).
        /<(script|style|textarea|title|xmp|iframe|noembed|noframes|noscript)\b(?![\s\S]*<\/\1\s*>)/iu.test(
          value,
        ) ||
        // And `plaintext`, which nothing closes.
        /<plaintext\b/iu.test(value) ||
        // After the last opener: `</a>` / `<a>` holds a closer only before it (the probe sweep).
        anchorLeftOpen(value, source.slice(end));
      // Footnotes render after the text, so a comment left open at the note's end swallows them
      // too: `It[^b]` / `[^b]: [[x]]` / `<!--` and `^[[[x]]]` / `<!--` show no link (recorded,
      // 1.15.0; the nightly `pool` sweep, 2026-12-13).
      if (open && (source.slice(end).trim() !== "" || rendersFootnotes))
        found = true;
    }
    // Inline content holding raw HTML hands its text to the browser as markup, a literal `<`
    // included, which then opens a tag: `[&lt;x#t<!-- h -->](u)`, `~~\\<a> x <!-- h -->~~` and a
    // bare `\\<a> x <!-- h -->` render an empty paragraph (recorded, 1.15.0; the probe sweep,
    // 2026-12-12). HTML parsing, so only the cache's facts are compared for such a note.
    // So does a tight list item, whose paragraphs are not wrapped: `- \\<a> x` / `··<!-- h -->`
    // renders an empty list, where the loose one and a quote render the text.
    // An HTML block ending in an anchor tag it never closes, with a link or wikilink after it:
    // the later anchor nests in that one and the browser splits the emphasis around it,
    // `<!----><a` / `*[[e]]*` reporting `em:` and `em:e` (recorded, 1.15.0; the nightly `wide`
    // sweep, 2026-12-14). Plain emphasis after it, `*e*`, is untouched.
    // Or one it opens with `>` and closes nowhere inside itself, a later `</a>` notwithstanding:
    // `<!--><a>` / `**[[e]]**<a></a>` reports `strong:` and `strong:e` (recorded, 1.15.0; the
    // nightly `wide` sweep, 2026-12-14).
    if (
      node.type === "html" &&
      anchorOpenAtEnd(String((node as { value?: string }).value ?? "")) &&
      linkAfter(tree, node)
    )
      found = true;
    // An HTML block ending inside a tag it never closes, in a tight item whose next block is not
    // wrapped: the browser reads what follows as that tag's attributes, `- <!----><a` / `*b*`
    // showing no emphasis, where the same lines at the root show it (recorded, 1.15.0; the
    // nightly `wide` sweep, 2026-12-14).
    if (
      node.type === "listItem" &&
      (node as { spread?: boolean | null }).spread !== true
    ) {
      const items = (node as { children?: Node[] }).children ?? [];
      items.forEach((child, index) => {
        if (
          child.type === "html" &&
          index < items.length - 1 &&
          /<[A-Za-z][^<>]*$/u.test(
            String((child as { value?: string }).value ?? ""),
          )
        )
          found = true;
        // In an item, an HTML block reaches the browser with its character references decoded, so
        // one spelling `<` or a letter after it can open a tag that swallows the rest:
        // `3. <!-- c -->⇥\<&#65;, x` and `3. <!-- c --> &lt;a, x` render an empty item, where the
        // same line at the root shows the text (recorded, 1.15.0; the nightly `wide` sweep,
        // 2026-12-17).
        if (child.type === "html") {
          const value = String((child as { value?: string }).value ?? "");
          // Out of Unicode's range a reference is U+FFFD, as HTML decodes it, not a throw:
          // `&#x110000;` crashed the comparison (the nightly `wide` sweep, 2026-12-17).
          const point = (code: number): string =>
            code > 0 && code <= 0x10ffff
              ? String.fromCodePoint(code)
              : "\ufffd";
          const decoded = value
            .replace(/&lt;/giu, "<")
            .replace(/&#(\d+);/gu, (_, code: string) => point(Number(code)))
            .replace(/&#x([\da-f]+);/giu, (_, code: string) =>
              point(Number.parseInt(code, 16)),
            );
          if (
            decoded !== value &&
            /<[A-Za-z][^<>]*$/u.test(decoded) &&
            !/<[A-Za-z][^<>]*$/u.test(value)
          )
            found = true;
        }
      });
    }
    const tightItem =
      node.type === "listItem" &&
      (node as { spread?: boolean | null }).spread !== true &&
      ((node as { children?: Node[] }).children ?? []).some(
        (child) => child.type === "html",
      );
    if (
      node.type === "paragraph" ||
      node.type === "heading" ||
      node.type === "tableCell" ||
      node.type === "calloutTitle" ||
      tightItem
    ) {
      let html = false;
      let less = false;
      const inline = (child: Node): void => {
        if (child.type === "html") html = true;
        if (
          child.type === "text" &&
          /<[A-Za-z!/?]/u.test(
            String((child as { value?: string }).value ?? ""),
          )
        )
          less = true;
        for (const grandchild of (child as { children?: Node[] }).children ??
          [])
          inline(grandchild);
      };
      for (const child of (node as { children?: Node[] }).children ?? [])
        inline(child);
      // A literal `<` straight before a raw comment empties the content too: `Mor\<<!-- x -->end`
      // and `- a\<<!-- x -->end` render nothing, where `Mor\<<b>x</b>end` and `a \< b <!-- x -->`
      // render their text (recorded, 1.15.0; the nightly `pool` sweep, 2026-12-13).
      const markup = ((node as { children?: Node[] }).children ?? [])
        .map((child) =>
          child.type === "text" || child.type === "html"
            ? String((child as { value?: string }).value ?? "")
            : " ",
        )
        .join("");
      if (/<<!/u.test(markup)) less = true;
      // So does a literal `<` straight before a footnote reference nothing defines, which renders
      // its label: `x \<[^a] <!-- c -->` and `x \<[^1] <!-- c -->` render nothing, as does a table
      // cell `<!-- c -->. \<[^a]`, where a defined `[^a]` or no raw HTML renders the text (recorded,
      // 1.15.0; the nightly `wide` sweep, 2026-12-18).
      const kids = (node as { children?: Node[] }).children ?? [];
      kids.forEach((child, index) => {
        const before = kids[index - 1];
        if (
          child.type === "footnoteReference" &&
          !defined.has(String((child as { identifier?: string }).identifier)) &&
          before?.type === "text" &&
          String((before as { value?: string }).value ?? "").endsWith("<")
        )
          less = true;
      });
      if (html && less) found = true;
    }
    for (const child of (node as { children?: Node[] }).children ?? [])
      walk(
        child,
        inNote ||
          node.type === "footnote" ||
          node.type === "link" ||
          node.type === "linkReference",
        quoted || node.type === "blockquote",
      );
  };
  walk(tree);
  return found;
}

/** Whether `value` ends with an `<a` tag open: unfinished, or opened and not closed after it. */
function anchorOpenAtEnd(value: string): boolean {
  if (/<a\b[^<>]*$/iu.test(value)) return true;
  let depth = 0;
  for (const match of value.matchAll(/<(\/?)a\b[^>]*>/giu))
    depth = match[1] === "" ? depth + 1 : Math.max(0, depth - 1);
  return depth > 0;
}

/**
 * Whether a link or wikilink starts after `node` in the note, or a raw `<a` tag: `10. [x]` / blank /
 * `····<div markdown="1">` / `](<a b.png>)` / blank / `10. ==<a href="u">x</a>==` reports an empty
 * highlight, the later anchor split out of it (recorded, 1.15.0; the nightly `wide` sweep,
 * 2026-12-16).
 */
function linkAfter(tree: Node, node: Node): boolean {
  const end = node.position?.end?.offset;
  if (end === undefined) return false;
  let found = false;
  const walk = (current: Node): void => {
    if (found) return;
    const start = current.position?.start?.offset;
    if (
      (current.type === "link" ||
        current.type === "wikilink" ||
        (current.type === "html" &&
          /^<a\b/iu.test(String((current as { value?: string }).value)))) &&
      start !== undefined &&
      start >= end
    )
      found = true;
    for (const child of (current as { children?: Node[] }).children ?? [])
      walk(child);
  };
  walk(tree);
  return found;
}

/**
 * Whether the last raw `<a>` in `value` is closed nowhere after it, in `value` or `rest`, or only
 * after a task item: the browser re-opens it inside that item, around its box, which then reads
 * unchecked (`0. [X] > a` / `···[ref]: <a b>` / `0. [X] c` over a later `<a href="u">x</a>`;
 * recorded, 1.15.0; the nightly `structure` sweep, 2026-12-13).
 */
function anchorLeftOpen(value: string, rest: string): boolean {
  let last = -1;
  for (const match of value.matchAll(/<a\b[^>]*>/giu)) last = match.index;
  if (last === -1) return false;
  const after = value.slice(last) + rest;
  const close = after.search(/<\/a\s*>/iu);
  if (close === -1) return true;
  return TASK_LINE.test(after.slice(0, close));
}

/** A line opening a task item, behind any quote markers. */
const TASK_LINE = /^[ \t>]*(?:[-*+]|\d{1,9}[.)])[ \t]+\[[^\]]\]/mu;

/** Start tags that close an open paragraph in the browser's HTML parser. */
const BLOCK_TAG =
  /<\/?(?:address|article|aside|blockquote|center|details|dialog|dir|div|dl|dd|dt|fieldset|figcaption|figure|footer|form|h[1-6]|header|hgroup|hr|li|listing|main|menu|nav|ol|p|plaintext|pre|section|summary|table|ul|xmp)\b/iu;

/** Formatting elements, which the browser re-opens when a tag closes them out of order. */
const FORMATTING_TAG =
  /<(\/?)(a|b|big|code|em|font|i|nobr|s|small|strike|strong|tt|u)\b[^>]*>/giu;

/**
 * Whether a raw formatting tag crosses an emphasis boundary: opened inside `*…*` and closed
 * after it, or the reverse. The browser's adoption agency then splits the emphasis and re-opens
 * it around the tag, which adds empty `em` and `strong` elements (`*<b>*e*</b>` / `_u_` / `]*`
 * reports `em:` twice; recorded, 1.15.0; the probe sweep, 2026-12-12). That is HTML parsing, so
 * the emphasis projection is set aside for such a note.
 */
function misnestedFormatting(tree: Node): boolean {
  let found = false;
  const walk = (node: Node): void => {
    if (found) return;
    const children = (node as { children?: Node[] }).children ?? [];
    // A paragraph too, whose raw formatting tags must balance within it: an `<a>` left open in
    // one paragraph and closed inside the next one's emphasis re-opens that emphasis
    // (`2) \\*\\` / `a@e.test` / `<a>` then `*<a>` / `</a>*` reports `em:` twice; recorded,
    // 1.15.0; the probe sweep, 2026-12-12).
    // A callout title as well: `> [!tip] [[x][]](<a b>)` leaves its `<a>` open, and the body's
    // `**<a href="u">x</a>**` then reports an empty strong first (recorded, 1.15.0; the nightly
    // `wide` sweep, 2026-12-13).
    if (
      node.type === "paragraph" ||
      node.type === "heading" ||
      node.type === "calloutTitle"
    ) {
      const open: string[] = [];
      const tags = (child: Node): void => {
        if (child.type === "html") {
          for (const match of String(
            (child as { value?: string }).value ?? "",
          ).matchAll(FORMATTING_TAG)) {
            const name = match[2]!.toLowerCase();
            if (match[1] === "") open.push(name);
            else if (open[open.length - 1] === name) open.pop();
            else found = true;
          }
        }
        for (const grandchild of (child as { children?: Node[] }).children ??
          [])
          tags(grandchild);
      };
      for (const child of children) tags(child);
      if (open.length > 0) found = true;
    }
    if (
      node.type === "emphasis" ||
      node.type === "strong" ||
      node.type === "delete" ||
      node.type === "highlight"
    ) {
      const open: string[] = [];
      for (const child of children) {
        if (child.type !== "html") continue;
        // A block-level tag inside closes the paragraph, and the browser re-opens a formatting
        // element after it but not a `<mark>`: `==a <div> b==` reports the highlight `a `,
        // `**a` / `····<div>` / `b**` the strongs `a` and `b` (recorded, 1.15.0; the nightly
        // `structure` sweep, 2026-12-13).
        if (BLOCK_TAG.test(String((child as { value?: string }).value ?? "")))
          found = true;
        for (const match of String(
          (child as { value?: string }).value ?? "",
        ).matchAll(FORMATTING_TAG)) {
          const name = match[2]!.toLowerCase();
          if (match[1] === "") open.push(name);
          else if (open[open.length - 1] === name) open.pop();
          else found = true;
        }
      }
      if (open.length > 0) found = true;
      // Any element closed inside it that opened outside: the end tag pops the emphasis first,
      // which the browser then re-opens, `<span>***[</span>][x]***` reporting `strong:[`, `em:[`,
      // `strong:][x]` and `em:][x]` (recorded, 1.15.0; the nightly `structure` sweep, 2026-12-14).
      // Read through what it holds, an undefined reference's text included (the `</span>` above).
      const inside: string[] = [];
      const htmlBelow: Node[] = [];
      const collect = (below: Node): void => {
        if (below.type === "html") htmlBelow.push(below);
        for (const next of (below as { children?: Node[] }).children ?? [])
          collect(next);
      };
      for (const child of children) collect(child);
      for (const child of htmlBelow) {
        for (const match of String(
          (child as { value?: string }).value ?? "",
        ).matchAll(/<(\/?)([A-Za-z][A-Za-z0-9-]*)\b[^>]*?(\/?)>/gu)) {
          const name = match[2]!.toLowerCase();
          if (VOID_TAG.has(name) || match[3] === "/") continue;
          if (match[1] === "") inside.push(name);
          else if (inside[inside.length - 1] === name) inside.pop();
          else found = true;
        }
      }
    }
    for (const child of children) walk(child);
  };
  walk(tree);
  return found;
}

/** Elements with no end tag. */
const VOID_TAG = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "source",
  "track",
  "wbr",
]);

/**
 * Compare a golden against every profile. A case passes if any profile reproduces
 * Obsidian, which lets the report distinguish "remark-obsidian cannot do this"
 * from "Quartz's default config happens to disable it".
 */
export function compareCase(golden: GoldenCase, mathTex = false): CaseResult {
  let best: { profile: ProfileName; divergences: Divergence[] } | undefined;

  for (const profile of PROFILE_NAMES) {
    let divergences: Divergence[];
    try {
      const ours = projectOurs(golden.markdown, profile);
      divergences = diffProjections(golden.obsidian.projections, ours, mathTex);
      // Behind a byte order mark the recorder's detached renderer (`MarkdownRenderer.render` on a
      // string) gives a heading in the first block inside a container a `data-heading` short of
      // its end (`\ufeff> # a b` recorded `a`), where Reading view, given the same file, names it
      // `a b` (checked live, 1.15.0). A recording artifact with no rule to reproduce, so the
      // rendered heading names are set aside there; `meta.headings` still compares.
      const tree = parseOurs(golden.markdown, profile);
      if (
        golden.markdown.startsWith("\ufeff") ||
        slicedHeadingName(golden) ||
        taskCalloutHeading(tree) ||
        definitionCalloutHeading(tree) ||
        ((calloutHeading(tree) || quotedHeadingInItem(tree)) &&
          headingNamesCutShort(
            golden.obsidian.projections.headings,
            ours.headings,
            golden.markdown,
          ))
      ) {
        divergences = divergences.filter((d) => d.key !== "headings");
      }
      const rawHtmlOpen = unclosedRawHtml(
        tree,
        applyTextTransform(golden.markdown),
      );
      if (rawHtmlOpen) divergences = [];
      // The highlights too, a `<mark>` being re-opened the same way: `==<a>` / `^==` then
      // `==</a>` / `[^a]==` reports an empty second highlight (the probe sweep, 2026-12-12).
      // An inline note's own undefined `[^n]` renders its n-th nested note a second time, where
      // the cache indexes it once: `^[a [^1] ^[[[x]]]]` shows `x` twice, `^[a [^2] ^[[[x]]]]` and
      // `^[^[[[x]]] [^1]]` once (recorded, 1.15.0; the nightly `structure` sweep, 2026-12-15).
      // The renderer numbers the body's notes on its own; set aside what the copy repeats.
      if (noteReferenceRendersNested(tree)) {
        divergences = divergences.filter(
          (d) =>
            d.key !== "links" &&
            d.key !== "tags" &&
            d.key !== "math" &&
            d.key !== "tasks",
        );
      }
      if (misnestedFormatting(tree)) {
        divergences = divergences.filter(
          (d) => d.key !== "emphasis" && d.key !== "highlights",
        );
      }
      // An image reference with empty alt text renders its alt as the string `null`: `![][x]`
      // shows `![null][x]`, `![][` shows `![null]` (recorded, 1.15.0; the nightly `pool` sweep,
      // 2026-12-11). Obsidian's defect, so the rendered text is set aside for such a note.
      if (golden.obsidian.projections.text.includes("![null]")) {
        divergences = divergences.filter((d) => d.key !== "text");
        // Emphasis and highlights carry the same text: `*a` / `![][` / `b*` reports
        // `em:a ![null] b` (recorded, 1.15.0; the nightly `structure` sweep, 2026-12-16). Only
        // the `null` is set aside there, so any other difference still counts.
        divergences = divergences.filter(
          (d) =>
            (d.key !== "emphasis" && d.key !== "highlights") ||
            JSON.stringify(d.obsidian).replaceAll("![null", "![") !==
              JSON.stringify(d.ours),
        );
      }
      if (golden.obsidian.meta) {
        divergences = divergences.concat(
          diffMeta(
            golden.obsidian.meta,
            metaOurs(tree, applyTextTransform(golden.markdown)),
          ),
        );
      }
      if (typeof golden.obsidian.html === "string" && !rawHtmlOpen) {
        divergences = divergences.concat(
          diffStructure(
            structureFromHtml(golden.obsidian.html),
            structureFromMdast(tree),
          ),
        );
      }
    } catch (error) {
      return {
        id: golden.id,
        category: golden.category,
        triage: golden.triage,
        profile,
        matched: false,
        divergences: [],
        crash: error instanceof Error ? error.message : String(error),
      };
    }

    if (divergences.length === 0) {
      return {
        id: golden.id,
        category: golden.category,
        triage: golden.triage,
        profile,
        matched: true,
        divergences: [],
      };
    }
    if (!best || divergences.length < best.divergences.length) {
      best = { profile, divergences };
    }
  }

  const resolved = best ?? { profile: PROFILE_NAMES[0]!, divergences: [] };
  return {
    id: golden.id,
    category: golden.category,
    triage: golden.triage,
    profile: resolved.profile,
    matched: false,
    divergences: resolved.divergences,
  };
}

/**
 * A regression gate, not a perfection gate. `match` is the contract: those cases
 * must keep matching. `replicate` is the known backlog, so it may diverge without
 * failing. `report-upstream`, `upstream-undecided`, `out-of-scope` and `accepted`
 * are likewise expected to diverge. Only `unreviewed` fails, to force triage of
 * newly recorded cases.
 */
export function isGateFailure(result: CaseResult): boolean {
  if (result.crash) return true;
  if (result.triage === "unreviewed") return true;
  return !result.matched && result.triage === "match";
}

/** A `replicate` case that now matches: the backlog shrank and needs re-triage. */
export function isStaleTriage(result: CaseResult): boolean {
  return result.matched && result.triage === "replicate";
}

export interface PinDrift {
  readonly id: string;
  readonly triage: GoldenCase["triage"];
  readonly key: keyof Projections;
  readonly pinned: unknown;
  readonly now: unknown;
}

/**
 * For a deliberate divergence, check our own output still matches what was pinned.
 * `isGateFailure` only guards `match` cases, so without this the exception ledger
 * documents intent while leaving the actual behaviour unprotected.
 */
export function pinDrift(golden: GoldenCase, mathTex: boolean): PinDrift[] {
  if (!golden.ours || !PINNED_STATES.has(golden.triage)) return [];
  const profile = (
    PROFILE_NAMES.includes(golden.ours.profile as ProfileName)
      ? golden.ours.profile
      : PROFILE_NAMES[0]
  ) as ProfileName;

  let current: Projections;
  try {
    current = projectOurs(golden.markdown, profile);
  } catch (error) {
    return [
      {
        id: golden.id,
        triage: golden.triage,
        key: "text",
        pinned: golden.ours.projections.text,
        now: `THREW: ${error instanceof Error ? error.message : String(error)}`,
      },
    ];
  }

  const pinned = alignMath(golden.ours.projections, mathTex);
  const now = alignMath(current, mathTex);
  const out: PinDrift[] = [];
  for (const key of PROJECTION_KEYS) {
    if (JSON.stringify(pinned[key]) !== JSON.stringify(now[key])) {
      out.push({
        id: golden.id,
        triage: golden.triage,
        key,
        pinned: pinned[key],
        now: now[key],
      });
    }
  }
  return out;
}

export function formatPinDrift(d: PinDrift): string {
  return [
    `\u2717 ${d.id} [${d.triage}] ${d.key}`,
    `      pinned: ${JSON.stringify(d.pinned)}`,
    `      now:    ${JSON.stringify(d.now)}`,
  ].join("\n");
}

export function formatResult(result: CaseResult): string {
  if (result.crash) {
    return `\u2717 ${result.id} [${result.profile}] CRASHED: ${result.crash}`;
  }
  if (result.matched) return `\u2713 ${result.id} [${result.profile}]`;
  const lines = [
    `\u2717 ${result.id} [${result.profile}] triage=${result.triage}`,
  ];
  for (const d of result.divergences) {
    lines.push(`    ${d.key}`);
    lines.push(`      obsidian: ${JSON.stringify(d.obsidian)}`);
    lines.push(`      ours:     ${JSON.stringify(d.ours)}`);
  }
  return lines.join("\n");
}
