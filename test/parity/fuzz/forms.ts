import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { decidedFamily } from "./decided.js";
import { drawnOptions, invariantViolations, optionsFor } from "./invariants.js";

/**
 * Every minimal form the censuses have shrunk, re-checked in 20 seconds on 16 threads. The forms
 * are the edge cases, about 20 characters each, so the run counts in seconds what used to take a
 * re-run of every census example: how many fail, how many of those are families left by decision
 * (`decided.ts`), and which fixed form fails again.
 *
 * What it does NOT find is a rule reaching too far. A minimal form is a failure, and an over-wide
 * rule breaks documents that passed: at round 13's over-reaching commit the forms of every earlier
 * census showed 0 new, and their one- and two-edit neighbours (8 a form, 4x the cost) 0 too,
 * while the pull request's pool range found 7 of the 405 seeds in 100 seconds. That is
 * `npm run census:quick`'s job, which runs this as well.
 *
 *   node --import tsx --conditions=development test/parity/fuzz/forms.ts \
 *     [--workers <n>] [--families] [--update-baseline] [--reset-baseline] [--add <dir,dir,...>]
 *     [--out <file>]
 *
 * `goldens/census-forms.json` holds the forms, one document a line: `[markdown, ...configs]`, a
 * config being a `CONFIGS` name or, for `drawn`, the seed whose `drawnOptions` it ran under. The
 * file is APPEND-ONLY, since the baseline names a form by its line: `--add` appends the forms of
 * census output directories (their `clusters.json`) that it lacks, at most two drawn seeds per
 * document. `goldens/census-forms-baseline.json` records the pairs that fail, by violation kind.
 *
 * Exits 1 when a pair fails a kind the baseline does not record for it, and lists those first, as
 * the census does for seeds. `--update-baseline` rewrites the baseline from the run and refuses
 * while anything is new; `--reset-baseline` writes it regardless (the invariant set changed).
 * `--out` writes the new pairs as JSON, for `regress`-style shrinking; `--families` lists the
 * failing pairs by decided family.
 */

type Form = [markdown: string, ...configs: (string | number)[]];
interface Pair {
  line: number;
  config: string | number;
}

type Baseline = Record<string, string[]>;

const GOLDENS = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "goldens",
);
const FORMS = path.join(GOLDENS, "census-forms.json");
const BASELINE = path.join(GOLDENS, "census-forms-baseline.json");

/** A pair's name in the baseline: its line and its config (`d<seed>` for drawn). */
function nameOf(pair: Pair): string {
  return `${pair.line} ${typeof pair.config === "number" ? `d${pair.config}` : pair.config}`;
}

/** The markdown a pair checks. */
function markdownOf(forms: Form[], pair: Pair): string {
  return forms[pair.line]![0];
}

function readForms(): Form[] {
  return fs.existsSync(FORMS)
    ? (JSON.parse(fs.readFileSync(FORMS, "utf8")) as Form[])
    : [];
}

/** One document a line, so an append diffs as added lines. */
function writeForms(forms: Form[]): void {
  fs.writeFileSync(
    FORMS,
    `[\n${forms.map((form) => JSON.stringify(form)).join(",\n")}\n]\n`,
  );
}

function pairsOf(forms: Form[]): Pair[] {
  return forms.flatMap(([, ...configs], line) =>
    configs.map((config) => ({ line, config })),
  );
}

/** Violation kinds, without the detail some carry after a colon-separated head. */
async function check(forms: Form[], pairs: Pair[]): Promise<string[][]> {
  const results: string[][] = [];
  for (const pair of pairs) {
    const { config } = pair;
    const options =
      typeof config === "number" ? drawnOptions(config) : optionsFor(config, 0);
    try {
      results.push(await invariantViolations(markdownOf(forms, pair), options));
    } catch (error) {
      results.push([`threw: ${String(error).slice(0, 60)}`]);
    }
  }
  return results;
}

/** The forms of census output directories this file lacks, appended. */
function add(forms: Form[], dirs: string[]): number {
  const byMarkdown = new Map(forms.map((form) => [form[0], form]));
  let added = 0;
  for (const dir of dirs) {
    const file = path.join(dir, "clusters.json");
    if (!fs.existsSync(file)) continue;
    const clusters = JSON.parse(fs.readFileSync(file, "utf8")) as {
      examples: {
        seed: number;
        minimal: string;
        configs: string[];
      }[];
    }[];
    for (const cluster of clusters) {
      for (const example of cluster.examples) {
        for (const config of example.configs) {
          const entry: string | number =
            config === "drawn" ? example.seed : config;
          let form = byMarkdown.get(example.minimal);
          if (!form) {
            form = [example.minimal];
            byMarkdown.set(example.minimal, form);
            forms.push(form);
          }
          const configs = form.slice(1);
          if (configs.includes(entry)) continue;
          if (
            typeof entry === "number" &&
            configs.filter((c) => typeof c === "number").length >= 2
          ) {
            continue;
          }
          form.push(entry);
          added += 1;
        }
      }
    }
  }
  return added;
}

async function main() {
  const args = process.argv.slice(2);
  if (args[0] === "--shard") {
    // Worker mode: check pairs [from, to) and write their results.
    const forms = readForms();
    const pairs = pairsOf(forms).slice(Number(args[1]), Number(args[2]));
    fs.writeFileSync(args[3]!, JSON.stringify(await check(forms, pairs)));
    return;
  }
  const option = (name: string): string | undefined => {
    const at = args.indexOf(name);
    return at === -1 ? undefined : args.splice(at, 2)[1];
  };
  const flag = (name: string): boolean => {
    const at = args.indexOf(name);
    if (at !== -1) args.splice(at, 1);
    return at !== -1;
  };
  const workers = Number(option("--workers") ?? os.availableParallelism());
  const dirs = option("--add");
  const out = option("--out");
  const reset = flag("--reset-baseline");
  const update = flag("--update-baseline") || reset;

  const forms = readForms();
  if (dirs) {
    const added = add(forms, dirs.split(","));
    writeForms(forms);
    process.stderr.write(`added ${added} pairs; ${forms.length} documents\n`);
  }

  const pairs = pairsOf(forms);
  const started = Date.now();
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "forms-"));
  const size = Math.ceil(pairs.length / workers);
  const script = fileURLToPath(import.meta.url);
  await Promise.all(
    Array.from(
      { length: workers },
      (_, worker) =>
        new Promise<void>((resolve, reject) => {
          const child = spawn(
            process.execPath,
            [
              ...process.execArgv,
              script,
              "--shard",
              String(worker * size),
              String((worker + 1) * size),
              path.join(scratch, `${worker}.json`),
            ],
            { stdio: ["ignore", "ignore", "inherit"] },
          );
          child.on("exit", (code) =>
            code === 0
              ? resolve()
              : reject(new Error(`shard ${worker} exited ${code}`)),
          );
        }),
    ),
  );
  const results = Array.from(
    { length: workers },
    (_, worker) =>
      JSON.parse(
        fs.readFileSync(path.join(scratch, `${worker}.json`), "utf8"),
      ) as string[][],
  ).flat();
  fs.rmSync(scratch, { recursive: true });

  const now: Baseline = {};
  results.forEach((kinds, at) => {
    if (kinds.length > 0) now[nameOf(pairs[at]!)] = [...kinds].sort();
  });
  const before: Baseline = fs.existsSync(BASELINE)
    ? (JSON.parse(fs.readFileSync(BASELINE, "utf8")) as Baseline)
    : {};
  const fresh = Object.keys(now).filter((name) =>
    now[name]!.some((kind) => !(before[name] ?? []).includes(kind)),
  );
  const fixed = Object.keys(before).filter((name) => !now[name]);
  const failing = Object.keys(now).length;
  const byName = new Map(pairs.map((pair) => [nameOf(pair), pair]));
  const families = new Map<string, number>();
  for (const [name, kinds] of Object.entries(now)) {
    const pair = byName.get(name)!;
    const options =
      typeof pair.config === "number"
        ? drawnOptions(pair.config)
        : optionsFor(pair.config, 0);
    const family =
      decidedFamily(markdownOf(forms, pair), kinds, options) ?? "open";
    families.set(family, (families.get(family) ?? 0) + 1);
  }
  process.stdout.write(
    `${pairs.length} pairs of ${forms.length} forms in ${Math.round((Date.now() - started) / 1000)}s: ` +
      `${failing} fail (${families.get("open") ?? 0} open, ${failing - (families.get("open") ?? 0)} left by decision); ` +
      `against the baseline ${fixed.length} fixed, ${fresh.length} new\n`,
  );
  if (args.includes("--families")) {
    for (const [family, n] of [...families].sort((a, b) => b[1] - a[1])) {
      process.stdout.write(`  ${n} ${family}\n`);
    }
  }
  for (const name of fresh.slice(0, 40)) {
    process.stdout.write(
      `  new ${name}: ${JSON.stringify(markdownOf(forms, byName.get(name)!))} ${now[name]!.join("; ")}\n`,
    );
  }
  if (out) {
    fs.writeFileSync(
      out,
      JSON.stringify(
        fresh.map((name) => {
          const pair = byName.get(name)!;
          return {
            markdown: markdownOf(forms, pair),
            config: typeof pair.config === "number" ? "drawn" : pair.config,
            seed: typeof pair.config === "number" ? pair.config : undefined,
            kinds: now[name],
          };
        }),
      ),
    );
  }
  if (update) {
    if (fresh.length > 0 && !reset) {
      process.stderr.write("refusing to update the baseline: new failures\n");
      process.exitCode = 1;
      return;
    }
    const sorted = Object.fromEntries(
      Object.entries(now).sort(
        ([a], [b]) =>
          Number(a.split(" ")[0]) - Number(b.split(" ")[0]) || (a < b ? -1 : 1),
      ),
    );
    fs.writeFileSync(BASELINE, `${JSON.stringify(sorted, null, 0)}\n`);
    process.stderr.write(`baseline written: ${failing} failing pairs\n`);
  }
  if (fresh.length > 0) process.exitCode = 1;
}

await main();
