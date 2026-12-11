import { compareCase } from "../compare.js";
import type { GoldenCase } from "../types.js";
import { GENERATORS } from "./mutate.js";
import { recordBatch } from "./record.js";
import { shrinkAll } from "./shrink.js";

/**
 * Sweep a seed range, then reduce what fails to a list of causes.
 *
 * A sweep that only names seeds hands over work rather than findings. Raw
 * failures do not group: a generated document carries six to eight constructs,
 * so grouping ninety-four of them by which projections diverged and which
 * constructs appeared gave ninety classes and eighty-six singletons — no
 * grouping at all. Shrinking first is what turns a flood into a backlog.
 *
 *   npx tsx --conditions=development test/parity/fuzz/sweep.ts <from> <count> [--generator <name>]
 *
 * `--generator` picks the seed space (`grammar`, the default, `mutant`, `structure`, `pool` or
 * `wide`); ids carry it, so `fuzz/wide/12` names a different document from `fuzz/12`.
 *
 * Every line of output is reproducible: generation is deterministic from the
 * seed, and a minimal form can be pasted straight into `SEEDS`.
 */
const flag = process.argv.indexOf("--generator");
const generatorName = flag === -1 ? "grammar" : (process.argv[flag + 1] ?? "");
const generator = GENERATORS[generatorName];
const positional = process.argv
  .slice(2)
  .filter(
    (_, index, all) =>
      all[index - 1] !== "--generator" && all[index] !== "--generator",
  );
const from = Number(positional[0]);
const count = Number(positional[1] ?? "200");
if (
  !generator ||
  !Number.isInteger(from) ||
  !Number.isInteger(count) ||
  count <= 0
) {
  console.error(
    "usage: sweep <from> <count> [--generator grammar|mutant|structure|pool|wide]",
  );
  process.exit(2);
}
const prefix = generatorName === "grammar" ? "fuzz" : `fuzz/${generatorName}`;

const seeds = Array.from({ length: count }, (_, index) => from + index);
process.stderr.write(
  `recording ${generatorName} seeds ${from}..${from + count - 1}\n`,
);

/**
 * A lone UTF-16 surrogate, which no note file can hold: notes are UTF-8, so Obsidian would write
 * U+FFFD in its place. Character-level mutations make them (`pool` splits an emoji's pair), and one
 * in a batch made chromedriver refuse the whole recording ("missing command parameters"), failing
 * the nightly `pool` sweep twice. Such a document is skipped, as a self-embed is.
 */
const LONE_SURROGATE =
  /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u;

const documents = seeds.map((seed) => ({
  id: `${prefix}/${seed}`,
  markdown: generator(seed),
}));
const recordable = documents.filter(
  (document) => !LONE_SURROGATE.test(document.markdown),
);
const unwritable = documents.length - recordable.length;
const { cases, mathTex } = recordBatch(recordable);

/**
 * An embed with no target -- `![[ ]]`, `![[#heading]]` -- embeds the note into itself, and
 * Obsidian then renders the note's tags, math and tasks once per level of the recursion (six in
 * every recorded case). That is vault resolution, outside this package, and `fuzz/embed/64` is
 * triaged `out-of-scope` for it; on 2026-10-28 it was 6 of the 19 causes a sweep reported.
 */
// A Markdown image of a heading in the same note embeds it too: `![word](#h)` rendered its
// formula six times (the nightly `wide` sweep, 2026-12-11).
const SELF_EMBED = /!\[\[\s*(?:#[^\]]*)?\]\]|!\[[^\]]*\]\(\s*<?#/u;

const failures = new Map<string, string>();
let crashes = 0;
let selfEmbeds = 0;
for (const seed of seeds) {
  const golden = cases[`${prefix}/${seed}`] as GoldenCase | undefined;
  if (!golden) continue;
  if (SELF_EMBED.test(golden.markdown)) {
    selfEmbeds += 1;
    continue;
  }
  const result = compareCase(golden, mathTex);
  if (result.matched) continue;
  if (result.crash) crashes += 1;
  failures.set(String(seed), golden.markdown);
}

process.stderr.write(
  `${recordable.length - selfEmbeds - failures.size}/${recordable.length - selfEmbeds} agree` +
    (crashes > 0 ? `, ${crashes} CRASHED` : "") +
    (selfEmbeds > 0 ? `, ${selfEmbeds} self-embedding skipped` : "") +
    (unwritable > 0 ? `, ${unwritable} with a lone surrogate skipped` : "") +
    `\n`,
);

if (failures.size === 0) {
  console.log(`fuzz: all ${recordable.length} seeds agree with Obsidian`);
  process.exit(0);
}

process.stderr.write(`shrinking ${failures.size} failures\n`);
const minimal = shrinkAll(failures);

// The dedup key is the reduced document itself: two seeds that shrink to the
// same text are the same bug however different they started.
const byForm = new Map<string, string[]>();
for (const [seed, markdown] of minimal) {
  const seen = byForm.get(markdown) ?? [];
  seen.push(seed);
  byForm.set(markdown, seen);
}

const forms = [...byForm].sort((a, b) => b[1].length - a[1].length);
console.log(
  `\nfuzz: ${failures.size} failing seeds reduce to ${forms.length} distinct causes\n`,
);
for (const [markdown, seeds_] of forms) {
  const also = seeds_.length > 1 ? `  (${seeds_.length} seeds)` : "";
  console.log(`  ${JSON.stringify(markdown)}${also}`);
  console.log(`      seed ${seeds_[0]}, ${markdown.length} chars`);
}

process.exit(1);
