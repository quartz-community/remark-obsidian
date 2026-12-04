const QUOTE_PREFIX = /^[ \t]*>[ \t]?/u;
/** A line's leading run of quote markers. */
const LEADING_QUOTES = /^(?:[ \t]*>[ \t]?)*/u;

/**
 * Lines as micromark counts them: ended by `\r\n`, `\r` or `\n` (CommonMark 2.1). Each line comes
 * with its own ending (`""` for the last), so joining `lines[i] + endings[i]` gives the source
 * back. Splitting on `\n` alone left a `\r` inside a line that a re-parse then ended, so the map
 * was a line short: `---` / `\r-` placed the list two characters past the source's end, and a
 * `---\r\n` opener failed the fence test outright.
 */
export function splitLines(text: string): {
  lines: string[];
  endings: string[];
} {
  const parts = text.split(/(\r\n|\r|\n)/u);
  const lines: string[] = [];
  const endings: string[] = [];
  for (let index = 0; index < parts.length; index += 2) {
    lines.push(parts[index]!);
    endings.push(parts[index + 1] ?? "");
  }
  return { lines, endings };
}

export interface LineMap {
  /** The block's content with any container prefix removed, ready to re-parse. */
  readonly text: string;
  /** Absolute source offset where each line's content begins. */
  readonly starts: readonly number[];
  /** Absolute source line number of each line. */
  readonly lines: readonly number[];
}

/**
 * Strip a container's line prefixes and remember where each line really began.
 *
 * A block inside a quote has `> ` on every continuation line, so its source
 * slice cannot be matched against block patterns or re-parsed as-is. Removing
 * the prefixes fixes that but breaks positions: the fragment is shorter than
 * the source by a different amount on every line, so the usual
 * shift-by-a-constant is wrong the moment a block spans more than one.
 *
 * Keeping the per-line offsets alongside the text lets a fragment parsed from
 * it be placed back exactly, which is what makes a split inside a quote report
 * the same spans Obsidian does.
 */
export function mapLines(
  source: string,
  start: number,
  end: number,
  startLine: number,
  /** How many quote levels prefix each line, when the caller knows; else read off line one. */
  quoteDepth?: number,
): LineMap {
  const { lines: raw, endings } = splitLines(source.slice(start, end));
  const text: string[] = [];
  const starts: number[] = [];
  const lines: number[] = [];
  let offset = start;
  // As many quote levels as the first line's own prefix holds, and at least one, as this
  // stripped before. One alone left a `>` on every line of a block two quotes deep, so
  // `> > %%a` / `> > b%%` read its body as `a` and a quote holding `b` (found by
  // `fuzz/invariant-sweep.ts`).
  const lineStart = source.lastIndexOf("\n", start - 1) + 1;
  const ownPrefix =
    LEADING_QUOTES.exec(source.slice(lineStart, start))?.[0] ?? "";
  const depth =
    quoteDepth ?? Math.max(1, (ownPrefix.match(/>/gu) ?? []).length);

  for (let index = 0; index < raw.length; index++) {
    const line = raw[index]!;
    // The first line starts where the node does, already past any marker.
    let prefix = "";
    if (index > 0) {
      for (let level = 0; level < depth; level++) {
        const next = QUOTE_PREFIX.exec(line.slice(prefix.length))?.[0];
        if (!next) break;
        prefix += next;
      }
    }
    starts.push(offset + prefix.length);
    lines.push(startLine + index);
    text.push(line.slice(prefix.length) + endings[index]!);
    offset += line.length + endings[index]!.length;
  }

  return { text: text.join(""), starts, lines };
}

interface Point {
  line: number;
  column: number;
  offset?: number;
}

/**
 * Place a fragment parsed from `map.text` back onto the document.
 *
 * `from` is the index in the map of the fragment's first line, so a tail parsed
 * after a split lands on the lines it actually came from.
 */
export function shiftByMap(node: unknown, map: LineMap, from: number): void {
  // Parents before children, siblings in order, on an explicit stack: a fragment nests as deep
  // as the document, and a frame per level overflowed first.
  const pending: unknown[] = [node];
  while (pending.length > 0) {
    const candidate = pending.pop() as {
      position?: { start: Point; end: Point };
      children?: unknown[];
    };

    if (candidate.position) {
      for (const point of [candidate.position.start, candidate.position.end]) {
        const index = from + point.line - 1;
        const lineStart = map.starts[index];
        const line = map.lines[index];
        if (lineStart !== undefined && line !== undefined) {
          point.offset = lineStart + point.column - 1;
          point.line = line;
        }
      }
    }

    const children = candidate.children ?? [];
    for (let at = children.length - 1; at >= 0; at--) {
      pending.push(children[at]);
    }
  }
}

/**
 * A source slice inside a paragraph, as the paragraph's text holds it: each continuation line's
 * container prefix -- its indentation and quote markers -- removed, as the parser removes them.
 * A text rebuilt from a raw slice kept them, so `> [^[[a` / `> 00]]` read back as `> 00]` and
 * grew a `>` with every format (found by the million-seed census).
 */
export function paragraphSlice(slice: string): string {
  return slice.replace(/(\r?\n)[ \t]*(?:>[ \t]?)*[ \t]*/gu, "$1");
}

/**
 * The first line ending at or after `from` -- `\r\n`, `\r` or `\n`, as micromark ends a line
 * (CommonMark 2.1) -- as its offset and length, or `undefined`.
 */
export function lineEndAt(
  source: string,
  from: number,
): { at: number; length: number } | undefined {
  for (let at = from; at < source.length; at += 1) {
    if (source[at] === "\n") return { at, length: 1 };
    if (source[at] === "\r") {
      return { at, length: source[at + 1] === "\n" ? 2 : 1 };
    }
  }
  return undefined;
}

/** Where the line holding `offset` starts, after any of the three line endings. */
export function lineStartOf(source: string, offset: number): number {
  for (let at = offset - 1; at >= 0; at -= 1) {
    if (source[at] === "\n" || source[at] === "\r") return at + 1;
  }
  return 0;
}

/** The 1-based line holding `offset`, counting `\r\n` as one line ending. */
export function lineNumberAt(source: string, offset: number): number {
  let line = 1;
  for (let at = 0; at < offset; at += 1) {
    if (
      source[at] === "\r" ||
      (source[at] === "\n" && source[at - 1] !== "\r")
    ) {
      line += 1;
    }
  }
  return line;
}
