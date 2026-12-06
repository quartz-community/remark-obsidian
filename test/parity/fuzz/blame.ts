import { spawn } from "node:child_process";
import fs from "node:fs";
import inspector from "node:inspector/promises";
import { findSourceMap } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { RemarkObsidianOptions } from "../../../src/index.js";
import { decidedFamily } from "./decided.js";
import { drawnOptions, invariantViolations, optionsFor } from "./invariants.js";

/**
 * Which code a failing form runs that its passing neighbours do not: spectrum-based fault
 * localization, to group the census's forms by CAUSE instead of by the node types formatting
 * loses or gains.
 *
 *   node --import tsx --conditions=development test/parity/fuzz/blame.ts \
 *     [--workers <n>] [--all] [--only <names.json>] [--limit <n>] [--out <file>]
 *
 * For each failing pair of the forms corpus (`goldens/census-forms-baseline.json`; open ones only
 * unless `--all`), every one-character edit of the form -- deleted, or replaced by `a`, a space or
 * a line ending -- is checked under the same options, and the edits that no longer fail the pair's
 * first violation kind are its passing neighbours. V8's block coverage of `src/` is taken for the
 * failing run and for up to eight neighbours. The form's BLAME is the source lines the failing run
 * executes and no neighbour does: what the failure needs that a minimal change to the input takes
 * away. Forms are then grouped by blame, and each group lists its lines, its forms and its
 * configurations. `--only` takes a JSON list of baseline names (`<line> <config>`) to blame.
 *
 * Blocks are named by source line through the loaded modules' source maps, so a group reads as
 * `src/lib/mdast/text-to-markdown.ts:222`.
 */

type Form = [markdown: string, ...configs: (string | number)[]];
interface Job {
  markdown: string;
  config: string | number;
  kind: string;
}
interface Blamed extends Job {
  /** Source lines the failing run executes and no passing neighbour does. */
  lines: string[];
  neighbours: number;
}

const here = path.dirname(fileURLToPath(import.meta.url));
const goldens = path.join(here, "..", "goldens");
// Not the checked writer's own search, which every failing run executes and no passing one does.
const SOURCE =
  /\/src\/(?!rp8\/vendor\/|lib\/mdast\/checked-writing\.ts|lib\/mdast\/shape\.ts)/u;

function optionsOf(config: string | number): RemarkObsidianOptions {
  return typeof config === "number"
    ? drawnOptions(config)
    : optionsFor(config, 0);
}

/** Every one-character edit: deleted, or replaced by `a`, a space or a line ending. */
function edits(markdown: string): string[] {
  const out = new Set<string>();
  for (let at = 0; at < markdown.length; at++) {
    out.add(markdown.slice(0, at) + markdown.slice(at + 1));
    for (const by of ["a", " ", "\n"]) {
      if (markdown[at] !== by) {
        out.add(markdown.slice(0, at) + by + markdown.slice(at + 1));
      }
    }
  }
  out.delete(markdown);
  return [...out];
}

class Coverage {
  private readonly session = new inspector.Session();
  /** Per script: its generated source's line starts and its source map. */
  private readonly scripts = new Map<
    string,
    { starts: number[]; map: ReturnType<typeof findSourceMap> } | null
  >();

  async start(): Promise<void> {
    this.session.connect();
    await this.session.post("Debugger.enable");
    await this.session.post("Profiler.enable");
    await this.session.post("Profiler.startPreciseCoverage", {
      callCount: true,
      detailed: true,
    });
  }

  /** `file:line` of a generated offset, through the script's source map. */
  private async lineOf(
    url: string,
    scriptId: string,
    offset: number,
  ): Promise<string | undefined> {
    let script = this.scripts.get(url);
    if (script === undefined) {
      const map = findSourceMap(url);
      if (!map) {
        script = null;
      } else {
        const { scriptSource } = await this.session.post(
          "Debugger.getScriptSource",
          { scriptId },
        );
        const starts = [0];
        for (let at = 0; at < scriptSource.length; at++) {
          if (scriptSource[at] === "\n") starts.push(at + 1);
        }
        script = { starts, map };
      }
      this.scripts.set(url, script);
    }
    if (!script) return undefined;
    let low = 0;
    let high = script.starts.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (script.starts[mid]! <= offset) low = mid;
      else high = mid - 1;
    }
    const entry = script.map!.findEntry(low, offset - script.starts[low]!);
    if (!entry || !("originalLine" in entry)) return undefined;
    const file = (entry.originalSource ?? url).replace(/^.*\/src\//u, "src/");
    return `${file}:${entry.originalLine + 1}`;
  }

  /** The `src/` lines whose blocks ran since the last take. */
  async take(): Promise<Set<string>> {
    const { result } = await this.session.post("Profiler.takePreciseCoverage");
    const lines = new Set<string>();
    for (const script of result) {
      if (!SOURCE.test(script.url)) continue;
      for (const fn of script.functions) {
        for (const range of fn.ranges) {
          if (range.count === 0) continue;
          const line = await this.lineOf(
            script.url,
            script.scriptId,
            range.startOffset,
          );
          if (line) lines.add(line);
        }
      }
    }
    return lines;
  }

  /** What a run of `job` under `options` covers. */
  async of(markdown: string, options: RemarkObsidianOptions) {
    await this.take();
    try {
      await invariantViolations(markdown, options);
    } catch {
      // What ran before a throw still counts.
    }
    return this.take();
  }
}

/**
 * A job's blame: what every failing variant runs (the form, and one-character edits that still
 * fail its kind) and no passing neighbour does. The failing variants take away what the form runs
 * only by accident of its spelling; the passing ones, what the failure does not need.
 */
async function blame(job: Job, coverage: Coverage): Promise<Blamed> {
  const options = optionsOf(job.config);
  const passing: string[] = [];
  const failing: string[] = [];
  for (const candidate of edits(job.markdown)) {
    if (passing.length >= 8 && failing.length >= 8) break;
    const kinds = await invariantViolations(candidate, options).catch(() => [
      "threw",
    ]);
    if (!kinds.includes(job.kind)) {
      if (passing.length < 8) passing.push(candidate);
    } else if (failing.length < 8) {
      failing.push(candidate);
    }
  }
  const left = await coverage.of(job.markdown, options);
  for (const candidate of failing) {
    const ran = await coverage.of(candidate, options);
    for (const line of left) if (!ran.has(line)) left.delete(line);
  }
  for (const candidate of passing) {
    for (const line of await coverage.of(candidate, options)) left.delete(line);
  }
  return {
    ...job,
    neighbours: passing.length,
    lines: [...left].sort(),
  };
}

/** Jaccard similarity of two sorted line lists. */
function similarity(a: readonly string[], b: readonly string[]): number {
  const set = new Set(a);
  const shared = b.filter((line) => set.has(line)).length;
  return shared / (a.length + b.length - shared || 1);
}

function jobsOf(all: boolean, only?: Set<string>): Job[] {
  const forms = JSON.parse(
    fs.readFileSync(path.join(goldens, "census-forms.json"), "utf8"),
  ) as Form[];
  const baseline = JSON.parse(
    fs.readFileSync(path.join(goldens, "census-forms-baseline.json"), "utf8"),
  ) as Record<string, string[]>;
  const jobs: Job[] = [];
  for (const [name, kinds] of Object.entries(baseline)) {
    if (only && !only.has(name)) continue;
    const [line, token] = name.split(" ") as [string, string];
    const config = token.startsWith("d") ? Number(token.slice(1)) : token;
    const markdown = forms[Number(line)]![0];
    if (!all && decidedFamily(markdown, kinds, optionsOf(config))) continue;
    jobs.push({ markdown, config, kind: kinds[0]! });
  }
  return jobs;
}

async function main() {
  const args = process.argv.slice(2);
  if (args[0] === "--shard") {
    const jobs = JSON.parse(fs.readFileSync(args[1]!, "utf8")) as Job[];
    const coverage = new Coverage();
    await coverage.start();
    const out: Blamed[] = [];
    for (const job of jobs) out.push(await blame(job, coverage));
    fs.writeFileSync(args[2]!, JSON.stringify(out));
    return;
  }
  const option = (name: string): string | undefined => {
    const at = args.indexOf(name);
    return at === -1 ? undefined : args.splice(at, 2)[1];
  };
  const workers = Number(option("--workers") ?? os.availableParallelism());
  const limit = Number(option("--limit") ?? Infinity);
  const out = option("--out");
  const onlyFile = option("--only");
  const only = onlyFile
    ? new Set(JSON.parse(fs.readFileSync(onlyFile, "utf8")) as string[])
    : undefined;
  const jobs = jobsOf(args.includes("--all"), only).slice(0, limit);

  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "blame-"));
  const script = fileURLToPath(import.meta.url);
  const started = Date.now();
  // Round-robin, so long and short forms spread evenly.
  const shards = Array.from({ length: workers }, (_, worker) =>
    jobs.filter((_, at) => at % workers === worker),
  );
  await Promise.all(
    shards.map(
      (shard, worker) =>
        new Promise<void>((resolve, reject) => {
          const input = path.join(scratch, `${worker}-in.json`);
          fs.writeFileSync(input, JSON.stringify(shard));
          const child = spawn(
            process.execPath,
            [
              ...process.execArgv,
              script,
              "--shard",
              input,
              path.join(scratch, `${worker}-out.json`),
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
  const blamed = shards.flatMap(
    (_, worker) =>
      JSON.parse(
        fs.readFileSync(path.join(scratch, `${worker}-out.json`), "utf8"),
      ) as Blamed[],
  );
  fs.rmSync(scratch, { recursive: true });

  // Group by blame: single-link over Jaccard similarity of at least one half, so a form whose
  // blame holds one line more than another's still joins it. A form with no passing neighbour,
  // or with nothing its neighbours do not also run, has no blame and is grouped by that.
  const groups = new Map<string, Blamed[]>();
  const blamedOnly = blamed.filter(
    (item) => item.neighbours > 0 && item.lines.length > 0,
  );
  const parent = blamedOnly.map((_, at) => at);
  const root = (at: number): number =>
    parent[at] === at ? at : (parent[at] = root(parent[at]!));
  for (let a = 0; a < blamedOnly.length; a++) {
    for (let b = a + 1; b < blamedOnly.length; b++) {
      if (similarity(blamedOnly[a]!.lines, blamedOnly[b]!.lines) >= 0.5) {
        parent[root(a)] = root(b);
      }
    }
  }
  const byRoot = new Map<number, Blamed[]>();
  blamedOnly.forEach((item, at) =>
    byRoot.set(root(at), [...(byRoot.get(root(at)) ?? []), item]),
  );
  for (const items of byRoot.values()) {
    // The group's key: the lines every member's blame holds, else its commonest lines.
    const counts = new Map<string, number>();
    for (const item of items) {
      for (const line of item.lines)
        counts.set(line, (counts.get(line) ?? 0) + 1);
    }
    const all = [...counts].filter(([, n]) => n === items.length);
    const key = (
      all.length > 0 ? all : [...counts].sort((a, b) => b[1] - a[1]).slice(0, 5)
    )
      .map(([line]) => line)
      .sort()
      .join(" ");
    groups.set(key, [...(groups.get(key) ?? []), ...items]);
  }
  for (const item of blamed) {
    if (item.neighbours > 0 && item.lines.length > 0) continue;
    const key =
      item.neighbours === 0
        ? "(no passing neighbour)"
        : "(nothing only the failure runs)";
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  const ranked = [...groups].sort((a, b) => b[1].length - a[1].length);
  const lines = [
    `${blamed.length} failing pairs in ${Math.round((Date.now() - started) / 1000)}s, ${ranked.length} blame groups`,
  ];
  for (const [key, items] of ranked) {
    const forms = [...new Set(items.map((item) => item.markdown))];
    const configs = [
      ...new Set(
        items.map((item) =>
          typeof item.config === "number" ? "drawn" : item.config,
        ),
      ),
    ];
    lines.push(
      "",
      `## ${items.length} pairs, ${forms.length} forms (${configs.join(", ")})`,
      key.length > 600 ? `${key.slice(0, 600)} …` : key,
      forms
        .slice(0, 6)
        .map((form) => JSON.stringify(form))
        .join("  "),
    );
  }
  process.stdout.write(`${lines.join("\n")}\n`);
  if (out) fs.writeFileSync(out, JSON.stringify(blamed));
}

await main();
