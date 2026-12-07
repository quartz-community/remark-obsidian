import type { Root } from "mdast";
import type { Node, Parent } from "unist";

import { visit } from "./visit.js";

/**
 * A setext heading directly under a link reference definition starts on its own line.
 *
 * micromark builds a setext heading from the paragraph that held the definitions before it, and
 * `mdast-util-from-markdown` starts the heading where that paragraph started: `[foo]: /url` /
 * `bar` / `===` (CommonMark spec example 215) puts the heading at 0-19, over the definition at
 * 0-11, two siblings overlapping. `remark-parse` + `remark-gfm` do the same. remark-parse 8, and
 * so `legacy` and Obsidian, start it at `bar`, 12. A heading's start moves to its first child's
 * when a sibling before it ends past its start; one whose first child has no position (GFM's
 * literal autolinks splice those) is left.
 */
export function setextStartTransform(tree: Root): void {
  visit(tree, (node: Node) => {
    const children = (node as Parent).children;
    if (!Array.isArray(children)) return;
    for (let index = 1; index < children.length; index++) {
      const heading = children[index]!;
      if (heading.type !== "heading") continue;
      const start = heading.position?.start;
      const previousEnd = children[index - 1]!.position?.end.offset;
      if (start?.offset === undefined || previousEnd === undefined) continue;
      if (previousEnd <= start.offset) continue;
      const first = (heading as Parent).children[0]?.position?.start;
      if (first?.offset === undefined || first.offset < previousEnd) continue;
      heading.position!.start = { ...first };
    }
  });
}
