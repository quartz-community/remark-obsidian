import { spelledHeading } from "./formula-spelling.js";
import { defaultHandlers } from "mdast-util-to-markdown";
import type { Info, Options, State } from "mdast-util-to-markdown";
import type { Break, Heading, Parents } from "mdast";
import { EXIT, visit } from "../visit.js";
import { toString } from "mdast-util-to-string";
import { isEmptyDelete } from "./empty-delete-to-markdown.js";
import { EDGE_LINE } from "./tag-to-markdown.js";

/**
 * Write a line break as a newline rather than a trailing backslash.
 *
 * In a chain that includes `remark-breaks` -- which Quartz pins, and which
 * this package is built for -- every soft line ending becomes a `break`, so a
 * `break` means "there was a line ending here" and a newline writes it back
 * exactly. The default spelling, a trailing backslash, asserts a hard break
 * the source never contained, and it does two kinds of damage.
 *
 * It churns: every multi-line paragraph gains a backslash the first time it is
 * formatted. And inside a construct whose content this package reads literally
 * it never settles -- the legacy highlight and emphasis scans consult raw
 * codes rather than CommonMark's escape rules, so `==text\==` keeps `text\`
 * as content, which is measured Obsidian behaviour. `==a` / `b==` therefore
 * serialises to `==a\` / `b==`, re-parses as the text `a\` plus a break,
 * and grows another backslash on every pass. That single loop accounted for
 * 55 of the corpus's unsettled documents.
 *
 * `escapedLineBreaks` restores the default for a consumer whose chain has no
 * `remark-breaks`, where a `break` really is a hard break and a newline would
 * lose it.
 */
export function breakToMarkdown(escaped = false, legacy = false): Options {
  return {
    handlers: {
      // A heading over two lines must be setext, and the writer writes setext only when its text
      // is non-empty: one of footnote references and a break holds no text by `toString`, so it
      // was written `# [^1]` / `[^1]`, a heading and a paragraph (8 seeds of the million-seed
      // census, under "formatting keeps the tree").
      heading(
        node: Heading,
        parent: Parents | undefined,
        state: State,
        info: Info,
      ) {
        const spelled = spelledHeading(node);
        if (spelled !== undefined) return spelled;
        let lines = false;
        visit(node, (child) => {
          if (
            child.type === "break" ||
            /[\r\n]/u.test(
              ((child as { value?: unknown }).value as string) ?? "",
            )
          ) {
            lines = true;
            return EXIT;
          }
          return undefined;
        });
        if (!lines || node.depth >= 3 || toString(node) !== "") {
          return defaultHandlers.heading(node, parent, state, info);
        }
        // Upstream's setext branch, which its own test never reaches here.
        const exit = state.enter("headingSetext");
        const subexit = state.enter("phrasing");
        const value = state.containerPhrasing(node, {
          ...info,
          before: "\n",
          after: "\n",
        });
        subexit();
        exit();
        const lastLine =
          Math.max(value.lastIndexOf("\r"), value.lastIndexOf("\n")) + 1;
        return `${value}\n${(node.depth === 1 ? "=" : "-").repeat(
          Math.max(value.length - lastLine, 3),
        )}`;
      },
      break(
        node: Break,
        parent: Parents | undefined,
        state: State,
        info: Info,
      ): string {
        // Except where a break opens emphasis or strong: the writer encodes an edge line
        // ending as `&#xA;`, after which a tag cannot start, so `**` / `#a/b …**` lost its tag
        // (found by `fuzz/invariant-sweep.ts`). A backslash is no whitespace and is left alone,
        // and remark-parse 8 reads `**\` / `#a/b**` as the same strong.
        // Not where it is the only child: the writer then encodes the CLOSING edge, the line
        // ending after the backslash, and `\&#xA;` reads as an escaped `&` (`_\` / `_` became
        // `*\&#xA;*`, gaining a tag; the bounded enumeration). No tag can follow there anyway.
        // A highlight too: `==` before a line ending opens nothing (`==\` / `a==`, `pool` census
        // seeds, both presets).
        const opens =
          (parent?.type === "emphasis" ||
            parent?.type === "strong" ||
            (parent?.type as string) === "highlight") &&
          (parent as { children: unknown[] }).children[0] === node &&
          (parent as { children: unknown[] }).children.length > 1;
        const siblings = (parent?.children ?? []) as Array<{
          type: string;
          value?: unknown;
          children?: unknown[];
        }>;
        const at = siblings.indexOf(node as never);
        const previous = siblings[at - 1];
        // And except where the break starts a line: a newline there leaves the line above empty,
        // a blank line that ends the paragraph. A line of only `\` is a hard break after a line
        // ending, which `legacy` reads as two breaks and `strict` as a text ending in a line
        // ending and a break (`a` / `\` / `b`, about 3,500 of the bounded enumeration's minimal
        // forms). The previous sibling decides as well as `info.before`, since the writer peeks
        // at this handler with no `before` to choose how to end the text above. Not where the
        // break closes emphasis or strong: the writer encodes that edge line ending, and after a
        // backslash `\&#xA;` reads as an escaped `&`.
        // `legacy`: a break between attention and a tag goes out as a stand-in, a line ending
        // the root writer restores. The encoder spelled it `&#xA;` where the closer's inside
        // edge was whitespace too, and no tag follows a reference (`_m` / `_` / `#a`,
        // `*<a> *` / `#a`: census examples).
        if (
          legacy &&
          (previous?.type === "emphasis" || previous?.type === "strong") &&
          siblings[at + 1]?.type === "tag"
        ) {
          // Before the line ending itself, which the container then indents; the root writer
          // drops the stand-in there.
          return `${EDGE_LINE}\n`;
        }
        const closes =
          (parent?.type === "emphasis" || parent?.type === "strong") &&
          at === siblings.length - 1;
        const startsLine =
          !closes &&
          (info.before === "\n" ||
            info.before === "\r" ||
            previous?.type === "break" ||
            (previous?.type === "text" &&
              typeof previous.value === "string" &&
              /[\r\n]$/u.test(previous.value)));
        // `escapedLineBreaks` too: a break closing attention as `\` + `&#xA;` reads as an
        // escaped `&` whatever the option (383 `pool` census seeds, all drawn option sets).
        // Not by the option inside an inline footnote: `strict` reads `^[a\` / `b]` as text, a
        // backslash before its line ending ending no note (125 `pool` census seeds, drawn options).
        const optional =
          escaped && !state.stack.includes("inlineFootnote" as never);
        let ending =
          !closes && (optional || opens || startsLine) ? "\\\n" : "\n";
        // Except after a link ending the text before it, through attention closing there: a
        // literal URL runs on over the closers and the backslash (`*http://e.a*\` / `b` read
        // `http://e.a*\` as the link, `escapedLineBreaks`, census examples). Two spaces are the
        // other hard break, and no literal takes them.
        let tail = previous as
          { type: string; children?: Array<{ type: string }> } | undefined;
        let wrapped = false;
        while (
          tail &&
          (tail.type === "emphasis" ||
            tail.type === "strong" ||
            tail.type === "delete")
        ) {
          tail = tail.children?.at(-1) as typeof tail;
          wrapped = true;
        }
        if (
          ending === "\\\n" &&
          optional &&
          !opens &&
          wrapped &&
          tail?.type === "link"
        )
          ending = "  \n";
        // An empty strikethrough at a line start is written `~~~~`, a fence: remark-parse 8 reads
        // `wor` / `········~~~~d` as one, and the line's indent is what kept it so (the
        // million-seed census). It is written after an encoded space instead.
        const next = siblings[at + 1];
        if (isEmptyDelete(next)) {
          return `${ending}&#x20;`;
        }
        // Before inline HTML, `mdast-util-to-markdown` turns a line ending that ends the text
        // into a space, since HTML opening a line is a block: `.\` + space read as text, the break
        // lost (`.` / `····<div>` with `escapedLineBreaks`, `pool` census seeds). Four columns
        // in, it opens no block and the line ending stays.
        if (ending === "\\\n" && next?.type === "html") return `${ending}    `;
        return ending;
      },
    },
  };
}
