import type { Options, State, Info } from "mdast-util-to-markdown";
import { defaultHandlers } from "mdast-util-to-markdown";
import type { ListItem, Parents } from "mdast";
import type { Node } from "unist";

/**
 * Whether a definition's later lines need the item's 4-column indent under `legacy`: more than
 * one block, or a first block that is no paragraph, whose own lines are not lazy. Written 3 wide,
 * `1. [^a]: > a` / `       > a` read its second line as a quote of its own (a `structure`
 * census family); a paragraph's lazy lines read the same at either width.
 */
function definitionNeedsWidth(definition: { children: Node[] }): boolean {
  const [first] = definition.children;
  return (
    definition.children.length > 1 ||
    (first !== undefined && first.type !== "paragraph")
  );
}

export function taskCharToMarkdown(
  options: { readonly legacy?: boolean } = {},
): Options {
  return {
    unsafe: [{ atBreak: true, character: "-", after: "[:|-]" }],
    handlers: {
      listItem(
        node: ListItem,
        parent: Parents | undefined,
        state: State,
        info: Info,
      ) {
        const taskChar =
          (node.data as { taskChar?: string } | undefined)?.taskChar ??
          (typeof node.checked === "boolean"
            ? node.checked
              ? "x"
              : " "
            : null);

        // `legacy`: an item whose definition holds more than one block is written with a 4-column
        // content indent. remark-parse 8 strips an item's content as if its marker were 4 wide,
        // so the definition's later blocks, written at 3 + 4 columns, fell out of it
        // (`1. [^1]: def` / blank / `       x`; about 30 corpus documents).
        // So is an ordered item opening with a list on its marker line: `2. * ```` / `     a` /
        // `     ```` closed no fence, the inner item's content reaching only the column after a
        // 4-wide `2. ` (a `structure` census family). Measured for every outer and inner marker:
        // a one-digit `N. ` is the only outer marker remark-parse 8 widens, and bullets and `N)`
        // hold at CommonMark's width -- the writer writes `.` for both ordered delimiters.
        const wide =
          options.legacy === true &&
          (node.children.some(
            (child) =>
              (child.type as string) === "footnoteDefinition" &&
              definitionNeedsWidth(child as unknown as { children: Node[] }),
          ) ||
            ((parent as { ordered?: boolean | null } | undefined)?.ordered ===
              true &&
              node.children[0]?.type === "list"));
        // The width holds for the whole item, items inside it included: remark-parse 8 reads them
        // against the widened column too. Narrowed to the one item, `2. [^3]: > %%` inside such an
        // item was written 3 wide and lost its comment's closer (a `structure` census seed).
        const indent = state.options.listItemIndent;
        if (wide) state.options.listItemIndent = "tab";
        // Written in this frame, not a helper's: an item nested in an item recurses through
        // here, and every frame per level brings the stack's limit closer (a list nests about
        // 1,400 deep under `legacy`).
        try {
          const head = node.children[0];
          // Not only over a paragraph: a label straight after a task box is a definition inside
          // the item, and without the box `- [>] [^b]: x` was written `* [^b]: x`, losing the task
          // (found by the stricter round-trip check, "formatting keeps the tree").
          // Any block, under `legacy`: `- [ ]⇥~~~` is a task holding a code block, and a table
          // too. `strict` builds a task only over a paragraph, as GFM does, so it never asks.
          // And over nothing: remark-parse 8 reads `- [ ] ` as an empty task item, which was
          // written `*` (about 780 seeds of the million-seed census).
          const isTask = taskChar !== null;

          if (!isTask) {
            return defaultHandlers.listItem(node, parent, state, info);
          }

          const checkbox = `[${taskChar}] `;
          const tracker = state.createTracker(info);
          tracker.move(checkbox);

          // Clear `checked` so the default handler does not interfere,
          // then restore it after serialization.
          const savedChecked = node.checked;
          delete node.checked;

          let value = defaultHandlers.listItem(node, parent, state, {
            ...info,
            ...tracker.current(),
          });

          node.checked = savedChecked;

          // An empty item is its marker alone; the box needs the space after it.
          if (head === undefined) return `${value.trimEnd()} ${checkbox}`;
          // An empty paragraph under the box: `strict` reads `- [ ]⍽` (a no-break space after
          // the box) as a task over nothing, where `- [ ] ` is the text `[ ]`, so the no-break
          // space goes back. Written as the marker alone, the box was lost (about 20 mutant
          // census seeds).
          if (
            head.type === "paragraph" &&
            head.children.length === 0 &&
            node.children.length === 1 &&
            /^(?:[*+-]|\d+[.)])$/u.test(value.trim())
          ) {
            return `${value.trim()} [${taskChar}] `;
          }

          // Inject checkbox after the bullet marker on the first line. `N)` too: the writer
          // alternates to it for an ordered list straight after another, and `1.` / `2) [a] a`
          // lost its box (a `structure` census family, both presets).
          value = value.replace(
            /^([*+-]|\d+[.)])([\r\n]| {1,3})/,
            (match: string) => match + checkbox,
          );

          return value;
        } finally {
          state.options.listItemIndent = indent;
        }
      },
    },
  };
}
