import type { Options } from "mdast-util-to-markdown";
import type { Html, Parents } from "mdast";
import type { Node } from "unist";
import { parentOf } from "./attention-to-markdown.js";
import { writingBox } from "./task-char-to-markdown.js";

/** Whether `parent` holds phrasing content, where an `html` node is inline HTML. */
function phrasing(parent: Parents): boolean {
  return (
    !["root", "blockquote", "listItem", "footnoteDefinition"].includes(
      parent.type as string,
    ) && (parent.type as string) !== "callout"
  );
}

/**
 * Whether `node` opens a paragraph straight after a link definition, which the writer joins on
 * (`quoteBeforeLazyToMarkdown`). The line was the definition's paragraph content; four columns
 * in, it stays so whatever HTML opens it, where at a line start `<!-->` opened a block
 * (`[1]:a` / `····<!-->`, about 10 `pool` census seeds).
 */
function opensAfterDefinition(
  node: Html,
  parent: Parents | undefined,
): boolean {
  if (parent?.type !== "paragraph" || parent.children[0] !== node) return false;
  const siblings = (parentOf.get(parent) as { children?: Node[] } | undefined)
    ?.children;
  if (siblings === undefined) return false;
  return siblings[siblings.indexOf(parent) - 1]?.type === "definition";
}

/** CommonMark's HTML block start conditions 1-6, which hold whatever follows on the line. */
export const BLOCK_START =
  /^<(?:(?:script|pre|style|textarea)(?:[\t\n\f\r >]|$)|!--|\?|![A-Za-z]|!\[CDATA\[|\/?(?:address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)(?:[\t\n\f\r >]|\/>|$))/iu;

/**
 * Whether `node`, opening `parent`'s first line, would open an HTML block written there: a
 * start condition 1-6, or a lone tag (condition 7) with nothing but whitespace after it on its
 * line. The parser never builds such a paragraph or title, but removing a comment does
 * (`keepComments: false`: `<a>%%%%` leaves a paragraph of `<a>`, which came back an HTML block;
 * about 155 grammar and mutant census seeds).
 */
function opensBlock(node: Html, parent: Parents | undefined): boolean {
  // A callout's title is a line of phrasing too: `>[!a] <a>%%%%` with comments removed left a
  // title of `<a>`, which written `> [!a] <a>` came back an empty title over an HTML block.
  if (
    parent === undefined ||
    (parent.type !== "paragraph" &&
      (parent.type as string) !== "calloutTitle") ||
    parent.children[0] !== node
  )
    return false;
  // A task box is written before it on the line (`* [ ] <br>`).
  const item = parentOf.get(parent) as
    (Node & { children?: Node[] }) | undefined;
  if (item && writingBox.has(item) && item.children?.[0] === parent)
    return false;
  const value = node.value || "";
  if (BLOCK_START.test(value)) return true;
  if (/[\r\n]/u.test(value)) return false;
  const next = parent.children[1];
  if (next === undefined) return true;
  // Whitespace only up to a line ending, or ending the paragraph: a whitespace text before
  // another node (`<br>⇥![[d.pdf]]`) leaves the line holding more.
  return (
    next.type === "break" ||
    (next.type === "text" &&
      (/^[ \t]*[\r\n]/u.test(next.value) ||
        (parent.children.length === 2 && /^[ \t]*$/u.test(next.value))))
  );
}

/**
 * An html block is written without its trailing line endings.
 *
 * Stock's handler is `return node.value || ''`, and micromark gives an *unclosed* html
 * block a span that runs through the line ending after it -- so the value ends `\n`
 * while the block separator writes one too. Written raw, the two are added together,
 * and because the comment is unclosed it re-absorbs the surplus on the next parse:
 *
 *     [^9]: x
 *         <!--
 *     [^1]: one
 *     -->
 *
 * gains two line endings per format pass, forever. Reproduced on bare
 * `remark-parse` + `remark-gfm` + `remark-stringify` with none of this package
 * loaded, so the defect is upstream and this is a guard rather than a repair of our
 * own output; the report is held with the others.
 *
 * Only the *trailing* endings go. An html value's interior line endings are its
 * content, and a node whose value is entirely line endings keeps one so the block does
 * not vanish.
 *
 * Counted rather than matched: the ReDoS lint reads a trailing-anchored `\n+$` as a
 * second-degree polynomial, and a loop is the substitution it accepts.
 */
export function htmlTailToMarkdown(
  options: { readonly strict?: boolean } = {},
): Options {
  return {
    handlers: {
      html(node: Html, parent: Parents | undefined) {
        // Inline HTML's continuation lines take three more columns under `strict`: micromark
        // strips up to three from a paragraph's continuation line, so `<a` / `····a>` holds
        // `<a\n·a>`, which written as it reads lost its space (`pool` census seeds). `legacy`
        // keeps a paragraph line's indent in the value.
        const value =
          options.strict === true &&
          parent?.type !== undefined &&
          phrasing(parent)
            ? (node.value || "").replace(/(\r\n?|\n)(?=[ \t])/gu, "$1   ")
            : node.value || "";
        let end = value.length;
        while (end > 0 && value[end - 1] === "\n") end -= 1;
        const written = end === 0 ? value : value.slice(0, end);
        if (options.strict === true && opensAfterDefinition(node, parent))
          return `    ${written}`;
        return opensBlock(node, parent) ? `&#x20;${written}` : written;
      },
    },
  };
}
