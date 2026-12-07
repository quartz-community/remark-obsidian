import type { Root } from "mdast";
import type { Node } from "unist";
import { eachBelow } from "./walk.js";

interface TextNode extends Node {
  value: string;
}

/**
 * Merge adjacent text siblings, as `mdast-util-from-markdown` leaves none. Passes that rebuild
 * text around a node they splice in (the reference passes, chiefly) leave runs like `$`, `~`,
 * and the writer escapes each text against its own characters only: `[^$$[]$\~` (text `$`,
 * then `~`) and `[^$$[]\$\~` (text `$~`) read the same and wrote each other, so formatting found
 * no fixed point (quartz-strict census forms). Only texts that sit next to each other in the
 * source, or that both have no position, and neither carrying `data`.
 */
export function mergeAdjacentTextTransform(tree: Root): void {
  const merge = (node: Node): void => {
    const children = (node as { children?: Node[] }).children;
    if (!children || children.length < 2) return;
    for (let at = children.length - 1; at > 0; at--) {
      const left = children[at - 1]!;
      const right = children[at]!;
      if (!adjacent(left, right)) continue;
      const merged = left as TextNode;
      merged.value += (right as TextNode).value;
      if (merged.position && right.position) {
        merged.position = {
          start: merged.position.start,
          end: right.position.end,
        };
      }
      children.splice(at, 1);
    }
  };
  merge(tree);
  eachBelow(tree, merge);
}

function adjacent(left: Node, right: Node): boolean {
  if (left.type !== "text" || right.type !== "text") return false;
  if (left.data !== undefined || right.data !== undefined) return false;
  const end = left.position?.end.offset;
  const start = right.position?.start.offset;
  if (left.position === undefined && right.position === undefined) return true;
  return end !== undefined && start !== undefined && end === start;
}
