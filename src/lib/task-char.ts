import type { Root } from "mdast";
import { visit } from "./visit.js";

export function customTaskCharTransform(tree: Root, source?: string) {
  visit(tree, "listItem", (node: any) => {
    if (typeof node.checked === "boolean") {
      let char = node.checked ? "x" : " ";

      // Recover original character (e.g. "X" vs "x") from source
      if (source && node.position?.start?.offset != null) {
        const slice = source.slice(
          node.position.start.offset,
          node.position.start.offset + 20,
        );
        // A line ending inside the box is GFM's space too (`- [` / `]`, its check reads a line
        // ending as whitespace), and the box is the first one, not a `[x]` further on: the search
        // skipped the two-character box and took `[[]` on the next line, so the box was written
        // `[[]` (census forms, strict).
        const m = slice.match(/\[(\r\n|[^\]])\]/);
        if (m) {
          char = /^[\r\n]/u.test(m[1]!) ? " " : m[1]!;
        }
      }

      node.data ??= {};
      node.data.taskChar = char;
      node.data.hProperties ??= {};
      node.data.hProperties.dataTaskChar = char;
      return;
    }

    const firstChild = node.children?.[0];
    if (!firstChild || firstChild.type !== "paragraph") return;

    const firstText = firstChild.children?.[0];
    if (!firstText || firstText.type !== "text") return;

    // One UTF-16 unit, never a line terminator: Obsidian reads `- [\u2029] x` as no task, while
    // a tab, U+0085 or `[` is one (found by `fuzz/charclass-sweep.ts`). An astral character
    // is two units, so it fails here as it does in the app.
    const match = firstText.value.match(/^\[([^\]\u2028\u2029])\]\s/);
    if (!match) return;
    // Spelled so in the source: the value is decoded, and `\[ ] x` or `&#91; ] x` is text to GFM
    // and to Obsidian (`legacy`). Formatting writes a literal `[ ]` opening an item as `\[ ]`, so
    // this turned it into a box on the next parse (the mutant census, once `-` / `[ ] x` stopped
    // throwing: `[^1]: -` / `[ ] x`).
    const at = firstText.position?.start?.offset;
    if (source && typeof at === "number" && !source.startsWith(match[0], at)) {
      return;
    }

    const taskChar = match[1];

    node.checked = taskChar !== " ";
    node.data ??= {};
    node.data.taskChar = taskChar;
    node.data.hProperties ??= {};
    node.data.hProperties.dataTaskChar = taskChar;

    firstText.value = firstText.value.slice(match[0].length);

    if (firstText.value.length === 0) {
      firstChild.children.shift();
    } else if (
      firstText.position &&
      typeof firstText.position.start.offset === "number"
    ) {
      firstText.position.start.column += match[0].length;
      firstText.position.start.offset += match[0].length;
      // The paragraph starts after the box too, as `mdast-util-gfm-task-list-item` places it for
      // `[ ]` and `[x]`: a custom box left it starting AT the box, overlapping the marker.
      if (firstChild.position) {
        firstChild.position.start = { ...firstText.position.start };
      }
    }
  });
}

/**
 * The line ending after a task box, whole. `mdast-util-gfm-task-list-item` removes the one
 * character after `[ ]`, which is all of `\n` but only the `\r` of `\r\n`: `- [ ]` / `·a` held
 * `\na` under `\r\n` and `a` under `\n`, and with `positionedBreaks` a `break` opened the item
 * (upstream's own defect; stock `remark-gfm` reads the same). The `\n` left over goes, and the
 * text starts after it.
 */
export function taskBoxLineEndingTransform(tree: Root, source: string): void {
  visit(tree, "listItem", (node: any) => {
    if (typeof node.checked !== "boolean") return;
    const paragraph = node.children?.[0];
    const text =
      paragraph?.type === "paragraph" ? paragraph.children?.[0] : undefined;
    if (text?.type !== "text" || !text.value.startsWith("\n")) return;
    const start = text.position?.start;
    if (typeof start?.offset !== "number") return;
    if (source[start.offset] !== "\n" || source[start.offset - 1] !== "\r")
      return;
    text.value = text.value.slice(1);
    const after = { line: start.line + 1, column: 1, offset: start.offset + 1 };
    if (text.value === "") {
      paragraph.children.shift();
    } else {
      text.position.start = after;
    }
    if (
      paragraph.position &&
      paragraph.position.start.offset === start.offset
    ) {
      paragraph.position.start = { ...after };
    }
  });
}
