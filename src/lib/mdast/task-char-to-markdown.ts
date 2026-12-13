import type { Options, State, Info } from "mdast-util-to-markdown";
import { defaultHandlers } from "mdast-util-to-markdown";
import type { ListItem, Parents } from "mdast";
import type { Node } from "unist";
import { parentOf } from "./attention-to-markdown.js";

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

/** The block after `node`, by the parents the attention writer records at the root. */
function blockAfter(node: Node): Node | undefined {
  const siblings = (parentOf.get(node) as { children?: Node[] } | undefined)
    ?.children;
  return siblings?.[siblings.indexOf(node) + 1];
}

/** Whether `node` is written opening with `*`, `-` or `+`: a break, or attention or such text. */
function opensWithBullet(node: Node | undefined): boolean {
  if (node?.type === "thematicBreak") return true;
  if (node?.type !== "paragraph") return false;
  const first = (node as unknown as { children: Node[] }).children[0];
  return (
    first?.type === "emphasis" ||
    first?.type === "strong" ||
    (first?.type === "text" &&
      /^[*+-]/u.test((first as unknown as { value: string }).value))
  );
}

/**
 * Whether `node` is written opening with whitespace remark-parse 8 sees (JavaScript's `\s`, a
 * no-break space included): HTML keeping its indent, or a paragraph whose text kept it. After an
 * empty last item written as its bare marker, that line is the item's content over the blank
 * line between (`-` / `⍽` / `_a_`, `- ` / blank / `·<a>`: `legacy` census examples).
 */
function opensWithWhitespace(node: Node | undefined): boolean {
  if (node?.type === "html") {
    return /^\s/u.test((node as unknown as { value: string }).value);
  }
  if (node?.type !== "paragraph") return false;
  const first = (node as unknown as { children: Node[] }).children[0];
  return (
    first?.type === "text" &&
    /^\s/u.test((first as unknown as { value: string }).value)
  );
}

/** Whether `node` is a paragraph whose text opens with digits and `.` or `)`. */
function opensWithOrdinal(node: Node | undefined): boolean {
  if (node?.type !== "paragraph") return false;
  const first = (node as unknown as { children: Node[] }).children[0];
  return (
    first?.type === "text" &&
    /^\d+[.)]/u.test((first as unknown as { value: string }).value)
  );
}

/** Whether `node`'s last line is an empty item or an empty quote, through last children. */
function endsEmpty(node: Node): boolean {
  let at: Node | undefined = node;
  while (
    at &&
    [
      "list",
      "listItem",
      "blockquote",
      "callout",
      "footnoteDefinition",
    ].includes(at.type)
  ) {
    const children: Node[] | undefined = (at as { children?: Node[] }).children;
    if (!children?.length) return at.type !== "list";
    at = children.at(-1);
  }
  return false;
}

/** Whether `node` ends in a paragraph through last lists, items and quotes. */
function endsInParagraph(node: Node): boolean {
  let at: Node | undefined = node;
  while (at && ["list", "listItem", "blockquote"].includes(at.type)) {
    at = (at as { children?: Node[] }).children?.at(-1);
  }
  return at !== node && at?.type === "paragraph";
}

/**
 * Whether a paragraph written straight under `node` is its lazy line: it ends, through last
 * lists, items, quotes, callouts and definitions, in a paragraph, a callout title or a link
 * definition (`- >[!a] a` / `··_`, `-` / `[^1]:>!` / `·$`, `-` / `>[a]:#` / `·[`: `legacy`
 * census examples).
 */
function takesLazyLine(node: Node): boolean {
  let at: Node | undefined = node;
  while (
    at &&
    [
      "list",
      "listItem",
      "blockquote",
      "callout",
      "footnoteDefinition",
    ].includes(at.type)
  ) {
    const children: Node[] | undefined = (at as { children?: Node[] }).children;
    // A callout with no title node ends in its marker line, a paragraph to a lazy line.
    if (at.type === "callout" && !children?.length) return true;
    at = children?.at(-1);
  }
  return (
    at !== node &&
    (at?.type === "paragraph" ||
      at?.type === "calloutTitle" ||
      at?.type === "definition")
  );
}

/**
 * Whether `node` is a paragraph or a callout title, or ends in one through last lists, items,
 * quotes and callouts: not through a footnote definition, whose text a label straight below does
 * not continue (`[^9]: orphan` / `[^1]: one` are two definitions; three referee documents'
 * formatting moved for nothing when it did).
 */
function endsInOwnParagraph(node: Node): boolean {
  let at: Node | undefined = node;
  while (
    at &&
    ["list", "listItem", "blockquote", "callout"].includes(at.type)
  ) {
    at = (at as { children?: Node[] }).children?.at(-1);
  }
  return at?.type === "paragraph" || at?.type === "calloutTitle";
}

/** HTML block start conditions 1-6, which interrupt a paragraph; type 7 does not. */
const INTERRUPTING_HTML =
  /^<(?:script|pre|style|textarea|!--|\?|![A-Za-z]|!\[CDATA\[|\/?(?:address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)(?=[\s/>]|$))/iu;

/**
 * Whether `node`, written straight under a paragraph, is read as more of it: a link or footnote
 * definition (a label directly under a paragraph is its text, Obsidian's rule 1 and
 * CommonMark's), HTML of start condition 7, and a list that is ordered from another number than
 * 1 or opens with an empty item.
 */
function cannotInterrupt(node: Node): boolean {
  if (node.type === "definition" || node.type === "footnoteDefinition") {
    return true;
  }
  if (node.type === "html") {
    return !INTERRUPTING_HTML.test((node as { value?: string }).value ?? "");
  }
  if (node.type === "list") {
    const list = node as {
      ordered?: boolean | null;
      start?: number | null;
      children?: Array<{ children?: Node[] }>;
    };
    if (list.ordered === true && (list.start ?? 1) !== 1) return true;
    return (list.children?.[0]?.children?.length ?? 0) === 0;
  }
  return false;
}

/** Node types whose value is written as it reads, line indents included. */
const VERBATIM = new Set(["html", "inlineCode", "comment", "inlineMath"]);

/**
 * Items being written with a box, while their `checked` is cleared for the default handler: a
 * handler below that needs to know the line opens with `[x] ` asks here.
 */
export const writingBox = new WeakSet<Node>();

/**
 * Whether `block` holds a verbatim value with a line opening with whitespace. remark-parse 8
 * strips four columns from such a line in a one-digit `N. ` item's first block, one more than
 * the item's width, so `2) <a` / `····a>` (HTML `<a\n·a>`) written `2. <a` / `····a>` read
 * `<a\na>` (about 35 `pool` census seeds, `legacy`). Written 4 wide it strips four.
 */
function holdsIndentedVerbatim(block: Node | undefined): boolean {
  const stack: Node[] = block === undefined ? [] : [block];
  while (stack.length > 0) {
    const node = stack.pop() as Node & { value?: unknown; children?: Node[] };
    if (
      VERBATIM.has(node.type) &&
      typeof node.value === "string" &&
      (/[\r\n][ \t]/u.test(node.value) ||
        // And a formula line the math writer indents itself, one that would open a quote, a
        // comment or a `$$` block: `1. x$t` / `%%2$` was written `1. ` with the line indented, and
        // its reading, now an indented line, was written four wide the next time, so checked
        // writing found no stable repair elsewhere in the note (the nightly invariant sweep,
        // 2026-12-13).
        (node.type === "inlineMath" && /[\r\n](?:>|%%|\$\$)/u.test(node.value)))
    ) {
      return true;
    }
    if (Array.isArray(node.children)) stack.push(...node.children);
  }
  return false;
}

export function taskCharToMarkdown(
  options: { readonly legacy?: boolean; readonly anyChar?: boolean } = {},
): Options {
  return {
    unsafe: [{ atBreak: true, character: "-", after: "[:|-]" }],
    // `legacy`: a block after a list or quote ending empty, in a tight item, takes a blank line.
    // Joined straight on, remark-parse 8 read it into the empty item or quote (`* *` / `  a`,
    // `* >` / `  a`, `* *` / `  >`: mutant census seeds). So does one ending in a paragraph,
    // whose lazy line the next became (`* > a` / `  a`, about 15 mutant census seeds).
    join: [
      (left, right, parent) =>
        options.legacy === true &&
        // And a quote straight after a quote, which joined on is more of it (`0. >a` / `·····` /
        // `⇥>`, two quotes, came back one: `pool` census seeds).
        ((left.type === "blockquote" && right.type === "blockquote") ||
          // And a callout or definition ending in an empty quote: `- [^1]:>` / `··$` and
          // `- >[!a]` / `··_` joined on made the paragraph the quote's lazy line (`legacy`
          // census examples).
          (((left.type as string) === "callout" ||
            (left.type as string) === "footnoteDefinition") &&
            endsEmpty(left)) ||
          ((left.type === "list" || left.type === "blockquote") &&
            (endsEmpty(left) ||
              (right.type === "paragraph" && endsInParagraph(left)))) ||
          // And a definition ending in a paragraph, which took the next as its lazy line
          // (`* [^a]: a` / `  a`), or any container ending in one, a callout title or a link
          // definition.
          (right.type === "paragraph" && takesLazyLine(left as Node))) &&
        "spread" in parent &&
        (parent as { spread?: boolean | null }).spread === false
          ? 1
          : undefined,
      // `strict`: a block that cannot interrupt a paragraph, joined straight under one in a tight
      // item, is read as that paragraph's lazy text (`>* + [` / `>   [^1]:`, the label under the
      // item's text; `- a` / `  2. b`). A blank line ends the paragraph first. Not `legacy`,
      // where remark-parse 8 lets an empty item interrupt (`* a` / `  *` reads as written: 66
      // referee documents' formatting moved for nothing) and the rules above cover the rest.
      // And a comment straight after a quote or list ending in a paragraph: its `%%` is that
      // paragraph's lazy line, and an opener on a lazy line ends the container (F4), so it fell
      // out of the item (`>>>+ ]` / `>>>   >1` / `>>>   >` / `>>>   %%`, `structure` seed 6837).
      (left, right, parent) =>
        options.legacy !== true &&
        "spread" in parent &&
        (parent as { spread?: boolean | null }).spread === false &&
        ((endsInOwnParagraph(left as Node) && cannotInterrupt(right as Node)) ||
          ((right.type as string) === "comment" &&
            (left.type === "blockquote" || left.type === "list") &&
            endsInOwnParagraph(left as Node)))
          ? 1
          : undefined,
    ],
    handlers: {
      // `mdast-util-to-markdown` alternates a list's bullet against `bulletLastUsed`, which the
      // list BEFORE the outer one set, so after `*` at the root, `- * *` (three lists, each the
      // first child) was written `- - -`, a thematic break (both presets; `legacy` census
      // examples, `-` / `* *⇥*`). A list opening an item that opens its list follows no list
      // of its own parent's, so it compares against nothing; upstream's own rule for the third
      // level then picks the other bullet (`- * -`).
      list(node, parent, state, info) {
        const items = (
          parentOf.get(parent as never) as { children?: Node[] } | undefined
        )?.children;
        if (
          parent?.type === "listItem" &&
          parent.children[0] === node &&
          items?.[0] === parent
        ) {
          state.bulletLastUsed = undefined;
        }
        return defaultHandlers.list(node, parent, state, info);
      },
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
              (node.children[0]?.type === "list" ||
                holdsIndentedVerbatim(node.children[0]))));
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
            const written = defaultHandlers.listItem(node, parent, state, info);
            // `legacy`: an empty last bullet item written as its bare marker takes what follows a
            // blank line into it when that opens with a bullet character (`*` / blank / `*a*`
            // holds the emphasis, `*` / blank / `***` the break), where the marker and a space
            // end the list (about 50 mutant census seeds, `- ` / `---`).
            const items = (parent as { children?: Node[] } | undefined)
              ?.children;
            if (
              options.legacy === true &&
              head === undefined &&
              items?.at(-1) === node &&
              /^[*+-]$/u.test(written) &&
              (opensWithBullet(
                parent === undefined ? undefined : blockAfter(parent),
              ) ||
                opensWithWhitespace(
                  parent === undefined ? undefined : blockAfter(parent),
                ))
            ) {
              return `${written} `;
            }
            // And one opening with digits and `.` or `)` (`*` / blank / `1.a`), for an ordered
            // item too, whatever its marker: there only a tab on the marker line ends the item,
            // a space does not (about 15 `pool` census seeds).
            if (
              options.legacy === true &&
              head === undefined &&
              items?.at(-1) === node &&
              /^(?:[*+-]|\d+[.)])$/u.test(written) &&
              opensWithOrdinal(
                parent === undefined ? undefined : blockAfter(parent),
              )
            ) {
              return `${written}\t`;
            }
            // A last item written on one line takes it in too (`*⇥a` / blank / `1..`, written
            // `* a`): its marker's space goes to a tab. One line only, since a tab moves the
            // content column continuation lines are written to (18 `pool` census examples).
            if (
              options.legacy === true &&
              head !== undefined &&
              items?.at(-1) === node &&
              !/[\r\n]/u.test(written) &&
              /^(?:[*+-]|\d+[.)]) /u.test(written) &&
              opensWithOrdinal(
                parent === undefined ? undefined : blockAfter(parent),
              )
            ) {
              return written.replace(" ", "\t");
            }
            return written;
          }

          const checkbox = `[${taskChar}] `;
          const tracker = state.createTracker(info);
          tracker.move(checkbox);

          // Clear `checked` so the default handler does not interfere,
          // then restore it after serialization.
          const savedChecked = node.checked;
          delete node.checked;
          writingBox.add(node);

          let value: string;
          try {
            value = defaultHandlers.listItem(node, parent, state, {
              ...info,
              ...tracker.current(),
            });
          } finally {
            writingBox.delete(node);
            node.checked = savedChecked;
          }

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
            // GFM's own box (`customTaskChars` off, `strict`) wants a character that is not
            // whitespace after the box, which a no-break space is not to it: `&#x20;` is one,
            // and decodes to edge whitespace (`- [ ] %%%%` with comments removed, 32 census
            // examples).
            return !options.legacy && options.anyChar === false
              ? `${value.trim()} [${taskChar}] &#x20;`
              : `${value.trim()} [${taskChar}] `;
          }

          // Inject checkbox after the bullet marker on the first line. `N)` too: the writer
          // alternates to it for an ordered list straight after another, and `1.` / `2) [a] a`
          // lost its box (a `structure` census family, both presets).
          // An HTML block keeps the spaces opening its value (remark-parse 8 reads `- [ ]··<!--`
          // as ` <!--`), and they follow the box, not the marker: written `*··[ ] <!--`, the
          // item's content column moved one to the right and a block written below it at the
          // item's width fell out of the item (`broad-20261004.json#297`, `legacy`).
          const htmlLead =
            head.type === "html"
              ? (/^ */u.exec(head.value)?.[0].length ?? 0)
              : 0;
          value = value.replace(
            /^([*+-]|\d+[.)])([\r\n]| {1,3})/,
            (match: string, marker: string, after: string) => {
              const own = after.length - htmlLead;
              return own >= 1 && after.trim() === ""
                ? marker + after.slice(0, own) + checkbox + after.slice(own)
                : match + checkbox;
            },
          );

          // `strict`: math after the box is a display span opened mid-line, which `$$` alone
          // opens and closes; the flow writer's longer fence for a value holding `$$`
          // (`- [x] $$$` / `$$]$$` / `$$$`) opened nothing (census examples). The span closes at
          // its own line of `$$`, not at a `$$` inside a line of the value.
          if (!options.legacy && head.type === "math") {
            const lines = value.split(/(\r\n|\r|\n)/u);
            const fence = /^[ \t]*\${3,}$/u;
            // The first line's trailing run of `$`, counted rather than matched (a pattern
            // anchored at the end is polynomial to the ReDoS lint).
            const first = lines[0]!;
            let run = first.length;
            while (run > 0 && first[run - 1] === "$") run -= 1;
            const opener =
              first.length - run >= 3 && first.slice(0, run).endsWith("] ")
                ? [first, first.slice(0, run)]
                : null;
            // The first line that is the opener's own fence: the item may go on past the formula
            // (`[^a]:1. [x] $$` / `·······$a$$` / `a`, census examples).
            let closer = -1;
            const width = first.length - run;
            for (let at = 2; at < lines.length; at += 2) {
              const line = lines[at]!;
              if (fence.test(line) && line.trim().length === width) {
                closer = at;
                break;
              }
            }
            if (opener && closer > 0) {
              lines[0] = `${opener[1]}$$`;
              lines[closer] = `${/^[ \t]*/u.exec(lines[closer]!)![0]}$$`;
              value = lines.join("");
            }
          }

          return value;
        } finally {
          state.options.listItemIndent = indent;
        }
      },
    },
  };
}
