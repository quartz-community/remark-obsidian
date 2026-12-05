import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The pull request's census, run locally before each batch of fixes, plus the forms check
 * (`forms.ts`). About seven minutes on 16 threads.
 *
 *   npm run census:quick [-- --keep <dir>]
 *
 * Runs the same ranges as `census.yml` on a pull request (grammar, mutant and pool 0-19,999,
 * structure 0-4,999), each against its committed baseline, and exits 1 if any seed or form is new.
 *
 * Why before each batch: round 13 pushed a batch whose rules reached too far, which only the full
 * census found, 75 minutes later (423 new seeds). Run at that commit, this finds 7 of them in the
 * pool range in 100 seconds. The forms check alone finds none: a minimal form is a failure, and
 * an over-wide rule breaks documents that passed. What the forms check adds is the other
 * direction, a fixed form failing again, and the count of forms fixed so far, in 18 seconds.
 */

const SPACES: readonly [generator: string, count: number, baseline: string][] =
  [
    ["grammar", 20000, "census-baseline.json"],
    ["mutant", 20000, "census-mutant-baseline.json"],
    ["structure", 5000, "census-structure-baseline.json"],
    ["pool", 20000, "census-pool-baseline.json"],
  ];

const here = path.dirname(fileURLToPath(import.meta.url));
const goldens = path.join(here, "..", "goldens");
const args = process.argv.slice(2);
const keepAt = args.indexOf("--keep");
const keep = keepAt === -1 ? undefined : args[keepAt + 1];
const root = keep ?? fs.mkdtempSync(path.join(os.tmpdir(), "census-quick-"));

let fresh = false;
for (const [generator, count, baseline] of SPACES) {
  const out = path.join(root, generator);
  const run = spawnSync(
    process.execPath,
    [
      ...process.execArgv,
      path.join(here, "census.ts"),
      "0",
      String(count),
      "--generator",
      generator,
      "--out",
      out,
      "--baseline",
      path.join(goldens, baseline),
    ],
    { stdio: ["ignore", "ignore", "ignore"] },
  );
  const report = fs.existsSync(path.join(out, "report.md"))
    ? fs.readFileSync(path.join(out, "report.md"), "utf8")
    : "";
  const against = report.split("\n").find((line) => line.startsWith("Against"));
  process.stdout.write(
    `${generator}: ${against ?? `no report (exit ${run.status})`}\n`,
  );
  if (run.status !== 0) fresh = true;
}

const forms = spawnSync(
  process.execPath,
  [...process.execArgv, path.join(here, "forms.ts")],
  { encoding: "utf8" },
);
process.stdout.write(`forms: ${forms.stdout}`);
if (forms.status !== 0) fresh = true;

if (keep) process.stdout.write(`reports in ${root}\n`);
else fs.rmSync(root, { recursive: true });
if (fresh) process.exitCode = 1;
