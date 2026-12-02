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
    if (
      at.type !== "list" &&
      at.type !== "listItem" &&
      at.type !== "blockquote" &&
      at.type !== "callout"
    ) {
      return false;
    }
    at = at.children?.at(-1) as typeof at;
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
    // title's. mdast counts the blank line as the inner list's, so the item stays tight.
    join: [
      (left, right, parent) =>
        right.type === "paragraph" &&
        (left.type === "list" || (left.type as string) === "callout") &&
        endsInParagraph(left) &&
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
        return tight && next?.type === "paragraph" && endsInParagraph(node)
          ? `${written}\n>`
          : written;
      },
    },
  };
}
