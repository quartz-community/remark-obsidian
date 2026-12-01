import type { CompileContext, Extension } from "mdast-util-from-markdown";
import type { Paragraph } from "mdast";
import type { Token } from "micromark-util-types";

/**
 * Keep a task box that GFM's tokenizer misplaces outside its list item, as text.
 *
 * `micromark-util-subtokenize` (2.1.0, `dev/index.js:51`) marks the text after a list item's
 * prefix as the item's first content, skipping one blank line ending first so that `-` / `··[ ] x`
 * still makes a task. It never checks that the item outlives that line ending: in `-` / `[ ] x`
 * the empty item ends there, and the root paragraph after it is marked anyway. The task check
 * then fires outside any item. `mdast-util-gfm-task-list-item` asserts it is in one -- under the
 * `development` condition stock `remark-parse` + `remark-gfm` throw -- and otherwise sets
 * `checked` on the root and drops the box's characters: the paragraph read ` x`. CommonMark
 * reads `[ ] x` (the mutant census, 29 seeds).
 *
 * Registered after `remark-gfm`'s handlers, so these win: the check's value marks a list item
 * only, and a check that closed anywhere else becomes the paragraph's first text. The data after
 * it joins that text, as it does for any text before data.
 */
export function taskCheckOutsideItemFromMarkdown(): Extension {
  return {
    exit: {
      taskListCheckValueChecked: exitValue,
      taskListCheckValueUnchecked: exitValue,
      taskListCheck: exitCheck,
    },
  };
}

function exitValue(this: CompileContext, token: Token) {
  const node = this.stack[this.stack.length - 2];
  if (node?.type === "listItem") {
    node.checked = (token.type as string) === "taskListCheckValueChecked";
  }
}

function exitCheck(this: CompileContext, token: Token) {
  if (this.stack[this.stack.length - 2]?.type === "listItem") return;
  const paragraph = this.stack[this.stack.length - 1] as Paragraph;
  paragraph.children.push({
    type: "text",
    value: this.sliceSerialize(token),
    position: {
      start: {
        line: token.start.line,
        column: token.start.column,
        offset: token.start.offset,
      },
      end: {
        line: token.end.line,
        column: token.end.column,
        offset: token.end.offset,
      },
    },
  });
}
