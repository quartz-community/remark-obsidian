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

/** A shortcut or collapsed reference's label as written, with what it read as then. */
export interface ReferenceForm {
  readonly raw: string;
  readonly label: string;
  readonly content: string;
}

/**
 * Each shortcut or collapsed reference's label as the source spelled it, for the writer, beside
 * the tree as `spelledLabels` is. Upstream writes such a reference in full once its text,
 * written, differs from its label: `![foo *bar*]` over `[foo *bar*]: train.jpg` came back
 * `![foo bar][foo *bar*]` and `[Foo*bar\]]` `[Foo\*bar\]][Foo*bar\]]`, a full reference
 * (spec examples `images/573`, `576`, `585`, `589` and `link-reference-definitions/194`, under
 * both presets). Its text was read from the label, so the label as written is a spelling of
 * both, for as long as neither changed.
 */
export const referenceForms = new WeakMap<Node, ReferenceForm>();

/** What a reference's text reads as, positions and `data` aside: an image's alt, a link's children. */
export function referenceContent(node: Node): string {
  const reference = node as Node & { alt?: string | null; children?: Node[] };
  if (node.type === "imageReference") return reference.alt ?? "";
  return JSON.stringify(reference.children ?? [], (key, value: unknown) =>
    key === "position" || key === "data" ? undefined : value,
  );
}

export function recordReferenceForms(tree: Root, source: string): void {
  visit(tree, (node: Node) => {
    if (node.type !== "linkReference" && node.type !== "imageReference") {
      return;
    }
    const reference = node as Node & {
      label?: string | null;
      referenceType?: string;
    };
    if (reference.referenceType === "full" || !reference.label) return;
    const start = node.position?.start?.offset;
    if (start === undefined) return;
    const open = node.type === "imageReference" ? start + 1 : start;
    if (node.type === "imageReference" && source[start] !== "!") return;
    const raw = labelAt(source, open);
    if (raw === undefined || /[\r\n]/u.test(raw)) return;
    referenceForms.set(node, {
      raw,
      label: reference.label,
      content: referenceContent(node),
    });
  });
}
