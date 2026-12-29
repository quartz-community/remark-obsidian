import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { compareCase } from "./compare.js";
import type { GoldenCase } from "./types.js";

/**
 * The differential fuzz's triage, kept as recordings.
 *
 * Two rounds of the nightly sweep reduced 39 failing seeds to minimal forms, and live probes
 * settled the rules behind three of their groups (Obsidian 1.15.0):
 *   - an identifier ending any text inside a wrapper or a table cell renders stripped;
 *   - footnote bodies render after the text, inline notes first, then definitions in reference
 *     order;
 *   - the line ending after display math is dropped (later refined, below).
 * 40 of the first 69 recorded documents diverged before the projection learned those rules (the
 * rest are controls recorded beside them), and every one matches now. Ten more came from the
 * nightly differential fuzz: a backslash before `]` stays in a wikilink's target (`[[a\\]b]]`
 * links to `a\\]b`), and the line ending after display math survives exactly when the next line
 * starts with whitespace. 23 more came from three later nightly runs and their probes (1.15.0): an
 * escaped `]` opens no label, an undefined image reference renders as written, a block id is
 * stripped only from text ending its wrapper or cell, and display math ending a wrapper keeps
 * the line ending after it. 68 more came from a later nightly run's 14 forms and their probes
 * (1.15.0): footnotes render in the order of their numbers, given at a definition's first
 * reference and where an inline note is written; a surplus table cell's footnotes still render;
 * an undefined reference renders the text between its brackets; `[^]` and a pair holding a
 * bracket open no label; display math swallows a highlight's line ending; `metadataCache`
 * indexes an empty `^[]` inside `%%`. Left out: six
 * self-embeds (out of scope; `fuzz/sweep.ts` sets aside those that agree once the embed names
 * another note).
 *
 * 327 more (`triage/nightly-2026-12/*`) came from every disagreement the nightly runs reported
 * from 2026-10-28 to 2026-12-10, re-checked on `main` (33 of 59 still differed), their full seeds
 * and their probes (1.15.0). 196 of them fail on the projection before:
 *   - display math's line ending survives on whitespace past what the containers strip;
 *   - a code span's line ending renders as a space inside a highlight;
 *   - a wikilink target is trimmed before its alias (`src`, the one parse change);
 *   - a continuation line drops leading whitespace, a no-break space included;
 *   - an id ending a bracket pair read as a reference is stripped, and an escaped `\[^id]` is
 *     one only where no closer closes an opener before it (a construct's own brackets aside);
 *   - a defined reference in a highlight is a marker, and a raw tag in emphasis adds no space;
 *   - a comment between display math and a line ending keeps that line ending;
 *   - a `[^x]` in an inline note's text renders the definition (twice, if the text references
 *     it too), and an inline note inside `%%` still renders its body;
 *   - an anchor inside a link splits the emphasis around it (HTML's adoption agency).
 * 14 more came from the 2026-12-11 night runs (seed 76845253) and its probes (1.15.0):
 * whitespace that makes no hard break -- a tab, a no-break space -- between display math and
 * a line ending goes with that line ending (`x $$u$$⇥` / `w` reads `x ⟨math⟩w`).
 * 21 more from seed 31848763 of the same night: a `[^1]` inside a `%%` comment inside an inline
 * note renders no definition, and a comment's `[^1]` inside an inline note is not indexed (an
 * escaped `]` balancing nothing there).
 * 32 more from seed 71446686: a formula opening a continuation line loses a leading no-break
 * space only where nothing but its containers' prefixes stands before it (`a` / `··$⍽x$` keeps
 * `&nbsp;x`); text loses it either way.
 * 3 more from seed 21356412 (run 8), a quoted spelling of the display-math whitespace rule.
 * 20 more from seed 61562584 (run 10), recorded after a RECORDER fix: a loose list puts a task's
 * checkbox inside its first paragraph, which `oracle.e2e.ts` read as unchecked for every box.
 * 15 more from seed 75999837 (run 11): with a label defined twice, a reference in the text renders
 * the last definition and one inside an inline note's body the first.
 * 16 more from seeds 96557680 and 96557736 (run 12): Prism names a code block's language by its
 * word characters up to the first whitespace JavaScript counts (`a⍽b` is `a`), and the recorder
 * now decodes `&nbsp;` in the class.
 * 11 more from seed 4365284 (run 18): trailing whitespace ends no language (`a~⍽` is `a~`).
 * 14 more from seed 87344815 (run 27): any whitespace JavaScript counts frees a block id (`a⍽^blk`).
 * 18 more from seed 13520346 (run 37): a wikilink after an outstanding `[` closes it for an
 * escaped `\[^id]` (`[ [[a]] \[^1]` registers nothing).
 * 16 more from seed 54574564 (run 44): an id after a line ending inside a bracket pair, and
 * one ending a link's text, render stripped (`[x` / `^blk] y` reads `[x ] y`).
 * 19 more from run 53 (seeds 61542340-61542532): a footnote marker inside a link splits the
 * emphasis around it too, the marker staying in the first half (`[_a ^[x] b_](u)`).
 * 10 more from seed 46938179 (run 56): display math swallows a line ending inside emphasis too.
 * 9 more from seed 24872906 (run 61): a footnote label inside an inline note may hold `[`, so
 * `^[[^[^1]]]` references `[^1`, not `1`.
 * 12 more from seed 79138688 (run 64): the look-back for whitespace after display math stops at
 * a block's end (`$$y$$` / blank / `%%x%%` / `b` reads `⟨math⟩ b`).
 * 22 more from the first `wide` differential trial (seeds 0-199): an undefined reference inside
 * an emphasis or a highlight renders as written (`*[x][x]*`), and a setext heading under lone `\r`
 * endings is named without its underline.
 * 30 more from the first `structure` trial: a definition nested in one that does not render still
 * renders (`[^1]: [^1]: x` / `#a/b`), and any whitespace before a quote's `>` is its prefix.
 * 48 more from the second trial (wide and structure, seeds 200-699): a blank line under `\r`
 * endings, an inline HTML comment adds no space, a backslash break keeps the line ending after
 * display math, the next line found after `\r` too, and a comment's `[^x]` inside a code span
 * or a closed wikilink is not indexed. Left: raw HTML leaving an `<a>` open (the browser nests
 * later anchors in it), which is rendering, not parsing.
 * 56 more from the third trial (seeds 700-1,699): an image in a highlight reads its path, a
 * comment and any whitespace stop the look-back after display math, a block id after a colour
 * marker or a reference-like pair is free, a task's box is no indent, an undefined reference
 * splits nothing, a nested definition's inline note renders once, and a comment's formula hides
 * its labels. Left: a heading opening a titled callout in a task item, whose `data-heading`
 * Obsidian slices from the start of the note (its defect, line endings aside; set aside since).
 * 17 more from the first nightly run with the wider spaces: Prism lower-cases a language it names
 * (`A` is `a`), and behind a byte order mark the rendered heading names are set aside (the
 * recorder's detached renderer cuts `data-heading` short there; Reading view does not).
 * 8 more from the next run (seed 9327344): a reference's second pair opens no label (`[x][][[a`).
 * 24 more from nightly run 48776457166's `pool` and grammar seeds: a label is found from the
 * innermost `[` a `]` closes, an outer `[` still open or not (`[a[b\\]][c` reads `[a[b]]c`), with
 * escaped brackets counting for nothing; an undefined image reference shows its alt decoded; and
 * an empty wikilink heading of backslashes keeps its `#` in the cache (`[[a#\\]]` is `a#`).
 * 19 more from nightly run 48779137329: a text's references render by the browser's rules where
 * remark-parse 8 decoded one that is none (`&am;`), and the task-callout heading is set aside.
 * 23 more from nightly run 48783815571: a highlight opening a continuation line loses the space
 * after its colour marker, and a comment's `[[` straight after a bracket pair shields nothing. Left:
 * an unclosed inline `<script>`, after which the browser shows nothing of the note.
 * 9 more from seed 13003499 (`pool`): a callout type ends at its first `|`, the rest its metadata
 * (`src`, the parse change).
 * 41 more from the cross-line bracket audit (2026-12-11): a pair opened on an earlier line counts
 * for a label opener and a label's block id, over any number of lines and through emphasis; a
 * reference-like pair before `^id` may close with an escaped `]`, be collapsed (`[a][]`), or
 * span lines.
 * 78 more from sweeps of the 1.16.2 branch (seeds 54729231, `pool` 55728886, and `structure` 53728918
 * and 56728948) and probes round them, recorded on 1.16.2:
 * inside `%%`, a footnote label ends only at a space, a tab or a line ending, any other Unicode
 * space being part of it, a backtick inside a label opens no code span, and a label is a link's
 * text only where its `]` closes its own `[`.
 * Comparisons include each formula's TeX (`mathTex`), which every recording here carries.
 */
const golden = JSON.parse(
  fs.readFileSync(
    path.join(import.meta.dirname, "goldens/projection-triage.json"),
    "utf8",
  ),
) as { cases: Record<string, GoldenCase> };

describe("projection triage", () => {
  it("records every case", () => {
    expect(Object.keys(golden.cases)).toHaveLength(3760);
  });

  it("matches every recorded document", () => {
    const wrong = Object.values(golden.cases).flatMap((golden) => {
      const result = compareCase(golden, true);
      return result.matched
        ? []
        : [`${golden.id} ${JSON.stringify(result.divergences).slice(0, 200)}`];
    });
    expect(wrong).toEqual([]);
  });
});
