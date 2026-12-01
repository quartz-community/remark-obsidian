import fs from "node:fs";

import { GENERATORS } from "./mutate.js";

/**
 * What a seed space can write, measured: which characters and which character pairs its
 * documents hold. A failure needs its characters next to each other before any context can
 * matter, so a pair a generator never writes is a family its census cannot find, at any seed
 * count. This makes that blind region a list instead of an inference from cluster counts.
 *
 *   npx tsx --conditions=development test/parity/fuzz/coverage.ts <from> <count> \
 *     [--generators grammar,mutant] [--forms <file.json>]
 *
 * For each generator: distinct characters, the pairs it writes out of all pairs over a
 * reference alphabet (printable ASCII, tab, line feed, carriage return and four others), what a
 * backslash is ever followed by, and the pairs it writes that the first generator listed does
 * not. `--forms` takes a JSON list of strings, or of clusters holding `examples[].minimal` (a census
 * `clusters.json`) or `docs` (the bounded enumeration's), and counts the forms
 * whose every pair a generator writes: a form with a pair it never writes is out of its reach.
 */

const REFERENCE = [
  ...Array.from({ length: 95 }, (_, index) => String.fromCharCode(32 + index)),
  "\t",
  "\n",
  "\r",
  "é",
  "日",
  " ",
  "​",
];

function pairsOf(text: string): string[] {
  const characters = [...text];
  return characters.slice(1).map((c, index) => characters[index]! + c);
}

function show(text: string): string {
  return JSON.stringify(text).slice(1, -1);
}

/** Forms from a JSON list of strings or a census `clusters.json`. */
function formsFrom(file: string): string[] {
  const data = JSON.parse(fs.readFileSync(file, "utf8")) as unknown[];
  return data.flatMap((item) => {
    if (typeof item === "string") return [item];
    const cluster = item as {
      examples?: { minimal: string }[];
      docs?: string[];
    };
    return [
      ...(cluster.examples ?? []).map((example) => example.minimal),
      ...(cluster.docs ?? []),
    ];
  });
}

function main() {
  const args = process.argv.slice(2);
  const option = (name: string): string | undefined => {
    const at = args.indexOf(name);
    return at === -1 ? undefined : args.splice(at, 2)[1];
  };
  const names = (option("--generators") ?? "grammar,mutant").split(",");
  const formsFile = option("--forms");
  const from = Number(args[0]);
  const count = Number(args[1]);
  if (
    !Number.isInteger(from) ||
    !Number.isInteger(count) ||
    count <= 0 ||
    names.some((name) => !GENERATORS[name])
  ) {
    process.stderr.write(
      `usage: coverage <from> <count> [--generators ${Object.keys(GENERATORS).join(",")}] [--forms <file>]\n`,
    );
    process.exit(2);
  }

  const reference = new Set(
    REFERENCE.flatMap((a) => REFERENCE.map((b) => a + b)),
  );
  const seen = new Map<
    string,
    { characters: Set<string>; pairs: Set<string> }
  >();
  for (const name of names) {
    const generator = GENERATORS[name]!;
    const characters = new Set<string>();
    const pairs = new Set<string>();
    for (let seed = from; seed < from + count; seed++) {
      const text = generator(seed);
      for (const character of text) characters.add(character);
      for (const pair of pairsOf(text)) pairs.add(pair);
    }
    seen.set(name, { characters, pairs });
  }

  const lines = [`# Coverage: seeds ${from}-${from + count - 1}`, ""];
  lines.push(
    "| generator | characters | pairs | reference pairs |",
    "| --- | ---: | ---: | ---: |",
  );
  for (const [name, { characters, pairs }] of seen) {
    const covered = [...pairs].filter((pair) => reference.has(pair)).length;
    lines.push(
      `| ${name} | ${characters.size} | ${pairs.size} | ${covered} of ${reference.size} (${((100 * covered) / reference.size).toFixed(1)}%) |`,
    );
  }
  for (const [name, { pairs }] of seen) {
    const after = [...pairs]
      .filter((pair) => pair.startsWith("\\"))
      .map((pair) => pair.slice(1))
      .sort();
    lines.push(
      "",
      `${name}: a backslash is followed by ${after.length} characters: \`${show(after.join(""))}\``,
    );
  }
  const [first, ...rest] = names;
  for (const name of rest) {
    const extra = [...seen.get(name)!.pairs].filter(
      (pair) => !seen.get(first!)!.pairs.has(pair),
    );
    const missing = [...seen.get(first!)!.pairs].filter(
      (pair) => !seen.get(name)!.pairs.has(pair),
    );
    lines.push(
      "",
      `${name} writes ${extra.length} pairs ${first} never does, and misses ${missing.length} it writes.`,
    );
  }
  if (formsFile) {
    const forms = formsFrom(formsFile);
    lines.push(
      "",
      `Forms from \`${formsFile}\` (${forms.length}) whose every pair a generator writes:`,
      "",
    );
    for (const [name, { pairs }] of seen) {
      const reachable = forms.filter((form) =>
        pairsOf(form).every((pair) => pairs.has(pair)),
      ).length;
      lines.push(
        `- ${name}: ${reachable} (${((100 * reachable) / forms.length).toFixed(1)}%)`,
      );
    }
  }
  process.stdout.write(`${lines.join("\n")}\n`);
}

main();
