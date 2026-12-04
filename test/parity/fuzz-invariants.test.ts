import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import remarkStringify from "remark-stringify";
import { unified } from "unified";
import type { Node } from "unist";
import { visit } from "unist-util-visit";
import { describe, expect, it } from "vitest";

import remarkObsidian from "../../src/index.js";

import { generate } from "./fuzz/generate.js";
import { CONFIGS, invariantViolations } from "./fuzz/invariants.js";

/**
 * The invariant fuzz, on every push: properties a tree and its rendering must have whatever
 * Obsidian says, over generated documents under every configuration in `CONFIGS`. No recording,
 * so it runs in seconds; `fuzz/invariant-sweep.ts` sweeps any other range by hand, and nightly.
 *
 * Built after two 2.0 defects the differential fuzz could not see -- it runs `legacy` only and
 * compares the tree, not the HTML. Its first runs found and closed: math rendering other than
 * its value (strict), a formatter that grew `$$a\$$b$$` and a quoted definition without bound,
 * an inline footnote losing its line ending, and `\%%`, `\==`, `\#tag` and `[[target\]]`
 * changing meaning when formatted.
 */
const SEEDS = 600;

/**
 * Seeds whose formatting still changes the words, and the configurations it does it under.
 * EXACT in both directions, like the other ceilings here: a new entry fails, and so does one
 * that stops failing, so a fix has to remove its seeds. Empty since seed 373 closed; it held 31.
 */
const KNOWN: Readonly<Record<number, string>> = {};

describe("invariant fuzz", () => {
  it(
    `holds every invariant over ${SEEDS} generated documents, bar the recorded seeds`,
    { timeout: 120_000 },
    async () => {
      const found: string[] = [];
      for (let seed = 0; seed < SEEDS; seed++) {
        const markdown = generate(seed);
        for (const [name, options] of Object.entries(CONFIGS)) {
          for (const violation of await invariantViolations(
            markdown,
            options,
          )) {
            found.push(`${seed} ${name}: ${violation}`);
          }
        }
      }
      const expected = Object.entries(KNOWN).flatMap(([seed, names]) =>
        names
          .split(" ")
          .map((name) => `${seed} ${name}: format: changes the words`),
      );
      expect(found.sort()).toEqual(expected.sort());
    },
  );

  /**
   * The minimal forms the sweep reduced its findings to, each under the configuration that broke
   * it. Most sit outside the seed range above, so without this a regression in one would go
   * unseen until a nightly run happened on it.
   */
  it.each([
    ["$$ fence counted escaped dollars", "$$a\\$$b$$\n", "legacy"],
    ["$$ fence counted escaped dollars", "$$a\\$$b$$\n", "strict"],
    ["escaped %% became a comment", "x \\%%note%% y\n", "legacy"],
    ["escaped == became a highlight", "x \\==mark== y\n", "strict"],
    ["escaped # became a tag", "x \\#tag y\n", "legacy"],
    ["wikilink lost its backslash", "[[target\\]]\n", "legacy"],
    ["wikilink lost its backslash", "[[a#^blk\\]]\n", "strict"],
    [
      "label sliced a container prefix",
      "[^1]: > [!note] [^[[a#^blk\n^blk]]]\n",
      "quartz-strict",
    ],
    ["doubled opener kept an escape", "# [^[[link](u)]\n", "quartz-strict"],
    [
      "bare reference tail kept indent",
      "1. <br>, [^\\[[target]]]\n===\n",
      "quartz-strict",
    ],
    ["math hint went stale", "1. Hello $$\n   Math\n   $$\n2.\n", "strict"],
    ["tag after a bracket pair", "a [x]#t\n", "legacy"],
    ["tag after an escaped caret pair", "[^1]: - \\^[inline]#a/b\n", "strict"],
    ["] inside an inline footnote", "x ^[a\\]b] y\n", "legacy"],
    ["callout title lost its escapes", "> [!note] *em\\*\n", "strict"],
    ["leading space before a tag", "[^1]:     #tag\n", "legacy"],
    ["escaped = closed a highlight", "- [ \n*. ==mark\n===\n", "strict"],
    ["backslash before an encoded space", "*em**\n \\ *\n", "all-off"],
    ["emphasis ending in an escaped *", " \\ _*em\\*_. &amp;\n", "legacy"],
    ["lazy setext under a title", "> [!note] #a/b\n<htt\n===\n", "strict"],
    ["block comment under a paragraph", "1. a\n    %%note\n%%, \n", "strict"],
    ["formula opening on a line end", " , $$y^2$$$$\n  [[$x^2\n", "legacy"],
    [
      "reference inside a literal URL",
      "- ^[i\n\n    del~~_. https://e.test/p^[^[inline]![[i.png|100]]\n",
      "quartz-strict",
    ],
    [
      "wikilink brackets in an inline footnote",
      "1. ^[[[[[target]]]]]\n",
      "legacy",
    ],
    [
      "formula across a title line",
      "> [!note] $$y\ndel~~\n> | $$$$\n",
      "strict",
    ],
    [
      "padded formula",
      "> [!note] $$y\ndel~~\n> [!note] $$\t![[d.pdf#page=3]]]] | <mailto:a@e.test> | $$$$\n",
      "strict",
    ],
    ["& after an encoded space", " &amp;, \n", "legacy"],
    ["& after a later line's space", "#tag\n  &amp;. ==m\n", "all-off"],
    [
      "caret before a reference",
      " ^[in\n1. ^[^blk]\t\\[^1]\n",
      "quartz-strict",
    ],
    [
      "title formula over a lazy setext line",
      "> [!note] $$y^2\ny^2$$ \n===\n",
      "strict",
    ],
    ["label holding [ before an escape", "]]], [^_[^1]_]\n", "quartz-strict"],
    [
      "inline footnote after an unclosed one",
      " ^[in\n#  \n[^[[a|b]]]\n",
      "strict",
    ],
    ["& after a reference", "  *_\n  $x^2$, &amp;, \n", "all-off"],
    ["& before a no-break space", "  &amp;\u00a0\n", "legacy"],
    ["task box over a definition", "- [>] [^b]: x\n\n[^b] here\n", "legacy"],
    ["task box over a heading", "- [ ] &amp;\n===\n", "quartz-legacy"],
    [
      "definition on an empty callout title",
      "> [!note] [^1]: def\n\nuse[^1]\n",
      "legacy",
    ],
    ["html on an empty callout title", "[^1]: > [!note] <br>\n", "legacy"],
    ["block comment alone in an item", "-  %%\n\n[^x]: def\n", "strict"],
    [
      "definition with a later block in an item",
      "1. [^1]: def\n\n        x[^2]\n\nuse[^1]\n",
      "legacy",
    ],
    ["a run of # before a word", "######anim commodo\n", "strict"],
    [
      "callout title text rewritten by a later pass",
      "> [!note] [^[[a|b]]] | w\n",
      "strict",
    ],
    ["backslash before ] in a wikilink", "x [[a\\]b]] y\n", "strict"],
    ["empty formula on a continuation line", "word\n    $$$$ \n", "legacy"],
    [
      "paragraph under a no-break space title",
      "> [!note] \u00a0\n^[in\ninline]\n",
      "strict",
    ],
    ["no-break space in a wikilink target", "[[*\u00a0*]]\n", "legacy"],
    ["empty task item", "- [ ] \n", "legacy"],
    ["no-break space alone after a break", "1]\n    \u00a0\n", "legacy"],
    [
      "autolink in a dissolved inline footnote",
      "[^[^<https://e.test>]]\n",
      "strict",
    ],
    ["emphasis in emphasis ending in a tag", "*_#tag_*\n", "legacy"],
    ["no-break space as a callout title", "> [!note] \u00a0\n", "strict"],
    ["nested doubled footnote openers", "[^[^[^1]]\n", "strict"],
    [
      "display math holding a dollar in a callout",
      "> [!note] $$y^2$$\n), $$y^2\n$y^2$$\n",
      "strict",
    ],
    [
      "display math in a callout in a definition",
      "[^1]: > [!note] $$y^2$$\n), $$y^2\n$y^2$$\n",
      "strict",
    ],
    [
      "callout title alone in a definition",
      "[^1]: > [!note]\n<br>\n",
      "strict",
    ],
    [
      "callout title in a definition over a reference",
      "[^1]: > [!note] [^[^1]\n    <\n",
      "strict",
    ],
    [
      "callout in a definition in a comment body",
      "\n%%note\n\n[^1]: > [!note] $$y^2\n",
      "strict",
    ],
    [
      "whitespace line in a comment in a definition",
      "[^1]: \n      %%note\n    \n    %%\n",
      "strict",
    ],
    ["empty callout title over code", "> [!note] ~~~\n", "legacy"],
    ["empty callout title over a comment", "> [!note] %%note\n", "strict"],
    ["tag before emphasis opening with punctuation", "#tag*%%%%*\n", "legacy"],
    [
      "tag before emphasis opening with a URL",
      "#tag*https://e.test/p*\n",
      "strict",
    ],
    [
      "nested tag before emphasis opening with a URL",
      "  $$y^2$$ #a/b*https://e.test/p*\n",
      "strict",
    ],
    [
      "URL in emphasis before trimmed punctuation",
      "#a*https://e.test/p*.\n",
      "strict",
    ],
    [
      "tag before strong opening with strikethrough",
      "#tag**~~del~~**\n",
      "strict",
    ],
    ["wikilink target trimmed before its backslash", "[[ a \\]]\n", "legacy"],
    ["wikilink target trimmed before its backslash", "[[a  \\]]\n", "strict"],
    ["wikilink heading trimmed before its backslash", "[[a#b \\]]\n", "strict"],
    ["tag after a highlight's colour", "==🔴#t #u==\n", "legacy"],
    ["tag after a highlight's colour", "==🔴#t #u==\n", "strict"],
    ["escaped hash after a highlight's colour", "==🔴\\#t==\n", "legacy"],
    ["escaped hash after a highlight's colour", "==🔴\\#t==\n", "strict"],
    ["indented table", "   | a | b |\n   | - | - |\n  | c |\n", "legacy"],
    ["bare formula opener ending a quote", "> a\n> $$\n", "strict"],
    ["bare formula opener ending a list item", "- $$\n- b\n", "strict"],
    ["html under a definition's indent", "[^1]:     <br>\n", "legacy"],
    ["code span over an indented line", "  ``\n  **`!\n", "legacy"],
    ["formula over lines opening a highlight", "==$$y^2\ny^2$$==\n", "legacy"],
    [
      "highlight opening with = at a line start",
      "H\n  ===\n[^1]: ==a==\n",
      "quartz-legacy",
    ],
    ["reference label with a character reference", "[x][&amp;]\n", "legacy"],
    ["bare URL in a dissolved label", "[^[[https://e.test/p]]]\n", "strict"],
    [
      "callout title with a link over a lazy underline",
      "> [!note] [link https://e.test/p\n===\n",
      "strict",
    ],
    ["emphasis around strong ending in a tag", "_**#a/b**_\n", "legacy"],
    ["emphasis around emphasis around strong", "*_**strong**_*\n", "legacy"],
    ["strong around emphasis around emphasis", "**_*em*_**\n", "legacy"],
    ["emphasis before emphasis around strong", "*em*_**strong**_\n", "legacy"],
    ["emphasis after a tag", "#tag*_under_*\n", "legacy"],
    ["escaped underscore after a tag", "#tag\\_u\n", "legacy"],
    ["setext heading of references", "[^1]\n[^1]\n===\n", "quartz-strict"],
    [
      "indented percent line under a paragraph",
      "a#^b\n    %%note\nnote%%\n",
      "strict",
    ],
    ["empty wikilink alias", "x [[a|]] y\n", "legacy"],
    [
      "percent run around a label",
      "%%%\n[^1]: def\n%%%\n\nuse[^1]\n",
      "strict",
    ],
    [
      "reference to a dissolved definition",
      "[^1]: def\n    [^2]: two\n\nuse[^1] use[^2]\n",
      "strict",
    ],
    [
      "label line in a definition's paragraph",
      "   * [^Note]: body text\n\t[^note]: Definition",
      "strict",
    ],
    [
      "comment two quotes deep closed on a lazy line",
      "> > %%\nx\n> >\n> > y\n%%\n",
      "strict",
    ],
    ["comment body ending in a percent", ">>%%\n%", "strict"],
    [
      "no-break space alone after a reference",
      "[^https://e.test/p]\n\u00a0\n",
      "quartz-strict",
    ],
    [
      "emphasis around strikethrough holding emphasis",
      ". _~~*em*~~_\n",
      "strict",
    ],
    ["emphasis around a highlight", "_==**strong==_\n", "strict"],
    [
      "emphasis holding emphasis after strikethrough",
      "_~~_under__\n",
      "strict",
    ],
    [
      "_ against a highlight ending in _",
      "]]] > *==under_==*[[[[a#\n",
      "strict",
    ],
    ["_ against a highlight starting with _", "- *==__under_==*\n", "strict"],
    ["_ straight after a tag", "1. #a/b_***em***_\n", "strict"],
    [
      "footnote label over a quoted line",
      "> [^[[a#^blk]\n00]]\n",
      "quartz-strict",
    ],
    ["reference label in link text", "[[^[[]]]](u)\n", "quartz-strict"],
    [
      "wikilink in link text, strict",
      "| > [!note] https://e.test/p [[a#^blk]]  [^1 **em* > [!note] ==\\_under_== \\ [[[a#^blk]]](u)\t`code` | c |\n",
      "strict",
    ],
    ["bracket pair over lines before a tag", "[^1\n1]#tag\n", "quartz-strict"],
    ["tag text at the start of link text", "[[#tag](u)\n", "strict"],
    ["whitespace opening strong before a tag", "**\t#tag**\u200b*\n", "legacy"],
    ["formula of a backslash", "y^2$$ \\ $$y^2$$\n", "legacy"],
    ["tilde against a strikethrough closer", "~del~~. ~~~~\n", "legacy"],
    ["emphasis around a formula holding *", "_$a*b$_ and *c*\n", "legacy"],
    ["emphasis around an embed holding *", "_![[*em*]]_\n", "legacy"],
    ["emphasis around link text with emphasis", "_[*em*](u)_\n", "legacy"],
    ["a run of =", "======\n", "legacy"],
    ["a run of =", "# ========\n", "strict"],
    ["blank math line in a definition", "[^1]: - $$\n    \n", "strict"],
    ["a line starting ~~~~", " wor\n        ~~~~d\n", "legacy"],
    ["strikethrough content starting ~", " _$#\n        ~~~~del~~\n", "legacy"],
    [
      "callout body after a literal URL",
      "> [!note] [[a#^blk]]\n[link | https://e.te\n",
      "strict",
    ],
    [
      "comment after a blank line in a definition",
      "[^1]: a\n\n    b\n\n    %%note\n",
      "strict",
    ],
    ["caret before a wikilink", "^[[[target\\]]]\n  [^1]\n", "strict"],
    [
      "formula ending in a stepped-over $",
      "- [ ] $x^\nmark==\t$$y^2$$\n",
      "legacy",
    ],
    ["embed of ] in reference text", "| [[![[]]]][^~~#tag~~] [l\n", "legacy"],
    [
      "formula starting a line",
      "  ![\n        $$y^2\n    y^2$$ \\ ~~del\n",
      "strict",
    ],
    [
      "emphasis starting with strong",
      "> %%[[target\\]]%% | _**[^1]**__[link](u)](u)_. 日本語\n",
      "legacy",
    ],
    ["blank code line in a definition", "[^1]: \n    ~~~~\n    \n", "strict"],
    [
      "blank code line in a definition",
      "[^1]: x\n\n    ```\n    a\n      \n    b\n    ```\n",
      "quartz-strict",
    ],
    [
      "escaped text after a reference in a table",
      "| a | b |\n| --- | --- |\n| > > ==mark== **strong**]($x^2$]($$y^2$$ > > [^https://e.test/p]\t![[i.png|100x200]] _under\\_~~del~~ | c |\n",
      "quartz-strict",
    ],
    [
      "reference in a literal URL on a lazy line",
      "![[i\n    [^https://e.test/p]\n",
      "quartz-strict",
    ],
    [
      "wikilink brackets in link text",
      "> > [[[[target]]](link](u)\n",
      "legacy",
    ],
    ["emphasis against strong", "> _under_**strong****~~del~~\n", "legacy"],
    [
      "strong ending in a break and a tag",
      "[^1]: > $~~del~~$]([link\\](u)](strong**\n    > #a/b. $$**strong**$$\n",
      "legacy",
    ],
    ["emphasis around strong around emphasis", "_***strong***_\n", "legacy"],
    ["formula line read as an underline", "> $x\n====\n> $[l\n", "strict"],
    [
      "formula with an escaped dollar over an underline",
      "> $x^2\\$\n====\n> $[l\n",
      "strict",
    ],
    ["footnote label holding * in emphasis", "  _[^*em*]_\n", "legacy"],
    ["strong ending in a tag", "1. __under_**#a/b**\n", "strict"],
    ["embed brackets in link text", "blk]]\t[![[[^1]]]](u)\n", "legacy"],
    ["comment over a lazy setext pair", "> > %%note\nnote%% \n---\n", "strict"],
    [
      "text %% after a comment",
      "> > [[a#\n word, %%note%%%%\n3]]%%\n",
      "strict",
    ],
  ])("still holds: %s (%j under %s)", async (_name, markdown, config) => {
    // The kinds these pins were recorded for. Line endings are the census's to measure: some
    // `strict` passes still read a lone `\r` differently (AGENTS.md, round 7).
    expect(
      (await invariantViolations(markdown, CONFIGS[config]!)).filter(
        (kind) => !kind.startsWith("line endings:"),
      ),
    ).toEqual([]);
  });

  // From the nightly sweep (seed 64818852, shrunk): `legacy` reads `**\n_a_\n_*e` as `*`, then
  // an emphasis opening on a line break that holds the emphasis `a`. The outer one cannot take `_`
  // (it ends in one), and written `*` too, the inner one (`*a*`) was where re-reading closed it,
  // so `a` fell out of both. The inner one takes `_` now. Same under `quartz-legacy` and `all-off`.
  it.each([
    ["**\n_a_\n_*e\n", "legacy"],
    ["**\n_a_\n_*e\n", "all-off"],
    ["> **\n_under_\t\n> _*e\n", "quartz-legacy"],
    // Neighbours: more after the inner emphasis, and the same within one line.
    ["**\n_a_ b\n_*e\n", "legacy"],
    ["*x _a_ y_*\n", "legacy"],
    ["*x _a_ y_*\n", "all-off"],
    ["*x **a** y_*\n", "legacy"],
  ])(
    "emphasis opening on a line end around emphasis keeps its tree (%j under %s)",
    async (markdown, config) => {
      expect(await invariantViolations(markdown, CONFIGS[config]!)).toEqual([]);
    },
  );

  // Not a property the words check can see either: the formula keeps its words and only turns
  // display. Written with the fence it was read with, a `$` after whitespace inside cannot close.
  it("writes `$a\\$ $b$` back as inline math", () => {
    for (const preset of ["legacy", "strict"] as const) {
      const formatter = unified()
        .use(remarkParse)
        .use(remarkGfm)
        .use(remarkObsidian, { preset })
        .use(remarkStringify);
      expect(String(formatter.processSync("$a\\$ $b$\n")), preset).toBe(
        "$a\\$ $b$\n",
      );
    }
  });

  // Not a property the words check can see: the parse itself dropped the line ending, so the
  // tree had nothing to lose between passes. Asked of the tree directly instead.
  // An unclosed `^[` used to cost every inline footnote after it, in the whole document: the
  // scan's "no `]` remains" memo ended at its paragraph but applied to every later offset.
  it("reads an inline footnote after an unclosed one in another paragraph", () => {
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, { preset: "strict" });
    const markdown = "^[a\n\n^[b]\n";
    const tree = processor.runSync(processor.parse(markdown), markdown);
    let notes = 0;
    visit(tree, "footnote", () => {
      notes++;
    });
    expect(notes).toBe(1);
  });

  // A comment's body is read with its container's prefixes stripped, every level of them. One
  // level was stripped, so two quotes deep the body held a quote of its own; the words are the
  // same either way, so the property is asked of the tree.
  it.each([
    ["> > %%a\n> > b%%\n", "a\nb"],
    // Over a lazy line. A comment opened mid-line no longer spans lines at all, as in Obsidian.
    ["> > %%a\nb%%\n", "a\nb"],
  ])(
    "reads a comment two quotes deep without a quote inside (%j)",
    (markdown, body) => {
      const processor = unified()
        .use(remarkParse)
        .use(remarkGfm)
        .use(remarkObsidian, { preset: "strict" });
      const tree = processor.runSync(processor.parse(markdown), markdown);
      const comments: Node[] = [];
      visit(tree, "comment", (node: Node) => {
        comments.push(node);
      });
      const inner: string[] = [];
      visit(comments[0]!, (node: Node) => {
        if (node.type === "blockquote") inner.push("blockquote");
        if (node.type === "text")
          inner.push((node as unknown as { value: string }).value);
      });
      expect(inner.join("")).toBe(body);
    },
  );

  // Recorded live (1.15.0): Obsidian indexes a defined `[^2]` written inside a comment, on a
  // label line under text too. The body is parsed after the reference passes, so strict left it
  // as text until the comment's references were resolved on their own.
  it("resolves a defined reference inside a comment, under strict", () => {
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, { preset: "strict" });
    for (const markdown of [
      "%%\nabc\n[^2]: x\n%%\n\n[^2]: def\n",
      "> > %%\n> > Morewordsend.\n> > [^2]: body text\n\n[^2]: def\n",
    ]) {
      const tree = processor.runSync(processor.parse(markdown), markdown);
      let inside = 0;
      visit(tree, "comment", (comment: Node) => {
        visit(comment, "footnoteReference", () => {
          inside++;
        });
      });
      expect(inside, markdown).toBe(1);
    }
  });

  // From the bounded enumeration of short strings: a `#` run opening emphasis or a link's text
  // had only its first `#` escaped, and `#-` after `\#` is a tag (`*##-*` came back holding the
  // tag `-`, and grew no fixed point). And a `#` ending a text before a tag was written bare,
  // where `##-` holds none. About 1,900 of its minimal forms, both presets.
  it.each([
    ["*##-*\n", "legacy"],
    ["*##-*\n", "strict"],
    ["_##a_\n", "quartz-strict"],
    ["#_##-\n", "legacy"],
    ["*\\##-*\n", "strict"],
    ["_\\##-_\n", "legacy"],
    ["_\\##-_\n", "strict"],
  ])(
    "escapes a whole run of # before a tag can start (%j under %s)",
    async (markdown, config) => {
      expect(await invariantViolations(markdown, CONFIGS[config]!)).toEqual([]);
    },
  );

  // From the bounded enumeration of short strings: the writer encodes the character next to an
  // emphasis marker that would not flank otherwise (`a` before `*#*` becomes `&#x61;`), and a
  // literal backslash before it then escaped the reference's `&`, gaining the text `&x61;` and
  // a tag. A break that is an emphasis's only child was written `\` + newline, whose line ending
  // the writer encodes the same way. About 3,000 of its minimal forms, all `legacy`.
  it.each([
    ["\\a*#*\n", "legacy"],
    ["x \\a*#*\n", "legacy"],
    ["\\a_#_\n", "all-off"],
    ["\\\u00e9*#*\n", "quartz-legacy"],
    ["\\a~~#~~\n", "legacy"],
    ["_\\\n_\n", "legacy"],
    ["**\\\n**\n", "legacy"],
  ])(
    "keeps a literal backslash before an encoded character (%j under %s)",
    async (markdown, config) => {
      expect(await invariantViolations(markdown, CONFIGS[config]!)).toEqual([]);
    },
  );

  // From the bounded enumeration of short strings: a line holding only `\` is a hard break after
  // a line ending. The writer wrote each break as a newline, so the line came back empty, a
  // blank line ending the paragraph (`legacy`), or with the hard break gone (`strict`, where the
  // line ending is text). About 3,500 of its minimal forms.
  it.each([
    ["a\n\\\nb\n", "legacy"],
    ["a\\\n\\\nb\n", "legacy"],
    ["a\\\n\\\nb\n", "strict"],
    ["a\n\\\n\\\nb\n", "strict"],
    ["$\n\\\n%\n", "legacy"],
    ["_\n\\\n _\n", "legacy"],
    ["*$\n\\\n%*\n", "legacy"],
    ["> a\n> \\\n> b\n", "quartz-legacy"],
    ["- a\n  \\\n  b\n", "legacy"],
  ])(
    "keeps a line holding only a backslash (%j under %s)",
    async (markdown, config) => {
      expect(await invariantViolations(markdown, CONFIGS[config]!)).toEqual([]);
    },
  );

  it("keeps the hard break of a line holding only a backslash", () => {
    // The tree check reads a break and a line ending alike, so it cannot see `strict` losing the
    // break; count them.
    for (const preset of ["legacy", "strict"] as const) {
      const parser = unified()
        .use(remarkParse)
        .use(remarkGfm)
        .use(remarkObsidian, { preset });
      const formatter = unified()
        .use(remarkParse)
        .use(remarkGfm)
        .use(remarkObsidian, { preset })
        .use(remarkStringify);
      for (const markdown of ["a\n\\\nb\n", "> a\n> \\\n> b\n"]) {
        const breaks = (text: string) => {
          let count = 0;
          visit(parser.runSync(parser.parse(text), text), "break", () => {
            count++;
          });
          return count;
        };
        const written = String(formatter.processSync(markdown));
        expect(breaks(written), `${preset} ${JSON.stringify(markdown)}`).toBe(
          breaks(markdown),
        );
      }
    }
  });

  it("keeps the line ending inside an inline footnote", () => {
    for (const preset of ["legacy", "strict"] as const) {
      const processor = unified()
        .use(remarkParse)
        .use(remarkGfm)
        .use(remarkObsidian, { preset });
      const markdown = "x ^[a\nb] y\n";
      const tree = processor.runSync(processor.parse(markdown), markdown);
      const values: string[] = [];
      // A `break` is the line ending, which `positionedBreaks` (on under legacy) makes of it.
      visit(tree, "footnote", (node) => {
        visit(node as Node, (inner: Node) => {
          if (inner.type === "break") values.push("\n");
          if (inner.type === "text")
            values.push((inner as unknown as { value: string }).value);
        });
      });
      expect(values.join(""), preset).toBe("a\nb");
    }
  });
});
