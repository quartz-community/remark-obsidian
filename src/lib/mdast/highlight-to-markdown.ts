import type { Options, State, Info } from "mdast-util-to-markdown";
import type { Parents } from "mdast";
import type { Highlight } from "../types.js";

export function highlightToMarkdown(): Options {
  return {
    // A `==` that is text must stay text, as for `%%`: mid-line, `x \\==mark==` came back from a
    // format as a highlight. At a line start the writer already escaped it, against setext.
    unsafe: [{ character: "=", after: "=[^\\s]", inConstruct: "phrasing" }],
    handlers: {
      highlight(
        node: Highlight,
        _parent: Parents | undefined,
        state: State,
        info: Info,
      ) {
        const exit = state.enter("highlight" as any);
        // Its content sits between its own markers, not where the highlight does: given the
        // highlight's `before`, a formula opening a highlight at a line start took the `&#x20;`
        // meant for a line start, which read back as a text node (about 110 seeds of the
        // million-seed census, under "formatting keeps the tree").
        const content = state.containerPhrasing(node, {
          ...info,
          before: "==",
          after: "==",
        });
        exit();
        return `==${guardClosers(content, info.before === "\n" || info.before === "")}==`;
      },
    },
  };
}

/**
 * A highlight closes at the first `==` its scan meets, and the scan reads raw characters: an
 * escape does not hide a `=` from it. So `==mark⏎=`, its last `=` escaped against setext,
 * closed one character early, on the escaped `=`, leaving a backslash in the content and the
 * `=` outside (found by `fuzz/invariant-sweep.ts`). Inside a highlight, every `=` that would touch
 * another `=` or the closer is written as a character reference, which the scan passes over
 * and the inline parse still reads as `=`. So is a first `=` touching the opener at a line start,
 * where `===` is a setext underline (`probe/straddle-fold/inline-refold`); not elsewhere, where
 * `]====k==` moved the opener.
 */
/**
 * The math writer brackets a formula written inside a highlight with these, so the guard leaves
 * its value alone: a reference there is literal, and `&#x3D;` changed the value (`legacy`:
 * `==a $` / `····> ==$x==` holds the formula `\n····> ==`; a `=` after whitespace closes
 * nothing). Removed before the highlight is returned.
 */
export const FORMULA_OPEN = "\uE01E";
export const FORMULA_CLOSE = "\uE01F";

function guardClosers(written: string, lineStart: boolean): string {
  // Upstream's attention encoder spells a bracket touching a marker as a character reference
  // (`==$2$*;*==`: U+E01F before `*` is no punctuation, so the run would not open), which the
  // bracket match below then missed and the output kept: `$2$&#xE01F;*;*`. Decoded first, the
  // formula's own last character stands before the marker, as it will once the bracket goes.
  const content = written.replace(/(?<!\\)&#x(E01[EF]);/giu, (_, hex: string) =>
    String.fromCharCode(Number.parseInt(hex, 16)),
  );
  const units: string[] =
    content.match(
      /\uE01E[^\uE01F]*\uE01F|\\[\s\S]|&#?[\da-z]+;|`+|[\s\S]/giu,
    ) ?? [];
  const equals = (unit: string | undefined) => unit === "=" || unit === "\\=";
  // A code span's content is its own: neither scan closes inside it, and a reference there
  // is literal (``==` ==`==`` holds the code ` ==`, which `&#x3D;` changed).
  const code = new Set<number>();
  for (let index = 0; index < units.length; index++) {
    if (!units[index]!.startsWith("`")) continue;
    const close = units.indexOf(units[index]!, index + 1);
    if (close === -1) continue;
    for (let inside = index + 1; inside < close; inside++) code.add(inside);
    index = close;
  }
  return units
    .map((unit, index) =>
      unit.startsWith(FORMULA_OPEN)
        ? unit.slice(1, -1)
        : !code.has(index) &&
            equals(unit) &&
            ((index === 0 && lineStart) ||
              index === units.length - 1 ||
              equals(units[index + 1]) ||
              unit !== "=")
          ? "&#x3D;"
          : unit,
    )
    .join("");
}
