import type { Options, State, Info } from "mdast-util-to-markdown";
import type { Parents, Root, RootContent } from "mdast";
import type { Callout, CalloutTitle } from "../types.js";
import { ON_TITLE_LINE } from "./comment-to-markdown.js";
import { opensUninterruptingList } from "./quote-before-lazy-to-markdown.js";
import { BLOCK_START } from "./html-tail-to-markdown.js";
import { spelledParagraph, spelledParagraphs } from "./formula-spelling.js";

/** A blockquote's own line prefix: `>` alone on a blank line, `> ` otherwise. */
const prefix = (line: string, _index: number, blank: boolean): string =>
  ">" + (blank ? "" : " ") + line;

/**
 * Serialise a callout back to the blockquote it came from.
 *
 * Every other construct this package adds ships a `toMarkdown` handler, but a
 * callout is produced by a transform rather than a syntax extension, so it had
 * none — and `mdast-util-to-markdown` throws `Cannot handle unknown node` on
 * any tree holding one. That made the whole package unserialisable for the
 * commonest Obsidian block, which is the path a formatter takes.
 *
 * The title is phrasing and belongs on the marker line; the body is flow and
 * follows on the next line, not after a blank one, so the two stay in the same
 * quote and the title does not re-parse as a paragraph of its own.
 */
/**
 * Blocks written below an empty title, behind its `&#x20;`, never on the title line. A fence
 * written there never settled and indented code cannot be written there at all; a `%%` comment
 * there took the next comment's opener as its closer and grew a comment every format
 * (`probe/straddle/callout-comment`); and `strict` reads the title line alone, so a paragraph over
 * lines written there lost its inline footnote, highlight, emphasis or code span to the line
 * break (`> [!note] ^[in` / `> inline]`, 7 seeds of the million-seed census).
 */
const BELOW_TITLE_LINE = new Set([
  "code",
  "comment",
  "paragraph",
  // A table's header row there is title text and its delimiter row a paragraph, and a `$$`
  // block is title text, under both presets; below an `&#x20;` title both read as written
  // (`>[!a] %%%%` / `x` / `-|` with comments removed, `forms` corpus).
  "table",
  "math",
]);

/**
 * Whether a footnote definition holds more than one line: on a callout's title line it takes no
 * lazy line under either preset (round 8), so `>[!a]·` / `>[^a]:a` / `$` written
 * `> [!a] [^a]: a` / `>     \$` lost the `$` from it (`pool` census seeds). It goes below the
 * title then, behind `&#x20;`.
 */
/**
 * Whether a quote opens with code through its first children: a fence written on the title line
 * inside it never settled, as one directly there did (`>[!a] >⇥a`, `legacy`: a fence a format,
 * `pool` census seeds).
 */
function opensWithCode(node: RootContent | undefined): boolean {
  let at: RootContent | undefined = node;
  while (at?.type === "blockquote") at = at.children[0];
  return at !== node && at?.type === "code";
}

function overLines(node: RootContent | undefined): boolean {
  if (node?.type !== "footnoteDefinition") return false;
  if (node.children.length > 1) return true;
  let lines = false;
  const pending: unknown[] = [...node.children];
  while (pending.length > 0 && !lines) {
    const at = pending.pop() as {
      type?: string;
      value?: unknown;
      children?: unknown[];
    };
    if (
      at.type === "break" ||
      (typeof at.value === "string" && /[\r\n]/u.test(at.value))
    ) {
      lines = true;
    }
    pending.push(...(at.children ?? []));
  }
  return lines;
}

export function calloutToMarkdown(
  options: { readonly strict?: boolean } = {},
): Options {
  return {
    handlers: {
      callout(
        node: Callout,
        _parent: Parents | undefined,
        state: State,
        info: Info,
      ) {
        const exit = state.enter("blockquote");
        const tracker = state.createTracker(info);
        tracker.move("> ");
        tracker.shift(2);

        const titleNode = node.children.find(
          (child): child is CalloutTitle => child.type === "calloutTitle",
        );
        const body = node.children.filter(
          (child) => child.type !== "calloutTitle",
        ) as RootContent[];

        const fold =
          node.collapsed === true ? "-" : node.collapsed === false ? "+" : "";
        // Phrasing needs the surrounding `before`/`after` as well as the
        // tracker's position, which `current()` alone does not carry. It also
        // needs the `phrasing` construct entered, as the paragraph handler does:
        // every escape the writer keys on it was skipped, so `*em\\*` and
        // `\\[[b]]` in a title came back as emphasis and a wikilink.
        let title = "";
        // As its source spelled it, where the checked writer chose that (`formula-spelling.ts`).
        const spelledTitle =
          titleNode && spelledParagraphs.has(titleNode)
            ? spelledParagraph(titleNode)
            : undefined;
        if (spelledTitle !== undefined) title = spelledTitle;
        else if (titleNode) {
          const exitPhrasing = state.enter("phrasing");
          title = state.containerPhrasing(titleNode, {
            ...info,
            ...tracker.current(),
          });
          exitPhrasing();
        }
        // A title node with nothing in it is a title written empty -- whitespace after the marker,
        // or a block on the title line (`> [!note] [^1]: def`) -- which displays nothing, where
        // no title displays the type. Where its block goes on the title line, a space separates
        // them. Anywhere else it is written `&#x20;`: a marker and a space alone is no title to
        // remark-parse 8, while `> [!note] &#x20;` displays nothing in Obsidian (asked of 1.15.0,
        // as `> [!note] ~~~` does) and both presets read it as an empty title. Writing the block
        // below a bare marker displayed the type instead (about 790 seeds of the million-seed
        // census, under "formatting keeps the tree").
        const empty = titleNode !== undefined && title === "";
        // A quote, list or HTML block on the title line must fit on it: `strict` reads the title
        // line alone (A2), so one opened there ends with the line and the rest is another block
        // (`>[!a]%%%%` / `>>>` / `>>=` with comments removed came back two quotes). So must a
        // definition: one holding indented code is written with a fence over three lines
        // (`>[!a] %%` / `····[^=]:` / `········\``, which grew a fence every format). So must a
        // heading: one holding a line ending is written setext, and its first line on the title
        // line was the title (`>[!a] %%%%` / `**` / `!` / `=` with comments removed).
        const writtenOverLines = (block: RootContent | undefined): boolean => {
          if (
            block === undefined ||
            ![
              "blockquote",
              "callout",
              "list",
              "html",
              "footnoteDefinition",
              "heading",
            ].includes(block.type)
          )
            return false;
          // Rendered to measure, then forgotten: the list writer remembers its last bullet,
          // and a second rendering alternated it (`- item` came back `* item`).
          const bullet = state.bulletLastUsed;
          const written = state.containerFlow(
            { type: "root", children: [block] } satisfies Root,
            tracker.current(),
          );
          state.bulletLastUsed = bullet;
          return /[\r\n]/u.test(written);
        };
        const onTitleLine =
          empty &&
          body.length > 0 &&
          !BELOW_TITLE_LINE.has(body[0]?.type ?? "") &&
          !overLines(body[0]) &&
          !opensWithCode(body[0]) &&
          !writtenOverLines(body[0]);
        if (onTitleLine && body[0]) ON_TITLE_LINE.add(body[0]);
        // `strict` reads the type from decoded text, so a character that opens a construct is
        // written escaped, as it was read: `>[!\_a_]` (type `_a_`) came back emphasis, no
        // callout (census examples). `legacy` takes the type raw.
        const spelled =
          node.calloutMetadata === undefined
            ? node.calloutType
            : `${node.calloutType}|${node.calloutMetadata}`;
        const type =
          options.strict === true
            ? spelled.replace(/\\(?=[!-/:-@[-`{-~])|[`*_~=$%[<&]/gu, "\\$&")
            : spelled;
        const head = `[!${type}]${fold}${
          title ? ` ${title}` : onTitleLine ? " " : empty ? " &#x20;" : ""
        }`;

        const rest =
          body.length > 0
            ? state.containerFlow(
                { type: "root", children: body } satisfies Root,
                tracker.current(),
              )
            : "";

        // An empty title over a definition is the definition written ON the title line, the
        // spelling both presets read back as it. Any block that stood there: both presets mark a
        // title line holding a block with a title node that has no children (`> [!note] <br>`
        // too). Not code, a comment or a paragraph: see `BELOW_TITLE_LINE`.
        // A quote opening the body goes after a blank `>` line, as `containerFlow` separates any
        // two blocks: written straight under the title, micromark reads an ordered item that cannot
        // interrupt (`2.`) opening it as a paragraph (`> [!a]` / `> > 2. x`; its departure from
        // CommonMark, open item 2), so formatting lost the list (a `structure` census family).
        // A list whose first item opens with a list that cannot interrupt a paragraph (`* 2.`,
        // `- 0.`) takes the blank line the source had: `strict` reads it straight under the
        // title as interrupting the title's paragraph, and `2.` as text (`>[!a]` / `>` /
        // `>* 2)`, `structure` census seeds). A direct `2. x` reads as a list either way, and
        // remark-parse 8 reads both.
        const firstItem = (
          body[0] as { type: string; children?: RootContent[] }
        )?.children?.[0] as { children?: RootContent[] } | undefined;
        const between =
          body[0]?.type === "blockquote" ||
          (options.strict === true &&
            body[0]?.type === "list" &&
            firstItem?.children?.[0] !== undefined &&
            opensUninterruptingList(firstItem.children[0])) ||
          // And HTML that cannot interrupt a paragraph (start condition 7), which straight under
          // the marker line was that line's text: `>[!a]` / `>` / `><a>` / `>-` came back a
          // heading (`strict` census examples).
          // Only with no title: the reading pass gives a title its own line (A2), so a referee
          // callout's `<br>` under one moved for nothing.
          (options.strict === true &&
            titleNode === undefined &&
            body[0]?.type === "html" &&
            !BLOCK_START.test((body[0] as { value: string }).value))
            ? "\n\n"
            : "\n";
        // A title over lines under `strict` came from lazy lines: the title line stands alone
        // (A2), so written behind `> ` its later lines were the body. They are written without the
        // prefix, as the note had them (`>[!a] $` / `⇥-` / `]$a\@a.e`, a formula holding the
        // line ending). `legacy` never reads a lazy line into a title.
        const titleLines =
          options.strict === true ? head.split(/\r\n|\r|\n/u).length : 1;
        const value = state.indentLines(
          rest === ""
            ? head
            : onTitleLine
              ? `${head}${rest}`
              : `${head}${between}${rest}`,
          (line, index, blank) =>
            index > 0 && index < titleLines ? line : prefix(line, index, blank),
        );
        exit();
        return value;
      },

      calloutTitle(
        node: CalloutTitle,
        _parent: Parents | undefined,
        state: State,
        info: Info,
      ) {
        const exit = state.enter("phrasing");
        const value = state.containerPhrasing(node, info);
        exit();
        return value;
      },
    },
  };
}
