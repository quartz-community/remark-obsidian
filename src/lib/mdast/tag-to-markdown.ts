import type { Options } from "mdast-util-to-markdown";
import type { Parents } from "mdast";
import type { Tag } from "../types.js";
import { isTagCharacter } from "../tag-char.js";

/**
 * Ends a tag that emphasis, strong or strikethrough follows, under `legacy`, for the root writer
 * to remove. `mdast-util-to-markdown` encodes the character before attention whose content opens
 * with punctuation (`encodeInfo`, CommonMark's flanking rule), and that character was the tag's
 * own: `#tag*%%%%*` came back `#ta&#x67;*%%%%*`, a tag named `ta` (about 390 seeds of the
 * million-seed census, under "formatting keeps the tree"). remark-parse 8 needs no such
 * encoding, so the encoder is given this character to spend itself on instead. `strict` does
 * need it: `#tag*<https://e.test>*` opens no emphasis after a bare `g` (a census run with the
 * marker under both presets broke 4 seeds that way), except before strikethrough
 * (`opensWithStrike`). U+2E7F ends a
 * tag (`isTagCharacter`), so no tag holds it, and `textToMarkdown` writes a literal one as a
 * decimal reference.
 */
const TAG_END = "\u2E7F";

/** `TAG_END`, encoded or not, before an attention marker. */
const TAG_END_PATTERN = /(?:\u2E7F|&#x2E7F;)(?=[*_~])/gu;

/** The written document with every `TAG_END` that follows a tag removed. */
export function removeTagEnds(written: string): string {
  return written.replace(TAG_END_PATTERN, (match: string, at: number) => {
    // Straight after `#` and tag characters: scanned back, the run ends at a `#`.
    let index = at - 1;
    while (index >= 0 && isTagCharacter(written[index]!)) index--;
    return index >= 0 && index < at - 1 && written[index] === "#" ? "" : match;
  });
}

/**
 * Stand-ins for a space and a tab opening attention before a tag, under `legacy`, which the root
 * writer turns back (`restoreEdgeSpaces`). remark-parse 8 reads `a* #a*` as emphasis holding a
 * space and a tag, and the encoder spelled that space `&#x20;` (CommonMark's flanking rule), a
 * reference no tag can follow: `&#x61;*&#x20;#a*` lost its tag (about 50 mutant census seeds).
 * Unassigned characters, which the encoder reads as neither whitespace nor punctuation, and
 * `textToMarkdown` writes a literal one as a reference.
 */
export const EDGE_SPACE = "\u2E7E";
export const EDGE_TAB = "\u2E7D";
/** ...and a line ending, which remark-parse 8 opens attention before too (`a*` / `#a*`). */
export const EDGE_LINE = "\u2E7C";

/**
 * The written document with every edge stand-in between a marker and a `#` restored, and every
 * one before a closing marker: trailing whitespace closing attention before a line break and a
 * tag (`*a *` / `#a`, `textToMarkdown`), that break written `\` + line ending too
 * (`escapedLineBreaks`).
 */
export function restoreEdgeSpaces(written: string): string {
  return written.replace(
    // The encoder may spell a stand-in after a closer as a reference, where whitespace inside it
    // makes it encode the outside too (`**a&#xA;**&#x2E7D;#a`); a literal one in the text is
    // written in decimal (`textToMarkdown`), so the hex spelling is only ever a stand-in,
    // before a closer that a line ending's stand-in follows too (`__*a*b&#x2E7E;__`).
    /(?<=[*_])(?:[\u2E7C-\u2E7E]|&#x2E7[CDE];)(?=[ \t]*#)|(?<=[*_])(?:\u2E7C|&#x2E7C;)(?=\r\n?|\n)|(?:[\u2E7D\u2E7E]|&#x2E7[DE];)(?=[*_]+\\?(?:\r\n?|\n|\u2E7C|&#x2E7C;))/gu,
    (match: string, at: number, whole: string) =>
      /^[\r\n]/u.test(whole.slice(at + match.length))
        ? ""
        : match === EDGE_TAB || match === "&#x2E7D;"
          ? "\t"
          : match === EDGE_LINE || match === "&#x2E7C;"
            ? "\n"
            : " ",
  );
}

/**
 * Whether attention opens with strikethrough, through any first children. micromark lets a `~`
 * after a marker open it whatever precedes (`attentionMarkers`, for markers other constructs
 * register), so `#tag**~~del~~**` is a tag and strong under `strict` too and needs no
 * encoding; the writer's encoder does not know that and encoded the `g`.
 */
function opensWithStrike(node: { type: string } | undefined): boolean {
  let at = node as
    | { type: string; value?: string; children?: Array<{ type: string }> }
    | undefined;
  let depth = 0;
  while (at?.type === "emphasis" || at?.type === "strong") {
    at = at.children?.[0];
    depth++;
  }
  if (at?.type === "delete") return true;
  // A literal `~` too: GFM makes it an attention marker, so `*` opens before it whatever
  // precedes (`#aa*~*`, `#aa*~~*`: about 55 census seeds, the encoder having cut the tag to `#a&#x61;`).
  // The text writer leaves that `~` bare (`text-to-markdown.ts`).
  if (at?.type === "text" && (at.value ?? "").startsWith("~")) return true;
  // Nested attention whose run ends at a letter or digit (`#aa***a***`): the whole run is
  // left-flanking, so `strict` opens it after the tag as written, but the encoder judges the
  // outer marker alone, followed by the inner one, and spent itself on the tag's last letter
  // (`#a&#x61;***a***`, about 40 grammar and mutant census seeds).
  // Any character CommonMark counts as neither whitespace nor punctuation, as micromark's
  // `classifyCharacter` does: a zero-width space too (`#a/b***\u200b***` came back
  // `#a/&#x62;***…`, a tag named `a/`; the nightly invariants, seed 89855024).
  if (
    depth > 1 &&
    at?.type === "text" &&
    // micromark classifies one UTF-16 unit at a time, so an astral symbol (`😀`) is neither.
    /^(?:[^\s\p{P}\p{S}]|[\u{10000}-\u{10FFFF}])/u.test(at.value ?? "")
  )
    return true;
  // So does a literal web address there, which the writer leaves bare where it opens attention
  // (`autolink-literal-to-markdown.ts`): `#tag****https://e.test/p****` came back
  // `#ta&#x67;****…` (the nightly invariants, seed 40081145).
  if (depth > 1 && at?.type === "link") {
    const link = at as { url?: string; children?: Array<{ value?: string }> };
    const text = link.children?.length === 1 ? link.children[0]!.value : "";
    return text === link.url && /^[\p{L}\p{N}]/u.test(text ?? "");
  }
  return false;
}

export function tagToMarkdown(
  options: { readonly legacy?: boolean } = {},
): Options {
  return {
    // A `#` that is text must stay text: written bare, `x \\#tag` came back from a format as a
    // tag (found by `fuzz/invariant-sweep.ts`). Only where a tag could start, before a non-space:
    // after whitespace, at a line start, or after ASCII punctuation -- which the writer may itself
    // escape or encode, and an escape or a character reference counts as a construct a tag may
    // follow, so `](#tag` written `]\\(#tag` and `&amp;#a` written `\\&#a` both grew a tag. A `#`
    // after a letter or digit -- `page#section`, `C#` -- is left alone.
    unsafe: [
      {
        character: "#",
        before: "[\\s!-/:-@\\[-`{-~]",
        after: "[^\\s]",
        inConstruct: "phrasing",
      },
      {
        character: "#",
        atBreak: true,
        after: "[^\\s]",
        inConstruct: "phrasing",
      },
    ],
    // `#` after an escape or a character reference is `textToMarkdown`'s, which the rule above
    // cannot reach.
    handlers: {
      tag(node: Tag, parent: Parents | undefined) {
        const siblings = (parent?.children ?? []) as Array<{ type: string }>;
        const next = siblings[siblings.indexOf(node as never) + 1];
        // Strikethrough too: GFM writes it through the same attention encoder.
        const attention =
          next?.type === "emphasis" ||
          next?.type === "strong" ||
          next?.type === "delete";
        return `#${node.value}${attention && (options.legacy || opensWithStrike(next)) ? TAG_END : ""}`;
      },
    },
  };
}
