import fs from "node:fs";
import path from "node:path";

import { applyTextTransform, parseOurs } from "../chain.js";
import { computeOurs } from "../normalize.js";
import { askRawSync } from "../probe-channel.js";
import { COMPUTE_KEYS } from "../types.js";
import type { ComputedMeta } from "../types.js";
import { candidates, finerCandidates } from "./shrink.js";
import { GENERATORS } from "./mutate.js";

/**
 * The positioned oracle on generated documents: Obsidian's `metadataCache`, asked live, against
 * `computeOurs` under `legacy`.
 *
 *   npx tsx --conditions=development test/parity/fuzz/live-diff.ts <from> <count> \
 *     [--generator grammar|mutant|structure] [--out <dir>]
 *
 * Needs Obsidian running with `test-vault` and `parity-probe` (`obsidian-live start`). The
 * documents travel through the probe's file channel (`probe-channel.ts`): a request file in, a
 * response file out, no `obsidian eval` argument and so no size ceiling. A batch of 2,000
 * documents is about four seconds.
 *
 * `sweep.ts` asks the recorder, which renders every document in a Reading View, for the grammar's
 * documents. This asks only the cache, the oracle `compute.test.ts` holds the recorded cases to,
 * which makes it cheap enough for every seed space and for shrinking: each round pools every
 * failing document's candidates into one exchange.
 *
 * A document diverges on the keys `compute.test.ts` compares, under whichever of the two legacy
 * profiles diverges on fewer. It is shrunk while it diverges on the SAME keys, then grouped by
 * those keys and its minimal form.
 */

const PROFILES = ["quartz-default", "all-features"] as const;

/** The zero-length `text`/`element` sections of the rendered footnote list (`compute.test.ts`). */
const ZERO_LENGTH = /^(?:text|element)@(\d+):(\d+)-(\d+):(\d+)$/u;

type Raw = Record<string, any>;

/** The cache's answer as `oracle.e2e.ts`'s `computeOf` projects it, character for character. */
export function computedOf(answer: Raw): ComputedMeta {
  const at = (point: any) => `${point?.line ?? 0}:${point?.col ?? 0}`;
  const span = (position: any) => `${at(position?.start)}-${at(position?.end)}`;
  const reference = (l: any) =>
    `${l.original}=>${l.link}|${l.displayText}@${span(l.position)}`;
  return {
    referenceLinks: (answer?.referenceLinks ?? []).map(
      (l: any) => `${l.link}@${span(l.position)}`,
    ),
    footnotes: (answer?.footnotes ?? []).map(
      (f: any) => `${f.id}@${span(f.position)}`,
    ),
    footnoteRefs: (answer?.footnoteRefs ?? []).map(
      (f: any) => `${f.id}@${at(f.position?.start)}`,
    ),
    headings: (answer?.headings ?? []).map(
      (h: any) => `${h.level}:${h.heading}@${at(h.position?.start)}`,
    ),
    sections: (answer?.sections ?? []).map(
      (s: any) => `${s.type}@${span(s.position)}`,
    ),
    links: (answer?.links ?? []).map(reference),
    embeds: (answer?.embeds ?? []).map(reference),
    tags: (answer?.tags ?? []).map((t: any) => `${t.tag}@${span(t.position)}`),
    listItems: (answer?.listItems ?? []).map(
      (i: any) =>
        `${i.task === undefined ? "-" : JSON.stringify(i.task)}|parent:${i.parent}@${span(i.position)}`,
    ),
    blocks: Object.values(answer?.blocks ?? {}).map(
      (b: any) => `${b.id}@${span(b.position)}`,
    ),
    frontmatter:
      answer?.frontmatter === undefined
        ? undefined
        : JSON.stringify(answer.frontmatter),
    frontmatterPosition: answer?.frontmatterPosition
      ? span(answer.frontmatterPosition)
      : undefined,
    frontmatterLinks: (answer?.frontmatterLinks ?? []).map(
      (l: any) => `${l.key}:${l.original}=>${l.link}|${l.displayText}`,
    ),
  };
}

/** Which keys diverge, under the better of the two profiles; as `compute.test.ts` decides. */
export function divergedKeys(markdown: string, want: ComputedMeta): string[] {
  let fewest: string[] | undefined;
  for (const profile of PROFILES) {
    let ours: ComputedMeta;
    try {
      ours = computeOurs(
        parseOurs(markdown, profile),
        applyTextTransform(markdown),
      );
    } catch (error) {
      return [`threw: ${String((error as Error).message).slice(0, 60)}`];
    }
    const diverged = COMPUTE_KEYS.filter((key) => {
      const theirs = want[key as keyof ComputedMeta];
      const expected =
        key === "sections" && Array.isArray(theirs)
          ? (theirs as string[]).filter((entry) => {
              const match = ZERO_LENGTH.exec(entry);
              return !(match && match[1] === match[3] && match[2] === match[4]);
            })
          : key === "blocks" && Array.isArray(theirs)
            ? (theirs as string[]).map((entry) => phantomBlock(entry, ours))
            : (key === "footnoteRefs" ||
                  key === "tags" ||
                  key === "links" ||
                  key === "embeds") &&
                Array.isArray(theirs)
              ? (theirs as string[]).map((entry, index) =>
                  atCommentOpener(
                    entry,
                    (ours[key] as string[] | undefined)?.[index],
                    markdown,
                  ),
                )
              : key === "listItems" && Array.isArray(theirs)
                ? (theirs as string[]).map((entry, index) =>
                    unnestedUnderEmpty(
                      entry,
                      ours.listItems?.[index],
                      markdown,
                    ),
                  )
                : theirs;
      const nothing = (value: unknown) =>
        value === undefined || (Array.isArray(value) && value.length === 0);
      if (nothing(expected) && nothing(ours[key])) return false;
      return JSON.stringify(ours[key]) !== JSON.stringify(expected);
    });
    if (diverged.length === 0) return [];
    if (!fewest || diverged.length < fewest.length) fewest = [...diverged];
  }
  return fewest ?? [];
}

/**
 * A cache defect, set aside: a block identifier inside an inline footnote (`^[^a]`) is reported
 * at a zero-length span past the text (`a@1:0-1:0`), a span no source holds. The name is the
 * cache's answer; where our block of that name exists, it stands for the entry.
 */
function phantomBlock(entry: string, ours: ComputedMeta): string {
  const match = /^(.*)@(\d+):(\d+)-(\d+):(\d+)$/u.exec(entry);
  if (!match || match[2] !== match[4] || match[3] !== match[5]) return entry;
  return (
    (ours.blocks ?? []).find((block) => block.startsWith(`${match[1]}@`)) ??
    entry
  );
}

/**
 * A third cache defect AGENTS.md records: after an unclosed `%%` on its line, the cache places a
 * reference, link or tag two characters early, the opener's length, its `original` shifted with
 * it (`%%[[b]]` gives `%%[[b@0:0-0:5`, `%%ab [[a]]` gives `b [[a@0:3-0:8`, `%% [^1]` gives
 * `1@0:1`; asked of 1.15.0). Where ours is the same entry two columns on, after a `%%` on that
 * line, it stands for the cache's.
 */
function atCommentOpener(
  entry: string,
  mine: string | undefined,
  markdown: string,
): string {
  if (mine === undefined) return entry;
  const at = /@(\d+):(\d+)/u.exec(entry);
  const ours = /@(\d+):(\d+)/u.exec(mine);
  if (!at || !ours || at[1] !== ours[1]) return entry;
  if (Number(ours[2]) !== Number(at[2]) + 2) return entry;
  const line = markdown.split(/\r\n|\r|\n/u)[Number(at[1])] ?? "";
  return line.slice(0, Number(ours[2])).includes("%%") ? mine : entry;
}

/**
 * The other cache defect AGENTS.md records: an item under an EMPTY item (`-` / `·-`) is nested in
 * Obsidian's rendering, as in ours, while its cache reports a root list. Where the spans agree and
 * our parent's line holds only a marker, our entry stands for the cache's.
 */
function unnestedUnderEmpty(
  entry: string,
  ours: string | undefined,
  markdown: string,
): string {
  const theirs = /^(.*)\|parent:(-?\d+)@(.*)$/u.exec(entry);
  const mine = ours ? /^(.*)\|parent:(-?\d+)@(.*)$/u.exec(ours) : null;
  if (!theirs || !mine || theirs[1] !== mine[1] || theirs[3] !== mine[3])
    return entry;
  const parent = Number(mine[2]);
  if (Number(theirs[2]) >= 0 || parent < 0) return entry;
  const line = markdown.split(/\r\n|\r|\n/u)[parent] ?? "";
  return /^[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]*$/u.test(line) ? ours! : entry;
}

/** Ask the live cache for many documents in batches; `null` where Obsidian declined. */
function askMany(markdowns: readonly string[]): (ComputedMeta | null)[] {
  const out: (ComputedMeta | null)[] = [];
  const BATCH = 2000;
  for (let at = 0; at < markdowns.length; at += BATCH) {
    for (const raw of askRawSync(markdowns.slice(at, at + BATCH))) {
      out.push(raw === null ? null : computedOf(raw as Raw));
    }
  }
  return out;
}

/** Each document's diverging keys, joined; `""` where it agrees, `undefined` where not asked. */
function signatures(markdowns: readonly string[]): (string | undefined)[] {
  return askMany(markdowns).map((want, index) =>
    want === null ? undefined : divergedKeys(markdowns[index]!, want).join(","),
  );
}

/**
 * Shrink every failing document at once while it diverges on the same keys: each round pools
 * every document's reductions into one exchange, coarse ones (`candidates`) until none holds,
 * then reductions inside a line (`finerCandidates`).
 */
export function shrinkLive(
  failing: ReadonlyMap<string, { markdown: string; keys: string }>,
  rounds = 60,
  perDocument = 400,
): Map<string, string> {
  const current = new Map(
    [...failing].map(([id, { markdown }]) => [id, markdown]),
  );
  const fine = new Set<string>();
  const done = new Set<string>();
  for (let round = 1; round <= rounds; round++) {
    const batch: Array<{ owner: string; markdown: string }> = [];
    for (const [owner, markdown] of current) {
      if (done.has(owner)) continue;
      const reductions = (fine.has(owner) ? finerCandidates : candidates)(
        markdown,
      ).slice(0, perDocument);
      for (const candidate of reductions)
        batch.push({ owner, markdown: candidate });
    }
    if (batch.length === 0) break;
    const signed = signatures(batch.map((entry) => entry.markdown));
    const taken = new Set<string>();
    for (const [index, entry] of batch.entries()) {
      if (taken.has(entry.owner)) continue;
      if (signed[index] !== failing.get(entry.owner)!.keys) continue;
      current.set(entry.owner, entry.markdown);
      taken.add(entry.owner);
    }
    for (const owner of current.keys()) {
      if (taken.has(owner) || done.has(owner)) continue;
      if (fine.has(owner)) done.add(owner);
      else fine.add(owner);
    }
    process.stderr.write(
      `  round ${round}: ${taken.size} shrank, ${current.size - done.size} left\n`,
    );
  }
  return current;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const option = (name: string): string | undefined => {
    const at = args.indexOf(name);
    if (at === -1) return undefined;
    const value = args[at + 1];
    args.splice(at, 2);
    return value;
  };
  const generatorName = option("--generator") ?? "structure";
  const out = option("--out");
  const from = Number(args[0]);
  const count = Number(args[1] ?? "1000");
  const generator = GENERATORS[generatorName];
  if (!generator || !Number.isInteger(from) || !Number.isInteger(count)) {
    process.stderr.write(
      "usage: live-diff <from> <count> [--generator grammar|mutant|structure] [--out <dir>]\n",
    );
    process.exit(2);
  }

  const seeds = Array.from({ length: count }, (_, index) => from + index);
  const documents = seeds.map((seed) => generator(seed));
  process.stderr.write(`asking ${count} ${generatorName} documents\n`);
  const signed = signatures(documents);
  const failing = new Map<string, { markdown: string; keys: string }>();
  let declined = 0;
  for (const [index, keys] of signed.entries()) {
    if (keys === undefined) declined += 1;
    else if (keys !== "")
      failing.set(String(seeds[index]), { markdown: documents[index]!, keys });
  }
  process.stderr.write(
    `${count - failing.size - declined}/${count} agree, ${failing.size} diverge` +
      (declined > 0 ? `, ${declined} declined by Obsidian` : "") +
      "\n",
  );

  const minimal = shrinkLive(failing);
  const groups = new Map<
    string,
    { keys: string; form: string; seeds: string[] }
  >();
  for (const [seed, form] of minimal) {
    const keys = failing.get(seed)!.keys;
    const key = `${keys}\u0000${form}`;
    const group = groups.get(key) ?? { keys, form, seeds: [] };
    group.seeds.push(seed);
    groups.set(key, group);
  }
  const sorted = [...groups.values()].sort(
    (a, b) => b.seeds.length - a.seeds.length || a.form.length - b.form.length,
  );
  const lines = [
    `# Live differential: ${generatorName} seeds ${from}-${from + count - 1}`,
    "",
    `${failing.size} of ${count} diverge from Obsidian's cache (legacy), ${sorted.length} minimal forms.`,
    "",
    "| seeds | keys | minimal form | first seeds |",
    "| ---: | --- | --- | --- |",
    ...sorted.map(
      (group) =>
        `| ${group.seeds.length} | ${group.keys} | \`${JSON.stringify(
          group.form,
        )
          .replace(
            /[^\x20-\x7e]/gu,
            (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`,
          )
          .replace(/\|/gu, "\\|")}\` | ${group.seeds.slice(0, 5).join(", ")} |`,
    ),
  ];
  process.stdout.write(`${lines.join("\n")}\n`);
  if (out) {
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(path.join(out, "report.md"), `${lines.join("\n")}\n`);
    fs.writeFileSync(
      path.join(out, "forms.json"),
      JSON.stringify(sorted, null, 1),
    );
  }
}

if (process.argv[1]?.endsWith("live-diff.ts")) await main();
