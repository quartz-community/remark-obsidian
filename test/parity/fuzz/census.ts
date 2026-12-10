import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import remarkStringify from "remark-stringify";
import { unified } from "unified";
import type { Node } from "unist";
import { visit } from "unist-util-visit";

import remarkObsidian from "../../../src/index.js";
import {
  CENSUS_CONFIGS,
  drawnOptions,
  invariantViolations,
  optionsFor,
} from "./invariants.js";
import { decidedFamily } from "./decided.js";
import { GENERATORS } from "./mutate.js";
import { candidates, familyOf, finerCandidates, generalize } from "./shrink.js";

/**
 * The invariant fuzz over a large seed range, sharded across processes, then shrunk and grouped
 * into families. Needs no Obsidian. A million seeds take about 42 minutes on 16 cores.
 *
 *   npx tsx --conditions=development test/parity/fuzz/census.ts <from> <count> --out <dir> \
 *     [--workers <n>] [--generator grammar|mutant|structure] [--baseline <dir|file>] \
 *     [--update-baseline <file>] [--reset-baseline <file>] [--merge <dir,dir,...>]
 *
 * `--merge` reads the output directories of runs over parts of `<from>`/`<count>` (CI's shards,
 * `census.yml`) as one run: their findings and shrunk forms are grouped, reported and held to the
 * baseline as if one process had swept the whole range. Each run keeps `shrunk.json` for this.
 *
 * Where `invariant-sweep.ts` reports one document per violation, this sizes the problem: every
 * failing (seed, violation family) is shrunk once, under the first configuration it fails, and
 * the minimal forms are clustered by family, preset and the node types formatting loses or gains.
 * A family is a span kind without its node types (`familyOf`). Grouping by form alone is useless
 * -- 1,631 of the first census's 1,722 forms were unique -- so each form is also GENERALIZED
 * (`generalize`: every character that can be `a` becomes `a`), clusters of one family whose forms
 * generalize alike are merged, and each cluster lists its generalized forms by seed count: one
 * form, one cause; several, perhaps several.
 *
 * Writes into `<dir>`: `findings.json` (every failing seed and configuration), `clusters.json`
 * (each example with its own seed) and `report.md`, whose forms escape every character outside
 * printable ASCII. With `--baseline <dir>`, a previous run's directory, it also reports the seeds
 * fixed and the seeds failing that did not before, and exits 1 on any new one. The baseline is a
 * run's directory or a `findings.json`, such as the committed `goldens/census-baseline.json`;
 * `--update-baseline <file>` rewrites that file from this run, and refuses while any seed is
 * new, so it only ever records progress. `--reset-baseline <file>` writes it regardless, for the
one case where a new seed is not a regression: the invariant set itself grew. A seed counts as
new when it fails a violation the baseline does not record for it. A census re-run
 * after a round of fixes caught 691 regressions no other gate saw (AGENTS.md, "Fuzzing").
 *
 * Each seed runs under the fixed `CONFIGS` and under `drawn`, an option set drawn from the seed
 * itself (`drawnOptions`): either preset, each option left at its default or set at random. A
 * failing `drawn` example in `clusters.json` carries its options (`drawn`).
 *
 * `--generator` names the seed space (`mutate.ts`): `grammar`, the default, is `generate`, held
 * to `goldens/census-baseline.json`; `mutant` edits its documents and is held to
 * `goldens/census-mutant-baseline.json`; `structure` builds container trees (`structure.ts`) and
 * is held to `goldens/census-structure-baseline.json` over seeds 0-19,999 only. A seed means a
 * different document in each, so never compare one's run against another's baseline.
 *
 * Each form is shrunk by lines and blocks, then inside lines (`finerCandidates`), since a cluster
 * is keyed by the node types its form's formatting loses or gains. None of this changes which
 * seeds fail, so a baseline holds across it.
 */

/**
 * A form as a JSON string with every character outside printable ASCII escaped. A no-break space
 * printed as a space sent an investigation after state shared between documents that did not
 * exist: `  &amp;\u00a0` read as `  &amp; `, which passed.
 */
function visible(form: string): string {
  return JSON.stringify(form).replace(/[^\x20-\x7e]/gu, (character) =>
    [...character]
      .map((unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, "0")}`)
      .join(""),
  );
}

/** Which preset a set of failing configurations implicates. */
function presetOf(configs: readonly string[]): string {
  const legacy = configs.some((c) => c.includes("legacy") || c === "all-off");
  const strict = configs.some((c) => c.includes("strict"));
  return legacy && strict ? "both" : legacy ? "legacy" : "strict";
}

/** Preference order for the one configuration a finding is shrunk under. */
const ORDER = [
  "legacy",
  "strict",
  "quartz-strict",
  "all-off",
  "quartz-legacy",
  "drawn",
];

interface Finding {
  readonly seed: number;
  readonly config: string;
  readonly kinds: readonly string[];
}
interface Job {
  readonly seed: number;
  readonly kind: string;
  readonly config: string;
  readonly configs: readonly string[];
}
interface Shrunk extends Job {
  readonly minimal: string;
  /** `minimal` with every character that can be `a` made `a`, then shrunk again. */
  readonly general: string;
  /** The shrink ran out of its time budget: `minimal` is the smallest form found by then. */
  readonly capped?: true;
}

/**
 * Seconds one (seed, kind) may shrink for. A form whose checks each take seconds (checked
 * writing searching to its budget on every reduction that still fails) shrank for hours:
 * `structure` seed 44660, without the source fallback (since removed), took a shard past 150 minutes,
 * at about 6 s a check and 13 characters a round.
 */
const SHRINK_SECONDS = Number(process.env.CENSUS_SHRINK_SECONDS ?? 600);

/** Sweep `count` seeds from `from`, writing every failing seed and configuration. */
async function sweepShard(
  from: number,
  count: number,
  out: string,
  generator: string,
) {
  const generate = GENERATORS[generator]!;
  const found: Finding[] = [];
  for (let seed = from; seed < from + count; seed++) {
    const markdown = generate(seed);
    for (const config of CENSUS_CONFIGS) {
      const options = optionsFor(config, seed);
      let kinds: string[];
      try {
        kinds = await invariantViolations(markdown, options);
      } catch (error) {
        kinds = [`harness threw: ${String(error).slice(0, 80)}`];
      }
      if (kinds.length > 0) found.push({ seed, config, kinds });
    }
  }
  fs.writeFileSync(out, JSON.stringify(found));
}

/** Shrink every `workers`-th job, from `worker`, to its smallest form failing the same way. */
async function shrinkShard(
  jobsPath: string,
  worker: number,
  workers: number,
  out: string,
  generator: string,
) {
  const generate = GENERATORS[generator]!;
  const jobs = JSON.parse(fs.readFileSync(jobsPath, "utf8")) as Job[];
  const results: Shrunk[] = [];
  for (let index = worker; index < jobs.length; index += workers) {
    const job = jobs[index]!;
    const options = optionsFor(job.config, job.seed);
    // The same candidate comes up again across rounds and in `generalize`; the check is
    // deterministic, so its answer is kept. It costs more since checked writing: a failing
    // candidate runs the writer's repair search.
    const answers = new Map<string, boolean>();
    // Past the budget an unchecked candidate counts as passing, so every reduction loop and
    // `generalize` end on their next pass without running another check.
    const deadline = performance.now() + SHRINK_SECONDS * 1000;
    let capped = false;
    const fails = async (candidate: string) => {
      const known = answers.get(candidate);
      if (known !== undefined) {
        return known;
      }
      if (performance.now() > deadline) {
        if (!capped) {
          capped = true;
          process.stderr.write(
            `[shrink] seed ${job.seed} (${job.config}, ${job.kind}) capped after ${SHRINK_SECONDS}s\n`,
          );
        }
        return false;
      }
      let answer: boolean;
      try {
        answer = (await invariantViolations(candidate, options, job.kind)).some(
          (kind) => familyOf(kind) === job.kind,
        );
      } catch {
        answer = false;
      }
      answers.set(candidate, answer);
      return answer;
    };
    let markdown = generate(job.seed);
    // Lines and blocks first, then inside lines: the finer pass is cheap once lines are short.
    for (const reductions of [candidates, finerCandidates]) {
      for (let shrunk = true, rounds = 0; shrunk && rounds < 400; rounds++) {
        shrunk = false;
        for (const candidate of reductions(markdown)) {
          if (await fails(candidate)) {
            markdown = candidate;
            shrunk = true;
            break;
          }
        }
      }
    }
    results.push({
      ...job,
      minimal: markdown,
      general: await generalize(markdown, fails),
      ...(capped ? { capped: true as const } : {}),
    });
  }
  fs.writeFileSync(out, JSON.stringify(results));
}

/** Run this script once per shard, in parallel, and wait for every one. */
async function fanOut(argsFor: (worker: number) => string[], workers: number) {
  const script = fileURLToPath(import.meta.url);
  const runs = Array.from(
    { length: workers },
    (_, worker) =>
      new Promise<void>((resolve, reject) => {
        const child = spawn(
          process.execPath,
          [...process.execArgv, script, ...argsFor(worker)],
          { stdio: ["ignore", "ignore", "inherit"] },
        );
        child.on("exit", (code) =>
          code === 0
            ? resolve()
            : reject(new Error(`shard ${worker} exited ${code}`)),
        );
      }),
  );
  await Promise.all(runs);
}

/** The node types in a tree, bar the ones every document holds. */
function typesOf(tree: Node): Set<string> {
  const types = new Set<string>();
  visit(tree, (node: Node) => {
    types.add(node.type);
  });
  for (const common of ["root", "paragraph", "text"]) types.delete(common);
  return types;
}

/** What one format of `markdown` loses and gains, by node type, under `config`. */
function deltaOf(markdown: string, config: string, seed: number) {
  const options = optionsFor(config, seed);
  const parser = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkObsidian, options);
  const formatter = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkObsidian, options)
    .use(remarkStringify);
  try {
    const formatted = String(formatter.processSync(markdown));
    const before = typesOf(parser.runSync(parser.parse(markdown), markdown));
    const after = typesOf(parser.runSync(parser.parse(formatted), formatted));
    return {
      formatted,
      lost: [...before].filter((type) => !after.has(type)).sort(),
      gained: [...after].filter((type) => !before.has(type)).sort(),
    };
  } catch (error) {
    return {
      formatted: `threw: ${String(error).slice(0, 80)}`,
      lost: [],
      gained: [],
    };
  }
}

async function main() {
  const args = process.argv.slice(2);

  // Worker modes, spawned by the census itself.
  if (args[0] === "--sweep-shard") {
    await sweepShard(Number(args[1]), Number(args[2]), args[3]!, args[4]!);
    return;
  }
  if (args[0] === "--shrink-shard") {
    await shrinkShard(
      args[1]!,
      Number(args[2]),
      Number(args[3]),
      args[4]!,
      args[5]!,
    );
    return;
  }

  const option = (name: string): string | undefined => {
    const at = args.indexOf(name);
    return at === -1 ? undefined : args.splice(at, 2)[1];
  };
  const out = option("--out");
  const merge = option("--merge");
  const baseline = option("--baseline");
  const reset = option("--reset-baseline");
  const updateBaseline = option("--update-baseline") ?? reset;
  const workers = Number(option("--workers") ?? os.availableParallelism());
  const generator = option("--generator") ?? "grammar";
  const from = Number(args[0]);
  const count = Number(args[1]);
  if (
    !out ||
    !Number.isInteger(from) ||
    !Number.isInteger(count) ||
    count <= 0 ||
    !Number.isInteger(workers) ||
    workers <= 0 ||
    !GENERATORS[generator]
  ) {
    process.stderr.write(
      "usage: census <from> <count> --out <dir> [--workers <n>] [--generator grammar|mutant|structure] [--baseline <dir|file>] [--update-baseline <file>] [--reset-baseline <file>] [--merge <dir,dir,...>]\n",
    );
    process.exit(2);
  }
  fs.mkdirSync(out, { recursive: true });
  const started = Date.now();
  const log = (line: string) =>
    process.stderr.write(
      `[${Math.round((Date.now() - started) / 1000)}s] ${line}\n`,
    );

  const findings: Finding[] = [];
  const shrunk: Shrunk[] = [];
  const seedsOf = (list: Finding[]) => new Set(list.map((f) => f.seed));
  if (merge) {
    // Several runs' directories (shards of one range, as CI runs them), read as one run: their
    // findings and shrunk forms, grouped, reported and held to the baseline over <from>/<count>.
    for (const dir of merge.split(",")) {
      findings.push(
        ...(JSON.parse(
          fs.readFileSync(path.join(dir, "findings.json"), "utf8"),
        ) as Finding[]),
      );
      shrunk.push(
        ...(JSON.parse(
          fs.readFileSync(path.join(dir, "shrunk.json"), "utf8"),
        ) as Shrunk[]),
      );
    }
    fs.writeFileSync(path.join(out, "findings.json"), JSON.stringify(findings));
    log(
      `merged ${merge.split(",").length} runs: ${findings.length} failing pairs`,
    );
  } else {
    // 1. Sweep, sharded by seed range.
    const size = Math.ceil(count / workers);
    log(
      `sweeping ${count} ${generator} seeds from ${from} on ${workers} workers`,
    );
    await fanOut((worker) => {
      const start = from + worker * size;
      const length = Math.max(0, Math.min(size, from + count - start));
      return [
        "--sweep-shard",
        String(start),
        String(length),
        path.join(out, `sweep-${worker}.json`),
        generator,
      ];
    }, workers);
    for (let worker = 0; worker < workers; worker++) {
      const file = path.join(out, `sweep-${worker}.json`);
      findings.push(
        ...(JSON.parse(fs.readFileSync(file, "utf8")) as Finding[]),
      );
      fs.rmSync(file);
    }
    fs.writeFileSync(path.join(out, "findings.json"), JSON.stringify(findings));
    log(`${findings.length} failing pairs, ${seedsOf(findings).size} seeds`);

    // 2. Shrink each (seed, violation family) once, under its first failing configuration.
    const byKey = new Map<
      string,
      { configs: string[] } & Omit<Job, "config">
    >();
    for (const finding of findings) {
      for (const kind of new Set(finding.kinds.map(familyOf))) {
        const key = `${finding.seed}\u0000${kind}`;
        const entry = byKey.get(key) ?? {
          seed: finding.seed,
          kind,
          configs: [],
        };
        entry.configs.push(finding.config);
        byKey.set(key, entry);
      }
    }
    const jobs: Job[] = [...byKey.values()].map((entry) => ({
      ...entry,
      config: ORDER.find((config) => entry.configs.includes(config))!,
    }));
    const jobsPath = path.join(out, "jobs.json");
    fs.writeFileSync(jobsPath, JSON.stringify(jobs));
    log(`shrinking ${jobs.length} findings`);
    await fanOut(
      (worker) => [
        "--shrink-shard",
        jobsPath,
        String(worker),
        String(workers),
        path.join(out, `shrink-${worker}.json`),
        generator,
      ],
      workers,
    );
    for (let worker = 0; worker < workers; worker++) {
      const file = path.join(out, `shrink-${worker}.json`);
      shrunk.push(...(JSON.parse(fs.readFileSync(file, "utf8")) as Shrunk[]));
      fs.rmSync(file);
    }
    fs.rmSync(jobsPath);
    const capped = shrunk.filter((finding) => finding.capped).length;
    if (capped > 0) {
      log(
        `${capped} shrinks capped at ${SHRINK_SECONDS}s, their forms not minimal`,
      );
    }
    // Kept for `--merge`, which groups several runs' shrunk forms as one.
    fs.writeFileSync(path.join(out, "shrunk.json"), JSON.stringify(shrunk));
  }
  const seeds = seedsOf(findings);

  // 3. Group by violation family, preset and what formatting loses or gains, then merge the
  // groups of one family whose forms generalize to the same string: a key names the node types
  // a form needed, which differ between minimal forms of one cause.
  const keyed = shrunk.map((finding) => {
    const delta = deltaOf(finding.minimal, finding.config, finding.seed);
    const preset = presetOf(finding.configs);
    const key = [finding.kind, preset, delta.lost, delta.gained].join("|");
    return { finding, delta, preset, key };
  });
  const parent = new Map<string, string>();
  const root = (key: string): string => {
    let at = key;
    while (parent.get(at) !== at) at = parent.get(at)!;
    return at;
  };
  for (const { key } of keyed) parent.set(key, key);
  const byGeneral = new Map<string, string>();
  for (const { finding, key } of keyed) {
    const general = `${finding.kind}\u0000${finding.general}`;
    const other = byGeneral.get(general);
    if (other === undefined) byGeneral.set(general, key);
    else if (root(other) !== root(key)) parent.set(root(key), root(other));
  }
  const clusters = new Map<
    string,
    {
      kind: string;
      preset: string;
      lost: string[];
      gained: string[];
      seeds: number[];
      /** The distinct generalized forms, by how many seeds shrank to each. */
      forms: { general: string; seeds: number }[];
      examples: {
        seed: number;
        minimal: string;
        general: string;
        formatted: string;
        configs: readonly string[];
        drawn?: unknown;
      }[];
      /** The family left by decision most of its examples belong to (`decided.ts`). */
      decided?: string;
    }
  >();
  for (const { finding, delta, preset, key } of keyed) {
    const at = root(key);
    const cluster = clusters.get(at) ?? {
      kind: finding.kind,
      preset,
      lost: [],
      gained: [],
      seeds: [],
      forms: [],
      examples: [],
    };
    if (cluster.preset !== preset) cluster.preset = "both";
    cluster.lost = [...new Set([...cluster.lost, ...delta.lost])].sort();
    cluster.gained = [...new Set([...cluster.gained, ...delta.gained])].sort();
    cluster.seeds.push(finding.seed);
    const form = cluster.forms.find((f) => f.general === finding.general);
    if (form) form.seeds += 1;
    else cluster.forms.push({ general: finding.general, seeds: 1 });
    cluster.examples.push({
      seed: finding.seed,
      minimal: finding.minimal,
      general: finding.general,
      formatted: delta.formatted,
      configs: finding.configs,
      // The options a `drawn` failure ran under, so the example reproduces without the seed.
      ...(finding.configs.includes("drawn")
        ? { drawn: drawnOptions(finding.seed) }
        : {}),
    });
    clusters.set(at, cluster);
  }
  // Ties by lowest seed, so the order does not depend on how the work was split (`--merge`).
  const ranked = [...clusters.values()].sort(
    (a, b) =>
      b.seeds.length - a.seeds.length ||
      Math.min(...a.seeds) - Math.min(...b.seeds),
  );
  for (const cluster of ranked) {
    cluster.forms.sort(
      (a, b) => b.seeds - a.seeds || a.general.length - b.general.length,
    );
  }
  for (const cluster of ranked) {
    cluster.examples.sort((a, b) => a.minimal.length - b.minimal.length);
  }
  // A cluster most of whose examples belong to one family left by decision (`decided.ts`) is
  // that family's, so the report can tell the open surface from what is settled.
  for (const cluster of ranked) {
    const votes = new Map<string, number>();
    for (const example of cluster.examples) {
      const family = decidedFamily(
        example.minimal,
        [cluster.kind],
        optionsFor(example.configs[0]!, example.seed),
      );
      if (family) votes.set(family, (votes.get(family) ?? 0) + 1);
    }
    const [family, n] = [...votes].sort((a, b) => b[1] - a[1])[0] ?? [];
    if (family && 2 * n! >= cluster.examples.length) cluster.decided = family;
  }
  fs.writeFileSync(
    path.join(out, "clusters.json"),
    `${JSON.stringify(ranked, null, 1)}\n`,
  );

  // 4. Against a baseline, by seed and violation: a seed the baseline records for one kind
  // (`format: changes the tree`) that now fails another (`changes the words`) is new.
  let fresh: number[] = [];
  let fixed: number[] = [];
  if (baseline) {
    // Only the baseline's seeds inside this run's range: a wider baseline would count every
    // seed beyond it as fixed.
    const before = new Map<number, Set<string>>();
    for (const finding of JSON.parse(
      fs.readFileSync(
        fs.statSync(baseline).isDirectory()
          ? path.join(baseline, "findings.json")
          : baseline,
        "utf8",
      ),
    ) as Finding[]) {
      if (finding.seed < from || finding.seed >= from + count) continue;
      const known = before.get(finding.seed) ?? new Set<string>();
      for (const kind of finding.kinds) known.add(kind);
      before.set(finding.seed, known);
    }
    const now = new Set<number>();
    for (const finding of findings) {
      const known = before.get(finding.seed);
      if (!known || finding.kinds.some((kind) => !known.has(kind))) {
        now.add(finding.seed);
      }
    }
    fresh = [...now].sort((a, b) => a - b);
    // For a caller to act on, such as CI shrinking each against `main` (`regress.ts`).
    fs.writeFileSync(path.join(out, "fresh.json"), JSON.stringify(fresh));
    fixed = [...before.keys()]
      .filter((seed) => !seeds.has(seed))
      .sort((a, b) => a - b);
  }

  // 5. The report.
  const kinds = new Map<string, number>();
  for (const finding of findings) {
    for (const kind of finding.kinds)
      kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
  }
  const lines = [
    `# Invariant census: ${generator} seeds ${from}-${from + count - 1}`,
    "",
    `${seeds.size} failing seeds (${((100 * seeds.size) / count).toFixed(2)}%), ` +
      `${findings.length} seed-and-configuration pairs, ${shrunk.length} shrunk, ` +
      `${ranked.length} clusters; ` +
      (merge
        ? `merged from ${merge.split(",").length} runs.`
        : `${Math.round((Date.now() - started) / 60000)} minutes on ${workers} workers.`),
    "",
    ...[...kinds].map(([kind, n]) => `- ${n} \`${kind}\``),
    "",
    (() => {
      const decided = ranked.filter((cluster) => cluster.decided);
      const decidedSeeds = new Set(decided.flatMap((cluster) => cluster.seeds));
      return (
        `Left by decision (\`decided.ts\`): ${decided.length} clusters, ${decidedSeeds.size} seeds; ` +
        `open: ${ranked.length - decided.length} clusters.`
      );
    })(),
  ];
  if (baseline) {
    lines.push(
      "",
      `Against \`${baseline}\`: ${fixed.length} seeds fixed, **${fresh.length} newly failing**` +
        (fresh.length > 0 ? ` (first: ${fresh.slice(0, 10).join(", ")})` : "") +
        ".",
    );
  }
  const cell = (text: string) =>
    visible(text).slice(0, 80).replace(/\|/gu, "\\|").replace(/`/gu, "'");
  lines.push(
    "",
    "| seeds | violation | preset | lost | gained | forms | commonest generalized form | decided |",
    "| ---: | --- | --- | --- | --- | ---: | --- | --- |",
  );
  for (const cluster of ranked) {
    lines.push(
      `| ${cluster.seeds.length} | ${cluster.kind.replace(/\|/gu, "\\|")} | ${cluster.preset} | ` +
        `${cluster.lost.join(", ")} | ${cluster.gained.join(", ")} | ${cluster.forms.length} | ` +
        `\`${cell(cluster.forms[0]!.general)}\` | ${cluster.decided ?? ""} |`,
    );
  }
  // A cluster holding several generalized forms may hold several causes: list them.
  lines.push("", "## Generalized forms of the largest clusters", "");
  for (const cluster of ranked.slice(0, 20)) {
    if (cluster.forms.length < 2) continue;
    lines.push(
      `- ${cluster.seeds.length} seeds, ${cluster.kind}, ${cluster.preset}: ` +
        cluster.forms
          .slice(0, 8)
          .map((form) => `${form.seeds}× \`${cell(form.general)}\``)
          .join(", ") +
        (cluster.forms.length > 8
          ? `, and ${cluster.forms.length - 8} more`
          : ""),
    );
  }
  fs.writeFileSync(path.join(out, "report.md"), `${lines.join("\n")}\n`);
  log(`report: ${path.join(out, "report.md")}`);
  process.stdout.write(
    `${lines.slice(0, baseline ? 8 + kinds.size : 6 + kinds.size).join("\n")}\n`,
  );
  // Queued writes, and no exit: a pipe can lose what process.exit discards (AGENTS.md).
  // A baseline only moves forward: written when nothing failed that the old one passed.
  if (updateBaseline) {
    if (fresh.length > 0 && !reset) {
      log(
        `not updating ${updateBaseline}: ${fresh.length} seeds fail that the baseline passed`,
      );
    } else {
      const sorted = [...findings].sort(
        (a, b) => a.seed - b.seed || a.config.localeCompare(b.config),
      );
      fs.writeFileSync(updateBaseline, `${JSON.stringify(sorted)}\n`);
      log(`baseline written: ${updateBaseline} (${sorted.length} pairs)`);
    }
  }
  process.exitCode = baseline && fresh.length > 0 && !reset ? 1 : 0;
}

await main();
