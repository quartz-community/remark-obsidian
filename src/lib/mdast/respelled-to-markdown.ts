import type { Delete, InlineCode, Parents } from "mdast";
import type { Handle, Info, Options, State } from "mdast-util-to-markdown";
import type { Node } from "unist";
import { defaultHandlers } from "mdast-util-to-markdown";
import { flippedAttention } from "./attention-to-markdown.js";

/**
 * Two more spellings the checked writer can try (`checked-writing.ts`), through the same set as
 * attention markers turned round (`flippedAttention`). Written plainly, both handlers give what
 * upstream's do.
 *
 * - A strikethrough with one `~` on each side (`strict` only: GFM reads `~x~`, remark-parse 8
 *   does not). `[^~~]~]~`, a bare reference to `~~` then a strikethrough, was written
 *   `[^~~]~~]~~`, whose `~~` pairs with the label's.
 * - A code span fenced one backtick wider than upstream chooses. ``[^\``]`` ``, a bare
 *   reference then the code ` `, was written with a fence of one, which pairs with the label's
 *   backticks.
 */
/**
 * Code spans over lines the checked writer asks for widened but NOT joined: its flip writes such
 * a span on one line, and this is the other spelling. After a bare label holding a backtick
 * (``[^`]`` / `····```), the joined span's fence of one pairs with the label's; widened over
 * lines it reads back. Widening the joined one instead broke the join's own cases.
 */
export const widenedOnly = new Set<Node>();

/**
 * The lengths of the backtick runs in the labels of footnote references before `node` in
 * `parent`: a code span's fence as long as one of them pairs with it (`[^``]` then `` `e` ``
 * written with a fence of two).
 */
function labelRuns(node: InlineCode, parent: Parents | undefined): Set<number> {
  const runs = new Set<number>();
  const siblings = (parent as { children?: Node[] } | undefined)?.children;
  if (!siblings) return runs;
  for (const sibling of siblings) {
    if (sibling === node) break;
    if (sibling.type !== "footnoteReference") continue;
    const label = String((sibling as { label?: unknown }).label ?? "");
    for (const run of label.match(/`+/gu) ?? []) runs.add(run.length);
  }
  return runs;
}

export function respelledToMarkdown(options: {
  readonly strict: boolean;
}): Options {
  // `mdast-util-gfm-strikethrough`'s handler (lib/index.js, `handleDelete`), which
  // `mdast-util-to-markdown` writes through its `attention` hook, with the flip there.
  const strikethrough = ((
    node: Delete,
    _parent: Parents | undefined,
    state: State,
    info: Info,
  ) => {
    const tracker = state.createTracker(info);
    const sequence = state.stack.includes("strikethrough" as never)
      ? "~"
      : "~~";
    const exit = state.enter("strikethrough" as never);
    let value = tracker.move(sequence);
    value += state.containerPhrasing(node, {
      ...tracker.current(),
      before: value,
      after: "~",
    });
    value += tracker.move(sequence);
    exit();
    return value;
  }) as Handle & {
    peek: () => string;
    attention: (node: Delete) => {
      construct: string;
      markers: string[];
      sizes: number[];
    };
  };
  strikethrough.peek = () => "~";
  strikethrough.attention = (node) => ({
    construct: "strikethrough",
    markers: ["~"],
    sizes: options.strict && flippedAttention.has(node) ? [1, 2] : [2, 1],
  });

  // `mdast-util-gfm-table`'s handler (lib/index.js, `inlineCodeWithTable`), which this one
  // replaces, with the flip: a `|` in a cell's code is escaped.
  const inlineCode: Handle = (
    node: InlineCode,
    parent: Parents | undefined,
    state: State,
  ) => {
    let written = defaultHandlers.inlineCode(node, parent, state);
    const runs = options.strict ? labelRuns(node, parent) : new Set<number>();
    const overLines = /[\r\n]/u.test(node.value);
    if (flippedAttention.has(node) && overLines && !widenedOnly.has(node)) {
      // A code span over lines, written on one: CommonMark renders its line endings as spaces
      // (6.1), and both presets read them so. Written over lines, the next line loses the
      // indent the source kept, and ``` there opens a fence: `>>>:```` / `~`a``` /
      // `>>>·····```` came back a paragraph and a code block.
      written = defaultHandlers.inlineCode(
        { ...node, value: node.value.replace(/\r\n|\r|\n/gu, " ") },
        parent,
        state,
      );
    } else if (flippedAttention.has(node) || runs.size > 0) {
      // Also unflipped after a footnote label holding a backtick, under `strict`: a fence of one
      // pairs with the label's (`[^\`code`]` then `` `x` ``, structure seed 15425, where the
      // checked writer's flip found it only past its read budget in a long note).
      const fence = /^`+/u.exec(written)?.[0].length ?? 1;
      const inner = written.slice(fence, written.length - fence);
      let sequence = "`".repeat(fence + 1);
      while (
        runs.has(sequence.length) ||
        new RegExp(`(^|[^\`])${sequence}([^\`]|$)`, "u").test(inner)
      ) {
        sequence += "`";
      }
      written = `${sequence}${inner}${sequence}`;
    }
    if (state.stack.includes("tableCell")) {
      written = written.replace(/\|/gu, "\\$&");
    }
    return written;
  };
  (inlineCode as Handle & { peek: () => string }).peek = () => "`";

  return { handlers: { delete: strikethrough, inlineCode } };
}
