import fs from "node:fs";

import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import type { Node, Parent } from "unist";

import remarkObsidian from "../../../src/index.js";
import { GENERATORS } from "./mutate.js";

/**
 * What a seed space can write, measured: which characters and which character pairs its
 * documents hold. A failure needs its characters next to each other before any context can
 * matter, so a pair a generator never writes is a family its census cannot find, at any seed
 * count. This makes that blind region a list instead of an inference from cluster counts.
 *
 *   npx tsx --conditions=development test/parity/fuzz/coverage.ts <from> <count> \
 *     [--generators grammar,mutant] [--forms <file.json>] [--structure]
 *
 * For each generator: distinct characters, the pairs it writes out of all pairs over a
 * reference alphabet (printable ASCII, tab, line feed, carriage return and four others), what a
 * backslash is ever followed by, and the pairs it writes that the first generator listed does
 * not. `--forms` takes a JSON list of strings, or of clusters holding `examples[].minimal` (a census
 * `clusters.json`) or `docs` (the bounded enumeration's), and counts the forms
 * whose every pair a generator writes: a form with a pair it never writes is out of its reach.
 *
 * `--structure` measures what pairs cannot: the container paths the PARSED documents hold, under
 * `legacy` and `strict`. A path is the chain of containers from the root to a block that is not
 * one (`listItem>blockquote>footnoteDefinition>code`); the deepest chain and the paths no other
 * generator listed reaches are reported. It parses every document twice, so give it fewer seeds.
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

const CONTAINERS = new Set([
  "blockquote",
  "callout",
  "listItem",
  "footnoteDefinition",
]);

/** Every container path from the root to a non-container block, by node type. */
function pathsOf(tree: Node, into: Set<string>): number {
  let deepest = 0;
  const walk = (node: Node, chain: string[]) => {
    for (const child of (node as Parent).children ?? []) {
      if (child.type === "list" || child.type === "calloutTitle") {
        walk(child, chain);
      } else if (CONTAINERS.has(child.type)) {
        walk(child, [...chain, child.type]);
      } else {
        into.add([...chain, child.type].join(">"));
        deepest = Math.max(deepest, chain.length);
      }
    }
  };
  walk(tree, []);
  return deepest;
}

function structureOf(name: string, from: number, count: number) {
  const generator = GENERATORS[name]!;
  const result = new Map<string, { paths: Set<string>; depths: number[] }>();
  for (const preset of ["legacy", "strict"] as const) {
    const parser = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, { preset });
    const paths = new Set<string>();
    const depths: number[] = [];
    for (let seed = from; seed < from + count; seed++) {
      const text = generator(seed);
      try {
        const depth = pathsOf(parser.runSync(parser.parse(text), text), paths);
        depths[depth] = (depths[depth] ?? 0) + 1;
      } catch {
        // A parse that throws is the census's to report.
      }
    }
    result.set(preset, { paths, depths });
  }
  return result;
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
  const structure = args.includes("--structure");
  if (structure) args.splice(args.indexOf("--structure"), 1);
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
  if (structure) {
    const measured = new Map(
      names.map((name) => [name, structureOf(name, from, count)]),
    );
    lines.push(
      "",
      "| generator | preset | container paths | deepest | documents 3+ deep |",
      "| --- | --- | ---: | ---: | ---: |",
    );
    for (const [name, presets] of measured) {
      for (const [preset, { paths, depths }] of presets) {
        const deep = depths.slice(3).reduce((a, b) => a + (b ?? 0), 0);
        lines.push(
          `| ${name} | ${preset} | ${paths.size} | ${depths.length - 1} | ${deep} |`,
        );
      }
    }
    for (const [name, presets] of measured) {
      for (const [preset, { paths }] of presets) {
        const others = new Set(
          [...measured]
            .filter(([other]) => other !== name)
            .flatMap(([, p]) => [...p.get(preset)!.paths]),
        );
        const only = [...paths].filter((path) => !others.has(path));
        lines.push(
          "",
          `${name} (${preset}) reaches ${only.length} paths no other listed generator does.`,
        );
      }
    }
  }
  process.stdout.write(`${lines.join("\n")}\n`);
}

main();
