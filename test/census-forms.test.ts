import { createHash } from "node:crypto";
import fs from "node:fs";

import { describe, expect, it } from "vitest";

import { decidedFamily } from "./parity/fuzz/decided.js";
import {
  CONFIGS,
  drawnOptions,
  invariantViolations,
} from "./parity/fuzz/invariants.js";

/**
 * The forms corpus (`fuzz/forms.ts`): every minimal form the censuses shrank, with the pairs that
 * fail recorded in a baseline that names each by its line. The full check runs on pull requests
 * (`census.yml`) and in `npm run census:quick`; this holds the files to their shape, keeps the
 * corpus append-only, and re-checks a stride sample against the baseline on every push.
 */

type Form = [string, ...(string | number)[]];
const forms = JSON.parse(
  fs.readFileSync("test/parity/goldens/census-forms.json", "utf8"),
) as Form[];
const baseline = JSON.parse(
  fs.readFileSync("test/parity/goldens/census-forms-baseline.json", "utf8"),
) as Record<string, string[]>;

/** The corpus as first committed. Appending keeps this prefix; editing a line breaks it. */
const FIRST = 11_438;
const FIRST_DIGEST =
  "97144834292be3c6ad6e8342000478a30dcebe382cd0f313d4b11233b89fb5e7";

describe("census forms corpus", () => {
  it("holds each document once, under named configs or at most two drawn seeds", () => {
    expect(new Set(forms.map((form) => form[0])).size).toBe(forms.length);
    for (const [markdown, ...configs] of forms) {
      expect(typeof markdown).toBe("string");
      expect(configs.length).toBeGreaterThan(0);
      for (const config of configs) {
        if (typeof config === "number")
          expect(Number.isInteger(config)).toBe(true);
        else expect(Object.keys(CONFIGS)).toContain(config);
      }
      expect(
        configs.filter((c) => typeof c === "number").length,
      ).toBeLessThanOrEqual(2);
    }
  });

  it("is append-only: its first lines are the ones the baseline was written against", () => {
    const hash = createHash("sha256");
    for (const form of forms.slice(0, FIRST))
      hash.update(`${JSON.stringify(form)}\n`);
    expect(hash.digest("hex")).toBe(FIRST_DIGEST);
  });

  it("names only pairs the corpus holds", () => {
    for (const name of Object.keys(baseline)) {
      const [line, token] = name.split(" ") as [string, string];
      const form = forms[Number(line)];
      expect(form, name).toBeDefined();
      const config = token.startsWith("d") ? Number(token.slice(1)) : token;
      expect(form!.slice(1), name).toContain(config);
    }
  });

  it("agrees with the baseline on a stride sample", async () => {
    const pairs = forms.flatMap(([, ...configs], line) =>
      configs.map((config) => ({ line, config })),
    );
    const differ: string[] = [];
    for (let at = 0; at < pairs.length; at += 50) {
      const { line, config } = pairs[at]!;
      const name = `${line} ${typeof config === "number" ? `d${config}` : config}`;
      const options =
        typeof config === "number" ? drawnOptions(config) : CONFIGS[config]!;
      const kinds = [
        ...(await invariantViolations(forms[line]![0], options)),
      ].sort();
      if (JSON.stringify(kinds) !== JSON.stringify(baseline[name] ?? [])) {
        differ.push(
          `${name} ${JSON.stringify(forms[line]![0])}: ${kinds.join("; ")}`,
        );
      }
    }
    expect(differ).toEqual([]);
  }, 60_000);
});

describe("families left by decision (fuzz/decided.ts)", () => {
  const strict = CONFIGS.strict!;
  const legacy = CONFIGS.legacy!;
  const words = ["format: changes the words"];
  it.each([
    [">[!a] ==a\na\n===\n", words, strict, "callout title over lazy setext"],
    [
      "[a]:a\na\n-\n",
      ["span: SIBLINGS OVERLAP"],
      strict,
      "setext under a link definition (spec 215)",
    ],
    ["*_**_ *\n", words, legacy, "legacy nested emphasis stacks"],
    [
      ">>%%\n>a\na\n=\n",
      words,
      { ...strict, parseComments: false },
      "lazy comment in nested quotes, comments unparsed",
    ],
  ])("%j is %s's", (markdown, kinds, options, family) => {
    expect(decidedFamily(markdown, kinds, options)).toBe(family);
  });

  // Controls: each family's shape one step away, which stays open.
  it.each([
    ["> [!a] a\n> a\n> ===\n", words, strict], // not lazy
    ["[a]:a\na\n-\n", ["span: SIBLINGS OVERLAP"], legacy], // legacy
    ["*_**_ *\n", words, strict], // strict
    ["*a*[b]_c_\n", words, legacy], // a construct besides attention
    [">>%%\n>a\na\n=\n", words, strict], // comments parsed
  ])("%j stays open", (markdown, kinds, options) => {
    expect(decidedFamily(markdown, kinds, options)).toBeUndefined();
  });
});
