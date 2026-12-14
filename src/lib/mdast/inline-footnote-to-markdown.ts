import type { Options, State, Info } from "mdast-util-to-markdown";
import type { Parents } from "mdast";
import type { InlineFootnote } from "../types.js";

export function inlineFootnoteToMarkdown(
  options: { readonly strict?: boolean } = {},
): Options {
  return {
    // A `]` in an inline footnote's text closes it, so it is escaped there: written bare,
    // `^[a\\]b]` came back as `^[a]` and `b]` (found by `fuzz/invariant-sweep.ts`).
    unsafe: [{ character: "]", inConstruct: "inlineFootnote" as never }],
    handlers: {
      footnote(
        node: InlineFootnote,
        parent: Parents | undefined,
        state: State,
        info: Info,
      ) {
        // An empty note after a text ending in `[` keeps a space: `\[^[]` is a dissolved label
        // to `strict`, where `\[^[ ]` holds the note (about 30 mutant census seeds).
        const siblings = (parent?.children ?? []) as Array<{
          type: string;
          value?: string;
        }>;
        const previous = siblings[siblings.indexOf(node as never) - 1];
        // Not under `legacy`, which reads that space as the note's text.
        if (
          options.strict === true &&
          node.children.length === 0 &&
          previous?.type === "text" &&
          (previous.value ?? "").endsWith("[")
        ) {
          return "^[ ]";
        }
        const tracker = state.createTracker(info);
        const exit = state.enter("inlineFootnote" as never);
        let value = tracker.move("^[");
        value += balanceBrackets(
          unencodePlaceholders(
            state.containerPhrasing(node, {
              ...tracker.current(),
              before: value,
              after: "]",
            }),
          ),
          options.strict === true,
          options.strict !== true,
        );
        value += tracker.move("]");
        exit();
        // A nested note's escaped brackets are its own text, balanced already: placeholders keep
        // the outer note's balancing from writing them bare (`^[[[[[t]]]] … ^[inline\]` / `|b]]`
        // lost the inner `\]`, legacy). The outermost note puts every placeholder back.
        return state.stack.includes("inlineFootnote" as never)
          ? value
              .replaceAll("\\[", ESCAPED_OPEN)
              .replaceAll("\\]", ESCAPED_CLOSE)
          : value
              .replaceAll(WIKILINK_OPEN, "[")
              .replaceAll(WIKILINK_CLOSE, "]")
              .replaceAll(ESCAPED_OPEN, "\\[")
              .replaceAll(ESCAPED_CLOSE, "\\]");
      },
    },
  };
}

/**
 * An inline footnote ends at the first unescaped `]` that closes its own `[`: the reader counts
 * raw brackets and steps over escaped ones. The writer escapes brackets in text but not the ones
 * a wikilink writes, so `^[[[[[target]]]]]` (text `[`, a wikilink to `[target`, text `]]`) came
 * back as `^[\[[[[target]]\]\]]`, whose raw brackets never close (found by
 * `fuzz/invariant-sweep.ts`). A raw `]` that would close early takes an escaped `[` before it
 * as its partner, written bare, or failing one is escaped; and while raw `[` are left open the
 * last escaped `]` are written bare. Not inside a code span, whose brackets
 * the reader does not count, so content holding an unescaped backtick is left as it is.
 */
/**
 * A wikilink's own brackets inside an inline footnote, written as placeholders until the note is
 * balanced: they count as raw brackets, as the reader counts them, but are never rewritten, and a
 * backslash before one is the target's, not an escape. `^[[[[[]]]][[\]]]]` holds a wikilink to
 * `\`, whose `\]` the balancer took for an escaped bracket and wrote bare, dropping the
 * backslash, while the text brackets it should have balanced stayed escaped (both presets).
 */
export const WIKILINK_OPEN = "\uE01A";
export const WIKILINK_CLOSE = "\uE01B";
/** A nested note's escaped `[` and `]`, kept from the outer note's balancing. */
const ESCAPED_OPEN = "\uE01C";
const ESCAPED_CLOSE = "\uE01D";

/**
 * A placeholder upstream's attention encoder spelled as a character reference, back as itself.
 * The encoder decides by the character after a closing marker, which here is the placeholder, a
 * private-use character, where the bracket it stands for is punctuation and would have stayed
 * bare: `^[*_*[[^]]]` came back `^[*\_*&#xE01A;[^]]]`, the placeholder in the text and the
 * wikilink gone (`structure` seed 17956, both presets).
 */
function unencodePlaceholders(content: string): string {
  return content.replace(/&#x(E01[A-D]);/gu, (_, hex: string) =>
    String.fromCharCode(Number.parseInt(hex, 16)),
  );
}

export function balanceBrackets(
  content: string,
  countCode = false,
  /** Whether a `[` written bare before a caret, with no other opener to take, escapes it. */
  escapeCaret = false,
): string {
  // A backslash before a placeholder is a unit of its own: the target's, never an escape.
  const units: string[] = content.match(/\\[^\uE01A\uE01B]|[\s\S]/gu) ?? [];
  // `strict`'s inline footnote counts the raw brackets inside a code span too (`^[`[[]`]]` holds
  // the code and `]`), so they count here, and only what lies outside code is rewritten (about
  // 10 mutant census seeds, `^[`[[]`\]]`).
  // remark-parse 8 does not count them, so there code is passed over whole, where before any
  // unescaped backtick left the content as it was (`^[[[\]]]`a`]`, a wikilink before code:
  // mutant census seeds). An escaped backtick opens no code span (`[[[[]]]\`](u)`).
  const inCode = codeUnits(units);
  // A wikilink's target is written as spelled: its brackets count, but rewriting one changes
  // the target (`^[[[[[]]]][[\] ]]]` lost the backslash of target `\]`, structure seed 34013).
  // So is a comment's body, written verbatim (`^[[[]] %%[\]%%]` lost the comment's backslash,
  // structure seed 34013).
  const inLink = linkUnits(units);
  for (const index of commentUnits(units)) inLink.add(index);
  let open = 0;
  /** Escaped `[` not yet given a partner, earliest first. */
  const escapedOpeners: number[] = [];
  for (let index = 0; index < units.length; index++) {
    const fixed = inCode.has(index);
    if (fixed && !countCode) continue;
    const unit = units[index];
    // The reader steps over `\]` however it was meant, so a wikilink closer straight after its
    // target's backslash counts for nothing (`[[\]]` opens two and closes one).
    if (unit === WIKILINK_CLOSE && units[index - 1] === "\\") continue;
    if (unit === "[" || unit === WIKILINK_OPEN) open++;
    else if (unit === "\\[" && !fixed && !inLink.has(index))
      escapedOpeners.push(index);
    else if (unit === "]" || unit === WIKILINK_CLOSE) {
      if (open > 0) open--;
      // An escaped `[` before it is its partner, as the source wrote it: `[![[]]]` holds text
      // `[` and an embed of `]`, written `\\[![[]]]`.
      else if (escapedOpeners.length > 0) {
        // Bare before a caret, a `[` opens a footnote label, where both readers take a backslash
        // as written: the label's escapes became text and doubled every format
        // (`^[[^1][^d][[%%[[]]]]%%]`, the nightly invariants, seed 51554386). So an opener not
        // before a caret is taken first, and failing one, under `legacy`, the caret is escaped
        // (under `strict`, `bareFootnoteRefs` reads `[\^d\]` as a reference to `^d`).
        const plain = escapedOpeners.findIndex((at) => units[at + 1] !== "^");
        const opener = escapedOpeners.splice(plain === -1 ? 0 : plain, 1)[0]!;
        units[opener] = "[";
        if (escapeCaret && units[opener + 1] === "^") units[opener + 1] = "\\^";
      }
      // A wikilink's own bracket is never escaped.
      else if (!fixed && !inLink.has(index) && unit === "]")
        units[index] = "\\]";
    }
  }
  for (let index = units.length - 1; index >= 0 && open > 0; index--) {
    if (units[index] === "\\]" && !inCode.has(index) && !inLink.has(index)) {
      units[index] = "]";
      open--;
    }
  }
  return units.join("");
}

/** The indices of `units` between a wikilink's opening and closing placeholders. */
function linkUnits(units: readonly string[]): Set<number> {
  const inside = new Set<number>();
  let depth = 0;
  for (let index = 0; index < units.length; index++) {
    if (units[index] === WIKILINK_OPEN) depth++;
    else if (units[index] === WIKILINK_CLOSE) depth = Math.max(0, depth - 1);
    else if (depth > 0) inside.add(index);
  }
  return inside;
}

/** The indices of `units` inside a `%%` comment, its markers included. A `%` the writer
 * escaped is a unit of its own (`\%`), so an unescaped pair is a comment's. */
function commentUnits(units: readonly string[]): Set<number> {
  const inside = new Set<number>();
  let start = -1;
  for (let index = 0; index + 1 < units.length; index++) {
    if (units[index] !== "%" || units[index + 1] !== "%") continue;
    if (start < 0) {
      start = index;
      index++;
    } else {
      for (let at = start; at <= index + 1; at++) inside.add(at);
      start = -1;
      index++;
    }
  }
  return inside;
}

/** The indices of `units` inside code spans, backtick runs included, as CommonMark pairs them. */
function codeUnits(units: readonly string[]): Set<number> {
  const inside = new Set<number>();
  let index = 0;
  while (index < units.length) {
    if (units[index] !== "`") {
      index++;
      continue;
    }
    let end = index;
    while (units[end] === "`") end++;
    const width = end - index;
    let close = end;
    let found = -1;
    while (close < units.length) {
      if (units[close] !== "`") {
        close++;
        continue;
      }
      let run = close;
      while (units[run] === "`") run++;
      if (run - close === width) {
        found = run;
        break;
      }
      close = run;
    }
    if (found === -1) {
      index = end;
      continue;
    }
    for (let at = index; at < found; at++) inside.add(at);
    index = found;
  }
  return inside;
}
