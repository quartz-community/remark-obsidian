import type { Root, RootContent } from "mdast";

import { shiftByMap, splitLines, type LineMap } from "./line-map.js";

/**
 * Close frontmatter on a `---` that carries a tail, and parse the tail.
 *
 * `micromark-extension-frontmatter` requires the closing fence to be alone on
 * its line: anything after it makes the whole construct fail, so
 * `---` / `a: b` / `---[^2]: x` arrives as a thematic break and the document
 * loses its frontmatter entirely. Obsidian closes at the `---` and reads the
 * rest of that line as ordinary Markdown, so the measured answer is a `yaml`
 * block followed by a footnote definition.
 *
 * This repairs the tree rather than patching the extension. Returning `ok`
 * from the extension's `closeAfter` mid-line was tried first and does not
 * work -- a flow construct cannot legally stop in the middle of a line, and
 * micromark discards it and falls back to a thematic break. Making it legal
 * would mean restructuring how that construct tokenizes its closing line,
 * which is a great deal more than absorbing a small package for a small
 * change.
 */
export function frontmatterTailTransform(
  tree: Root,
  source: string,
  reparse: (markdown: string) => Root,
): void {
  // An exact `---` first line, which is the only thing that opens frontmatter -- ended by any
  // line ending, as the extension opens on `---\r` and `---\r\n` too.
  const { lines, endings } = splitLines(source);
  if (lines[0] !== "---" || endings[0] === "") return;

  let closeIndex = -1;
  for (let index = 1; index < lines.length; index++) {
    if (lines[index]!.startsWith("---")) {
      closeIndex = index;
      break;
    }
  }
  if (closeIndex === -1) return;

  const tail = lines[closeIndex]!.slice(3);
  let offset = 0;
  const lineStarts = lines.map((line, index) => {
    const start = offset;
    offset += line.length + endings[index]!.length;
    return start;
  });

  const closeEnd = lineStarts[closeIndex]! + 3;

  // A bare closer, with or without trailing whitespace, is what upstream already reads. Only
  // its end moves: Obsidian's frontmatter section ends at the `---` (`---···` and `---⇥` closers
  // report `yaml@0:0-2:3`, recorded on 1.15.0), where the extension's ends past the whitespace.
  if (tail.trim() === "") {
    const yaml = tree.children[0];
    if (
      tail !== "" &&
      yaml?.type === "yaml" &&
      yaml.position &&
      (yaml.position.end.offset ?? 0) > closeEnd
    ) {
      yaml.position.end = { line: closeIndex + 1, column: 4, offset: closeEnd };
    }
    return;
  }
  const rest = source.slice(closeEnd);

  // The tail shares its line with the closing fence, so the first mapped line
  // begins mid-line while every later one begins at its own start.
  const map: LineMap = {
    text: rest,
    starts: [
      closeEnd,
      ...lines
        .slice(closeIndex + 1)
        .map((_, index) => lineStarts[closeIndex + 1 + index]!),
    ],
    lines: [
      closeIndex + 1,
      ...lines.slice(closeIndex + 1).map((_, index) => closeIndex + 2 + index),
    ],
  };

  const parsed = reparse(rest);
  for (const child of parsed.children) shiftByMap(child, map, 0);

  // Obsidian's block begins where the fence ends, not where its content does,
  // so `--- trailing` reports a paragraph of " trailing" with the space. The
  // re-parse skipped that space, so the first block's start is pulled back.
  const first = parsed.children[0];
  if (first?.position) {
    first.position.start = {
      line: closeIndex + 1,
      column: 4,
      offset: closeEnd,
    };
  }

  const yaml = {
    type: "yaml",
    value:
      closeIndex === 1
        ? ""
        : source.slice(
            lineStarts[1],
            lineStarts[closeIndex]! - endings[closeIndex - 1]!.length,
          ),
    position: {
      start: { line: 1, column: 1, offset: 0 },
      end: {
        line: closeIndex + 1,
        column: 4,
        offset: closeEnd,
      },
    },
  } as unknown as RootContent;

  tree.children = [yaml, ...(parsed.children as RootContent[])];
}
