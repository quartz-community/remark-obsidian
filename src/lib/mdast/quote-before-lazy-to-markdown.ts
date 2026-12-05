import { defaultHandlers, type Options } from "mdast-util-to-markdown";
import type { Blockquote, Parents } from "mdast";

/**
 * Whether `node` ends in a paragraph through its last children, the only block a lazy line
 * continues. A list ending in a closed fence (`* ```` / `  ```` / `  a`) takes no lazy line.
 */
function endsInParagraph(node: {
  type: string;
  children?: unknown[];
}): boolean {
  let at: { type: string; children?: unknown[] } | undefined = node;
  while (at) {
    if (at.type === "paragraph" || at.type === "calloutTitle") return true;
    // A callout with no title node ends in its marker line, a paragraph to a lazy line
    // (`2)` / `···>[!a]` / `···>` / `···[`: `strict` census examples).
    if (at.type === "callout" && (at.children?.length ?? 0) === 0) return true;
    if (
      at.type !== "list" &&
      at.type !== "listItem" &&
      at.type !== "blockquote" &&
      at.type !== "callout" &&
      at.type !== "footnoteDefinition"
    ) {
      return false;
    }
    at = at.children?.at(-1) as typeof at;
  }
  return false;
}

/**
 * Whether the first line written for `node` holds a list that cannot interrupt a paragraph: an
 * empty item, or an ordered one not starting at 1, through first lists, items and quotes.
 */
export function opensUninterruptingList(node: {
  type: string;
  children?: unknown[];
}): boolean {
  let at: { type: string; children?: unknown[] } | undefined = node;
  while (at) {
    if (at.type === "list") {
      const list = at as { ordered?: boolean | null; start?: number | null };
      if (list.ordered && (list.start ?? 1) !== 1) return true;
      const first = at.children?.[0] as typeof at | undefined;
      if (!first || (first.children?.length ?? 0) === 0) return true;
      // And through a quote, whose first line is the same line (`>` / `>>2)`, `1. >2)`: about 30
      // `structure` census seeds).
    } else if (at.type !== "listItem" && at.type !== "blockquote") {
      return false;
    }
    at = at.children?.[0] as typeof at;
  }
  return false;
}

/**
 * A quote straight before a paragraph in a tight list item ends on an empty `>` line (`strict`).
 * `mdast-util-to-markdown` joins a tight item's children with no blank line (`joinDefaults`), so
 * `* >a` / `  >` / `  a` -- a quote and a paragraph -- was written `* > a` / `  a`, where `a` is
 * the quote's lazy line (about 130 `structure` census seeds). A blank line would make the item
 * loose; the empty quote line is how the source ended the quote's paragraph. `legacy` is left
 * alone: remark-parse 8 continues the quote over that line, so it never builds this tree.
 */
export function quoteBeforeLazyToMarkdown(): Options {
  return {
    // A list or a callout before a paragraph in a tight item takes a blank line instead: the
    // paragraph was the inner item's lazy line (`>- 0. a` / `>` / `>   a`), or the callout
    // title's. mdast counts the blank line as the inner list's, so the item stays tight. So
    // does a footnote definition, whose paragraph took the next one as its lazy line
    // (`>- [^a]:a` / `>` / `>   a`, about 50 `structure` census seeds).
    join: [
      // A paragraph opening with inline HTML straight after a link definition joins it: the line
      // was the definition's paragraph content, where a type-7 tag cannot interrupt, so
      // `[a]:a` / `<a>` holds a paragraph of HTML, which after a blank line is an HTML block
      // (12 `pool` census seeds).
      (left, right) =>
        left.type === "definition" &&
        right.type === "paragraph" &&
        right.children[0]?.type === "html"
          ? 0
          : undefined,
      // And a comment after a definition ending in a paragraph: a `%%` line straight under a
      // definition's text is more of that text (D5), so `>* [^3]:[` / `>` / `>   %%` came back
      // with the comment as text (`strict`, `structure` census examples).
      (left, right, parent) =>
        (right.type === "paragraph" ||
          // And a link definition or a table, which no more interrupt the paragraph
          // (`>* 1. ]` / `>` / `>   a||` / `>   -|-` came back the table as the item's text).
          right.type === "definition" ||
          right.type === "table" ||
          ((right.type as string) === "comment" &&
            left.type === "footnoteDefinition")) &&
        (left.type === "list" ||
          (left.type as string) === "callout" ||
          left.type === "footnoteDefinition") &&
        endsInParagraph(left) &&
        "spread" in parent &&
        (parent as { spread?: boolean | null }).spread === false
          ? 1
          : undefined,
      // A list that cannot interrupt a paragraph, after one in a tight item, takes a blank line
      // too: removing a comment (`keepComments: false`) leaves `1. a` / `   * %%` an empty item,
      // which written straight under `a` was its text (`pool` census seeds, drawn options).
      // And a table: under a paragraph its header row was the paragraph's last line, so
      // `>- [|b` / `-|-` / `>   -|-` (a paragraph and a table) came back one table (76 `pool`
      // census examples).
      // And a paragraph after a table, which joined on is another row: GFM continues a table
      // over any line that opens no other block (`* a|` / `  |-` / `·||`, census examples).
      (left, right, parent) =>
        left.type === "table" &&
        right.type === "paragraph" &&
        "spread" in parent &&
        (parent as { spread?: boolean | null }).spread === false
          ? 1
          : undefined,
      (left, right, parent) =>
        left.type === "paragraph" &&
        ((right.type === "list" && opensUninterruptingList(right)) ||
          right.type === "table") &&
        "spread" in parent &&
        (parent as { spread?: boolean | null }).spread === false
          ? 1
          : undefined,
    ],
    handlers: {
      blockquote(node: Blockquote, parent: Parents | undefined, state, info) {
        const written = defaultHandlers.blockquote(node, parent, state, info);
        const siblings = parent?.children ?? [];
        const next = siblings[siblings.indexOf(node as never) + 1];
        const tight =
          parent !== undefined &&
          "spread" in parent &&
          (parent as { spread?: boolean | null }).spread === false;
        // And a quote straight AFTER a paragraph in a tight item opens on an empty `>` line where
        // its first line holds a list that cannot interrupt a paragraph: the quote line itself
        // interrupts the paragraph, and micromark reads its content as interrupting too, so
        // `1. a` / `   >` / `   >0.` written `1. a` / `   > 0.` held the text `0.` (about 40
        // `structure` census seeds).
        const previous = siblings[siblings.indexOf(node as never) - 1];
        const opened =
          tight &&
          previous?.type === "paragraph" &&
          node.children[0] !== undefined &&
          opensUninterruptingList(node.children[0])
            ? `>\n${written}`
            : written;
        // And before a link definition or a table, neither of which interrupts a paragraph on
        // a lazy line: `>1. >_` / `>    >` / `>    [1]:[` came back the definition as the
        // quote's text (`structure` census examples).
        return tight &&
          (next?.type === "paragraph" ||
            next?.type === "definition" ||
            next?.type === "table") &&
          endsInParagraph(node)
          ? `${opened}\n>`
          : opened;
      },
    },
  };
}
