import { compareCase } from "../compare.js";
import { recordBatch } from "./record.js";
import { asNoteFile, SELF_EMBED } from "./self-embed.js";
import { generate } from "./generate.js";

/**
 * Every way of making a document smaller, largest reduction first.
 *
 * Deleting a block, deleting a line, halving a line. Halving matters: it finds
 * the offending span of a long line in logarithmically many rounds, where
 * deleting one character at a time would take hundreds.
 */
export function candidates(markdown: string): string[] {
  const out = new Set<string>();
  const blocks = markdown.split("\n\n");
  const lines = markdown.replace(/\n$/u, "").split("\n");

  if (blocks.length > 1) {
    for (let i = 0; i < blocks.length; i++) {
      out.add(blocks.filter((_, j) => j !== i).join("\n\n"));
    }
  }
  for (let i = 0; i < lines.length; i++) {
    out.add(lines.filter((_, j) => j !== i).join("\n"));
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.length < 8) continue;
    const half = Math.floor(line.length / 2);
    for (const shorter of [line.slice(0, half), line.slice(half)]) {
      out.add(lines.map((l, j) => (j === i ? shorter : l)).join("\n"));
    }
  }

  return (
    [...out]
      .map((text) => (text.endsWith("\n") ? text : `${text}\n`))
      // A cut can split an emoji's surrogate pair, and one lone surrogate fails the whole batch's
      // recording (`asNoteFile`): the nightly run 49338848524 lost its finding to it, halving
      // `==🟣&nbsp;==`'s line.
      .map(asNoteFile)
      .filter((text) => text.trim() !== "" && text.length < markdown.length)
      .sort((a, b) => a.length - b.length)
  );
}

/**
 * `candidates`, plus reductions inside a line: delete a word, a punctuation character or any one
 * character, or shorten a word to `a`. For a form `candidates` has already shrunk, where lines
 * are short and every line matters. Without it a census form kept whatever shared its line with
 * the cause, and its cluster key, the node types formatting loses or gains, kept those too:
 * re-shrunk this way, a million-seed census's 76 + 177 clusters became 43 + 122, and 75 of its
 * 139 one-seed clusters fell into clusters holding more seeds.
 */
export function finerCandidates(markdown: string): string[] {
  const out = new Set(candidates(markdown));
  const body = markdown.replace(/\n$/u, "");
  const cut = (at: number, length: number, insert = "") =>
    body.slice(0, at) + insert + body.slice(at + length);
  for (const match of body.matchAll(/[A-Za-z0-9]+|[^\sA-Za-z0-9]/gu)) {
    out.add(cut(match.index, match[0].length));
    if (match[0].length > 1 && /^[A-Za-z]/u.test(match[0])) {
      out.add(cut(match.index, match[0].length, "a"));
    }
  }
  for (let at = 0; at < body.length; at++) out.add(cut(at, 1));
  return (
    [...out]
      .map((text) => (text.endsWith("\n") ? text : `${text}\n`))
      // A cut can split an emoji's surrogate pair, and one lone surrogate fails the whole batch's
      // recording (`asNoteFile`): the nightly run 49338848524 lost its finding to it, halving
      // `==🟣&nbsp;==`'s line.
      .map(asNoteFile)
      .filter((text) => text.trim() !== "" && text.length < markdown.length)
      .sort((a, b) => a.length - b.length)
  );
}

/**
 * A violation's family: a span kind without the node types it names (`span: end PAST source`),
 * a harness error without its message, any other kind as it is. One cause names many span kinds
 * -- `---` / `\r-` broke the spans of a list, its item, a paragraph, a heading, a link, a
 * highlight and a wikilink -- and shrinking and keying each kind apart made one cluster of each.
 */
export function familyOf(kind: string): string {
  if (kind.startsWith("harness threw")) return "harness threw";
  const span = /^(span: [^:]+)(?::|$)/u.exec(kind);
  return span ? span[1]! : kind;
}

/**
 * Replace every character that can be `a` with `a`, shrink what that makes deletable, and repeat.
 *
 * A minimal form still carries whichever construct it needed: `---` / `\r-`, `---` / `\r[` and
 * `---` / `\r[]()` are one cause, each minimal. All three generalize to `---` / `\ra`. Over the
 * million-seed mutant census the cause the `\r` fix closed spread across 11 clusters; keyed by
 * family it took 3, and its forms generalized to 2. A form that generalizes to another's is
 * merged with it.
 */
export async function generalize(
  markdown: string,
  fails: (candidate: string) => Promise<boolean>,
): Promise<string> {
  let form = markdown;
  for (let changed = true, rounds = 0; changed && rounds < 50; rounds++) {
    changed = false;
    for (let at = 0; at < form.length; at++) {
      if (form[at] === "a" || form[at] === "\n") continue;
      const next = `${form.slice(0, at)}a${form.slice(at + 1)}`;
      if (await fails(next)) {
        form = next;
        changed = true;
      }
    }
    for (const candidate of finerCandidates(form)) {
      if (await fails(candidate)) {
        form = candidate;
        changed = true;
        break;
      }
    }
  }
  return form;
}

/**
 * Shrink many failing documents at once.
 *
 * Each round pools the candidates of every document still shrinking into a
 * single recording, so the clock scales with the number of rounds rather than
 * the number of failures: shrinking fifty documents costs about what
 * shrinking one did.
 *
 * It stops when a round finds nothing smaller, and the round cap is generous
 * because stopping early leaves compound documents behind -- a four-round cap
 * was still shrinking sixteen of twenty documents when it ran out, and those
 * unreduced leftovers are exactly what fails to deduplicate.
 *
 * This is what makes a wide sweep readable. Raw failures do not group — a
 * generated document carries six to eight constructs, so its feature
 * signature is nearly unique, and ninety-four failures came out as ninety
 * distinct "classes". Reduced to minimal form they collapse onto each other,
 * and the report becomes a list of causes rather than a list of seeds.
 */
export function shrinkAll(
  documents: ReadonlyMap<string, string>,
  options: { rounds?: number; perDocument?: number } = {},
): Map<string, string> {
  const rounds = options.rounds ?? 12;
  const perDocument = options.perDocument ?? 12;
  const current = new Map(documents);

  for (let round = 1; round <= rounds; round++) {
    const batch: Array<{ id: string; markdown: string; owner: string }> = [];
    for (const [owner, markdown] of current) {
      const reductions = candidates(markdown).slice(0, perDocument);
      for (const [index, candidate] of reductions.entries()) {
        batch.push({
          id: `fuzz/${owner.replace(/\W+/gu, "-")}-r${round}c${index}`,
          markdown: candidate,
          owner,
        });
      }
    }
    if (batch.length === 0) break;

    const { cases, mathTex } = recordBatch(
      batch.map(({ id, markdown }) => ({ id, markdown })),
    );

    const taken = new Set<string>();
    for (const entry of batch) {
      if (taken.has(entry.owner)) continue;
      const golden = cases[entry.id];
      // A reduction that embeds the note into itself fails for the recursion alone
      // (`self-embed.ts`), so it is never kept.
      if (!golden || SELF_EMBED.test(entry.markdown)) continue;
      if (compareCase(golden, mathTex).matched) continue;
      current.set(entry.owner, entry.markdown);
      taken.add(entry.owner);
    }
    process.stderr.write(
      `  round ${round}: ${taken.size} of ${current.size} shrank\n`,
    );
    if (taken.size === 0) break;
  }

  return current;
}

/** Single-seed shrinking, for looking at one failure by hand. */
if (process.argv[1]?.endsWith("shrink.ts")) {
  const seed = process.argv[2];
  if (!seed) {
    console.error("usage: shrink <seed>");
    process.exit(2);
  }
  const start = generate(Number(seed));
  console.log(`seed ${seed}, ${start.length} chars`);
  const result = shrinkAll(new Map([[`seed-${seed}`, start]]));
  console.log("\nminimal failing document:");
  console.log(JSON.stringify([...result.values()][0]));
}
