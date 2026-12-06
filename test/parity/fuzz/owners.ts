import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import type { RemarkObsidianOptions } from "../../../src/index.js";
import { decidedFamily } from "./decided.js";
import { drawnOptions, invariantViolations, optionsFor } from "./invariants.js";

/**
 * Which pass owns a failing form: each pass call site in `src/index.ts` switched off alone, and
 * the forms that then stop failing their kind are that pass's.
 *
 *   node --import tsx --conditions=development test/parity/fuzz/owners.ts \
 *     [--workers <n>] [--all] [--only <names.json>] [--sites <regex>] [--out <file>]
 *
 * `blame.ts` groups forms by the source lines a failing variant runs. After checked writing, what
 * is left is mostly `strict` parse questions, and for those the sharper key is the pass that makes
 * the tree no text spells -- AGENTS.md's "patch one call site to `if (false)`, read what moved",
 * done for every site and every open failing pair of the forms corpus at once.
 *
 * Each site is switched off in a copy of `src/index.ts` beside it (`0 && pass(...)`), and a
 * child process loads the copy in its place through a resolve hook, so the source is never
 * edited. A first child runs the unmodified file: every pair must fail there (the control), and
 * its violations are what a site's are compared with. A site OWNS a pair when, switched off, the
 * pair no longer fails its kind; CLEANLY when it fails nothing it did not fail before. Pairs are
 * grouped by their set of clean owners, then by their set of owners; a pair no site owns is the
 * writer's or a micromark construct's.
 */

type Form = [markdown: string, ...configs: (string | number)[]];
interface Job {
  name: string;
  markdown: string;
  config: string | number;
  kind: string;
}
interface Site {
  /** 1-based line in `src/index.ts`. */
  line: number;
  name: string;
}

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..", "..", "..");
const goldens = path.join(here, "..", "goldens");
const INDEX = path.join(root, "src", "index.ts");
const CALL = /^(\s*(?:if \([^)]*\) )?)([a-zA-Z]+Transform)\(/u;

function optionsOf(config: string | number): RemarkObsidianOptions {
  return typeof config === "number"
    ? drawnOptions(config)
    : optionsFor(config, 0);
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
    jobs.push({ name, markdown, config, kind: kinds[0]! });
  }
  return jobs;
}

/** Every statement in `src/index.ts` that calls a pass. */
function sitesOf(source: string, filter?: RegExp): Site[] {
  const sites: Site[] = [];
  source.split("\n").forEach((text, at) => {
    const match = CALL.exec(text);
    if (!match || text.includes("function ")) return;
    if (filter && !filter.test(match[2]!)) return;
    sites.push({ line: at + 1, name: match[2]! });
  });
  return sites;
}

/** `src/index.ts` with one site's call short-circuited. */
function variantOf(source: string, site: Site): string {
  const lines = source.split("\n");
  lines[site.line - 1] = lines[site.line - 1]!.replace(
    CALL,
    (_all, lead: string, name: string) => `${lead}0 && ${name}(`,
  );
  return lines.join("\n");
}

/** The child: every job's violations, with `src/index.ts` resolved to the variant given. */
async function serve(input: string, output: string) {
  const jobs = JSON.parse(fs.readFileSync(input, "utf8")) as Job[];
  const out: string[][] = [];
  for (const job of jobs) {
    out.push(
      await invariantViolations(job.markdown, optionsOf(job.config)).catch(
        (error: unknown) => [`threw: ${String(error).slice(0, 80)}`],
      ),
    );
  }
  fs.writeFileSync(output, JSON.stringify(out));
}

const HOOK = `let target;
export function initialize(data) { target = data.target; }
export async function resolve(specifier, context, next) {
  const resolved = await next(specifier, context);
  if (target && resolved.url.endsWith("/src/index.ts")) return { ...resolved, url: target };
  return resolved;
}
`;

const REGISTER = (hook: string) => `import { register } from "node:module";
register(${JSON.stringify(hook)}, { data: { target: process.env.OWNERS_TARGET || "" } });
`;

async function main() {
  const args = process.argv.slice(2);
  if (args[0] === "--serve") return serve(args[1]!, args[2]!);
  const option = (name: string): string | undefined => {
    const at = args.indexOf(name);
    return at === -1 ? undefined : args.splice(at, 2)[1];
  };
  const workers = Number(option("--workers") ?? os.availableParallelism());
  const out = option("--out");
  const onlyFile = option("--only");
  const siteFilter = option("--sites");
  const only = onlyFile
    ? new Set(JSON.parse(fs.readFileSync(onlyFile, "utf8")) as string[])
    : undefined;
  const jobs = jobsOf(args.includes("--all"), only);
  const source = fs.readFileSync(INDEX, "utf8");
  const sites = sitesOf(
    source,
    siteFilter ? new RegExp(siteFilter, "u") : undefined,
  );

  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "owners-"));
  const hook = path.join(scratch, "hook.mjs");
  const register = path.join(scratch, "register.mjs");
  fs.writeFileSync(hook, HOOK);
  fs.writeFileSync(register, REGISTER(pathToFileURL(hook).href));
  const input = path.join(scratch, "jobs.json");
  fs.writeFileSync(input, JSON.stringify(jobs));
  const script = fileURLToPath(import.meta.url);
  const started = Date.now();

  // Variants sit beside `src/index.ts`, so its relative imports resolve; removed afterwards.
  const variants: string[] = [];
  const results: (string[][] | undefined)[] = [];
  try {
    const tasks = [undefined, ...sites].map((site, at) => {
      let target = "";
      if (site) {
        const file = path.join(root, "src", `index.__owner_${at}.ts`);
        fs.writeFileSync(file, variantOf(source, site));
        variants.push(file);
        target = pathToFileURL(file).href;
      }
      return { at, target };
    });
    let next = 0;
    await Promise.all(
      Array.from({ length: Math.min(workers, tasks.length) }, async () => {
        while (next < tasks.length) {
          const task = tasks[next++]!;
          const output = path.join(scratch, `${task.at}.json`);
          await new Promise<void>((resolve, reject) => {
            const child = spawn(
              process.execPath,
              [
                ...process.execArgv,
                "--import",
                register,
                script,
                "--serve",
                input,
                output,
              ],
              {
                stdio: ["ignore", "ignore", "inherit"],
                env: { ...process.env, OWNERS_TARGET: task.target },
              },
            );
            child.on("exit", (code) =>
              code === 0
                ? resolve()
                : reject(new Error(`site ${task.at} exited ${code}`)),
            );
          });
          results[task.at] = JSON.parse(
            fs.readFileSync(output, "utf8"),
          ) as string[][];
        }
      }),
    );
  } finally {
    for (const file of variants) fs.rmSync(file, { force: true });
    fs.rmSync(scratch, { recursive: true, force: true });
  }

  const base = results[0]!;
  const reproduced = jobs.filter((job, at) =>
    base[at]!.includes(job.kind),
  ).length;
  const owned = jobs.map((job, at) => {
    const owners: string[] = [];
    const clean: string[] = [];
    sites.forEach((site, index) => {
      const kinds = results[index + 1]![at]!;
      if (!base[at]!.includes(job.kind) || kinds.includes(job.kind)) return;
      const label = `${site.name}:${site.line}`;
      owners.push(label);
      if (kinds.every((kind) => base[at]!.includes(kind))) clean.push(label);
    });
    return { ...job, owners, clean };
  });

  const groups = new Map<string, typeof owned>();
  for (const item of owned) {
    const key = item.clean.length
      ? item.clean.join(" + ")
      : item.owners.length
        ? `(not cleanly) ${item.owners.join(" + ")}`
        : "(no pass: writer or construct)";
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  const sorted = [...groups].sort((a, b) => b[1].length - a[1].length);

  const lines = [
    `${jobs.length} pairs, ${sites.length} sites, ${Math.round((Date.now() - started) / 1000)} s; ` +
      `the unmodified file reproduces ${reproduced} of ${jobs.length}.`,
    "",
  ];
  for (const [key, items] of sorted) {
    const configs = new Map<string, number>();
    for (const item of items) {
      const config = typeof item.config === "number" ? "drawn" : item.config;
      configs.set(config, (configs.get(config) ?? 0) + 1);
    }
    lines.push(
      `${String(items.length).padStart(4)}  ${key}`,
      `      ${[...configs].map(([c, n]) => `${c} ${n}`).join(", ")}; kinds: ${[
        ...new Set(items.map((item) => item.kind)),
      ]
        .slice(0, 3)
        .join(" | ")}`,
      ...items
        .slice(0, 3)
        .map(
          (item) => `      ${JSON.stringify(item.markdown)} (${item.config})`,
        ),
    );
  }
  process.stdout.write(`${lines.join("\n")}\n`);
  if (out) fs.writeFileSync(out, JSON.stringify(owned, null, 1));
}

await main();
