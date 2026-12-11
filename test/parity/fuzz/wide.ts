import { Rng } from "./random.js";

/**
 * Documents written from the constructs the other seed spaces never write.
 *
 * `generate` composes a fixed fragment list: `# ` headings only, `- `, `1. ` and `- [ ] ` items,
 * one prefix on every line of a block, `> [!note] ` callouts, ```` ``` ```` fences, one two-column
 * table, `<div>` and `<br>`, `title: x` frontmatter, inline links only, footnote label `1`, a
 * handful of fixed tags, ids, formulas and targets, a backslash only before a delimiter, `\n`
 * endings and a final newline. `structure` nests containers but fills its leaves with the
 * grammar's lines. This space writes what neither reaches, so the differential sweep against
 * Obsidian sees it too:
 *
 *   - headings of every level, closing `#` runs, setext under a paragraph;
 *   - every list marker and start number, any task character, nested lists, loose lists;
 *   - callouts of several types, folded or not, with a title line and body lines;
 *   - `~~~` and longer fences, info strings, indented code (no `mermaid`: Obsidian renders it as
 *     a diagram through a plugin, which is rendering, not parsing);
 *   - tables with alignment, pipeless rows, escaped pipes and ragged rows;
 *   - every HTML block type, inline HTML, comments;
 *   - thematic breaks of each spelling, richer frontmatter;
 *   - reference definitions and full, collapsed and shortcut references, images, titles,
 *     angle-bracket destinations;
 *   - several footnote labels and multi-block definitions;
 *   - wider tags, block ids, formulas, entities, wikilink targets and embeds, colour markers;
 *   - `www.` and bare email literals, single-`~` strikethrough;
 *   - a backslash before any ASCII punctuation or a letter, hard breaks of both spellings;
 *   - `\r\n` and `\r` endings, a byte order mark, no final newline.
 *
 * Its own seed space, pinned by digest like the others (`fuzz-generators.test.ts`): a change here
 * renames every seed, so coverage it still lacks goes in a further generator.
 */

const WORDS = ["word", "alpha", "Beta", "日本語", "naïve", "x", "two words"];
const TARGETS = [
  "target",
  "a note",
  "Folder/Note",
  "note.md",
  "a#Heading",
  "a#Some heading",
  "a#^blk-1",
  "#Heading",
  "a#h#sub",
  "日本",
];
const EMBEDS = [
  "img.png",
  "img.png|200",
  "pic.jpg|alt text",
  "doc.pdf#page=2",
  "note",
  "note#Heading",
  "note#^blk",
  "song.mp3",
  "clip.mp4",
];
const TAGS = [
  "#tag",
  "#Tag-1",
  "#a/b/c",
  "#a_b",
  "#日本",
  "#émoji",
  "#123",
  "#1a",
  "#a.b",
  "#y2024",
];
const IDS = ["^blk", "^abc-123", "^A1", "^x"];
const FORMULAS = [
  "x^2",
  "\\frac{a}{b}",
  "a_{i}",
  "\\sqrt{2}",
  "\\{x\\}",
  "a < b",
  "e^{i\\pi} + 1 = 0",
  "\\text{a b}",
];
const ENTITIES = [
  "&amp;",
  "&lt;",
  "&gt;",
  "&quot;",
  "&#65;",
  "&#x41;",
  "&copy;",
  "&nbsp;",
  "&foo;",
  "&#0;",
  "&#x110000;",
];
const COLOURS = ["🔴", "🟢", "🔵", "🟡", "🟣", "🟠"];
const PUNCTUATION = "!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~";
const LABELS = ["1", "2", "a", "note", "Long label"];
const REFS = ["ref", "Ref", "two words", "x"];

/** One inline atom or construct, `depth` levels of nesting allowed. */
function inline(rng: Rng, depth: number): string {
  const inner = (): string =>
    depth > 0 && rng.chance(0.35) ? inline(rng, depth - 1) : rng.pick(WORDS);
  switch (rng.int(34)) {
    case 0:
      return `*${inner()}*`;
    case 1:
      return `_${inner()}_`;
    case 2:
      return `**${inner()}**`;
    case 3:
      return `__${inner()}__`;
    case 4:
      return `***${inner()}***`;
    case 5:
      return `~~${inner()}~~`;
    case 6:
      return `~${inner()}~`;
    case 7:
      return `==${rng.chance(0.3) ? rng.pick(COLOURS) : ""}${inner()}==`;
    case 8:
      return `\`${rng.pick(["code", "a`b", " x ", "``"])}\``;
    case 9:
      return `\`\`${rng.pick(["a`b", "` x `"])}\`\``;
    case 10:
      return `$${rng.pick(FORMULAS)}$`;
    case 11:
      return `$$${rng.pick(FORMULAS)}$$`;
    case 12: {
      const target = rng.pick(TARGETS);
      return rng.chance(0.4) ? `[[${target}|${inner()}]]` : `[[${target}]]`;
    }
    case 13:
      return `![[${rng.pick(EMBEDS)}]]`;
    case 14:
      return rng.pick(TAGS);
    case 15:
      return `[${inner()}](${rng.pick(["u", "/a/b", "https://e.test", "<a b>", 'u "title"', "u 'title'", "#h", "note.md"])})`;
    case 16:
      return `![${rng.pick(["alt", "", "a *b*"])}](${rng.pick(["img.png", "https://e.test/i.png", "<a b.png>", 'i.png "t"'])})`;
    case 17:
      return `[${inner()}][${rng.pick(REFS)}]`;
    case 18:
      return `[${rng.pick(REFS)}][]`;
    case 19:
      return `[${rng.pick(REFS)}]`;
    case 20:
      return `![${rng.pick(REFS)}][${rng.pick(REFS)}]`;
    case 21:
      return `[^${rng.pick(LABELS)}]`;
    case 22:
      return `^[${inner()}]`;
    case 23:
      return `%%${inner()}%%`;
    case 24:
      return rng.pick(ENTITIES);
    case 25:
      return rng.pick([
        "www.e.test",
        "a@e.test",
        "https://e.test/a_b",
        "http://e.test.",
        "<https://e.test/a?b=c>",
        "<a@e.test>",
      ]);
    case 26:
      return rng.pick([
        "<span>",
        "</span>",
        "<b>x</b>",
        "<!-- c -->",
        "<kbd>k</kbd>",
        '<a href="u">x</a>',
        "<br/>",
      ]);
    case 27: {
      // A backslash before any ASCII punctuation character or a letter.
      const pool = PUNCTUATION + "an";
      return `\\${pool[rng.int(pool.length)]}`;
    }
    case 28:
      return rng.pick(IDS);
    case 29:
      return PUNCTUATION[rng.int(PUNCTUATION.length)]!;
    case 30:
      return rng.pick([" ", "​", "　", " "]);
    default:
      return rng.pick(WORDS);
  }
}

/** A line of text: one to five inline pieces joined by spaces, punctuation or nothing. */
function text(rng: Rng): string {
  const parts: string[] = [];
  for (let index = rng.between(1, 4); index > 0; index--) {
    if (parts.length > 0)
      parts.push(rng.pick([" ", " ", "", ", ", ". ", " | ", "\t"]));
    parts.push(inline(rng, rng.int(4)));
  }
  return parts.join("");
}

/** A paragraph of one to three lines, sometimes ending lines in a hard break. */
function paragraph(rng: Rng): string[] {
  const lines = Array.from({ length: rng.between(1, 3) }, () => text(rng));
  return lines.map((line, index) =>
    index < lines.length - 1 && rng.chance(0.25)
      ? line + rng.pick(["  ", "\\", "   "])
      : line,
  );
}

function table(rng: Rng): string[] {
  const columns = rng.between(1, 3);
  const cell = () =>
    rng.chance(0.15) ? "a \\| b" : text(rng).replace(/\|/gu, "\\|");
  const pipes = rng.chance(0.7);
  const row = (cells: string[]) =>
    pipes ? `| ${cells.join(" | ")} |` : cells.join(" | ");
  const align = Array.from({ length: columns }, () =>
    rng.pick(["---", ":--", "--:", ":-:", "-"]),
  );
  const rows = Array.from({ length: rng.between(0, 3) }, () =>
    Array.from(
      { length: rng.between(Math.max(1, columns - 1), columns + 1) },
      cell,
    ),
  );
  return [
    row(Array.from({ length: columns }, () => rng.pick(WORDS))),
    row(align),
    ...rows.map(row),
  ];
}

function html(rng: Rng): string[] {
  switch (rng.int(8)) {
    case 0:
      return ["<!--", text(rng), "-->"];
    case 1:
      return ["<pre>", text(rng), "</pre>"];
    case 2:
      return ["<script>", "let a = 1;", "</script>"];
    case 3:
      return ["<?php echo 1; ?>"];
    case 4:
      return ["<!DOCTYPE html>"];
    case 5:
      return ["<![CDATA[", text(rng), "]]>"];
    case 6:
      return [
        "<details>",
        "<summary>s</summary>",
        "",
        text(rng),
        "",
        "</details>",
      ];
    default:
      return [`<div markdown="1">`, text(rng), "</div>"];
  }
}

function fence(rng: Rng): string[] {
  const marker = rng.pick(["```", "~~~", "````", "~~~~"]);
  const info = rng.pick(["", "js", "python", "a b", "{.x}", "ts"]);
  const body = Array.from({ length: rng.between(0, 2) }, () => text(rng));
  return [marker + info, ...body, rng.chance(0.9) ? marker : ""];
}

function frontmatter(rng: Rng): string[] {
  const keys = [
    "title: A note",
    "tags: [a, b]",
    "tags:\n  - a\n  - b",
    "aliases: [x]",
    'quoted: "a: b"',
    "empty:",
    "date: 2024-01-01",
    "cssclasses: wide",
  ];
  const picked = Array.from({ length: rng.between(0, 3) }, () =>
    rng.pick(keys),
  );
  return ["---", ...picked.join("\n").split("\n"), "---"];
}

/** A leaf block, as lines without any container prefix. */
function leaf(rng: Rng): string[] {
  switch (rng.int(20)) {
    case 0: {
      const level = rng.between(1, 6);
      return [
        `${"#".repeat(level)} ${text(rng)}${rng.chance(0.2) ? ` ${"#".repeat(rng.between(1, 3))}` : ""}`,
      ];
    }
    case 1:
      return [text(rng), rng.pick(["===", "---", "=", "-  -"])];
    case 2:
      return fence(rng);
    case 3:
      return ["    " + text(rng), "    " + text(rng)];
    case 4:
      return table(rng);
    case 5:
      return html(rng);
    case 6:
      return [rng.pick(["***", "___", "- - -", "* * *", "_____", "---"])];
    case 7:
      return [
        `[${rng.pick(REFS)}]: ${rng.pick(["/u", "<a b>", '/u "t"', "/u 't'", "/u (t)", "https://e.test"])}`,
      ];
    case 8:
      return ["$$", rng.pick(FORMULAS), rng.pick(FORMULAS), "$$"];
    case 9:
      return ["%%", text(rng), "%%"];
    case 10:
      return [`${text(rng)} ${rng.pick(IDS)}`];
    case 11:
      return [rng.pick(IDS)];
    default:
      return paragraph(rng);
  }
}

interface Frame {
  readonly first: string;
  readonly rest: string;
  readonly head?: string;
}

const MARKERS = ["- ", "* ", "+ ", "1. ", "2) ", "3. ", "10. ", "0. ", "999. "];
const BOXES = ["[ ] ", "[x] ", "[X] ", "[?] ", "[/] ", "[-] ", "[>] ", "[!] "];
const CALLOUTS = [
  "note",
  "warning",
  "tip",
  "info",
  "quote",
  "danger",
  "faq",
  "todo",
  "example",
  "custom-type",
  "NOTE",
];

function frame(rng: Rng): Frame {
  switch (rng.int(6)) {
    case 0:
    case 1:
      return { first: "> ", rest: "> " };
    case 2:
    case 3: {
      const marker = rng.pick(MARKERS);
      const box = rng.chance(0.35) ? rng.pick(BOXES) : "";
      return { first: marker + box, rest: " ".repeat(marker.length) };
    }
    case 4: {
      const fold = rng.pick(["", "", "-", "+"]);
      const title = rng.chance(0.6) ? ` ${text(rng)}` : "";
      return {
        first: "> ",
        rest: "> ",
        head: `[!${rng.pick(CALLOUTS)}]${fold}${title}`,
      };
    }
    default:
      return { first: `[^${rng.pick(LABELS)}]: `, rest: "    " };
  }
}

/** A block at `depth` containers deep, as lines; up to three deep, several children. */
function block(rng: Rng, depth: number): string[] {
  if (depth >= 3 || !rng.chance(depth === 0 ? 0.5 : 0.35)) return leaf(rng);
  const container = frame(rng);
  const body: string[] = container.head ? [container.head] : [];
  const children = rng.between(1, 2);
  for (let index = 0; index < children; index++) {
    if (index > 0 && rng.chance(0.6)) body.push("");
    body.push(...block(rng, depth + 1));
  }
  // A list continues with sibling items now and then, at the same marker.
  const siblings =
    container.first !== "> " && !container.first.startsWith("[^")
      ? rng.between(0, 2)
      : 0;
  const lines = body.map((line, index) => {
    if (index === 0) return container.first + line;
    if (line === "") return rng.chance(0.5) ? container.rest.trimEnd() : "";
    return container.rest + line;
  });
  for (let index = 0; index < siblings; index++) {
    if (rng.chance(0.4)) lines.push("");
    lines.push(container.first + text(rng));
  }
  return lines;
}

/** One document per seed: optional frontmatter, one to four blocks, then a line-ending variant. */
export function wide(seed: number): string {
  const rng = new Rng((seed ^ 0x68e31da4) >>> 0);
  const blocks: string[] = [];
  if (rng.chance(0.15)) blocks.push(frontmatter(rng).join("\n"));
  for (let index = rng.between(1, 4); index > 0; index--) {
    blocks.push(block(rng, 0).join("\n"));
  }
  let document = blocks.join(rng.chance(0.85) ? "\n\n" : "\n");
  document = document.replace(/\n+$/u, "");
  // Mostly a final newline, as notes are saved; now and then none.
  if (rng.chance(0.9)) document += "\n";
  const ending = rng.int(20);
  if (ending === 0) document = document.replace(/\n/gu, "\r\n");
  else if (ending === 1) document = document.replace(/\n/gu, "\r");
  if (rng.chance(0.03)) document = `﻿${document}`;
  return document;
}
