import type { Node, Parent } from "unist";

import { shapeOf, wordsOf } from "./shape.js";
import { hasSpelling } from "./formula-spelling.js";

/**
 * The writer's output held to the tree it wrote: re-read it, and where it does not read back as
 * that tree, try respelling one or two punctuation characters until it does.
 *
 * Fourteen census rounds fixed formatting one spelling at a time: a rule per character, per
 * context, each with boundaries the next round found (round 13's backtick rule broke 423 seeds
 * while fixing a dozen forms). Most of what was left was one question asked again and again --
 * does this character, written here, open something when read back -- and the reader answers it
 * exactly. So the writer asks it.
 *
 * Only output that already fails is touched: a document that formats right formats exactly as
 * before, so this can fix forms but never break one. A candidate is accepted only if its reading
 * keeps the words and the shape (`shape.ts`, the census's own checks); if none does, the plain
 * output is returned, as before.
 *
 * A candidate respells one ASCII punctuation character: escaped with a backslash, written as a
 * character reference, or an escape before it dropped. The search is bounded, since each
 * candidate is a full re-read:
 *
 * - singles within the top-level blocks around the first one that differs, nearest the first
 *   differing node first, at most `SINGLES` (on the census's forms, 94% of single repairs rank
 *   within 32 this way, against 89% in source order);
 * - then pairs: a first respelling among the nearest `FIRST_OF_PAIR`, and a second of the same
 *   character or its bracket partner, at most `PAIRS` (82 of 83 two-step repairs were `]` and
 *   `]`, `]` and `[`, `$` and `$`, `[` and `[`, or `*` and `*`);
 * - then edits at line level (`lineEdits`), at most `LINE_EDITS`.
 */

export type Reader = (markdown: string) => Node;

const PUNCTUATION = /[!-/:-@[-`{-~]/u;
const SINGLES = 32;
const FIRST_OF_PAIR = 12;
const PAIRS = 64;
const LINE_EDITS = 48;
/** Line edits that rarely repair, tried after the rest: an item's content split or widened. */
const LATE_EDITS = 48;
const ESCAPE_PAIRS = 32;
const ESCAPE_RUNS = 24;
const HARD_BREAKS = 16;
/** Attention nodes whose markers a search turns round, alone, and pairs of them. */
const FLIPS = 12;
const FLIP_PAIRS = 32;
/** Flip-and-lazy-line combinations tried. */
const FLIP_LAZY = 24;
const FLIP_SINGLES = 48;
/** Positions a separator is tried at, nearest the first difference first. */
const SEPARATORS = 24;
/** Paragraphs written as their source spelled them, one at a time. */
const SPELLED = 8;
/** Characters a search may re-read, and the fewest whole re-reads it is allowed. */
const READ_BUDGET = 400_000;
const MIN_READS = 4;
/** Readings remembered, by text. */
const READINGS = 8;

interface Respelling {
  /** Offset of the character respelled, in the text it was made from. */
  at: number;
  character: string;
  text: string;
  /** Tried only after the other line edits, under a budget of its own (`LATE_EDITS`). */
  late?: true;
}

/**
 * The words and the shape, as one string, with object keys sorted: the writer restores a field it
 * clears while writing (the task writer's `checked`) at the end of its node, so the tree being
 * written spells its keys in another order than a fresh reading does.
 */
function keyOf(tree: Node): string {
  return `${wordsOf(tree).join(" ")}\u0000${canonical(shapeOf(tree))}`;
}

/**
 * `JSON.stringify` with object keys in sorted order, the same string it gives with a replacer
 * that sorts them, without building a sorted copy of every object (about 40% faster; equal on
 * every shape of the corpus and referee under both presets).
 */
function canonical(value: unknown): string | undefined {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  const json = (value as { toJSON?: () => unknown }).toJSON;
  if (typeof json === "function") return canonical(json.call(value));
  if (Array.isArray(value)) {
    let out = "[";
    for (let index = 0; index < value.length; index++) {
      if (index > 0) out += ",";
      out += canonical(value[index]) ?? "null";
    }
    return `${out}]`;
  }
  let out = "{";
  let first = true;
  for (const key of Object.keys(value).sort()) {
    const item = canonical((value as Record<string, unknown>)[key]);
    if (item === undefined) continue;
    if (!first) out += ",";
    first = false;
    out += `${JSON.stringify(key)}:${item}`;
  }
  return `${out}}`;
}

/** The root's text has no final line ending yet; the writer adds one after it. */
export function ended(text: string): string {
  return text.endsWith("\n") ? text : `${text}\n`;
}

function reference(character: string): string {
  return `&#x${character.charCodeAt(0).toString(16).toUpperCase()};`;
}

/** The same character, or the other half of a bracket pair. */
function sameClass(a: string, b: string): boolean {
  if (a === b) return true;
  const pair = a < b ? a + b : b + a;
  return pair === "[]" || pair === "()" || pair === "<>" || pair === "{}";
}

/** Every respelling of a punctuation character in `[from, to)`. */
function respellings(text: string, from: number, to: number): Respelling[] {
  const out: Respelling[] = [];
  for (let at = from; at < to && at < text.length; at++) {
    const character = text[at]!;
    const next = text[at + 1] ?? "";
    if (character === "\\" && PUNCTUATION.test(next)) {
      out.push({
        at,
        character: next,
        text: text.slice(0, at) + next + text.slice(at + 2),
      });
      out.push({
        at,
        character: next,
        text: text.slice(0, at) + reference(next) + text.slice(at + 2),
      });
      at += 1;
    } else if (PUNCTUATION.test(character)) {
      out.push({
        at,
        character,
        text: `${text.slice(0, at)}\\${text.slice(at)}`,
      });
      out.push({
        at,
        character,
        text: text.slice(0, at) + reference(character) + text.slice(at + 1),
      });
    }
  }
  return out;
}

const shapeKey = (node: Node) => canonical(shapeOf(node)) ?? "";

/**
 * The offset, in the written text, of the first node whose shape differs from the tree's: down
 * through children of the same type, else where the differing node starts.
 */
function firstDifference(want: Node, got: Node): number | undefined {
  const wanted = merged((want as Parent).children ?? []);
  const children = merged((got as Parent).children ?? []);
  for (
    let index = 0;
    index < Math.max(wanted.length, children.length);
    index++
  ) {
    const a = wanted[index];
    const b = children[index];
    if (!a || !b) return (b ?? children.at(-1))?.position?.start.offset;
    if (shapeKey(a) === shapeKey(b)) continue;
    if (a.type === b.type && (a as Parent).children && (b as Parent).children) {
      return firstDifference(a, b) ?? b.position?.start.offset;
    }
    return b.position?.start.offset;
  }
  return undefined;
}

/**
 * Children with each run of adjacent texts as one text spanning the run, as `shapeOf` reads them.
 * Compared by index unmerged, a tree holding `]`, `]` and its reading holding `]]` disagreed from
 * there on, so a repair's own reading started its search elsewhere, found another repair, and the
 * repair was rejected as unstable.
 */
function merged(children: readonly Node[]): Node[] {
  const out: Node[] = [];
  for (const child of children) {
    const last = out.at(-1) as (Node & { value?: string }) | undefined;
    if (child.type === "text" && last?.type === "text") {
      const start = last.position?.start;
      const end = child.position?.end;
      out[out.length - 1] = {
        type: "text",
        value: `${last.value ?? ""}${(child as Node & { value?: string }).value ?? ""}`,
        ...(start && end ? { position: { start, end } } : {}),
      } as Node;
    } else {
      out.push(child);
    }
  }
  return out;
}

/**
 * Where to look: from the start of the top-level block before the first one that differs to the
 * end of the block after it. The whole text when the reading has no positions there.
 */
function regionOf(want: Node, got: Node, length: number): [number, number] {
  const wanted = merged((want as Parent).children ?? []).map(shapeKey);
  const children = merged((got as Parent).children ?? []);
  let first = 0;
  while (
    first < children.length &&
    first < wanted.length &&
    shapeKey(children[first]!) === wanted[first]
  ) {
    first += 1;
  }
  const before = children[first - 1] ?? children[first];
  const after = children[first + 1] ?? children[first];
  const from = before?.position?.start.offset;
  const to = after?.position?.end.offset;
  if (from === undefined || to === undefined) return [0, length];
  return [from, Math.min(length, to + 1)];
}

/** Whether `tree` holds a link or footnote definition starting outside `[from, to)`. */
function definesOutsideOf(tree: Node, from: number, to: number): boolean {
  const stack: Node[] = [tree];
  while (stack.length > 0) {
    const node = stack.pop()!;
    if (node.type === "definition" || node.type === "footnoteDefinition") {
      const start = node.position?.start.offset;
      if (start === undefined || start < from || start >= to) return true;
    }
    stack.push(...((node as Parent).children ?? []));
  }
  return false;
}

/** Nearest `point` first, ties in source order. */
function byDistance(list: Respelling[], point: number): Respelling[] {
  return [...list].sort(
    (a, b) => Math.abs(a.at - point) - Math.abs(b.at - point) || a.at - b.at,
  );
}

/**
 * `written`, or a respelling of it that reads back as `tree` and is STABLE: writing its own
 * reading (plainly, then checked) gives it back. The reading of a respelling is not the tree --
 * a label is written as it was spelled, so the next format starts from other text and can find
 * another respelling, which never settles (6 census forms with a bounded search). Where the
 * respelling is not stable, the plain output, so the writer behaves exactly as without the check.
 */
export function checkWritten(
  tree: Node,
  written: string,
  read: Reader,
  write: (tree: Node) => string,
  readings?: Map<string, string>,
  /** A tree written with these emphasis and strong nodes' marker preferences turned round. */
  flip?: (tree: Node, nodes: readonly Node[]) => string,
  /** Text the reader removes again, inserted between two nodes it would otherwise join. */
  separator?: string,
  /** The text `tree` was read from, where it is known: its blocks are spellings of their own. */
  source?: string,
  /** Whether every line ending reads as a break (`positionedBreaks`), so one may be spelled hard. */
  breaks?: boolean,
  /** A tree written with these paragraphs as their source spelled them (`formula-spelling.ts`). */
  spell?: (tree: Node, nodes: readonly Node[]) => string,
): string {
  // Characters re-read, all candidates and the stability check together. A long note pays for
  // every candidate in full: 264 KB of referee documents under `legacy` took 19 s, against 0.3 s
  // plain, when one of them did not read back. Past the budget no candidate is read, and the plain
  // output stands, as without the check. It depends on the text's length alone, so the result
  // does too.
  let left = Math.max(READ_BUDGET, MIN_READS * written.length);
  const first = read;
  let firstRead = true;
  const budgeted: Reader = (text) => {
    // The first reading is the check itself, never refused.
    if (!firstRead && left <= 0) throw new Error("read budget spent");
    firstRead = false;
    left -= text.length;
    return first(text);
  };
  read = budgeted;
  // The source fallback reads past the budget (one or two reads), and proves itself stable the
  // cheap way where it can (`search`).
  const direct = { read: first, write, breaks, spell };
  // A repair is kept only if writing its own reading (plainly, then checked) gives it back. It
  // is part of accepting a candidate, so an unstable one is passed over and the search goes on:
  // checked once the search had stopped, a quoted blank line that reads right but loosens a list
  // (which then writes back with more blank lines) hid the stable repair after it. The check's
  // own search passes over unstable candidates too, one level down, or it stops at the same one.
  // The check's own search must pass over unstable candidates too, or it stops at the same one;
  // and checking a candidate there can come back to the one being checked, which is taken as
  // stable (each is assumed while its own check runs).
  const stableAt =
    (depth: number, assumed: ReadonlySet<string>) =>
    (repaired: string, reading: Node): boolean => {
      try {
        const again = write(reading);
        if (ended(again) === ended(repaired)) return true;
        const held = new Set(assumed).add(ended(repaired));
        const inner = (text: string, innerReading: Node): boolean =>
          held.has(ended(text)) ||
          (depth > 0 && stableAt(depth - 1, held)(text, innerReading));
        return (
          ended(
            search(
              reading,
              again,
              read,
              undefined,
              flip,
              inner,
              separator,
              source,
              tree,
              direct,
            ),
          ) === ended(repaired)
        );
      } catch {
        // A write or a reading that throws is no stable repair.
        return false;
      }
    };
  const stable = stableAt(1, new Set());
  return search(
    tree,
    written,
    read,
    readings,
    flip,
    stable,
    separator,
    source,
    tree,
    direct,
  );
}

/** `written`, or the first respelling found that reads back as `tree`. */
function search(
  tree: Node,
  written: string,
  read: Reader,
  readings?: Map<string, string>,
  flip?: (tree: Node, nodes: readonly Node[]) => string,
  /** Whether a candidate that reads right is also stable; one that is not is passed over. */
  stable?: (text: string, reading: Node) => boolean,
  separator?: string,
  source?: string,
  /** The tree `source` was read into, whose positions point into it. */
  sourceTree?: Node,
  /** An unbudgeted reader and the writer, for the source fallback; whether line endings break. */
  direct?: {
    read: Reader;
    write: (tree: Node) => string;
    breaks?: boolean;
    spell?: (tree: Node, nodes: readonly Node[]) => string;
  },
): string {
  const want = keyOf(tree);
  // A text read before reads the same: formatting again starts from the last output, whose
  // reading the last check already took (a second format pass, a linter on save).
  if (readings?.get(written) === want) return written;
  // Read as the document will be written, with its final line ending, which the root writer's
  // text lacks: under `legacy` a closing `$$` on the last line ends an inline formula without
  // one and a math block with one (`^2$$·` / `····$$`), so the check passed text whose written
  // document read differently.
  const reads = (text: string): Node | undefined => {
    try {
      return read(ended(text));
    } catch {
      return undefined;
    }
  };
  const got = reads(written);
  if (got && readings) {
    readings.delete(written);
    readings.set(written, keyOf(got));
    // The few texts formatted last; a Map keeps insertion order, oldest first.
    if (readings.size > READINGS)
      readings.delete(readings.keys().next().value!);
  }
  if (!got || keyOf(got) === want) return written;
  const [from, to] = regionOf(tree, got, written.length);
  // Every candidate below changes the text inside `[from, to)`, the top-level blocks around the
  // first difference, so the region alone, read first, turns most of them away: its blocks, bar
  // the last (the cut can truncate it), must be a run of the tree's. Only a candidate that passes
  // is read whole. A failing note tried every candidate in full, ~300 whole reads (2.3 s for a
  // 1,280-character `strict` note); measured over the forms corpus and 70,000 `structure` seeds
  // with the fallback off, no repair was lost, and two the budget had cut off were found.
  const wantedBlocks = merged((tree as Parent).children ?? []).map(shapeKey);
  // Read alone, the region loses what the blocks outside it define, so where the text defines
  // anything there it decides nothing: under `strict` a `[^3]` the region holds is text without
  // its `[^3]:` (`[^3]:` / `+ >` / `>` / `··>[^3]$` / `$$$·|$` / `>·····$$` / `1.`, structure seed
  // 85297, turned away the one more space after a `>` that repairs it).
  const definesOutside = definesOutsideOf(got, from, to);
  const regionPasses = (text: string): boolean => {
    if (definesOutside) return true;
    const end = to + text.length - written.length;
    // Only a change inside the region, and only where the region is not the whole text.
    if (end < from || (from === 0 && end >= text.length)) return true;
    if (
      text.slice(0, from) !== written.slice(0, from) ||
      text.slice(end) !== written.slice(to)
    ) {
      return true;
    }
    const reading = reads(text.slice(from, end));
    if (reading === undefined) return true;
    const blocks = merged((reading as Parent).children ?? [])
      .map(shapeKey)
      .slice(0, -1);
    if (blocks.length === 0) return true;
    for (let start = 0; start + blocks.length <= wantedBlocks.length; start++) {
      if (blocks.every((block, index) => block === wantedBlocks[start + index]))
        return true;
    }
    return false;
  };
  // A pair tried in both orders spells the same text: read it once.
  const tried = new Set<string>();
  // `whole`: read the whole text without the region first. The region read alone loses what the
  // blocks outside it define (`[^3]:` above a quote holding `[^3]`), which a handful of
  // candidates can afford to read past.
  const accepts = (text: string, whole = false): boolean => {
    if (tried.has(text)) return false;
    tried.add(text);
    if (!whole && !regionPasses(text)) return false;
    const reading = reads(text);
    return (
      reading !== undefined &&
      keyOf(reading) === want &&
      (stable === undefined || stable(text, reading))
    );
  };
  const point = firstDifference(tree, got) ?? from;
  const singles = byDistance(respellings(written, from, to), point);
  for (const single of singles.slice(0, SINGLES)) {
    if (accepts(single.text)) return single.text;
  }
  let budget = PAIRS;
  for (const first of singles.slice(0, FIRST_OF_PAIR)) {
    const shift = first.text.length - written.length;
    const seconds = byDistance(
      respellings(first.text, from, to + shift).filter(
        (second) =>
          second.at !== first.at &&
          // Not the first's own respelling read again (its escape, or its reference).
          !(
            second.at > first.at &&
            second.at < first.at + 1 + Math.max(0, shift)
          ) &&
          sameClass(second.character, first.character),
      ),
      point,
    );
    for (const second of seconds) {
      if (budget-- <= 0) break;
      if (accepts(second.text)) return second.text;
    }
    if (budget <= 0) break;
  }
  // Pairs of the writer's own escapes, each dropped or made a reference, wherever they are in the
  // region: the pairs above take a first among the nearest and spend their budget on seconds of
  // its class, so two escapes the writer added at a paragraph's two ends (`\*****{` /
  // `\***{****{**`, `strict`: both stars text that opens nothing) were never tried together.
  const escapes = respellings(written, from, to).filter(
    (respelling) => written[respelling.at] === "\\",
  );
  // Both escapes dropped first, then the pairs where one is a reference: each escape has both
  // respellings, so in document order the budget went on the first few escapes' combinations,
  // and two `\*` the writer added to two runs further on were never dropped together
  // (`**==={****{*` / `***=****==={**`, `strict`; pool seeds 193341, 889173).
  let escapeLeft = ESCAPE_PAIRS;
  const dropped = (respelling: Respelling, base: string) =>
    respelling.text.length === base.length - 1;
  for (const bothDropped of [true, false]) {
    // Nearest the first difference first, each with its nearest second: in document order the
    // budget went on the escapes the writer added to a line above (`\_\*\*`), and the two `\*`
    // on the next two lines were never dropped together (`_**` / `**===****{*` /
    // `***==****==={**`, `strict`; pool seeds 193341, 889173).
    for (const first of byDistance(escapes, point)) {
      if (escapeLeft <= 0) break;
      if (bothDropped && !dropped(first, written)) continue;
      const shift = first.text.length - written.length;
      for (const second of byDistance(
        respellings(first.text, first.at + 2 + shift, to + shift),
        point + shift,
      )) {
        if (escapeLeft <= 0) break;
        if (first.text[second.at] !== "\\") continue;
        const both = dropped(first, written) && dropped(second, first.text);
        if (both !== bothDropped) continue;
        escapeLeft -= 1;
        if (accepts(second.text)) return second.text;
      }
    }
  }
  // A run of one character's escapes, its first few kept and the rest dropped: a bare footnote
  // label in link text closes on a `]` run that also closes the link's own brackets, and every
  // escape the writer adds there ends the link early (`[[^[[[[\]]]]]][[2]]]()`, `quartz-strict`,
  // where five of six had to go).
  let runsLeft = ESCAPE_RUNS;
  for (const run of written
    .slice(from, to)
    .matchAll(/\\([!-/:-@[-`{-~])(?:\\\1)+/gu)) {
    const at = from + run.index;
    const count = run[0].length / 2;
    for (let keep = 0; keep < count && runsLeft > 0; keep += 1) {
      runsLeft -= 1;
      const text =
        written.slice(0, at) +
        `\\${run[1]}`.repeat(keep) +
        run[1]!.repeat(count - keep) +
        written.slice(at + run[0].length);
      if (accepts(text)) return text;
    }
  }
  // The late ones on their own budget: sorted with the rest, an item's splits and widenings at
  // its marker took the turns of the quote edits on the same lines (`+` / `··>=··` / `$` /
  // `$$$·|$` / `··>·····$$`, `strict`, structure seed 85297, needs one more space after a `>`).
  const edits = lineEdits(written, from, to, direct?.breaks);
  for (const late of [false, true]) {
    for (const edit of byDistance(
      edits.filter((edit) => (edit.late ?? false) === late),
      point,
    ).slice(0, late ? LATE_EDITS : LINE_EDITS)) {
      if (accepts(edit.text)) return edit.text;
    }
  }
  // A line ending spelled as a hard break, two spaces before it, where every line ending reads
  // as a break anyway (`positionedBreaks`), so the reading is the same node: a hard break ends
  // the text before it, so the text after cannot pair with it. `[^\` / `[^[⍽]` (`quartz-strict`)
  // read the second line's label against the first line's `[^` when written with a bare line
  // ending. Not otherwise: the tree's check passes over a break against a line ending, and the
  // spaces would turn a soft line ending into a hard one.
  if (direct?.breaks) {
    // Every break's backslash in the region dropped together, which the line edits offer one at
    // a time: two references whose labels hold a backtick, each before a break, read back only
    // with both line endings bare (`` `` `` / `[^`[]` / `[^`[]`, structure seed 872128).
    const bare =
      written.slice(0, from) +
      written.slice(from, to).replace(/(?<!\\)\\\n/gu, "\n") +
      written.slice(to);
    if (bare !== written && accepts(bare)) return bare;
    let spacesLeft = HARD_BREAKS;
    for (const at of byDistance(
      [...written.slice(from, to).matchAll(/(?<=[^ \t\\\n])\n/gu)].map(
        (match) => ({ at: from + match.index, character: "\n", text: "" }),
      ),
      point,
    )) {
      if (spacesLeft-- <= 0) break;
      const text = `${written.slice(0, at.at)}  ${written.slice(at.at)}`;
      if (accepts(text)) return text;
    }
  }
  // Last, the attention around the first difference written with its markers turned round, one
  // node and then two: what a respelling of single characters cannot reach, since a marker is
  // two or four characters and its neighbours' choice depends on it.
  if (flip) {
    const nodes = attentionAround(tree, got);
    const rewrite = (chosen: Node[]): string | undefined => {
      try {
        return flip(tree, chosen).replace(/\n$/u, "");
      } catch {
        return undefined;
      }
    };
    const flipped: string[] = [];
    for (const node of nodes.slice(0, FLIPS)) {
      const text = rewrite([node]);
      if (text !== undefined && text !== written && accepts(text)) return text;
      if (text !== undefined && text !== written) flipped.push(text);
    }
    // A flip and a lazy line together: a formula spelled over lines inside a quote reads as the
    // source did only where some of its lines go without their markers (`>$` / `>$$` / `$`, the
    // `$$` kept on the quote's last own line so it opens no block), which neither edit makes alone.
    let lazyLeft = FLIP_LAZY;
    for (const text of flipped) {
      for (const edit of byDistance(
        lazyEdits(text, from, to + text.length - written.length),
        point,
      )) {
        if (lazyLeft-- <= 0) break;
        if (accepts(edit.text)) return edit.text;
      }
      if (lazyLeft <= 0) break;
    }
    // A flip and one respelling: a marker turned round can leave a neighbour's escape wrong
    // (`****)*` / `**#*)*`, `strict`: the outer emphasis on `*` and the text `*` before it bare).
    let singlesLeft = FLIP_SINGLES;
    for (const text of flipped.slice(0, 4)) {
      const shift = text.length - written.length;
      for (const single of byDistance(
        respellings(text, from, to + shift),
        point,
      ).slice(0, 12)) {
        if (singlesLeft-- <= 0) break;
        if (accepts(single.text)) return single.text;
      }
      if (singlesLeft <= 0) break;
    }
    let left = FLIP_PAIRS;
    for (let a = 0; a < Math.min(nodes.length, FLIPS); a++) {
      for (let b = a + 1; b < Math.min(nodes.length, FLIPS); b++) {
        if (left-- <= 0) break;
        const text = rewrite([nodes[a]!, nodes[b]!]);
        if (text !== undefined && text !== written && accepts(text))
          return text;
      }
    }
  }
  // Then the paragraphs around the first difference that hold a formula over lines, as the source
  // spelled them, all together and then one at a time: a formula whose reading rests on layout
  // the tree does not keep (lazy lines, a tab's column, an item's width, a last-line `$$` closing
  // it with one `$`) reads back only so.
  const spell = direct?.spell;
  if (spell) {
    const formulas = nodesAround(tree, got, hasSpelling);
    const sets = [
      ...(formulas.length > 1 ? [formulas] : []),
      ...formulas.slice(0, SPELLED).map((node) => [node]),
    ];
    for (const chosen of sets) {
      let text: string | undefined;
      try {
        text = spell(tree, chosen).replace(/\n$/u, "");
      } catch {
        text = undefined;
      }
      if (text !== undefined && text !== written && accepts(text, true))
        return text;
    }
  }
  // Last, a separator the reader removes again, between two nodes it would otherwise join: with
  // `keepComments: false` an empty comment, `%%%%`. Removing a comment can leave a tag against
  // text (`a%%%%#a`), two code spans side by side, or a task box against inline HTML, which no
  // spelling of either side keeps apart; the empty comment does, and reads back as nothing.
  if (separator) {
    const at: number[] = [];
    for (let index = from; index <= to; index++) at.push(index);
    // Straight before a character that opens something first: that is where two nodes join
    // (`note%%%%#a`), and far from the first difference a paragraph's start gives
    // (`>[^1]:>$` / `%%%%note%%%%#a`, structure seed 36134, never reached its `#`).
    // Taken in turn with the nearest positions, so a region full of such characters cannot spend
    // the budget: a callout whose removed comment left `~~~~~` on its title line over code fences
    // needs it before the `~`, and the fences' backticks took every turn (structure seed 83120).
    const opens = (index: number) => /[#`<[!]/u.test(written[index] ?? "");
    at.sort((a, b) => Math.abs(a - point) - Math.abs(b - point) || a - b);
    const openers = at.filter(opens);
    const rest = at.filter((index) => !opens(index));
    const order: number[] = [];
    for (let turn = 0; turn < Math.max(openers.length, rest.length); turn++) {
      if (turn < openers.length) order.push(openers[turn]!);
      if (turn < rest.length) order.push(rest[turn]!);
    }
    for (const index of order.slice(0, SEPARATORS)) {
      const text = written.slice(0, index) + separator + written.slice(index);
      if (accepts(text)) return text;
    }
  }
  // Last of all, the source's own spelling of the blocks that differ, where the tree was read
  // from a known text: what the reader made of it once, it makes again. The blocks the reading
  // agrees on before and after keep their written form; failing that, the whole source. A tree
  // a consumer changed reads differently from its source, and the check refuses it.
  if (source !== undefined && sourceTree !== undefined) {
    // Past the read budget, which the search above can spend before getting here; and stable
    // where its reading writes back to `written`: a second format then runs this same search,
    // rejecting the same candidates, and comes here again with that reading's own source, which
    // is this text. Otherwise the full stability check, as for any candidate. A shrinker's
    // reductions that only the fallback reads right cost the nested search each without this.
    // And only blocks the consumer left as read: the key passes over `data`, list looseness,
    // table alignment and whitespace runs, so a linter's edit to one of those, in a block the
    // writer cannot spell, would come back as the old source. The replaced blocks must read
    // back the same in everything but their positions.
    const acceptsSource = (text: string, blocks: [number, number]): boolean => {
      if (tried.has(text)) return false;
      tried.add(text);
      let reading: Node;
      try {
        reading = (direct?.read ?? read)(ended(text));
      } catch {
        return false;
      }
      if (keyOf(reading) !== want) return false;
      const mine = (tree as Parent).children ?? [];
      const theirs = (reading as Parent).children ?? [];
      for (let index = blocks[0]; index < blocks[1]; index++) {
        if (
          !mine[index] ||
          !theirs[index] ||
          unplaced(mine[index]!) !== unplaced(theirs[index]!)
        ) {
          return false;
        }
      }
      if (!direct) return stable === undefined || stable(text, reading);
      try {
        if (ended(direct.write(reading)) === ended(written)) return true;
      } catch {
        return false;
      }
      return stable === undefined || stable(text, reading);
    };
    const spliced = sourceBlocks(sourceTree, got, written, source);
    if (
      spliced !== undefined &&
      spliced.text !== written &&
      acceptsSource(spliced.text, spliced.blocks)
    ) {
      return spliced.text;
    }
    const whole = source.replace(/(?:\r\n|\r|\n)$/u, "");
    const all = ((tree as Parent).children ?? []).length;
    if (whole !== written && acceptsSource(whole, [0, all])) return whole;
  }
  return written;
}

/**
 * `written` with the top-level blocks its reading gets wrong replaced by the source's spelling of
 * the tree's blocks there: the leading and trailing blocks whose shapes agree stay as written.
 * `undefined` where positions are missing.
 */
function sourceBlocks(
  tree: Node,
  got: Node,
  written: string,
  source: string,
): { text: string; blocks: [number, number] } | undefined {
  const want = (tree as Parent).children ?? [];
  const have = (got as Parent).children ?? [];
  let head = 0;
  while (
    head < want.length &&
    head < have.length &&
    shapeKey(want[head]!) === shapeKey(have[head]!)
  ) {
    head += 1;
  }
  let tail = 0;
  while (
    tail < want.length - head &&
    tail < have.length - head &&
    shapeKey(want[want.length - 1 - tail]!) ===
      shapeKey(have[have.length - 1 - tail]!)
  ) {
    tail += 1;
  }
  const firstWant = want[head];
  const lastWant = want[want.length - 1 - tail];
  if (!firstWant || !lastWant || head > want.length - 1 - tail)
    return undefined;
  const from = firstWant.position?.start.offset;
  const to = lastWant.position?.end.offset;
  // Where the written blocks being replaced start and end: after the last agreeing block, before
  // the first agreeing one after them, or the text's ends.
  const writtenFrom = head === 0 ? 0 : have[head]?.position?.start.offset;
  const writtenTo =
    tail === 0
      ? written.length
      : have[have.length - 1 - tail]?.position?.end.offset;
  if (
    from === undefined ||
    to === undefined ||
    writtenFrom === undefined ||
    writtenTo === undefined ||
    writtenFrom > writtenTo
  ) {
    return undefined;
  }
  // From the start of the source line, so a container's markers come along; and in `written`
  // likewise.
  const lineStart = (text: string, at: number) =>
    Math.max(text.lastIndexOf("\n", at - 1), text.lastIndexOf("\r", at - 1)) +
    1;
  const sourceFrom = head === 0 ? 0 : lineStart(source, from);
  const cutFrom = head === 0 ? 0 : lineStart(written, writtenFrom);
  const sourceTo =
    tail === 0 ? source.replace(/(?:\r\n|\r|\n)$/u, "").length : to;
  return {
    text:
      written.slice(0, cutFrom) +
      source.slice(sourceFrom, sourceTo) +
      written.slice(writtenTo),
    blocks: [head, want.length - tail],
  };
}

/** A node as JSON with every position left out, `data` and all else kept, keys sorted. */
function unplaced(node: Node): string | undefined {
  return canonical(
    JSON.parse(
      JSON.stringify(node, (key, value: unknown) =>
        key === "position" ? undefined : value,
      ),
    ),
  );
}

/**
 * The nodes of the tree's top-level blocks around the first one whose reading differs that the
 * writer can spell another way, in document order: emphasis and strong (markers turned round),
 * strikethrough (`~` for `~~`, `strict`), code (a wider fence; `respelled-to-markdown.ts`) and
 * inline math (the fence it was read with; `src/index.ts`).
 */
function attentionAround(want: Node, got: Node): Node[] {
  return nodesAround(
    want,
    got,
    (node) =>
      node.type === "emphasis" ||
      node.type === "strong" ||
      node.type === "delete" ||
      node.type === "inlineCode" ||
      node.type === "inlineMath",
  );
}

/** The nodes `pick` takes in the blocks around the first that differs, in document order. */
function nodesAround(
  want: Node,
  got: Node,
  pick: (node: Node) => boolean,
): Node[] {
  const blocks = (want as Parent).children ?? [];
  const wanted = merged(blocks).map(shapeKey);
  const children = merged((got as Parent).children ?? []);
  let first = 0;
  while (
    first < children.length &&
    first < wanted.length &&
    shapeKey(children[first]!) === wanted[first]
  ) {
    first += 1;
  }
  const out: Node[] = [];
  const pending: Node[] = blocks
    .slice(Math.max(0, first - 1), first + 2)
    .reverse();
  while (pending.length > 0) {
    const node = pending.pop()!;
    if (pick(node)) out.push(node);
    const kids = (node as Parent).children;
    if (kids)
      for (let at = kids.length - 1; at >= 0; at--) pending.push(kids[at]!);
  }
  return out;
}

/** A character reference to ASCII punctuation opening a line. */
const LEADING_REFERENCE = /^&#x(2[1-9A-F]|3[A-F]|40|5[B-F]|60|7[B-E]);/u;

/**
 * The quote's lines from `at` on written lazily, without `quote`, up to a line holding nothing
 * past it: a callout title or paragraph read over lazy lines keeps them only when they are
 * lazy. With `decode`, a reference opening such a line is written as its character, and only a
 * text where one was is returned: the writer encodes a line's first `=` so it cannot underline,
 * which a lazy line cannot do, and the reference blocks a highlight's closer there.
 */
function lazyFrom(
  text: string,
  at: number,
  quote: string,
  decode: boolean,
): string | undefined {
  if (at === 0) return undefined;
  let decoded = false;
  let out = text.slice(0, at);
  let line = at;
  while (line < text.length && text.startsWith(quote, line)) {
    const end = text.indexOf("\n", line);
    const stop = end === -1 ? text.length : end;
    let rest = text.slice(line + quote.length, stop);
    if (rest.trim() === "") break;
    const reference = decode ? LEADING_REFERENCE.exec(rest) : null;
    if (reference) {
      rest =
        String.fromCodePoint(parseInt(reference[1]!, 16)) +
        rest.slice(reference[0].length);
      decoded = true;
    }
    out += rest + (end === -1 ? "" : "\n");
    line = end === -1 ? text.length : end + 1;
  }
  if (line === at || decode !== decoded) return undefined;
  return out + text.slice(line);
}

/**
 * Edits at line level, for what no punctuation spells: a blank line at a line ending (ending a
 * container or a lazy continuation), or one spelled with the next line's quote markers (ending a
 * paragraph or a list inside the quote, which the writer joined), a line indented four columns (past any block start), a
 * `&#x20;` opening a line or following its quote markers (so nothing there opens a block), one
 * more space after the quote markers (`>  [!a]` is a quote, `> [!a]` a callout) or four (a
 * formula's closing line kept past a block start inside the quote), a
 * line's indent dropped (an HTML block keeps its indent in its value, which written after a list
 * puts it in the last item) or one space wider (which moves a nested list's content column), and any other character written as a reference (a tag's letter, a
 * space at an emphasis edge), and the quote's lines from here on written lazily (`lazyFrom`). On the census forms the punctuation search left, these repaired
 * 101 of 514.
 */
/**
 * A run of quote markers cut after each `>` (and the one space or tab it may take), longest
 * first: `> ⇥>` gives `> ⇥>` and `> `. A scan rather than a global pattern, which would rescan
 * the spaces from every position (the ReDoS lint).
 */
function markerPrefixes(quote: string): string[] {
  const out: string[] = [];
  for (let at = 0; at < quote.length; at++) {
    if (quote[at] !== ">") continue;
    const next = quote[at + 1];
    out.push(quote.slice(0, at + (next === " " || next === "\t" ? 2 : 1)));
  }
  return out.reverse();
}

/** The lazy candidates alone (`lazyFrom`), at each quoted line start in the region. */
function lazyEdits(text: string, from: number, to: number): Respelling[] {
  const out: Respelling[] = [];
  for (let at = Math.max(1, from); at < to && at < text.length; at++) {
    if (text[at - 1] !== "\n") continue;
    const quote = /^(?:[ \t]*>[ \t]?)+/u.exec(text.slice(at))?.[0];
    if (!quote) continue;
    for (const prefix of markerPrefixes(quote)) {
      for (const decode of [false, true]) {
        const lazy = lazyFrom(text, at, prefix, decode);
        if (lazy !== undefined) out.push({ at, character: "\n", text: lazy });
      }
    }
  }
  return out;
}

function lineEdits(
  text: string,
  from: number,
  to: number,
  breaks = false,
): Respelling[] {
  const out: Respelling[] = [];
  for (let at = from; at < to && at < text.length; at++) {
    const character = text[at]!;
    if (character === "\n") {
      out.push({
        at,
        character,
        text: `${text.slice(0, at)}\n${text.slice(at)}`,
      });
      // A blank line the writer put between two blocks, removed: an empty item takes the HTML
      // under it lazily, so an unclosed `<!--` there ends with the item's line (`-` / `<!--` /
      // `%%`), where written after a blank line it ran on over the comment.
      if (text[at + 1] === "\n") {
        out.push({
          at,
          character,
          text: `${text.slice(0, at)}${text.slice(at + 1)}`,
        });
      }
      // A comment's closer on a line of its own, joined to the line above: the comment writer
      // closes a body ending in `%` on its own line, but a body line of `%` runs closes at its
      // first `%%` at the root and at its last inside a definition (`>[^3]:%%` / `>·····%%%%%`
      // holds `⏎%%%`), so only the reader can say which spelling holds it (structure seeds
      // 21972, 45200).
      const closer = /^[ \t>]*%%(?=\n|$)/u.exec(text.slice(at + 1))?.[0];
      if (closer && text[at - 1] === "%") {
        out.push({
          at,
          character,
          text: `${text.slice(0, at)}%%${text.slice(at + 1 + closer.length)}`,
        });
      }
      // A hard break written as a backslash, spelled instead as a bare line ending (which
      // `positionedBreaks` reads as the same break): the backslash can land inside a code span the
      // text around it forms (`[^`[]\` / `[^`]`, with `escapedLineBreaks`). Not as trailing
      // spaces, which read back as a whitespace text the key passes over, and which then never
      // settles, pre-empting this one in the stability check. Only where a line ending reads as a
      // break (`breaks`): otherwise the check, passing over a break against a line ending, would
      // accept a hard break turned soft.
      if (breaks && text[at - 1] === "\\" && text[at - 2] !== "\\") {
        out.push({
          at,
          character,
          text: `${text.slice(0, at - 1)}${text.slice(at)}`,
        });
      }
      // A line of spaces one column wider than the next line's indent: blank to every reader,
      // but remark-parse 8 does not count it toward a loose item, so `legacy` keeps a tight
      // item's paragraph out of the definition above it (`- \`` / `=` / `[^1]:#` / `···` /
      // `··l`), which a bare blank line spells only as a loose list.
      const indent = /^ +(?=\S)/u.exec(text.slice(at + 1))?.[0];
      if (indent) {
        out.push({
          at,
          character,
          text: `${text.slice(0, at)}\n${indent} ${text.slice(at)}`,
        });
      }
      // A blank line, then the line moved back to a list item's content column on the line
      // above: two edits, which the singles never combine. `legacy` reads a tight item's
      // HTML block after a nested list (`* * \`\`` / `·····<br>`) as the inner paragraph's
      // lazy line, and after a blank line at five columns as the inner item's; only at the
      // outer item's column is it the outer item's block (`-` / `····- \`\`` / `····` /
      // `····<br>`). Where the blank line is already written, only the move:
      // `mdast-util-to-markdown` 2.2.1 and later write one before that block themselves.
      const afterBlank =
        text[at + 1] === "\n"
          ? /^ +(?=\S)/u.exec(text.slice(at + 2))?.[0]
          : undefined;
      if (indent || afterBlank) {
        const lineStart = text.lastIndexOf("\n", at - 1) + 1;
        const line = text.slice(lineStart, at);
        // Each list marker opening the line, one at a time (a repeated group would backtrack).
        const columns = new Set<number>();
        const step = /[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+/uy;
        while (step.exec(line)) columns.add(step.lastIndex);
        for (const column of columns) {
          if (indent && column < indent.length) {
            out.push({
              at,
              character,
              text: `${text.slice(0, at)}\n\n${" ".repeat(column)}${text.slice(at + 1 + indent.length)}`,
            });
          }
          if (afterBlank && column < afterBlank.length) {
            out.push({
              at,
              character,
              text: `${text.slice(0, at)}\n\n${" ".repeat(column)}${text.slice(at + 2 + afterBlank.length)}`,
            });
          }
        }
      }
      const below = /^(?:[ \t]*>)+/u.exec(text.slice(at + 1))?.[0];
      if (below) {
        out.push({
          at,
          character,
          text: `${text.slice(0, at)}\n${below}${text.slice(at)}`,
        });
      }
      out.push({
        at: at + 1,
        character,
        text: `${text.slice(0, at + 1)}    ${text.slice(at + 1)}`,
      });
    }
    if (at === 0 || text[at - 1] === "\n") {
      out.push({
        at,
        character,
        text: `${text.slice(0, at)}&#x20;${text.slice(at)}`,
      });
      const indent = /^[ \t]+/u.exec(text.slice(at))?.[0];
      if (indent && text[at + indent.length] !== "\n") {
        out.push({
          at,
          character,
          text: `${text.slice(0, at)}${text.slice(at + indent.length)}`,
        });
      }
      if (text[at] !== "\n" && text[at] !== undefined) {
        out.push({
          at,
          character,
          text: `${text.slice(0, at)} ${text.slice(at)}`,
        });
      }
      // A list item's first content moved to the line under its marker: an HTML block or code
      // keeps a column of the indent past the item's content in its value only that way
      // (`*` / `···<!--` holds `·<!--`, written `*··<!--` it lost it), under both presets. The
      // spaces after the marker are the item's own and the value's leading ones, which the text
      // cannot tell apart, so each split is tried: `legacy`'s `2)` / `····<a>` / `···>` holds
      // `··<a>⏎·>`, written `2.····<a>` / `·····>` from a four-wide item, and reads back only at
      // two columns under the marker (pool seed 308409).
      const marker = /^([ \t]*(?:[-*+]|\d{1,9}[.)]))([ \t]+)(?=\S)/u.exec(
        text.slice(at),
      );
      if (marker) {
        const width = marker[1]!.length;
        const written = width + marker[2]!.length;
        const restStart = at + marker[0].length;
        const after = text.slice(restStart);
        const lineEnd = after.indexOf("\n");
        const first = lineEnd === -1 ? after : after.slice(0, lineEnd);
        const tail = lineEnd === -1 ? "" : after.slice(lineEnd);
        const seen = new Set<string>();
        for (let column = written; column > width; column--) {
          const lead = " ".repeat(written - column);
          for (const indent of [column, width + 1, width]) {
            // The item's following lines, written at its content column, move with it.
            const prefix = " ".repeat(column);
            const rest = tail.replace(/\n([^\n]*)/gu, (whole, line: string) =>
              line.startsWith(prefix)
                ? `\n${" ".repeat(indent)}${line.slice(column)}`
                : whole,
            );
            const edited = `${text.slice(0, at)}${marker[1]}\n${" ".repeat(indent)}${lead}${first}${rest}`;
            if (seen.has(edited)) continue;
            seen.add(edited);
            // The split at the written column, under the marker or one past it, came first.
            const late = column !== written || indent === width;
            out.push({
              at,
              character,
              text: edited,
              ...(late ? { late } : {}),
            });
          }
        }
      }
      // A list item written wider, one or two spaces more after its marker, nested markers on the
      // line included: a block of the outer item that keeps columns of indent in its value sits
      // at the inner item's content column otherwise, and reads as the inner item's (`-` /
      // `⇥- 1. ~~~` / `⇥<a>`, `strict`: the HTML holds `··<a>` in the outer item, which only
      // `* *···1.` spells; structure seed 69173). The item's later lines move with it: those at
      // its content column or past it, or only those past it, up to the first that is not.
      // Each marker's content column on the line, scanned by hand (a repeated regex over the
      // markers is polynomial to the ReDoS lint).
      const columns: number[] = [];
      for (let scan = at; ;) {
        let next = scan;
        while (text[next] === " " || text[next] === "\t") next += 1;
        if (/[-*+]/u.test(text[next] ?? "")) {
          next += 1;
        } else {
          const digits = /^\d{1,9}[.)]/u.exec(text.slice(next, next + 10))?.[0];
          if (!digits) break;
          next += digits.length;
        }
        if (text[next] !== " " && text[next] !== "\t") break;
        while (text[next] === " " || text[next] === "\t") next += 1;
        columns.push(next - at);
        scan = next;
      }
      for (const column of columns) {
        const insertAt = at + column;
        const lineEnd = text.indexOf("\n", insertAt);
        const widened = new Set<string>();
        for (const extra of ["  ", " "]) {
          // Or only the first few of those lines: a block of the inner item over lines at the
          // column, then one of the outer item at the same column (`-` / `⇥- >1. ~~~` / `⇥<a>`,
          // `strict`: the quote's closing fence moves with the inner item, the HTML stays the
          // outer's; structure seed 69173).
          for (const [inclusive, limit] of [
            [true, Infinity],
            [false, Infinity],
            [true, 1],
            [true, 2],
            [true, 3],
          ] as const) {
            let rest = lineEnd === -1 ? "" : text.slice(lineEnd);
            let moving = true;
            let moved = 0;
            rest = rest.replace(/\n([^\n]*)/gu, (whole, line: string) => {
              const lead = /^ */u.exec(line)![0].length;
              if (
                moving &&
                moved < limit &&
                line !== "" &&
                (inclusive ? lead >= column : lead > column)
              ) {
                moved += 1;
                return `\n${extra}${line}`;
              }
              if (line !== "") moving = false;
              return whole;
            });
            const edited = `${text.slice(0, insertAt)}${extra}${text.slice(insertAt, lineEnd === -1 ? text.length : lineEnd)}${rest}`;
            if (widened.has(edited)) continue;
            widened.add(edited);
            out.push({ at: insertAt, character, text: edited, late: true });
          }
        }
      }
      const quote = /^(?:[ \t]*>[ \t]?)+/u.exec(text.slice(at))?.[0];
      if (quote) {
        const end = at + quote.length;
        out.push({
          at: end,
          character,
          text: `${text.slice(0, end)}&#x20;${text.slice(end)}`,
        });
        out.push({
          at: end,
          character,
          text: `${text.slice(0, end)} ${text.slice(end)}`,
        });
        out.push({
          at: end,
          character,
          text: `${text.slice(0, end)}    ${text.slice(end)}`,
        });
        // At each marker boundary, not only the longest run: a line's own text can open with `>`
        // after a tab (`> ⇥>` holds the formula text `⇥>`), which the greedy prefix took as a
        // second marker, so the lazy candidate stripped the text with it.
        for (const prefix of markerPrefixes(quote)) {
          for (const decode of [false, true]) {
            const lazy = lazyFrom(text, at, prefix, decode);
            if (lazy !== undefined) out.push({ at, character, text: lazy });
          }
        }
      }
    }
    if (
      character !== "\n" &&
      character !== "\r" &&
      !PUNCTUATION.test(character)
    ) {
      const code = text.codePointAt(at)!;
      const width = code > 0xffff ? 2 : 1;
      out.push({
        at,
        character,
        text: `${text.slice(0, at)}&#x${code.toString(16).toUpperCase()};${text.slice(at + width)}`,
      });
      at += width - 1;
    }
  }
  return out;
}
