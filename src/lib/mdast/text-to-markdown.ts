import { isTagCharacter } from "../tag-char.js";
import type { Node } from "unist";
import { defaultHandlers, type Options } from "mdast-util-to-markdown";
import { colourMarkerLength } from "../colour-marker.js";
import { flippedAttention, parentOf } from "./attention-to-markdown.js";
import { EDGE_LINE, EDGE_SPACE, EDGE_TAB } from "./tag-to-markdown.js";
import { rp8AutoLink } from "./autolink-literal-to-markdown.js";

/**
 * The text writer, registered whatever is on: its backslash repair applies to every document,
 * and the rest only where a `tag` can follow (`tags`).
 */
export function textToMarkdown(
  tags: boolean,
  highlights = false,
  legacy = false,
  bareRefs = false,
): Options {
  return {
    handlers: {
      // `tagToMarkdown`'s `unsafe` rule cannot reach a `#` right after a character the writer
      // escapes itself: `mdast-util-to-markdown` drops an escape conditioned on the previous
      // character whenever that character is being escaped, since in CommonMark the escape
      // neutralises it. Here an escape IS a construct a tag may follow, so `[[#a` written `\\[\\[#a` grew a tag. The
      // written text is checked instead: a bare `#` before a non-space, straight after an escape
      // or a character reference, is escaped too.
      text(node, parent, state, info) {
        // An autolink reads its text raw, so nothing in it is escaped: `<#@a>` came back
        // `<\#@a>`, text (census examples, `strict`).
        if (state.stack.includes("autolink")) return node.value;
        // Matched left to right, so the second backslash of `\\\\` is never read as an escape.
        let written = escapeHashRuns(
          defaultHandlers.text(node, parent, state, info),
          tags,
        );
        // A literal backslash ending the text before whitespace: the writer may encode that
        // whitespace at an emphasis edge as `&#x20;`, and the backslash would then escape its
        // `&` (`*em**\\n \\ *` came back holding `#x20` as a tag). Escaped, it reads the same.
        // Not before more text, where the whitespace is at no edge: a removed comment leaves
        // `\·` and `a` side by side, whose reading is one text written without the escape, so
        // no repair of `\·%%%%a%%%%#a` was stable (structure seed 36134, `keepComments: false`).
        const nextSibling = parent?.children[parent.children.indexOf(node) + 1];
        if (nextSibling?.type !== "text" || !/\S/u.test(nextSibling.value)) {
          written = written.replace(/(?<!\\)((?:\\\\)*)\\(\s+)$/u, "$1\\\\$2");
        }
        // The same encoder spends itself on the text's LAST character before an emphasis,
        // strong or strikethrough marker that would not flank otherwise (`\a*#*` wrote
        // `\&#x61;*#*`, gaining the text `&x61;` and a tag; about 3,000 of the bounded
        // enumeration's minimal forms). A backslash before a character that is no ASCII
        // punctuation is literal, so it is escaped there, and reads the same.
        if (info.after === "*" || info.after === "_" || info.after === "~") {
          written = written.replace(
            /(?<!\\)((?:\\\\)*)\\([^!-/:-@[-`{-~\s])$/u,
            "$1\\\\$2",
          );
        }
        // A `#` straight after a highlight's colour marker starts a tag (`==🔴#t==`), so one that
        // is text is escaped there.
        if (
          tags &&
          parent?.type === "highlight" &&
          parent.children[0] === node
        ) {
          const marker = colourMarkerLength(written);
          if (marker > 0 && /^#[^\s]/u.test(written.slice(marker))) {
            written = `${written.slice(0, marker)}\\${written.slice(marker)}`;
          }
        }
        const siblingsOf = parent?.children ?? [];
        const afterBreak =
          siblingsOf[siblingsOf.indexOf(node as never) - 1]?.type === "break";
        // `legacy` only: to micromark, as to CommonMark, a no-break space is no blank line, and
        // under `strict` the reference `bareFootnoteRefs` finds before it did not survive the
        // encoding (`[^https://e.test/p]` over `⍽`).
        // A literal U+2E7F is the tag writer's end marker (`TAG_END`), so it is spelled as a
        // reference the root writer does not remove.
        written = written
          .replace(/\u2E7F/gu, "&#11903;")
          .replace(/\u2E7E/gu, "&#11902;")
          .replace(/\u2E7D/gu, "&#11901;")
          .replace(/\u2E7C/gu, "&#11900;");
        // The attention encoder may write the character touching emphasis or strong as a
        // reference (`&#xA;`, `&#x61;`), and the tilde guard one touching strikethrough, which
        // arms the `&` rule as one written here does: `*\n&.*` came back `*&#xA;&.*`, read
        // `*\n\n.*`, and `*%*a&;` `*%*&#x61;&;` (about 30 mutant census seeds).
        const wrapper = new Set(["emphasis", "strong", "delete"]);
        const opensAttention =
          (wrapper.has(parent?.type ?? "") && parent?.children[0] === node) ||
          wrapper.has(
            siblingsOf[siblingsOf.indexOf(node as never) - 1]?.type ?? "",
          );
        written = guardAmpersands(
          legacy ? guardBlankLines(written, afterBreak, info.after) : written,
          legacy && opensAttention,
        );
        // `legacy`: a setext heading's content is one line to remark-parse 8, so a line ending in
        // its text came from a reference (`;&#10;;` / `=`) and is written as one; raw, the
        // heading was a paragraph of three lines (`legacy` census examples).
        if (legacy && state.stack.includes("headingSetext")) {
          written = written.replace(/\r\n|\r|\n/gu, (ending) =>
            [...ending]
              .map(
                (unit) =>
                  `&#x${unit.charCodeAt(0).toString(16).toUpperCase()};`,
              )
              .join(""),
          );
        }
        // `legacy`: a paragraph opening with digits and `.` or `)` straight after a list is
        // taken into the list's last item over the blank line between them, unless the item's
        // marker is followed by a tab (`- a` / `··a` / blank / `2.a`, `- a` / `··#` / blank /
        // `1.0`). The writer leaves `.` bare there; escaped, it ends the item.
        if (
          legacy &&
          parent?.type === "paragraph" &&
          parent.children[0] === node
        ) {
          const block = parentOf.get(parent as never) as
            { children?: Node[] } | undefined;
          const siblings = block?.children;
          if (
            siblings?.[siblings.indexOf(parent as never) - 1]?.type === "list"
          ) {
            written = written.replace(/^(\d+)([.)])/u, "$1\\$2");
          }
          // And one opening with `|` straight after a table, which remark-parse 8 reads as one
          // more row (`- ]|` / `-|` / `||`): the writer escapes that `|` only before whitespace,
          // `:` or `-`. Only in a tight item, where the writer joins the two with no blank line.
          if (
            siblings?.[siblings.indexOf(parent as never) - 1]?.type ===
              "table" &&
            (block as { type?: string; spread?: boolean | null }).type ===
              "listItem" &&
            !(block as { spread?: boolean | null }).spread
          ) {
            written = written.replace(/^\|/u, "\\|");
          }
        }
        // Not in a link's text that is its own address, an autolink literal: a URL's `=` is no
        // highlight, and escaped it put a backslash into the address (691 seeds of the second
        // million-seed census, `https://e.test/p====m`).
        const ownAddress =
          parent?.type === "link" &&
          parent.children.length === 1 &&
          (parent.url === node.value || parent.url === `mailto:${node.value}`);
        // Every `$` in text is escaped while single-dollar math is on (`mdast-util-math`'s phrasing
        // rule), but the writer drops that escape when the next character is escaped too:
        // `\$_$a$` came back `$\_$a$`, a formula (mutant census seeds, both presets).
        if (
          !ownAddress &&
          state.unsafe.some(
            (pattern) =>
              pattern.character === "$" &&
              pattern.inConstruct === "phrasing" &&
              pattern.after === undefined &&
              pattern.before === undefined,
          )
        ) {
          const units: string[] = written.match(/\\[\s\S]|[\s\S]/gu) ?? [];
          // A formula after it counts across line breaks (`\$_` / `$^$`), and one straight
          // before it too, whose closer a `$` opening the text joins (`$` / `$\$~`: `legacy`
          // census examples).
          const own = siblingsOf.indexOf(node as never);
          let ahead = own + 1;
          while (siblingsOf[ahead]?.type === "break") ahead += 1;
          // Or a `$` in any later text of the paragraph, which pairs before emphasis does:
          // `$*` / `·$*` was written `$\*` / `$\*`, a formula over the line (census examples).
          // Or any later formula, whose fence is a `$` its value does not hold: `legacy`'s
          // `**··.#=]]·\$_` / `-$$$$**` paired the text's `$` with the empty formula's fence
          // (mutant seed 738170).
          const holdsFormula = (sibling: unknown): boolean => {
            const pending = [
              sibling as { type?: string; children?: unknown[] },
            ];
            while (pending.length > 0) {
              const at = pending.pop()!;
              if (at.type === "inlineMath") return true;
              if (at.children) pending.push(...(at.children as typeof pending));
            }
            return false;
          };
          const closerAfter =
            info.after === "$" ||
            siblingsOf[ahead]?.type === "inlineMath" ||
            siblingsOf
              .slice(own + 1)
              .some(
                (sibling) =>
                  toPlain(sibling as never).includes("$") ||
                  holdsFormula(sibling),
              );
          const formulaBefore = siblingsOf[own - 1]?.type === "inlineMath";
          written = units
            .map((unit, index) =>
              unit === "$" &&
              units[index + 1]?.startsWith("\\") &&
              (closerAfter ||
                (index === 0 && formulaBefore) ||
                units.indexOf("$", index + 1) !== -1)
                ? "\\$"
                : unit,
            )
            .join("");
          // After a footnote reference whose label holds an unpaired `$`, the text's first `$`
          // pairs with it, as the source spelled it: micromark reads `$[]$` in `[^$[]$$a$` as a
          // formula and the reference pass rebuilds the label from it. Escaped, `[^$[]\$$a$`
          // paired nothing and lost the formula after it (about 45 census seeds, strict with
          // `bareFootnoteRefs`).
          // Back over line breaks, which pair nothing (`[^$[]` / `$$^$`).
          let back = siblingsOf.indexOf(node as never) - 1;
          while (siblingsOf[back]?.type === "break") back -= 1;
          const before = siblingsOf[back] as
            { type: string; label?: string } | undefined;
          // Only with `bareFootnoteRefs`: otherwise the reference is micromark's own construct,
          // whose `$` pairs with nothing (`[^a$]:[^a$]` / `$$\$$` grew a `$$$` fence, strict).
          const open =
            !legacy && bareRefs && before?.type === "footnoteReference"
              ? openDollarRun(before.label ?? "")
              : 0;
          if (open === 1) {
            // The text's first `$`, wherever it is: `[^$[]a$$a$` pairs `a$`'s (round 6, about 30
            // census seeds).
            written = unescapeFirst(written, "$");
          } else if (open > 1) {
            // A longer run pairs only with a run as long: `[^$$[[t]]$$]` / `$$y$$` holds the
            // label `$$[[t`, and its `$$` pairs with the text's, which escaped left the label's
            // run to pair with the next line's and lost that formula.
            written = unescapeRun(written, open);
          }
        }
        // A backtick after a label holding one opens a code span to micromark, so an escaped
        // backtick closes it, a backslash being no escape inside code: `[^`]``` came back
        // `[^`]\`\`` holding the code `]\` (strict with `bareFootnoteRefs`, census examples).
        // A character reference closes nothing.
        if (!legacy && bareRefs && written.includes("\\`")) {
          let back = siblingsOf.indexOf(node as never) - 1;
          // Back over breaks and text, which the parse may split anywhere (`]` / `` `] ``), and
          // over anything else holding no backtick that is not code (`[^`]``~~d~~```, structure
          // seed 15425: the strikethrough stopped the walk, and the later text's escaped
          // backticks closed the label's code span).
          const holds = (sibling: unknown) =>
            JSON.stringify(sibling).includes("`");
          while (
            siblingsOf[back]?.type === "break" ||
            siblingsOf[back]?.type === "text" ||
            (siblingsOf[back] !== undefined &&
              siblingsOf[back]!.type !== "footnoteReference" &&
              siblingsOf[back]!.type !== "inlineCode" &&
              !holds(siblingsOf[back]))
          ) {
            back -= 1;
          }
          const before = siblingsOf[back] as
            { type: string; label?: string } | undefined;
          // Only where no backtick follows in the paragraph: `[^`[]\`[^`[]` closes the label's
          // code span at the escaped one, which the reference pass rebuilds, while
          // `&#x60;` let it pair with the next label's backtick (round 13's first census, about
          // 400 `pool` seeds). Any node after it that holds one, in any field, or code, counts --
          // but a later text's escaped backticks are written as references by this same rule.
          const own = siblingsOf.indexOf(node as never);
          if (
            before?.type === "footnoteReference" &&
            (before.label ?? "").includes("`") &&
            !siblingsOf
              .slice(own + 1)
              .some(
                (sibling) =>
                  sibling.type !== "text" &&
                  sibling.type !== "break" &&
                  (holds(sibling) ||
                    JSON.stringify(sibling).includes('"inlineCode"')),
              )
          ) {
            written = written.replace(/(?<!\\)((?:\\\\)*)\\`/gu, "$1&#x60;");
          }
        }
        // So does a `[` after a label holding more `[` than `]`, directly or as the last thing in
        // attention: `[^[[][[[[]]]]` and `*[^[[]*[]` paired that `[` in micromark's first read,
        // and escaped they lost a wikilink or emphasis (about 20 mutant and grammar census
        // seeds, strict with `bareFootnoteRefs`).
        // Not before `^`, where the bare `[` makes a footnote call (`[^[]\[^1]`).
        // The text's first `[`, wherever it is (`[^[[]a[[[[]]]]`, round 6).
        if (!legacy && /(?<!\\)(?:\\\\)*\\\[(?!\^)/u.test(written)) {
          if (unpairedLabelBefore(node as Node)) {
            // An inline note straight after is written `^[`, so a `[` ending the text precedes
            // a `^` too: `[^[]` / `\[^[e]` read `[^[e]` as a call (pool census seed 591492).
            const after =
              siblingsOf[siblingsOf.indexOf(node as never) + 1]?.type;
            written = unescapeFirst(written, "[", after === "footnote");
          }
        }
        // `legacy`: a `<` that opens remark-parse 8's autolink in the WRITTEN text. Its unsafe
        // rule sees the value, but the writer skips that escape when the next character is
        // escaped anyway, and the reader takes backslashes raw: `[<*://>]` came back `\[<\*://>]`,
        // a link to `\*://` (mutant census seeds).
        // And one the text leaves open before a link written in angles: `<]` before
        // `http://a.a` came back `<]<http://a.a>`, one link from the first `<` (about 75 mutant
        // census seeds); the reader's scan stops only at whitespace or `>`.
        type Next = {
          type: string;
          url?: string;
          value?: string;
          children?: Next[];
        };
        const nextLink = siblingsOf[siblingsOf.indexOf(node as never) + 1] as
          Next | undefined;
        // Or one opening a wrapper there, whose delimiters hold no whitespace for the scan to
        // stop at: `<_http://e.p_` came back `<*<http://e.p>*`, one link from the first `<`
        // (`legacy`, mutant census examples, through emphasis, strikethrough, highlights and
        // inline notes).
        let angled = nextLink;
        while (
          angled &&
          ["emphasis", "strong", "delete", "highlight", "footnote"].includes(
            angled.type,
          )
        ) {
          angled = angled.children?.[0];
        }
        const nextText = angled?.children?.[0]?.value;
        const beforeAngles =
          angled?.type === "link" &&
          angled.children?.length === 1 &&
          nextText !== undefined &&
          (angled.url === nextText || angled.url === `mailto:${nextText}`);
        if (legacy && !ownAddress) {
          written = guardAutoLinkOpeners(written, beforeAngles);
          // remark-parse 8 locates a URL by `http://` in lower case and reads one in any case, so
          // `HTTP://` is a link only where a token ends straight before it, as an escape does:
          // `<HTTP://a.a`, text, came back `\<HTTP://a.a`, a link (`pool` census seeds). The
          // first letter as a reference keeps it text there.
          written = written.replace(
            /[Hh][Tt][Tt][Pp][Ss]?:\/\//gu,
            (protocol: string, at: number) =>
              /^https?:/u.test(protocol) ||
              !/[!-/:-@[-`{-~]/u.test(written[at - 1] ?? "") ||
              !escapedAt(written, at - 1)
                ? protocol
                : `&#x${protocol.charCodeAt(0).toString(16)};${protocol.slice(1)}`,
          );
        }
        // `strict`: a `[` ending the text before an inline footnote makes a footnote call of the
        // two, `[^[a]`, which dissolves the note whether the `[` is escaped or not (`[` then
        // `^[a ]` came back `\[^[a]`: about 15 mutant census seeds). A reference holds it off.
        // Only a single `[`: after `[[` the outer pair holds the call off already.
        if (
          !legacy &&
          nextLink?.type === "footnote" &&
          !/[\r\n]/u.test(toPlain(nextLink)) &&
          /(?:^|[^[])\[$/u.test((node as { value: string }).value) &&
          /(?<!\\)(?:\\\\)*\\\[$/u.test(written)
        ) {
          written = `${written.slice(0, -2)}&#91;`;
        }
        // Inside attention every `_` is escaped (the writer's phrasing rule), but the writer
        // drops some of those escapes itself: `er_語*` in emphasis came back `_er_語\*_`, which
        // remark-parse 8 closes at the second `_` (mutant census seeds).
        if (
          legacy &&
          !ownAddress &&
          (state.stack.includes("emphasis") || state.stack.includes("strong"))
        ) {
          // Only where it touches something other than an ASCII letter or digit, which is where
          // remark-parse 8 can close on it: `foo_bar` is intraword to it.
          const units: string[] = written.match(/\\[\s\S]|[\s\S]/gu) ?? [];
          const word = (unit: string | undefined) =>
            unit !== undefined && /^[\da-z]$/iu.test(unit);
          written = units
            .map((unit, index) =>
              unit === "_" &&
              !(word(units[index - 1]) && word(units[index + 1]))
                ? "\\_"
                : unit,
            )
            .join("");
        }
        // A text ending in `=` before a highlight runs into its opening `==` (`a\===a==`, about
        // 45 mutant census seeds, both presets): the highlight's `==` counts as what follows.
        // Only before a highlight whose content does not open with `=`:
        // `a =` before `==` + `=mark` + `==` reads back as written.
        const following = siblingsOf[siblingsOf.indexOf(node as never) + 1] as
          { type: string; children?: Array<{ value?: string }> } | undefined;
        const beforeHighlight =
          following?.type === "highlight" &&
          !(following.children?.[0]?.value ?? "").startsWith("=") &&
          // Any run: `=\===a==` (text `==`) came back `\====a==`, a highlight of `=a`.
          /=$/u.test((node as { value: string }).value);
        if (highlights && !ownAddress) {
          written = guardEqualsRuns(
            written,
            beforeHighlight,
            info.after,
            /=$/u.test((node as { value: string }).value) &&
              closerAfter(node as never, parent as never),
          );
        }
        // `%` runs, as `=` runs: the writer escapes a `%` before `%` but drops the escape on the
        // next, so `%%%a%%` (text) came back `\%%%a\%%`, whose `%%` opened a comment (mutant
        // census seeds, both presets). Only where comments are read.
        if (
          !ownAddress &&
          state.unsafe.some(
            (pattern) => pattern.character === "%" && pattern.after === "%",
          )
        ) {
          // Only in a text holding two `%%`, the second of which can close what the first opens.
          const units: string[] = written.match(/\\[\s\S]|[\s\S]/gu) ?? [];
          const pairs = (node as { value: string }).value.match(/%%/gu) ?? [];
          if (pairs.length >= 2) {
            written = units
              .map((unit, index) =>
                unit === "%" && units[index + 1] === "%" ? "\\%" : unit,
              )
              .join("");
          }
        }
        // A `~~~` starting a line opens a fence once the line's indent is gone, and so does
        // strikethrough whose text starts with `~` (`~~` + `~~del` at a line start): ~155 seeds
        // of the million-seed census, `wor` / `········~~~~d` (legacy).
        written = written.replace(/(^|\n)~(?=~~)/gu, "$1\\~");
        // `strict`: a `~` opening attention straight after a tag stays bare, so `*` opens there as
        // it did in the source (`#aa*~*`); escaped, `*\~` follows a letter with punctuation and
        // opens nothing. The tag writer leaves the tag's letter unencoded for it.
        if (
          !legacy &&
          written.startsWith("\\~") &&
          !written.startsWith("\\~~")
        ) {
          let at: { type: string; children?: unknown[] } | undefined =
            node as never;
          let up = parent as { type: string; children: unknown[] } | undefined;
          while (
            up &&
            (up.type === "emphasis" || up.type === "strong") &&
            up.children[0] === at
          ) {
            at = up;
            up = parentOf.get(up as never) as typeof up;
          }
          const index = up?.children.indexOf(at) ?? -1;
          if (
            at !== (node as never) &&
            index > 0 &&
            (up!.children[index - 1] as { type: string }).type === "tag"
          ) {
            written = written.slice(1);
          }
        }
        const opensStrike =
          parent?.type === "delete" &&
          parent.children[0] === node &&
          written.startsWith("~");
        if (opensStrike) written = `\\${written}`;
        written = guardTildes(written, node as never, parent as never);
        // A tag after a bracket pair (`a [x]#t`) stands because the pair is a construct to
        // Obsidian, defined or not. The writer escapes every `[` in text, which breaks the pair
        // and the tag with it. A pair the tree holds as TEXT was undefined -- a defined one would
        // be a reference node -- so writing its `[` bare reproduces the source. After a bare `^`
        // the escape moves to the `^` instead, or the pair becomes an inline footnote.
        const siblings = parent?.children ?? [];
        const next = siblings[siblings.indexOf(node as never) + 1];
        // A `%%` straight after a comment: the writer's own `%` rule drops its escape there, the
        // comment's closing `%` being the same pattern, so `%%note%%` then the text `%%` / `x%%`
        // came back as a second comment (found by `fuzz/invariant-sweep.ts`).
        const previous = siblings[siblings.indexOf(node as never) - 1];
        if (previous?.type === "comment" && written.startsWith("%%")) {
          written = `\\${written}`;
        }
        // And a `%` ending the text straight before a comment, which joins its opener: `%\%` then
        // `%%%%` came back `\%%%%%%`, a comment one `%` later (both presets, census examples).
        if (next?.type === "comment" && /(?<!\\)(?:\\\\)*%$/u.test(written)) {
          written = `${written.slice(0, -1)}\\%`;
        }
        // A reference opening a line, then `:`, is a definition's label once the line is written
        // where a definition can start: a paragraph's text `body text` / `[^note]: Definition`
        // (rule 1) came back as a second definition at the item's indent. Encoded, the colon
        // keeps the line text and the reference a reference.
        const beforeReference = siblings[
          siblings.indexOf(node as never) - 2
        ] as { type: string; value?: string } | undefined;
        if (
          // A defined link reference too: `[foo]:/` / `[foo]: ` holds a reference and the text
          // `: `, which written `[foo]:&#x20;` was a second definition (`legacy` census examples).
          (previous?.type === "footnoteReference" ||
            previous?.type === "linkReference" ||
            (previous as { data?: { defined?: boolean } } | undefined)?.data
              ?.defined === false) &&
          written.startsWith(":") &&
          (beforeReference === undefined ||
            beforeReference.type === "break" ||
            (beforeReference.type === "text" &&
              /\n[ \t]*$/u.test(beforeReference.value ?? "")))
        ) {
          // A reference arms remark-parse 8's `&` rule (`[^1]&#x3A;&.` read `::.`).
          written = `&#x3A;${guardAmpersands(written.slice(1), legacy)}`;
        }
        // Straight after a tag, a `_`, `-` or `/` would continue it: the source escaped it
        // (`#tag\_under`), and the writer's own escape went with its `_` rule, which reads
        // `#tag_under` as one word (about 12 seeds of the million-seed census).
        if (previous?.type === "tag" && /^[_/-]/u.test(written)) {
          written = `\\${written}`;
        } else if (previous?.type === "tag") {
          // Any other tag character continues it too, and a letter takes no escape: the text was
          // a reference (`#a&ap;` read `#a` and `≈`, written `#a≈`: mutant census seeds).
          const first = String.fromCodePoint(written.codePointAt(0) ?? 32);
          // A `#` opens a tag straight after one, under both presets: `#a\#a` came back
          // `#a#a`, two tags (`pool` census seeds).
          // Not before whitespace, where none opens (`#tag# `).
          if (first === "#" && !/^#+(?:\s|$)/u.test(written)) {
            written = written.replace(/^#+/u, (run) =>
              run.replaceAll("#", "\\#"),
            );
          } else if (first !== "\\" && first !== "&" && isTagCharacter(first)) {
            const rest = written.slice(first.length);
            written = `&#x${first.codePointAt(0)!.toString(16).toUpperCase()};${legacy ? guardAmpersands(rest, true) : rest}`;
          }
        }
        // A `^` before anything written with a leading `[` would open an inline footnote over
        // it: `^[^blk]`, and `^[[[target\]]]` with a wikilink (found by `fuzz/invariant-sweep.ts`).
        const bracketed =
          next?.type === "footnoteReference" ||
          next?.type === "link" ||
          next?.type === "linkReference" ||
          (next?.type === "wikilink" &&
            !(next as { embedded?: boolean }).embedded);
        if (bracketed && /(?<!\\)(?:\\\\)*\^$/u.test(written)) {
          written = `${written.slice(0, -1)}\\^`;
        }
        // And a `^` opening a link reference's text, after its `[`: remark-parse 8 reads `[^` as a
        // footnote call first, so `[\^][a]` came back `[^][a]`, text (`pool` census seeds,
        // `legacy`). An inline link wins over the call (`[^1](u)`), so it needs none.
        if (
          legacy &&
          parent?.type === "linkReference" &&
          parent.children[0] === node &&
          written.startsWith("^")
        ) {
          written = `\\${written}`;
        }
        if (!tags) return written;
        // A `#` opening the text right after punctuation the writer wrote outside it -- a link's
        // `[` -- loses its escape the same way: `[\\#tag](u)` came back with a tag in the link
        // (found by the million-seed census). The rest of its run follows an escape now, so it
        // is escaped too: `*##-*` was written `*\\##-*`, where `#-` after `\\#` is a tag (about
        // 1,900 of the bounded enumeration's minimal forms, both presets).
        if (
          /^#(?=\S)/u.test(written) &&
          // Its last character: an inline footnote hands over all of `^[` (`^[\#a]` came back
          // `^[#a]`, a tag: mutant census seeds).
          /[!-/:-@[-`{-~]$/u.test(info.before)
        ) {
          written = escapeHashRuns(`\\${written}`, tags);
        }
        // A bare `#` ending the text before a tag: written together they are `##tag`, which
        // holds no tag. `*\\##-*` holds `#` and the tag `-`, and was written `*##-*`.
        if (next?.type === "tag" && /(?<!\\)(?:\\\\)*#$/u.test(written)) {
          written = `${written.slice(0, -1)}\\#`;
        }
        // Whitespace alone before a tag at a line start (`[^1]:     #tag` keeps one space) is
        // encoded as a character reference, which a tag cannot follow. A line's leading
        // whitespace is not content, so it is left out.
        if (next?.type === "tag" && /^(?:&#x(?:20|9);)+$/iu.test(written)) {
          return "";
        }
        // So is whitespace opening emphasis or strong before a tag, which the attention writer
        // encodes as an edge (`**&#x9;#tag**`, about 50 seeds of the million-seed census). Under
        // `strict` only: remark-parse 8 opens `a **⇥#a**`, `**⇥#a**` and `a _ #a_` as written, so
        // `legacy` keeps the whitespace there too, through the stand-ins below (round 6, about
        // 30 census seeds; dropped, the tree lost it).
        // A line's start keeps the old way under `legacy` too, for emphasis: `* #a*` there is a
        // list item.
        const holder = parent
          ? (parentOf.get(parent as never) as
              | {
                  type: string;
                  children: Array<{ type: string; value?: string }>;
                }
              | undefined)
          : undefined;
        const at = holder?.children.indexOf(parent as never) ?? -1;
        // Emphasis only: its single marker and a space make the item, where `**` makes none.
        // A first child opens a line only in a block: first inside other attention, a marker
        // stands before it (`_* #a*_`, which remark-parse 8 reads as written).
        const opensLine =
          parent?.type === "emphasis" &&
          ((at === 0 &&
            holder?.type !== "emphasis" &&
            holder?.type !== "strong" &&
            holder?.type !== "delete" &&
            holder?.type !== "highlight" &&
            holder?.type !== "link" &&
            holder?.type !== "linkReference") ||
            holder?.children[at - 1]?.type === "break" ||
            /\n$/u.test(holder?.children[at - 1]?.value ?? ""));
        if (
          // Under `legacy`, emphasis the checked writer turned round to `_` makes no item there
          // (`**b` / `_⇥#b_**`), so it keeps the whitespace too.
          (!legacy || (opensLine && !flippedAttention.has(parent as never))) &&
          next?.type === "tag" &&
          /^[ \t]+$/u.test((node as { value: string }).value) &&
          (parent?.type === "emphasis" || parent?.type === "strong") &&
          parent.children[0] === node &&
          opensAfterSpace(parent as never)
        ) {
          return "";
        }
        // After a word, under `legacy`, the whitespace stays, as stand-ins the encoder leaves
        // alone (`EDGE_SPACE`).
        if (
          legacy &&
          next?.type === "tag" &&
          /^[ \t]+$/u.test((node as { value: string }).value) &&
          (parent?.type === "emphasis" || parent?.type === "strong") &&
          parent.children[0] === node
        ) {
          return (node as { value: string }).value.startsWith("\t")
            ? EDGE_TAB
            : EDGE_SPACE;
        }
        // And a line ending opening it, with `positionedBreaks` off (a break node otherwise):
        // remark-parse 8 reads `a*` / `#a*` as emphasis holding the line ending and the tag, and
        // the encoder spelled it `&#xA;`, which no tag follows (`pool` census seeds, drawn options).
        if (
          legacy &&
          next?.type === "tag" &&
          (node as { value: string }).value === "\n" &&
          (parent?.type === "emphasis" || parent?.type === "strong") &&
          parent.children[0] === node
        ) {
          return EDGE_LINE;
        }
        // And whitespace between attention and a tag, as stand-ins too: encoded after a closer
        // whose flanking needed the line ending inside it encoded, `**a` / `**⇥#a` came back
        // `**a&#xA;**&#x9;#a`, and no tag follows a reference (561 `pool` census seeds).
        if (
          legacy &&
          next?.type === "tag" &&
          /^[ \t]+$/u.test((node as { value: string }).value) &&
          (previous?.type === "emphasis" || previous?.type === "strong")
        ) {
          const value = (node as { value: string }).value;
          // The character against the closer only: the encoder spells nothing further out.
          return (
            (value.startsWith("\t") ? EDGE_TAB : EDGE_SPACE) + value.slice(1)
          );
        }
        // And a line's leading whitespace before a tag, which upstream encodes after any line
        // ending in phrasing: `a` / `·#a` with `positionedBreaks` off holds the text `a\n·` and
        // came back `a` / `&#x20;#a`, no tag (1,315 `pool` census seeds, drawn option sets).
        // remark-parse 8 keeps a continuation line's indent in the text, so it goes out raw.
        if (
          legacy &&
          next?.type === "tag" &&
          /[\r\n](?:&#x20;|&#x9;|[ \t])+$/u.test(written)
        ) {
          return written.replace(
            /(?<=[\r\n])((?:&#x20;|&#x9;|[ \t])+)$/u,
            (run: string) =>
              run.replaceAll("&#x20;", " ").replaceAll("&#x9;", "\t"),
          );
        }
        // And trailing whitespace closing emphasis or strong before a line break and a tag:
        // encoded, the closer's flanking made the encoder spell the line ending `&#xA;` too,
        // which a tag cannot follow (`*a *` / `#a`: mutant census seeds). remark-parse 8 closes
        // `*a *` as written.
        const parentNext = parent ? nextOfParent(parent as never) : [];
        if (
          legacy &&
          (parent?.type === "emphasis" || parent?.type === "strong") &&
          parent.children.at(-1) === node &&
          // Any run of it, the last character standing in (`*a··*` / `#a`).
          /[ \t]$/u.test(written) &&
          /\S/u.test(written) &&
          // A break, or with `positionedBreaks` off the line ending itself.
          (parentNext[0]?.type === "break" ||
            (parentNext[0]?.type === "text" &&
              /^(?:\r\n|\r|\n)$/u.test(
                (parentNext[0] as unknown as { value?: string }).value ?? "",
              ))) &&
          (parentNext[1]?.type === "tag" ||
            // Or an `&` the reference would arm (`_a _` / `&-` read `\n\n-`).
            (parentNext[1]?.type === "text" &&
              (
                (parentNext[1] as unknown as { value?: string }).value ?? ""
              ).startsWith("&")))
        ) {
          return written.endsWith("\t")
            ? `${written.slice(0, -1)}${EDGE_TAB}`
            : `${written.slice(0, -1)}${EDGE_SPACE}`;
        }
        // The pair may also close in a later text, across line breaks: `[^1` / `1]#tag` holds
        // `[^1`, a break, `1]` and the tag (found by the million-seed census).
        const closesLater = pairClosesBeforeTag(
          node as { value: string },
          siblings as never,
        );
        if (closesLater) {
          const opener = written.lastIndexOf("\\[");
          if (opener !== -1 && !written.slice(opener + 2).includes("]")) {
            written = written.slice(0, opener) + written.slice(opener + 1);
          }
        }
        if (next?.type === "tag" && written.endsWith("]")) {
          const opener = written.lastIndexOf("\\[");
          // Not an empty pair, which holds no tag (`[]#a` is text, `[\]#a` a tag: mutant census
          // seeds).
          if (
            opener !== -1 &&
            opener + 3 < written.length &&
            !written.slice(opener + 2, -1).includes("]") &&
            // Nor `[^]`, which remark-parse 8 reads as no call and no pair (`\[^\]#a`).
            !(legacy && written.slice(opener + 2, -1) === "^")
          ) {
            const caret =
              written[opener - 1] === "^" && written[opener - 2] !== "\\";
            // A bare `[^x]` is remark-parse 8's footnote call, whose label it reads raw, and an
            // undefined one goes back to text as written (`bareFootnoteRefs` off): escaped,
            // `[^\]#a` came back `[^\\]#a` and grew a backslash every format (`pool` census
            // seeds). Its label is not whitespace and ends at the first `]`; not where a raw
            // character could pair with something outside it.
            const label = /\[\^([^\s[\]`*_~=$<]+)\]$/u.exec(
              (node as { value: string }).value,
            )?.[1];
            // Where the label holds such a character, the caret is escaped instead: `[\^\_]` is
            // no call, and its pair still holds the tag off (`[^_]#a` grew `[^\_]#a`, about 130
            // census examples across three spaces).
            // Under `strict` too: a text `[^1]` over a definition of `1` (`[^1\]`, with
            // `bareFootnoteRefs` off) came back a reference (drawn census examples).
            // Not under `strict` with `bareFootnoteRefs`, whose bare reference pass reads
            // `[\^1]` as a reference to `^1`: `^[[^1]#a]` came back `^[[^^1]#a]` (census seeds).
            const call =
              written.slice(opener + 2, opener + 3) === "^" &&
              (legacy || !bareRefs);
            // With `bareFootnoteRefs` on, the raw spelling is a reference: `[\^1]#a` came back
            // `[^1]#a`, a call (`legacy` census examples). The writer cannot see the option, and
            // the escaped caret reads as text either way, so a clean label takes it too.
            void label;
            written = caret
              ? `${written.slice(0, opener - 1)}\\^${written.slice(opener + 1)}`
              : call
                ? `${written.slice(0, opener)}[\\^${written.slice(opener + 3)}`
                : written.slice(0, opener) + written.slice(opener + 1);
          }
        }
        // Any ASCII punctuation before a tag holds it off as literal text (`x ^#a`, `x (#a`, both
        // presets), so a text ending in one before a tag ended in an escape or a construct's end
        // in the source. The writer drops escapes CommonMark does not need: `\^#a` came back
        // `^#a`, and `[*a*]#a`, its `[` escaped, `\[*a*]#a` (about 100 mutant census seeds).
        // Read off the node's own value, so an encoded character's `;` is never escaped, and not
        // where the text's own bracket pair closes before the tag (spelled bare above).
        const value = (node as { value: string }).value;
        const last = value.at(-1) ?? "";
        if (
          next?.type === "tag" &&
          /^[!-/:-@[-`{-~]$/u.test(last) &&
          written.endsWith(last) &&
          !escapedAt(written, written.length - 1) &&
          !(
            last === "]" &&
            (closesOwnPair(written) ||
              closesEarlierPair(node as never, siblings as never))
          )
        ) {
          written = `${written.slice(0, -1)}\\${last}`;
        }
        return written;
      },
    },
  };
}

/** Every unescaped `<` in `written` that remark-parse 8's `autoLink` reader would open, escaped. */
function guardAutoLinkOpeners(written: string, beforeAngles: boolean): string {
  if (!written.includes("<")) return written;
  let result = "";
  let from = 0;
  for (let index = 0; index < written.length; index++) {
    if (written[index] !== "<" || escapedAt(written, index)) continue;
    let end = index + 1;
    while (end < written.length && !/[\s>]/u.test(written[end]!)) end++;
    const open = end === written.length && beforeAngles;
    if (!open && written[end] !== ">") continue;
    if (!open && rp8AutoLink(written.slice(index, end + 1)) === undefined) {
      continue;
    }
    result += `${written.slice(from, index)}\\`;
    from = index;
  }
  return result + written.slice(from);
}

/** Whether the character at `index` follows an odd run of backslashes. */
function escapedAt(written: string, index: number): boolean {
  let slashes = 0;
  while (index - slashes - 1 >= 0 && written[index - slashes - 1] === "\\") {
    slashes++;
  }
  return slashes % 2 === 1;
}

/** Whether the `]` ending `written` closes a bare `[` in it, with no `]` between. */
function closesOwnPair(written: string): boolean {
  for (let index = written.length - 2; index >= 0; index--) {
    const character = written[index];
    if (character === "]") return false;
    if (character === "[" && !escapedAt(written, index)) return true;
  }
  return false;
}

/**
 * A line of the text that holds only whitespace, some of it not a space or a tab, with its first
 * such character written as a reference. remark-parse 8 trims a line with JavaScript's `\s`, so
 * a line of a no-break space alone is a blank line to it and ends the paragraph: `1]` over
 * `····⍽` (U+00A0) held a break and a no-break space, kept by the indent the writer drops, and
 * came back as two paragraphs (about 460 seeds of the million-seed census). A line the text
 * shares with what is written before or after it is left alone, and so is its first line unless a
 * break ends the line above: a callout title's `⍽` is no line of its own, and `&#xA0;` there
 * read as no title at all.
 */
function guardBlankLines(
  written: string,
  afterBreak: boolean,
  after: string,
): string {
  const lines = written.split("\n");
  return lines
    .map((line, index) => {
      if (index === 0 && !afterBreak) return line;
      if (index === lines.length - 1 && after !== "\n" && after !== "") {
        return line;
      }
      // A no-break space opening a line before what a delimiter row starts with: remark-parse 8
      // trims it there, and once the row above has its `|` escaped, `\| a` / `⍽-|` read as a
      // table (about 20 mutant census seeds). Encoded, the line stays text.
      const delimiter = /^[ \t]*\u00A0[ \t\u00A0]*[-:|]/u.test(line);
      if (!delimiter && (!/^\s+$/u.test(line) || /^[ \t]+$/u.test(line))) {
        return line;
      }
      const at = line.search(/[^ \t]/u);
      const code = line.codePointAt(at)!;
      return `${line.slice(0, at)}&#x${code.toString(16).toUpperCase()};${line.slice(at + String.fromCodePoint(code).length)}`;
    })
    .join("\n");
}

/**
 * remark-parse 8 decodes a bare `&` followed by punctuation, anywhere after a character
 * reference in the same text, as that reference's character: `&#65; x &,` reads `A x A,`
 * (published rp8 too, so Obsidian's). The writer makes such references itself -- a line's
 * leading whitespace becomes `&#x20;` -- so ` &amp;, ` and `  $x^2$, &amp;, ` lost their `&` on
 * format (found by `fuzz/invariant-sweep.ts`). After a reference, or a line's leading whitespace,
 * such an `&` is escaped. One before them, or before a letter, digit, `#`, `<` or ASCII
 * whitespace, reads as itself and is left alone. A no-break space is not whitespace to
 * remark-parse 8 here: `  &amp;⍽` (U+00A0) lost its `&` (45 seeds of a million-seed census).
 */
export function guardAmpersands(written: string, armedBefore = false): string {
  let armed = armedBefore;
  return written.replace(
    /(&#?[\da-z]+;)|((?:^|\n)[ \t]+)|(\\[\s\S])|&(?=[^ \t\r\n\da-z#<])/giu,
    (match: string, reference?: string, leading?: string, escape?: string) => {
      if (reference || leading) {
        armed = true;
        return match;
      }
      if (escape) return match;
      return armed ? "\\&" : match;
    },
  );
}

/**
 * A run of `=` written so no pair in it opens a highlight. The writer escapes the first `=` of a
 * pair but drops the escape on the next one, the character before it being escaped already, so
 * `======` came back `\\===\\===`, whose `==` pairs opened a highlight (132 seeds of the
 * million-seed census, under both presets). Every `=` with another `=` and then a non-space
 * after it is escaped; the last pair of a run, before whitespace or the end, opens nothing.
 */
export function guardEqualsRuns(
  written: string,
  beforeHighlight = false,
  // What the writer puts after the text: a break written `\` + line ending with
  // `escapedLineBreaks` follows `===` as a non-space (`===` / `==a` paired `==\` and `\==`).
  after = "",
  /** Whether a `==` or a highlight comes later in the block, which could close a run's pair. */
  closerLater = false,
): string {
  const units: string[] = written.match(/\\[\s\S]|[\s\S]/gu) ?? [];
  const length = units.length;
  if (beforeHighlight) units.push("=", "=", "x");
  // A run ending the text pairs with what the next node opens with too, where something later in
  // the block could close it: `===` before a wikilink was written `\===[[~]]`, whose last `==`
  // opened a highlight a later `==` closed (`strict` and `legacy`; the checked writer's largest
  // `=` group). With nothing to close it, `a==*b*` stays as it was.
  else if (closerLater && /^\S/u.test(after)) units.push(after[0]!);
  for (let index = 0; index < length; index++) {
    if (units[index] !== "=" || units[index + 1] !== "=") continue;
    const after = units[index + 2];
    if (after !== undefined && !/^\s$/u.test(after)) units[index] = "\\=";
  }
  return units.slice(0, length).join("");
}

/** Inline nodes that hold others: a `==` inside one still pairs across the block. */
const INLINE_PARENTS = new Set([
  "emphasis",
  "strong",
  "delete",
  "highlight",
  "link",
  "linkReference",
  "footnote",
]);

/**
 * Whether anything after `node` in its block holds `==` or is a highlight: what could close a
 * highlight a run of `=` ending `node` opens. Found from the block, climbing through inline
 * parents (`**===**c**=*==` closes outside the strong the run is in).
 */
function closerAfter(node: Node, parent: Node | undefined): boolean {
  let block = parent;
  while (block && INLINE_PARENTS.has(block.type)) {
    block = parentOf.get(block);
  }
  if (!block) return false;
  let seen = false;
  const stack: Node[] = [block];
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (current === node) {
      seen = true;
      continue;
    }
    if (seen) {
      if (current.type === "highlight") return true;
      const value = (current as { value?: unknown }).value;
      if (typeof value === "string" && value.includes("==")) return true;
    }
    const children = (current as { children?: Node[] }).children;
    if (children) {
      for (let index = children.length - 1; index >= 0; index--) {
        stack.push(children[index]!);
      }
    }
  }
  return false;
}

/**
 * Whether `node`'s last `[` is closed by a later text, reached through text and line breaks
 * only, whose first `]` ends it straight before a tag: the bracket pair a tag stands on, split
 * over lines.
 */
function pairClosesBeforeTag(
  node: { value: string },
  siblings: Array<{ type: string; value?: string }>,
): boolean {
  const open = node.value.lastIndexOf("[");
  if (open === -1 || node.value.includes("]", open)) return false;
  for (
    let index = siblings.indexOf(node as never) + 1;
    index < siblings.length;
    index++
  ) {
    const sibling = siblings[index]!;
    if (sibling.type === "break") continue;
    if (sibling.type !== "text") return false;
    const value = sibling.value ?? "";
    if (value.includes("[")) return false;
    const close = value.indexOf("]");
    if (close === -1) continue;
    return close === value.length - 1 && siblings[index + 1]?.type === "tag";
  }
  return false;
}

/**
 * Whether the `]` ending `node` closes a `[` in an earlier text across line breaks, which
 * `pairClosesBeforeTag` spells bare (`[` / `]#a~~]~~`, a mutant census seed): escaped, the `]`
 * no longer closed it, and the strikethrough after the tag paired differently.
 */
function closesEarlierPair(
  node: { value: string },
  siblings: Array<{ type: string; value?: string }>,
): boolean {
  if (/[[\]]/u.test(node.value.slice(0, -1))) return false;
  for (let index = siblings.indexOf(node as never) - 1; index >= 0; index--) {
    const sibling = siblings[index]!;
    if (sibling.type === "break") continue;
    if (sibling.type !== "text") return false;
    const value = sibling.value ?? "";
    if (value.includes("[")) {
      return pairClosesBeforeTag(sibling as { value: string }, siblings);
    }
    if (value.includes("]")) return false;
  }
  return false;
}

/**
 * Whether `node` starts its parent's content or follows whitespace, so whitespace inside its
 * start is no word boundary of its own: `g**⇥#tag**` without the tab would read `g#tag`.
 */
function opensAfterSpace(node: Node): boolean {
  const siblings = (parentOf.get(node) as { children?: Node[] } | undefined)
    ?.children;
  if (!siblings) return false;
  const before = siblings[siblings.indexOf(node) - 1] as
    { type: string; value?: string } | undefined;
  if (!before) return true;
  return before.type === "break" || /\s$/u.test(before.value ?? "");
}

/**
 * A `~` touching a strikethrough's delimiters, written as `&#x7E;`. remark-parse 8 scans for the
 * closer on raw characters, as for a highlight's, so an escape does not hide a `~` from it:
 * `~del~~. ~~~~` (a strikethrough holding `. ~`) came back closed one character early (about
 * 60 seeds of the million-seed census). Inside one, a `~` before another or at either end; beside
 * one, a `~` against it.
 */
function guardTildes(
  written: string,
  node: { type: string },
  parent: { type: string; children: Array<{ type: string }> } | undefined,
): string {
  const siblings = parent?.children ?? [];
  const index = siblings.indexOf(node);
  const inside = parent?.type === "delete";
  const afterStrike = siblings[index - 1]?.type === "delete";
  const beforeStrike = siblings[index + 1]?.type === "delete";
  if (!inside && !afterStrike && !beforeStrike) return written;
  const units = written.match(/\\[\s\S]|&#?[\da-z]+;|[\s\S]/giu) ?? [];
  const tilde = (unit: string | undefined) => unit === "~" || unit === "\\~";
  const last = units.length - 1;
  units.forEach((unit, at) => {
    if (!tilde(unit)) return;
    const touches =
      (inside &&
        (tilde(units[at + 1]) ||
          (at === last && index === siblings.length - 1) ||
          (at === 0 && index === 0))) ||
      (afterStrike && at === 0) ||
      (beforeStrike && at === last);
    if (touches) units[at] = "&#x7E;";
  });
  return units.join("");
}

/**
 * A bare `#` before a non-space, straight after an escape or a character reference, escaped
 * too -- until none is left. Each `#` escaped is an escape the next one follows, so a run comes
 * out alternating in one pass: the writer's `\\###\\###anim` became `\\#\\##\\#\\##anim`, whose last
 * `#` started a tag (found by the stricter round-trip check, "formatting keeps the tree").
 * Matched left to right, so the second backslash of `\\\\` is never read as an escape.
 */
function escapeHashRuns(written: string, tags: boolean): string {
  if (!tags) return written;
  for (let previous = ""; previous !== written;) {
    previous = written;
    written = written.replace(
      /(\\[!-/:-@[-`{-~]|&#?[\da-z]+;)(#(?=\S))?/giu,
      (_, construct: string, hash?: string) => construct + (hash ? "\\#" : ""),
    );
  }
  return written;
}

/** Wrappers whose delimiters hold no brackets: a label's unpaired `[` reaches through them. */
const BRACKET_FREE = new Set(["emphasis", "strong", "delete", "highlight"]);
/** Nodes micromark reads as one construct, whose brackets pair nothing outside them. */
const ATOMIC = new Set([
  "wikilink",
  "embed",
  "inlineCode",
  "inlineMath",
  // A tag holds no bracket and a comment is read whole (`[^[[]#a[]`, `[^[[]%%%%[]`).
  "tag",
  "comment",
]);

/**
 * Whether the nearest footnote reference before `node` in its paragraph has a label holding more
 * `[` than `]`, with no bracket written between them: through the emphasis, strong,
 * strikethrough and highlights around either, and past wikilinks, code and formulas, which pair
 * their own (`[^[[]*[]*`, `[^[[]a[[a]][]`, `[^[[]~~a~~[]`: about 100 census examples,
 * `quartz-strict`).
 */
function unpairedLabelBefore(node: Node): boolean {
  // `undefined`: nothing decided in `kids` up to `end`, keep looking further back.
  const scan = (kids: Node[], end: number): boolean | undefined => {
    for (let index = end - 1; index >= 0; index -= 1) {
      const kid = kids[index] as Node & {
        label?: string;
        value?: unknown;
        children?: Node[];
      };
      if (kid.type === "footnoteReference") {
        const label = kid.label ?? "";
        return (
          (label.match(/\[/gu)?.length ?? 0) >
          (label.match(/\]/gu)?.length ?? 0)
        );
      }
      // A break holds no bracket either (`[^[[]==a` / `[]==`, `[^[[]` / `[[a]][]`), nor an
      // autolink in angles (`[^[[]<to:>[]`).
      if (ATOMIC.has(kid.type) || kid.type === "break" || autolinked(kid)) {
        continue;
      }
      if (kid.type === "text") {
        if (/[[\]]/u.test(String(kid.value))) return false;
        continue;
      }
      if (BRACKET_FREE.has(kid.type) && kid.children) {
        const inner = scan(kid.children, kid.children.length);
        if (inner !== undefined) return inner;
        continue;
      }
      return false;
    }
    return undefined;
  };
  let at: Node = node;
  for (;;) {
    const parent = parentOf.get(at) as
      (Node & { children?: Node[] }) | undefined;
    if (!parent?.children) return false;
    const found = scan(parent.children, parent.children.indexOf(at));
    if (found !== undefined) return found;
    if (!BRACKET_FREE.has(parent.type)) return false;
    at = parent;
  }
}

/** Whether `node` is a link whose text is its own address, written in angles or bare. */
function autolinked(node: Node): boolean {
  const link = node as Node & {
    url?: string;
    children?: Array<{ type: string; value?: string }>;
  };
  const text = link.children?.length === 1 ? link.children[0] : undefined;
  return (
    link.type === "link" &&
    text?.type === "text" &&
    (link.url === text.value || link.url === `mailto:${text.value}`)
  );
}

/** The two siblings after `node`, by the parents the attention writer records at the root. */
function nextOfParent(node: Node): Array<Node | undefined> {
  const siblings = (parentOf.get(node) as { children?: Node[] } | undefined)
    ?.children;
  if (!siblings) return [];
  const at = siblings.indexOf(node);
  return [siblings[at + 1], siblings[at + 2]];
}

/** Every text value below `node`, joined. */
function toPlain(node: { value?: string; children?: unknown[] }): string {
  return (
    (node.value ?? "") +
    (node.children ?? [])
      .map((child) =>
        toPlain(child as { value?: string; children?: unknown[] }),
      )
      .join("")
  );
}

/**
 * The length of the `$` run a footnote label leaves open, as micromark pairs math runs: a run
 * opens, and only a later run of the same length closes it. 0 when every run is closed.
 */
function openDollarRun(label: string): number {
  let open = 0;
  for (const run of label.match(/\$+/gu) ?? []) {
    if (open === 0) open = run.length;
    else if (run.length === open) open = 0;
  }
  return open;
}

/**
 * `written` with its first run of escaped dollars bare, when that run is `length` long and no
 * bare `$` comes first: the run that closes a label's open run.
 */
function unescapeRun(written: string, length: number): string {
  const units: string[] = written.match(/\\[\s\S]|[\s\S]/gu) ?? [];
  for (let index = 0; index < units.length; index += 1) {
    if (units[index] === "$") return written;
    if (units[index] !== "\\$") continue;
    let end = index;
    while (units[end] === "\\$") end += 1;
    if (end - index !== length || units[end] === "$") return written;
    for (let at = index; at < end; at += 1) units[at] = "$";
    return units.join("");
  }
  return written;
}

/**
 * `written` with the escape on its first escaped `character` dropped: the one that pairs with a
 * footnote label's unpaired character. A `[` before `^` is not taken (it would make a call).
 */
function unescapeFirst(
  written: string,
  character: string,
  caretAfter = false,
): string {
  const units: string[] = written.match(/\\[\s\S]|[\s\S]/gu) ?? [];
  let result = written;
  for (let index = 0; index < units.length; index += 1) {
    if (units[index] === character) return result;
    // Only after plain text, as the census forms have it (`a$`, `a[`): after a `^` or another
    // bracket the bare one pairs differently (`[^[]\^[]` re-paired its brackets: about 90
    // census seeds of round 6's first run).
    if (
      units[index] !== `\\${character}` &&
      character !== "$" &&
      // A tab, `!` and `,` too (`[^[[]⇥[[[[]]]]`, `[^[[]![[[[]]]]`): neither opens anything a
      // bracket after it could pair differently with.
      !/^[\p{L}\p{N} \t!,]$/u.test(units[index]!)
    ) {
      return result;
    }
    if (units[index] === `\\${character}`) {
      if (
        character === "[" &&
        (units[index + 1] === "^" || (index === units.length - 1 && caretAfter))
      )
        return result;
      units[index] = character;
      // An empty pair closes itself, so the label's `[` still pairs with the next one, which
      // goes bare too: `[]\[` and `[]a\[` lost the wikilink of `[^[[][]a[[[[]]]]` (census seeds).
      if (character === "[" && units[index + 1] === "]") {
        result = units.join("");
        index += 1;
        continue;
      }
      return units.join("");
    }
  }
  return result;
}
