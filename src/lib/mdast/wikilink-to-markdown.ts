import type { Options, State } from "mdast-util-to-markdown";
import type { Parents } from "mdast";
// `tableCell` reaches `ConstructName` only through this package's declaration
// merging, so the augmentation has to be in scope here. `npm run typecheck`
// pulls it in transitively and passed without this; the `tsup` dts pass does
// not, which is why the build broke where the typecheck did not.
import type {} from "mdast-util-gfm-table";
import type { Wikilink } from "../types.js";
import { writtenPart } from "../wikilink-target.js";
import {
  WIKILINK_CLOSE,
  WIKILINK_OPEN,
} from "./inline-footnote-to-markdown.js";

/** Whether an inline note's bracket scan, stepping over a `\` and the character after it,
 * steps over the first `]` of a closer written straight after `body`: an odd run of `\`. */
function closerStepped(body: string): boolean {
  let run = 0;
  while (body[body.length - 1 - run] === "\\") run += 1;
  return run % 2 === 1;
}

/** Opening brackets less closing ones in `body`, as an inline note's scan counts them. */
function noteBalance(body: string): number {
  let balance = 0;
  for (let index = 0; index < body.length; index += 1) {
    const character = body[index];
    if (character === "\\") index += 1;
    else if (character === "[") balance += 1;
    else if (character === "]") balance -= 1;
  }
  return balance;
}

export function wikilinkToMarkdown(
  options: { readonly legacy?: boolean } = {},
): Options {
  const result: Options = {
    handlers: {
      wikilink(
        node: Wikilink,
        _parent: Parents | undefined,
        state: State,
      ): string {
        const prefix = node.embedded ? "!" : "";
        // The backslash before `]]` that resolving dropped from a part (`[[target\]]` links to
        // `target`) is the author's, so it goes back where it was.
        // And a part resolving rewrote (a no-break space, NFC) is written as the author spelled it.
        const data = node.data;
        const stripped = data?.strippedBackslash;
        const aliased = node.alias !== "";
        const path = writtenPart(
          node.path,
          data?.spelledPath,
          stripped === "path",
          aliased && !node.heading && stripped !== "heading",
        );
        // `legacy`: a path ending in a backslash, with nothing after it, keeps the `#` of its empty
        // heading: `[[\#]]` links to `\`, where `[[\]]` is an empty path whose backslash went
        // with the closer (mutant census seeds).
        const keepHash =
          options.legacy === true &&
          !node.heading &&
          stripped === undefined &&
          !node.alias &&
          // And one ending in whitespace, which reading keeps only before a `#` or `|`: `[[a #]]`
          // links to `a·`, and written `[[a ]]` it linked to `a` (18 `pool` census examples).
          /[\\\s]$/u.test(path);
        const heading =
          node.heading || stripped === "heading" || keepHash
            ? `#${writtenPart(node.heading, data?.spelledHeading, stripped === "heading", aliased)}`
            : "";
        // An alias written empty displays nothing, where none displays the target, so `[[a|]]`
        // keeps its `|`: written `[[a]]` it displayed `a`. Only it leaves a link to a target with
        // nothing to display.
        const writtenEmpty =
          !node.embedded &&
          node.value === "" &&
          (node.path !== "" || node.heading !== "");
        const alias = node.alias || writtenEmpty ? `|${node.alias}` : "";
        // An entirely empty wikilink needs its space back. `[[ ]]` parses as a wikilink
        // whose path is the empty string -- the inner text is trimmed as a whole -- but
        // `[[]]` does not parse as one at all, so writing that spelling loses the
        // construct: the next pass reads plain text and escapes it to `\[\[]]`, which
        // grows again every time. Five corpus documents never converged on this, and the
        // space is also what the author actually wrote.
        // An empty target before an alias needs a spelling too: `[[|a]]` and `[[ |a]]` are links
        // to `|a`, where `[[#|a]]` and `[[\|a]]` hold an empty target and the alias `a` (about 70
        // mutant census seeds, both presets).
        // A backslash straight before the `|` is the pipe's escape, which reading drops (as in a
        // table), so a target ENDING in one keeps it only behind another: `[[\\|a]]` links to
        // `\`, and written `[[\|a]]` it linked to nothing (2,656 `pool` census seeds, both
        // presets). Not in a table cell, where the pipe's own escape below already holds it.
        const guard =
          alias !== "" &&
          stripped === undefined &&
          !state.stack.includes("tableCell") &&
          /\\$/u.test(path + heading)
            ? "\\"
            : "";
        // An empty target before an alias is written `[[#|a]]`: `[[ |a]]` links to `|a`
        // (recorded, 1.15.0), as `[[|a]]` does.
        const body =
          path === "" && heading === ""
            ? alias === ""
              ? " "
              : `#${alias}`
            : `${path}${heading}${guard}${alias}`;
        // A body ending in `]` closed at that `]` and the next: `[[a] ]]` (target `a]`, trailing
        // whitespace trimmed) was written `[[a]]]`, a link to `a` and a `]` (about 100 mutant
        // census seeds). The space is trimmed again on reading. A lone `]` needs none: the empty
        // target at the first `]]` is no wikilink, so `[[]]]` already reads as written.
        // And one starting with `]` keeps the space before it: `[[] a]]` opening a list item is a
        // task box of `[` to `legacy` (`- [[ ] a]]`, mutant census seeds).
        const lead = /^\](?!\])/u.test(body) && body.length > 1 ? " " : "";
        // Inside an inline footnote its own brackets go out as placeholders, which the note's
        // bracket balancing counts but never rewrites (`balanceBrackets`).
        const inNote = state.stack.includes("inlineFootnote" as never);
        // And inside link text the link writer balances (`balancedLabel`), for the same reason:
        // `[[[[]]](![[\]]]]()` lost the embed's backslash, the balancer taking `\]` for an escaped
        // bracket (`legacy`; the nightly sharded sweep, seed 109135511).
        const placeholders =
          inNote || state.stack.includes("balancedLabel" as never);
        const open = placeholders ? WIKILINK_OPEN.repeat(2) : "[[";
        const close = placeholders ? WIKILINK_CLOSE.repeat(2) : "]]";
        // And inside a note, one ending in a backslash: the note's bracket scan steps over `\]`,
        // so `^[[[\]]]` never closed its note. `[[\·]]` links to `\` too, trailing whitespace
        // trimmed (structure seed 34013, both presets).
        // Only where the body's own brackets balance as that scan counts them: `^[[[]\]]]`
        // (target `]\`, written `[[ ]\]]`) needs the step, its `]` taking the place of the
        // closer's first (mutant seed 119066).
        const tail =
          (body.length > 1 && body.endsWith("]")) ||
          (inNote && closerStepped(body) && noteBalance(body) === 0)
            ? " "
            : "";
        const written = `${prefix}${open}${lead}${body}${tail}${close}`;

        // A table cell ends at the first unescaped pipe, and this handler
        // builds its own string rather than going through `state.safe`, so
        // nothing else escapes the alias separator. Unescaped, the cell
        // `| [[Note|Alias]] |` becomes two cells when read back, and a second
        // formatting pass rewrites the row -- corrupting a table that holds
        // an aliased wikilink, which is ordinary content.
        return state.stack.includes("tableCell")
          ? written.replace(/\|/gu, "\\|")
          : written;
      },
    },
  };
  // What the wikilink opens with, for the text before it: inside an inline footnote its brackets
  // go out as placeholders, so the escape upstream gives a `!` before `[` (an image) never fired
  // there, and `^[x \![[img.png]]]` came back an embed holding the `!` (both presets; about 60 of
  // the checked writer's repairs on the forms corpus were this one).
  (
    result.handlers!.wikilink as unknown as { peek: (node: Wikilink) => string }
  ).peek = (node) => (node.embedded ? "!" : "[");
  return result;
}
