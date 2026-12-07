import type { Emphasis, Node, PhrasingContent, Strong } from "mdast";
import { defaultHandlers, type Options } from "mdast-util-to-markdown";
import { childrenOf, eachBelow } from "../walk.js";
import { markEmptyDeletes } from "./empty-delete-to-markdown.js";
import { removeTagEnds, restoreEdgeSpaces } from "./tag-to-markdown.js";

type Handle = typeof defaultHandlers.emphasis | typeof defaultHandlers.strong;
type Attention = (
  node: Emphasis | Strong,
  state: Parameters<typeof defaultHandlers.emphasis.attention>[1],
) => ReturnType<typeof defaultHandlers.emphasis.attention>;

/**
 * Each node's parent, recorded when the root is written: a handler is given its node's parent
 * but not that parent's, which the text writer needs to see what precedes an emphasis.
 */
export const parentOf = new WeakMap<Node, Node>();

/**
 * Walked on an explicit stack: the whole tree is walked here, including a comment's parsed body,
 * which the writer never descends into, so a frame per level overflowed first (about 3,000
 * levels). The `*` and `_` checks below stay recursive: they look only below attention the
 * writer is writing, whose own recursion spends more frames a level.
 */
function recordParents(root: Node): void {
  eachBelow(root, (node, parent) => {
    parentOf.set(node, parent);
  });
}

/** The sibling after `node`, by the parents recorded at the root. */
function nextOf(node: Node): Node | undefined {
  const siblings = (parentOf.get(node) as { children?: Node[] } | undefined)
    ?.children;
  return siblings?.[siblings.indexOf(node) + 1];
}

/**
 * Whether `node` is emphasis opening with emphasis or strong, which takes `_` under `legacy`.
 * Attention straight before it then keeps `*`: offered `_` first, `*em*_**strong**_` merged
 * into `_em__**strong**`, and the writer moved the second to `*`, which read as strong around
 * emphasis.
 */
function opensWithAttention(node: Node | undefined): boolean {
  const first = (node as { children?: Node[] } | undefined)?.children?.[0];
  return (
    node?.type === "emphasis" &&
    (first?.type === "emphasis" || first?.type === "strong")
  );
}

/** The last node an attention span's content ends in, through nested attention. */
function lastLeaf(node: Emphasis | Strong): PhrasingContent | undefined {
  let last = node.children.at(-1);
  while (last && (last.type === "emphasis" || last.type === "strong")) {
    last = last.children.at(-1);
  }
  return last;
}

/** Whether `node` is written ending in a `*`: text that ends in one, or `*`-delimited attention. */
function endsInStar(node: PhrasingContent | undefined): boolean {
  if (!node) return false;
  if (node.type === "text") return node.value.endsWith("*");
  return node.type === "emphasis" || node.type === "strong";
}

/** Nodes the writer writes verbatim, so a `*` in them stays bare. */
const RAW = new Set([
  "inlineMath",
  "math",
  "inlineCode",
  "code",
  "html",
  "comment",
  "wikilink",
  "footnoteReference",
]);

/**
 * Whether `node` holds a bare `*` once written, below its own markers: a verbatim construct with
 * one in it (`_$a*b$_`, `_![[*em*]]_`, `_[^*em*]_`), or emphasis or strong anywhere inside,
 * even within link text or a highlight (`_[*em*](u)_`, `_==*em*==_`). remark-parse 8 pairs an
 * outer `*` with it.
 */
/** Whether emphasis, strong or a highlight sits anywhere under `node`. */
function holdsAttentionOrHighlight(node: Node): boolean {
  return ((node as { children?: Node[] }).children ?? []).some(
    (child) =>
      child.type === "emphasis" ||
      child.type === "strong" ||
      child.type === "highlight" ||
      (!RAW.has(child.type) && holdsAttentionOrHighlight(child)),
  );
}

/**
 * Whether a `_` marker would not hold around `node`: something verbatim inside holds a `_`, the
 * content ends in one at any depth (`*==under_==*` closed on it, inside the highlight), or a
 * tag stands straight before it and would take the `_` as its own (`#a/b_***em***_`; 4 seeds of
 * a million-seed census). Under `strict`, also content starting with one at any depth
 * (`*==__under_==*`), which remark-parse 8 reads as written.
 */
function underscoreUnsafe(node: Emphasis | Strong, strict: boolean): boolean {
  if (rawHolds(node, "_")) return true;
  let last: Node | undefined = node.children.at(-1);
  while (last && !RAW.has(last.type)) {
    const inner: Node[] | undefined = (last as { children?: Node[] }).children;
    if (!inner?.length) break;
    last = inner.at(-1);
  }
  if (endsInUnderscore(last as PhrasingContent | undefined)) return true;
  let first: Node | undefined = node.children[0];
  while (strict && first && !RAW.has(first.type)) {
    const inner: Node[] | undefined = (first as { children?: Node[] }).children;
    if (!inner?.length) break;
    first = inner[0];
  }
  if (
    strict &&
    first?.type === "text" &&
    (first as unknown as { value: string }).value.startsWith("_")
  ) {
    return true;
  }
  const siblings = (parentOf.get(node) as { children?: Node[] } | undefined)
    ?.children;
  const before = siblings?.[siblings.indexOf(node) - 1];
  return before?.type === "tag";
}

/**
 * Whether `node` is text ending in `_`, which `_` cannot close after, as `*` cannot after `*`. Or
 * in `#`, which takes a closing `_` into a tag (`**a*#*` written `_*a*#_`: mutant census seeds).
 */
function endsInUnderscore(node: PhrasingContent | undefined): boolean {
  return node?.type === "text" && /[#_]$/u.test(node.value);
}

/** Whether a verbatim construct under `node` holds `marker`, which no escape can protect. */
function rawHolds(node: Node, marker: string): boolean {
  for (const child of (node as { children?: Node[] }).children ?? []) {
    const raw = verbatim(child);
    if (raw !== undefined) {
      if (raw.includes(marker)) return true;
      continue;
    }
    if (rawHolds(child, marker)) return true;
  }
  return false;
}

/**
 * The text a verbatim construct is written with, or `undefined` for anything else. An autolink
 * counts: written in angles, its `*` is no escape's (`_<a@*>_` was written `*<a@*>*`, which
 * paired the `*` inside: mutant census seeds).
 */
function verbatim(child: Node): string | undefined {
  if (RAW.has(child.type)) {
    const own = child as {
      value?: string;
      label?: string;
      path?: string;
      alias?: string;
    };
    return [own.value, own.label, own.path, own.alias].join("");
  }
  if (child.type !== "link") return undefined;
  const link = child as unknown as {
    url: string;
    children: Array<{ type: string; value?: string }>;
  };
  const only = link.children.length === 1 ? link.children[0] : undefined;
  return only?.type === "text" &&
    only.value !== undefined &&
    (link.url === only.value || link.url === `mailto:${only.value}`)
    ? only.value
    : undefined;
}

/**
 * Whether `node` is written with `*` whatever it holds (below): it ends in a tag, it is a strong
 * around emphasis alone, or emphasis around emphasis around strong. Attention before it cannot
 * leave it `_`: `_a_***a***` was written `*a****a***`.
 */
function pinnedToStar(node: Node): boolean {
  const children = (node as { children?: Node[] }).children ?? [];
  const only = children.length === 1 ? children[0] : undefined;
  if (lastLeaf(node as Emphasis)?.type === "tag") return true;
  if (node.type === "strong" && only?.type === "emphasis") return true;
  const inner = (only as { children?: Node[] } | undefined)?.children;
  return (
    node.type === "emphasis" &&
    only?.type === "emphasis" &&
    inner?.length === 1 &&
    inner[0]?.type === "strong"
  );
}

/** Whether a footnote reference under `node` has a label holding `marker`. */
function labelHolds(node: Node, marker: string): boolean {
  for (const child of (node as { children?: Node[] }).children ?? []) {
    if (child.type === "footnoteReference") {
      if (((child as { label?: string }).label ?? "").includes(marker)) {
        return true;
      }
      continue;
    }
    if (labelHolds(child, marker)) return true;
  }
  return false;
}

function holdsStar(node: Node): boolean {
  for (const child of (node as { children?: Node[] }).children ?? []) {
    if (child.type === "emphasis" || child.type === "strong") return true;
    const raw = verbatim(child);
    if (raw !== undefined) {
      if (raw.includes("*")) return true;
      // Written verbatim, so only its own text counts: a comment's parsed children are not
      // what is written (`*%%_under_%%*` took `_` from the emphasis inside, 12 seeds).
      continue;
    }
    if (holdsStar(child)) return true;
  }
  return false;
}

/**
 * Which marker emphasis and strong are written with, where the writer's CommonMark choice reads
 * back otherwise. Only the order of the markers changes: the writer still checks each pairing as
 * micromark would and moves on when one fails. Each case was found by `fuzz/invariant-sweep.ts`.
 *
 * - **A tag at the end** (both presets): a tag takes `_`, so `__#a/b__` lost its closer to the
 *   tag. Only `*` is offered.
 * - **`legacy`, emphasis ending in `*`:** remark-parse 8 does not close `*\*em\**`, so `_`
 *   comes first, also when nested attention ends it -- or starts it, since `***[^1]**…*`
 *   paired its opening run otherwise.
 * - **`legacy`, attention straight before more:** `*u***strong**` reads `*u` and a strong
 *   holding `*strong`; `_u_**strong**` reads as written.
 * - **`legacy`, a bare `*` inside:** `*[^*em*]*` closed on the label's `*`, and so did a formula,
 *   code, a wikilink or nested emphasis holding one -- about 280 seeds of the million-seed
 *   census.
 * - **`legacy`, emphasis alone in a strong:** remark-parse 8 reads `***x***` as exactly that,
 *   where CommonMark reads emphasis around strong and the writer chose `___*x*___`, which
 *   remark-parse 8 reads otherwise. Both are pinned to `*`.
 */
/**
 * Emphasis and strong whose marker preference the writer turns round, `*` first for `_` and
 * `_` first for `*`. Empty except while the checked writer tries a candidate
 * (`checked-writing.ts`): a run of adjacent attention needs each marker chosen against its
 * neighbours' (`**a**_]_**b**` needs `**` first so the emphasis can take `_`), which no rule per
 * node follows. Strikethrough and code in the set are spelled another way too
 * (`respelled-to-markdown.ts`).
 */
export const flippedAttention = new Set<Node>();

export function attentionToMarkdown(options: {
  readonly legacy: boolean;
  /** Holds the document's written text to its tree (`checked-writing.ts`). */
  readonly check?: (tree: Node, written: string) => string;
}): Options {
  /** Emphasis that is a strong's only child, written `***x***` under `legacy`. */
  const pinned = new WeakSet<Node>();
  /** Attention holding a `*` that is still offered `*` first, so attention inside avoids it. */
  const keptStar = new WeakSet<Node>();
  /** The nearest emphasis or strong `node` sits in, by the parents recorded at the root. */
  const nearestAttention = (node: Node): Node | undefined => {
    let up = parentOf.get(node);
    while (up && !isAttention(up)) up = parentOf.get(up);
    return up;
  };
  /** The marker each attention node was offered first, as it is written (left to right). */
  const firstMarker = new WeakMap<Node, string>();
  /** Whether attention would be offered `_` first for what it holds (below). */
  const wantsUnderscore = (node: Node | undefined): boolean =>
    node !== undefined &&
    isAttention(node) &&
    !pinnedToStar(node) &&
    ((node.type === "emphasis" &&
      endsInStar((node as Emphasis).children.at(-1))) ||
      (holdsStar(node) && !underscoreUnsafe(node as Emphasis, false)));
  /** Attention straight before more attention, marked when the root is written. */
  const beforeAttention = new WeakSet<Node>();
  const isAttention = (node: Node | undefined): boolean =>
    node?.type === "emphasis" || node?.type === "strong";
  const markAdjacent = (root: Node): void => {
    eachBelow(root, (node, parent, index) => {
      if (isAttention(node) && isAttention(childrenOf(parent)[index + 1])) {
        beforeAttention.add(node);
      }
    });
  };
  const wrap = <H extends Handle>(base: H): H => {
    const handle = ((...args: Parameters<H>) =>
      (base as (...a: Parameters<H>) => string)(...args)) as unknown as H;
    const own = handle as unknown as { peek: unknown; attention: Attention };
    own.peek = (base as unknown as { peek: unknown }).peek;
    own.attention = (node, state) => {
      let chosen = choose(node, state);
      // The checked writer's candidate: this node's preference turned round.
      if (flippedAttention.has(node)) {
        chosen = {
          ...chosen,
          markers: chosen.markers?.[0] === "_" ? ["*", "_"] : ["_", "*"],
        };
      }
      firstMarker.set(node, chosen.markers?.[0] ?? "*");
      return chosen;
    };
    const choose: Attention = (node, state) => {
      const result = (base as unknown as { attention: Attention }).attention(
        node,
        state,
      );
      // Straight after a tag, `_` would be the tag's: `#tag*_under_*` was written
      // `#tag_*under*_`, a tag named `tag_`.
      const siblings = (parentOf.get(node) as { children?: Node[] } | undefined)
        ?.children;
      if (siblings?.[siblings.indexOf(node) - 1]?.type === "tag") {
        return { ...result, markers: ["*"] };
      }
      if (lastLeaf(node)?.type === "tag") {
        // Emphasis whose only child is emphasis or strong takes `_` outside, or the `*` runs
        // merge: `*_#tag_*` came back `**#tag**`, and `_**#a/b**_` `***#a/b***`, which
        // remark-parse 8 reads as strong around emphasis (about 70 seeds of the million-seed
        // census, under "formatting keeps the tree"). Both read as written under both presets.
        const only = node.children.length === 1 ? node.children[0] : undefined;
        return {
          ...result,
          markers:
            node.type === "emphasis" && isAttention(only) ? ["_", "*"] : ["*"],
        };
      }
      if (!options.legacy) {
        // `strict`: emphasis holding emphasis or strong at any depth, or a highlight, takes `_`
        // outside. `*~~*em*~~*` and `*==\*\*strong==*` paired otherwise once strikethrough and
        // highlights were read (about 125 seeds of the million-seed census); `_~~*em*~~_` reads
        // as written. Not where a `_` inside, verbatim or at the end, would close it.
        if (
          node.type === "emphasis" &&
          holdsAttentionOrHighlight(node) &&
          !underscoreUnsafe(node, true)
        ) {
          return { ...result, markers: ["_", "*"] };
        }
        // And attention around a footnote reference whose label holds a `*`: a pass reads
        // `bareFootnoteRefs` labels after micromark, which paired the `*` (`_[^*]_` written
        // `*[^*]*`: about 25 mutant and grammar census seeds). A formula, code or a wikilink is
        // a construct to micromark, whose `*` pairs with nothing.
        if (labelHolds(node, "*") && !underscoreUnsafe(node, true)) {
          return { ...result, markers: ["_", "*"] };
        }
        // Attention opening or closing attention offered `*` takes `_`, or the runs merge:
        // `*_a__*`, whose outer emphasis cannot take `_`, was written `**a*\_*` (mutant census
        // seeds).
        const outer = nearestAttention(node);
        const around = (outer as { children?: Node[] } | undefined)?.children;
        if (
          node.type === "emphasis" &&
          outer?.type === "emphasis" &&
          firstMarker.get(outer) === "*" &&
          (around?.[0] === node || around?.at(-1) === node) &&
          !underscoreUnsafe(node, true)
        ) {
          return { ...result, markers: ["_", "*"] };
        }
        return result;
      }
      const only = node.children.length === 1 ? node.children[0] : undefined;
      // Attention inside it then takes `_` (below): `***u_a_***` was written `***u*a****`.
      if (pinned.has(node)) {
        keptStar.add(node);
        return { ...result, markers: ["*"] };
      }
      // Emphasis around emphasis that is itself around strong: the inner one takes `_` (below),
      // so this one takes `*`. Offered `_` first, the two `_` read as strong and the writer moved
      // the inner one to `*`, which wrote `*_**strong**_*` as `_***strong***_` (about 20 seeds).
      if (
        node.type === "emphasis" &&
        only?.type === "emphasis" &&
        only.children.length === 1 &&
        only.children[0]?.type === "strong"
      ) {
        return { ...result, markers: ["*"] };
      }
      // So does emphasis around emphasis ending in `*`, which needs `_` itself: `*_**_*` was
      // written `_*\*\**_`, an emphasis remark-parse 8 cannot close (mutant census seeds).
      if (
        node.type === "emphasis" &&
        only?.type === "emphasis" &&
        endsInStar(only.children.at(-1)) &&
        !underscoreUnsafe(only, false)
      ) {
        return { ...result, markers: ["*"] };
      }
      // Strong as the only child of emphasis keeps `**`: the emphasis takes `_` (it opens with
      // attention), and `_` here too wrote `_**a*g***_` as `___a*g*___`, which remark-parse 8
      // reads as emphasis inside strong (mutant census seeds).
      const up = parentOf.get(node) as
        { type: string; children: Node[] } | undefined;
      if (
        node.type === "strong" &&
        up?.type === "emphasis" &&
        up.children.length === 1 &&
        // Not around attention alone, whose own rule above keeps `_***strong***_`.
        !(node.children.length === 1 && isAttention(node.children[0]))
      ) {
        return { ...result, markers: ["*"] };
      }
      // Not when that emphasis holds attention alone: it takes `_` then, and pinned to `*`
      // wrote `**_*em*_**` as `****em****`, which lost a word's markers.
      if (
        node.type === "strong" &&
        only?.type === "emphasis" &&
        !(only.children.length === 1 && isAttention(only.children[0]))
      ) {
        pinned.add(only);
        return { ...result, markers: ["*"] };
      }
      if (
        (node.type === "emphasis" &&
          (endsInStar(node.children.at(-1)) ||
            isAttention(node.children[0]))) ||
        // Not when something verbatim inside holds a `_` too: `_` would close on it as
        // `*` would on a `*` (`*em` / `![[_under_]]` / `_under_. *`).
        (holdsStar(node) && !underscoreUnsafe(node, false)) ||
        // Not when the next one needs `_` itself: `*a*_*_` was written `_a_*\**`, which
        // read `***` (grammar census seeds).
        // Nor when content ending in `_` would close it: `*_*_a_` was written `_\__*a*`, which
        // read `___` as text (mutant census seeds).
        (beforeAttention.has(node) &&
          !underscoreUnsafe(node, false) &&
          !opensWithAttention(nextOf(node)) &&
          !wantsUnderscore(nextOf(node)))
      ) {
        return { ...result, markers: ["_", "*"] };
      }
      // Attention straight after attention offered `*` takes `_`, or the runs merge:
      // `**#a**_a_` came back `**#a***a*` (the tag pins `*`), and `**_a_**_a_` `***a****a*`.
      const before = (parentOf.get(node) as { children?: Node[] } | undefined)
        ?.children;
      const previous = before?.[before.indexOf(node) - 1];
      if (
        isAttention(previous) &&
        firstMarker.get(previous!) === "*" &&
        !underscoreUnsafe(node, false)
      ) {
        return { ...result, markers: ["_", "*"] };
      }
      // Attention inside attention that holds a `*` but could not take `_` takes `_` itself:
      // both written `*`, remark-parse 8 closed the outer one on the inner opener, as in
      // `*\` / `*a*` / `\_*`, where the inner emphasis opens a line (`**` / `_a_` / `_*e`).
      const outer = nearestAttention(node);
      if (outer && keptStar.has(outer) && !underscoreUnsafe(node, false)) {
        return { ...result, markers: ["_", "*"] };
      }
      if (holdsStar(node)) keptStar.add(node);
      return result;
    };
    return handle;
  };
  /** Root writes in progress: a callout writes its body through a root of its own. */
  let depth = 0;
  const root = ((...args: Parameters<typeof defaultHandlers.root>) => {
    const restoreEmptyDeletes = markEmptyDeletes(args[0]);
    let written: string;
    depth += 1;
    try {
      recordParents(args[0]);
      if (options.legacy) markAdjacent(args[0]);
      const restored = restoreEdgeSpaces(
        removeTagEnds(defaultHandlers.root(...args)),
      );
      written = options.legacy ? rawSurrogates(restored) : restored;
    } finally {
      depth -= 1;
      restoreEmptyDeletes();
    }
    // Only the document's own root, once the tree is as it was given. A root can be written
    // inside another node's write -- a callout writes its body as one -- and while that node is
    // being written its tree is not as given (the task writer clears `checked` on the item), so
    // checking there searched for repairs of what was fine (18 checks on 100 generated documents
    // that all format right).
    return options.check && depth === 0
      ? options.check(args[0], written)
      : written;
  }) as typeof defaultHandlers.root;
  return {
    handlers: {
      root,
      emphasis: wrap(defaultHandlers.emphasis),
      strong: wrap(defaultHandlers.strong),
    },
  };
}

/**
 * A lone surrogate the attention encoder spelled as a character reference, next to a marker,
 * written raw again under `legacy`. A reference to a surrogate decodes to U+FFFD (CommonMark and
 * remark-parse 8 alike), so `_=_` before a lone low surrogate came back with U+FFFD (`pool` census
 * seeds); remark-parse 8 pairs markers without CommonMark's flanking, which is all the encoding
 * was for. `strict` has no spelling for it.
 */
const SURROGATE_BESIDE_MARKER =
  /(?<=[*_])&#x(D[89A-F][\dA-F]{2});|&#x(D[89A-F][\dA-F]{2});(?=[*_])/giu;
const rawSurrogates = (written: string): string =>
  written.replace(SURROGATE_BESIDE_MARKER, (_match, after, before) =>
    String.fromCharCode(Number.parseInt(String(after ?? before), 16)),
  );
