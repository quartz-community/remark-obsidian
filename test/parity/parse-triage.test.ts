import fs from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { compareCase } from "./compare.js";
import type { GoldenCase } from "./types.js";

/**
 * Parse rules found by reading another Obsidian parser's oracle corpus, kept as our own
 * recordings (Obsidian 1.15.0, re-recorded on 1.16.2).
 *
 * `mnaoumov/obsidian-markdown-parser` records about 5,000 documents against the live app. Its
 * licence reserves every right, so none of its documents are here: 4,183 of them that this
 * package's goldens and referee do not hold were recorded through this harness, and the
 * families they missed on were reduced to these minimal probes, written and recorded here, each
 * beside controls:
 *
 * - a table indented one to three spaces before its first `|` was pipeless to Obsidian 1.15, so
 *   that `|` ended an empty first cell; 1.16.2 reads it as GFM does, a piped table (legacy);
 * - a wikilink target loses the backslash before `]]` and then its trailing whitespace:
 *   `[[a \]]` links to `a` (both presets);
 * - a tag straight after a highlight's colour marker forms: `==🔴#t==` (both presets);
 * - a bare `$$` on its container's last line is text: `> $$`, `- $$` (strict; legacy already);
 * - frontmatter ended at its closing `---`, not past trailing whitespace; 1.16.2 ends it past
 *   the whitespace, as the frontmatter extension does (both presets).
 *
 * Under `strict`, GFM reads the three tables left, by the spec: `- | -` is a list item to
 * CommonMark, and a pipeless row continues a piped table in GFM.
 */
const golden = JSON.parse(
  fs.readFileSync(
    path.join(import.meta.dirname, "goldens/parse-triage.json"),
    "utf8",
  ),
) as { mathTex: boolean; cases: Record<string, GoldenCase> };

/** Tables GFM reads otherwise than Obsidian, which `strict` follows. */
const STRICT_BY_SPEC = [
  "parse-triage/table/a7",
  "parse-triage/table/b1",
  "parse-triage/table/b5",
];

const missed = (preset: "legacy" | "strict"): string[] => {
  process.env.PARITY_PRESET = preset;
  return Object.values(golden.cases)
    .filter((recorded) => !compareCase(recorded, golden.mathTex).matched)
    .map((recorded) => recorded.id);
};

describe("parse triage", () => {
  afterEach(() => {
    delete process.env.PARITY_PRESET;
  });

  it("records every case", () => {
    expect(Object.keys(golden.cases)).toHaveLength(74);
  });

  it("matches every recorded document under legacy", () => {
    expect(missed("legacy")).toEqual([]);
  });

  it("matches every recorded document under strict but GFM's tables", () => {
    expect(missed("strict")).toEqual(STRICT_BY_SPEC);
  });
});
