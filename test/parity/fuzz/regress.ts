import { spawn, execFileSync, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  CENSUS_CONFIGS,
  invariantViolations,
  optionsFor,
} from "./invariants.js";
import type { RemarkObsidianOptions } from "../../../src/index.js";
import { GENERATORS } from "./mutate.js";
import { candidates, finerCandidates, generalize } from "./shrink.js";

/**
 * Shrink a census seed that is NEW against a baseline commit, to the change that made it new.
 *
 *   npx tsx --conditions=development test/parity/fuzz/regress.ts --against <ref> \
 *     [--generator grammar|mutant|structure] <seed>...
 *
 * The census shrinks a failing seed to any form failing the same family, and a regression's seed
 * usually holds an older failure of that family beside the new one: of six new seeds on one
 * branch, four shrank to forms failing on the baseline too (AGENTS.md, "A new seed's minimal form
 * often names an OLD cause"). This shrinks differentially instead: a candidate is kept when it
 * fails the kind HERE and does not THERE. "There" is `<ref>` checked out in a temporary worktree,
 * asked through a child process running that checkout's own invariants.
 *
 * For each seed and configuration, the kinds it fails here and not there are shrunk one by one,
 * then generalized (`generalize`) under the same predicate. Run it from the checkout under test;
 * each candidate costs a parse on both sides, so it is for a census's few new seeds.
 */

interface Asker {
  ask(markdown: string, options: RemarkObsidianOptions): Promise<string[]>;
  close(): void;
}

/** The child: answer `{markdown, config}` lines with the violations `<worktree>` finds. */
async function serve(worktree: string) {
  const module = (await import(
    pathToFileURL(path.join(worktree, "test/parity/fuzz/invariants.ts")).href
  )) as typeof import("./invariants.js");
  const lines = readline.createInterface({ input: process.stdin });
  for await (const line of lines) {
    // The options themselves, resolved here: an older checkout has no `drawn` configuration.
    const { markdown, options } = JSON.parse(line) as {
      markdown: string;
      options: RemarkObsidianOptions;
    };
    let kinds: string[];
    try {
      kinds = await module.invariantViolations(markdown, options);
    } catch (error) {
      kinds = [`harness threw: ${String(error).slice(0, 80)}`];
    }
    process.stdout.write(`${JSON.stringify(kinds)}\n`);
  }
}

/** A child process answering for the baseline checkout, one question at a time. */
function baselineAsker(worktree: string): Asker {
  const child: ChildProcess = spawn(
    process.execPath,
    [...process.execArgv, fileURLToPath(import.meta.url), "--serve", worktree],
    { cwd: worktree, stdio: ["pipe", "pipe", "inherit"] },
  );
  const answers = readline.createInterface({ input: child.stdout! });
  const waiting: ((kinds: string[]) => void)[] = [];
  answers.on("line", (line) => waiting.shift()?.(JSON.parse(line) as string[]));
  return {
    ask(markdown, options) {
      return new Promise((resolve) => {
        waiting.push(resolve);
        child.stdin!.write(`${JSON.stringify({ markdown, options })}\n`);
      });
    },
    close() {
      child.stdin!.end();
    },
  };
}

const here = async (markdown: string, options: RemarkObsidianOptions) => {
  try {
    return await invariantViolations(markdown, options);
  } catch (error) {
    return [`harness threw: ${String(error).slice(0, 80)}`];
  }
};

/** Shrink `markdown`, which fails `kind` here and not there, keeping that difference. */
async function shrinkNew(
  markdown: string,
  options: RemarkObsidianOptions,
  kind: string,
  there: Asker,
): Promise<{ minimal: string; general: string }> {
  const fails = async (text: string) =>
    (await here(text, options)).includes(kind) &&
    !(await there.ask(text, options)).includes(kind);
  let form = markdown;
  for (const reductions of [candidates, finerCandidates]) {
    for (let shrunk = true, rounds = 0; shrunk && rounds < 400; rounds++) {
      shrunk = false;
      for (const candidate of reductions(form)) {
        if (await fails(candidate)) {
          form = candidate;
          shrunk = true;
          break;
        }
      }
    }
  }
  return { minimal: form, general: await generalize(form, fails) };
}

async function main() {
  const args = process.argv.slice(2);
  if (args[0] === "--serve") return serve(args[1]!);
  const option = (name: string): string | undefined => {
    const at = args.indexOf(name);
    return at === -1 ? undefined : args.splice(at, 2)[1];
  };
  const ref = option("--against");
  const generator = option("--generator") ?? "grammar";
  const seeds = args.map(Number);
  if (
    !ref ||
    !GENERATORS[generator] ||
    seeds.length === 0 ||
    seeds.some((seed) => !Number.isInteger(seed))
  ) {
    process.stderr.write(
      "usage: regress --against <ref> [--generator grammar|mutant|structure] <seed>...\n",
    );
    process.exitCode = 2;
    return;
  }

  const root = execFileSync("git", ["rev-parse", "--show-toplevel"], {
    encoding: "utf8",
  }).trim();
  const worktree = fs.mkdtempSync(path.join(os.tmpdir(), "regress-"));
  execFileSync("git", ["worktree", "add", "--detach", worktree, ref], {
    cwd: root,
    stdio: "ignore",
  });
  fs.symlinkSync(
    path.join(root, "node_modules"),
    path.join(worktree, "node_modules"),
  );
  const there = baselineAsker(worktree);
  const lines: string[] = [];
  try {
    for (const seed of seeds) {
      const markdown = GENERATORS[generator]!(seed);
      for (const config of CENSUS_CONFIGS) {
        const options = optionsFor(config, seed);
        const now = await here(markdown, options);
        const before = new Set(await there.ask(markdown, options));
        for (const kind of now.filter((k) => !before.has(k))) {
          const found = await shrinkNew(markdown, options, kind, there);
          lines.push(
            `${seed} ${config} ${kind}: ${JSON.stringify(found.minimal)} -> ${JSON.stringify(found.general)}`,
          );
        }
      }
    }
  } finally {
    there.close();
    execFileSync("git", ["worktree", "remove", "--force", worktree], {
      cwd: root,
      stdio: "ignore",
    });
  }
  process.stdout.write(`${lines.join("\n")}\n`);
}

await main();
