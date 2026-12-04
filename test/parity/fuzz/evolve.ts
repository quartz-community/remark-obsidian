import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { loadCorpus } from "../classify.js";
import { COMMONMARK_SPEC } from "../commonmark.js";
import { GFM_SPEC_EXTENSIONS } from "../gfm.js";
import { BlockCoverage } from "./block-coverage.js";
import { mutation } from "./pool.js";
import { Rng } from "./random.js";

/**
 * Build `pool.json`, the `pool` seed space's documents, by coverage-guided search.
 *
 *   npx tsx --conditions=development test/parity/fuzz/evolve.ts \
 *     [--iterations 60000] [--max-length 1200] [--out <file>]
 *
 * 1. **Corpus seeding.** The recorded cases, the referee's documents and the spec examples,
 *    shortest first: a document joins the pool when it runs a block of `src/` none before it ran
 *    (`block-coverage.ts`). Shortest first makes each block's representative a small document.
 * 2. **Guided mutation.** A pool document, mutated one to four times (`pool.ts`'s `mutation`),
 *    joins when it runs a new block -- AFL's loop, with block coverage for edges.
 *
 * The search's random stream is fixed, but coverage keys depend on the code as loaded, so a run
 * over different `src/` gives a different pool. The committed pool is frozen (see `pool.ts`).
 */

const here = path.dirname(fileURLToPath(import.meta.url));

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const option = (name: string, fallback: string): string => {
    const at = args.indexOf(name);
    return at === -1 ? fallback : args[at + 1]!;
  };
  const iterations = Number(option("--iterations", "60000"));
  const maxLength = Number(option("--max-length", "1200"));
  const out = option("--out", path.join(here, "pool.json"));

  const golden = JSON.parse(
    fs.readFileSync(path.join(here, "..", "goldens", "obsidian.json"), "utf8"),
  ) as { cases: Record<string, { markdown: string }> };
  const sources = [
    ...new Set([
      ...Object.values(golden.cases).map((entry) => entry.markdown),
      ...loadCorpus().map((row) => row.text),
      ...COMMONMARK_SPEC.map(([, markdown]) => markdown),
      ...GFM_SPEC_EXTENSIONS.map(([, markdown]) => markdown),
    ]),
  ]
    .filter((text) => text.trim() !== "" && text.length <= maxLength)
    .sort((a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0));

  const coverage = new BlockCoverage();
  await coverage.start();
  const seen = new Set<string>();
  const kept: string[] = [];
  const admit = async (text: string): Promise<boolean> => {
    let fresh = false;
    for (const key of await coverage.of(text)) {
      if (!seen.has(key)) {
        seen.add(key);
        fresh = true;
      }
    }
    if (fresh) kept.push(text);
    return fresh;
  };

  for (const text of sources) await admit(text);
  const seeded = kept.length;
  const seededBlocks = seen.size;
  process.stderr.write(
    `seeding: ${seeded} of ${sources.length} documents kept, ${seededBlocks} blocks\n`,
  );

  const rng = new Rng(0x9e3779b9);
  let gained = 0;
  for (let round = 1; round <= iterations; round++) {
    let text = rng.pick(kept);
    const count = rng.between(1, 4);
    for (let index = 0; index < count; index++)
      text = mutation(text, rng, kept);
    text = text.replace(/\n+$/u, "") + "\n";
    if (text.length > maxLength) continue;
    if (await admit(text)) gained += 1;
    if (round % 5000 === 0) {
      process.stderr.write(
        `  ${round}: ${kept.length} kept (+${gained}), ${seen.size} blocks\n`,
      );
    }
  }
  process.stderr.write(
    `mutation: ${gained} kept of ${iterations}, blocks ${seededBlocks} -> ${seen.size}\n`,
  );
  fs.writeFileSync(out, `${JSON.stringify(kept, null, 0)}\n`);
  process.stderr.write(`wrote ${kept.length} documents to ${out}\n`);
}

await main();
