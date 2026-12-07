import type { Root } from "mdast";
import type { Node } from "unist";
import { decodeString } from "micromark-util-decode-string";
import { visit } from "./visit.js";

/** Each node's label as written, where decoding changed it (`strict`), for the writer. */
export const spelledLabels = new WeakMap<Node, string>();

/**
 * Record a label's spelling where decoding changed it (`strict`), as `legacy`'s adapter does in
 * `data.spelledLabel`, here beside the tree (`spelledLabels`): stock `remark-parse` holds no
 * such field, and `strict.test.ts` compares trees with it. `mdast-util-from-markdown` reports
 * the label decoded and takes the identifier from the raw text, as CommonMark matches labels
 * with their escapes undecoded, so the writer wrote another identifier: `[\%]:a` came back
 * `[%]: a` (`pool` census seeds), and a shortcut `[bar\\⇥]` was written in full with its
 * decoded label, which names nothing. On one line only: a label crossing a container's line
 * ending carries its prefixes.
 */
export function spelledLabelTransform(tree: Root, source: string): void {
  visit(tree, (node: Node) => {
    if (node.type !== "definition" && node.type !== "linkReference") return;
    const reference = node as Node & {
      label?: string | null;
      referenceType?: string;
    };
    const label = reference.label;
    const start = node.position?.start?.offset;
    const end = node.position?.end?.offset;
    if (!label || start === undefined || end === undefined) return;
    // A shortcut or collapsed reference's label is its first bracket pair, a full one's its last.
    const raw =
      node.type === "definition" || reference.referenceType !== "full"
        ? labelAt(source, start)
        : lastLabelBefore(source, end);
    if (raw === undefined || raw === label || /[\r\n]/u.test(raw)) return;
    if (decodeString(raw) !== label) return;
    spelledLabels.set(node, raw);
  });
}

/** The label opening at `[` at `start`, up to its first unescaped `]`. */
function labelAt(source: string, start: number): string | undefined {
  if (source[start] !== "[") return undefined;
  for (let at = start + 1; at < source.length; at++) {
    if (source[at] === "\\") at++;
    else if (source[at] === "]") return source.slice(start + 1, at);
    else if (source[at] === "[") return undefined;
  }
  return undefined;
}

/** The label of the bracket pair ending at `end` (exclusive). */
function lastLabelBefore(source: string, end: number): string | undefined {
  if (source[end - 1] !== "]") return undefined;
  for (let at = end - 2; at >= 0; at--) {
    if (source[at] === "[" && source[at - 1] !== "\\") {
      return source.slice(at + 1, end - 1);
    }
    if (source[at] === "]" && source[at - 1] !== "\\") return undefined;
  }
  return undefined;
}
