import { assert } from "mdast-util-assert";
import rehypeObsidian from "@quartz-community/rehype-obsidian";
import rehypeRaw from "rehype-raw";
import rehypeStringify from "rehype-stringify";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import remarkStringify from "remark-stringify";
import { unified } from "unified";
import type { Node } from "unist";
import { SKIP, visit } from "unist-util-visit";

import remarkObsidian, {
  type RemarkObsidianOptions,
} from "../../../src/index.js";
import { shapeOf, wordsOf } from "../../../src/lib/mdast/shape.js";
import { PROFILES } from "../chain.js";
import { containmentOf, violationsOf } from "../invariant-checks.js";

/**
 * Properties a tree and its rendering must have whatever Obsidian says -- so they can be checked
 * on any document, generated ones included, with no recording.
 *
 * The differential fuzz (`sweep.ts`) compares against Obsidian, which makes it slow, LEGACY-only
 * (it compares through the Quartz profiles, which set no preset) and blind to the HTML: its
 * projections come from the tree. Both 2.0 defects found after release sat exactly there. A
 * `strict` pass rewrote a formula's `value` and left the `data.hChildren` HTML renders from, so
 * the tree was right and the page empty (86 documents); and the tag character class was wrong in
 * a way no generated document could reach. This checks the first kind on every configuration
 * at thousands of documents a second.
 */

/** The configurations every document is checked under. */
export const CONFIGS: Readonly<Record<string, RemarkObsidianOptions>> = {
  legacy: { preset: "legacy" },
  strict: { preset: "strict" },
  "quartz-legacy": { ...PROFILES["quartz-default"].remarkObsidian },
  "quartz-strict": {
    ...PROFILES["quartz-default"].remarkObsidian,
    preset: "strict",
  },
  "all-off": {
    wikilinks: false,
    highlights: false,
    comments: false,
    tags: false,
    customTaskChars: false,
    math: false,
    frontmatter: false,
    keepComments: false,
    parseComments: false,
    lineOffsets: false,
    bareFootnoteRefs: false,
    inlineFootnotes: false,
    callouts: false,
    positionedBreaks: false,
  },
};

/**
 * Options the `drawn` census configuration may set. `keepUndefinedReferences` is left out: its
 * docs say not to use it in a chain that renders, and the invariants render.
 */
const DRAWABLE = [
  "wikilinks",
  "highlights",
  "comments",
  "tags",
  "customTaskChars",
  "math",
  "frontmatter",
  "keepComments",
  "parseComments",
  "lineOffsets",
  "readsPastEnd",
  "bareFootnoteRefs",
  "inlineFootnotes",
  "inertFootnoteRefs",
  "callouts",
  "positionedBreaks",
  "escapedLineBreaks",
  "bomOffsets",
] as const;

/**
 * The `drawn` configuration's options for `seed`: either preset, and each drawable option left
 * at its default or, three times in ten, set at random. Drawn from the seed alone, so a seed
 * still names one document and one option set (a fixed `CONFIGS` entry missed what only an
 * option combination breaks: `strict` with `lineOffsets: false`, round 6).
 */
export function drawnOptions(seed: number): RemarkObsidianOptions {
  let state = (seed ^ 0x9e3779b9) >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let x = state;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  const options: Record<string, unknown> = {
    preset: next() < 0.5 ? "legacy" : "strict",
  };
  for (const name of DRAWABLE) {
    if (next() < 0.3) options[name] = next() < 0.5;
  }
  return options as RemarkObsidianOptions;
}

/** A census configuration's options: a fixed `CONFIGS` entry, or `drawn` for `seed`. */
export function optionsFor(
  config: string,
  seed: number,
): RemarkObsidianOptions {
  return config === "drawn" ? drawnOptions(seed) : CONFIGS[config]!;
}

/** Every configuration the census runs, `drawn` last. */
export const CENSUS_CONFIGS: readonly string[] = [
  ...Object.keys(CONFIGS),
  "drawn",
];

/** Formatting passes a document may take to settle; the round-trip gate allows a second. */
const SETTLE = 4;

const hintText = (nodes: unknown[] | undefined): string | undefined => {
  if (!nodes) return undefined;
  const text = (node: unknown): string => {
    const self = node as {
      type?: string;
      value?: string;
      children?: unknown[];
    };
    return self.type === "text"
      ? (self.value ?? "")
      : (self.children ?? []).map(text).join("");
  };
  return nodes.map(text).join("");
};

/**
 * Every invariant `markdown` breaks under `options`, as short labels; empty when it holds them
 * all. A label names the property, not the document, so violations group across seeds.
 */
export async function invariantViolations(
  markdown: string,
  options: RemarkObsidianOptions,
  /**
   * A violation family (`familyOf`) the caller asks about alone: the costly checks of other
   * families -- line endings, the rendered page, formatting -- are skipped. For a shrinker, which
   * only asks whether one family still fails; the parse and span checks always run.
   */
  focus?: string,
): Promise<string[]> {
  const wants = (family: string) =>
    focus === undefined || focus.startsWith(family);
  const found: string[] = [];
  const parser = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkObsidian, options);

  let tree;
  try {
    tree = parser.runSync(parser.parse(markdown), markdown);
  } catch (error) {
    return [`parse threw: ${String(error).slice(0, 60)}`];
  }

  try {
    assert(tree);
  } catch (error) {
    found.push(`mdast shape: ${String(error).slice(0, 60)}`);
  }
  for (const kind of new Set(containmentOf(tree)))
    found.push(`content model: ${kind}`);
  for (const kind of new Set(violationsOf(markdown, tree)))
    found.push(`span: ${kind}`);

  // Line endings are line endings: the document read with `\r\n` or with `\r` holds the tree
  // it holds with `\n` (CommonMark 2.1), values compared with their line endings normalized.
  // Mutation inserts a single `\r` here and there and never converts a document, so a pass
  // splitting on `\n` alone went unseen (`[^2]:---` / `b`, round 6).
  if (wants("line endings") && /\n/u.test(markdown) && !/\r/u.test(markdown)) {
    const normal = (node: Node) =>
      JSON.stringify(shapeOf(node), (_key, value: unknown) =>
        typeof value === "string" ? value.replace(/\r\n?/gu, "\n") : value,
      );
    const expected = normal(tree);
    for (const [ending, name] of [
      ["\r\n", "crlf"],
      ["\r", "cr"],
    ] as const) {
      const other = markdown.replace(/\n/gu, ending);
      try {
        if (normal(parser.runSync(parser.parse(other), other)) !== expected) {
          found.push(`line endings: ${name} changes the tree`);
        }
      } catch {
        found.push(`line endings: ${name} throws`);
      }
    }
  }

  // A formula renders from `data.hChildren`, never from `value`.
  visit(tree, (node) => {
    if (node.type !== "math" && node.type !== "inlineMath") return;
    const math = node as unknown as {
      value: string;
      data?: { hChildren?: unknown[] };
    };
    const hint = hintText(math.data?.hChildren);
    if (hint !== undefined && hint !== math.value) {
      found.push(`${node.type} renders other than its value`);
    }
  });

  // The rendered page, through Quartz's chain.
  let html = "";
  if (wants("render"))
    try {
      html = String(
        await unified()
          .use(remarkParse)
          .use(remarkGfm)
          .use(remarkObsidian, options)
          .use(remarkBreaks)
          .use(remarkRehype, { allowDangerousHtml: true })
          .use(rehypeRaw)
          .use(rehypeObsidian, {
            ...PROFILES["quartz-default"].rehypeObsidian,
            // No network from a fuzz run.
            youTubeEmbed: false,
            tweetEmbed: false,
          })
          .use(rehypeStringify, { allowDangerousHtml: true })
          .process({
            value: markdown,
            data: { slug: "fuzz", filePath: "fuzz.md" },
          }),
      );
    } catch (error) {
      found.push(`render threw: ${String(error).slice(0, 60)}`);
    }
  // Rendered elements only, not markup an author wrote inside code.
  const live = html.replace(/<(code|pre)[^>]*>[\s\S]*?<\/\1>/g, "");
  if (/<obsidian-comment/u.test(live))
    found.push("render: comment marker left");
  const ids = new Set(
    [...live.matchAll(/\bid="(user-content-fn-[^"]+)"/g)].map((m) => m[1]),
  );
  const refs = [
    ...live.matchAll(
      /href="#(user-content-fn-[^"]+)"[^>]*data-footnote-ref[^>]*>(\d+)</g,
    ),
  ];
  if (refs.some((m) => !ids.has(m[1]!))) {
    found.push("render: footnote link to nothing");
  }
  const ordinal = new Map<string, number>();
  for (const m of refs) {
    if (!ordinal.has(m[1]!)) ordinal.set(m[1]!, ordinal.size + 1);
    if (Number(m[2]) !== ordinal.get(m[1]!)) {
      found.push("render: footnote misnumbered");
      break;
    }
  }

  // Formatting terminates.
  if (!wants("format")) return found;
  const formatter = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkObsidian, options)
    .use(remarkStringify);
  try {
    let text = markdown;
    let settled = false;
    for (let pass = 0; pass < SETTLE && !settled; pass++) {
      const next = String(formatter.processSync(text));
      // Formatting keeps the author's words. A pass may re-spell syntax, never merge, split or
      // drop text: an inline footnote losing its line ending wrote `^[a` / `b]` as `^[ab]`, which
      // settled at once and so passed the fixed-point check above.
      if (pass === 0) {
        const after = parser.runSync(parser.parse(next), next);
        if (wordsOf(after).join(" ") !== wordsOf(tree).join(" ")) {
          found.push("format: changes the words");
        } else if (
          JSON.stringify(shapeOf(after)) !== JSON.stringify(shapeOf(tree))
        ) {
          // The words can survive while the structure does not: 2.0.2 wrote an inline footnote
          // inside a definition so it closed at its first `]`, which moved text out of it and
          // kept every word.
          found.push("format: changes the tree");
        }
      }
      settled = next === text;
      text = next;
    }
    if (!settled) found.push(`format: no fixed point in ${SETTLE} passes`);
  } catch (error) {
    found.push(`format threw: ${String(error).slice(0, 60)}`);
  }

  return found;
}

export { shapeOf, wordsOf };
