import { compareCase } from "../compare.js";
import type { GoldenCase } from "../types.js";
import { GENERATORS } from "./mutate.js";
import { recordBatch } from "./record.js";
import { asNoteFile, nameAnotherNote, SELF_EMBED } from "./self-embed.js";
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

const documents = seeds.map((seed) => {
  const generated = generator(seed);
  const markdown = asNoteFile(generated);
  return {
    id: `${prefix}/${seed}`,
    markdown,
    rewritten: markdown !== generated,
  };
});
const rewritten = documents.filter((document) => document.rewritten).length;
// A self-embedding document goes in twice: as written, and with its embeds naming a missing note
// (`self-embed.ts`).
const OTHER = "/other-note";
const recordable = documents.flatMap(({ id, markdown }) =>
  SELF_EMBED.test(markdown)
    ? [
        { id, markdown },
        { id: id + OTHER, markdown: nameAnotherNote(markdown) },
      ]
    : [{ id, markdown }],
);
const { cases, mathTex } = recordBatch(recordable);

const failures = new Map<string, string>();
let crashes = 0;
let selfEmbeds = 0;
for (const seed of seeds) {
  const golden = cases[`${prefix}/${seed}`] as GoldenCase | undefined;
  if (!golden) continue;
  let result = compareCase(golden, mathTex);
  if (result.matched) continue;
  let markdown = golden.markdown;
  const other = cases[`${prefix}/${seed}${OTHER}`] as GoldenCase | undefined;
  if (other) {
    // The recursion's own answer is set aside only where naming another note agrees; a document
    // that differs either way is reported with its embeds naming the missing note, so shrinking
    // never meets the recursion.
    result = compareCase(other, mathTex);
    if (result.matched) {
      selfEmbeds += 1;
      continue;
    }
    markdown = other.markdown;
  }
  if (result.crash) crashes += 1;
  failures.set(String(seed), markdown);
}

const compared = documents.length - selfEmbeds;
process.stderr.write(
  `${compared - failures.size}/${compared} agree` +
    (crashes > 0 ? `, ${crashes} CRASHED` : "") +
    (selfEmbeds > 0
      ? `, ${selfEmbeds} self-embedding set aside (they agree once the embed names another note)`
      : "") +
    (rewritten > 0
      ? `, ${rewritten} with a lone surrogate read as U+FFFD`
      : "") +
    `\n`,
);

if (failures.size === 0) {
  console.log(`fuzz: all ${documents.length} seeds agree with Obsidian`);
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
