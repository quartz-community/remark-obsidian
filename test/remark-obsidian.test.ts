import { describe, expect, it } from "vitest";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkStringify from "remark-stringify";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkRehype from "remark-rehype";
import rehypeStringify from "rehype-stringify";
import remarkObsidian, { type RemarkObsidianOptions } from "../src/index.js";
import { visit } from "unist-util-visit";
import { toString } from "mdast-util-to-string";
import { legacyHighlightQueue } from "../src/lib/syntax/highlight.js";
import {
  CONFIGS,
  drawnOptions,
  invariantViolations,
  shapeOf,
} from "./parity/fuzz/invariants.js";

function parse(md: string, opts?: RemarkObsidianOptions) {
  return unified().use(remarkParse).use(remarkObsidian, opts).parse(md);
}

function processWithGfm(md: string, opts?: RemarkObsidianOptions) {
  const processor = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkObsidian, opts);
  return processor.runSync(processor.parse(md), md);
}

async function toMd(md: string, opts?: RemarkObsidianOptions) {
  const result = await unified()
    .use(remarkParse)
    .use(remarkObsidian, { ...opts, comments: false })
    .use(remarkStringify)
    .process(md);
  return String(result);
}

async function toHtml(md: string, opts?: RemarkObsidianOptions) {
  const result = await unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkObsidian, opts)
    .use(remarkRehype)
    .use(rehypeStringify)
    .process(md);
  return String(result);
}

function rootTypes(tree: unknown): string[] {
  return (tree as { children: { type: string }[] }).children.map((n) => n.type);
}

function findNodes(tree: any, type: string): any[] {
  const results: any[] = [];
  function walk(node: any) {
    if (node.type === type) results.push(node);
    if (node.children) node.children.forEach(walk);
  }
  walk(tree);
  return results;
}

/**
 * Like `findNodes`, but blind to what a `%%` comment contains.
 *
 * A comment's body is parsed into children on purpose, so it *is* in the tree
 * and a plain walk finds it. What "hidden" means is that none of it reaches the
 * reader, so an assertion about hiding has to ask the question the renderer
 * asks: everything outside a comment.
 */
function findRendered(tree: any, type: string): any[] {
  const results: any[] = [];
  function walk(node: any) {
    if (node.type === "comment") return;
    if (node.type === type) results.push(node);
    if (node.children) node.children.forEach(walk);
  }
  walk(tree);
  return results;
}

describe("remark-obsidian", () => {
  it("parses wikilinks", () => {
    const basic = parse("[[page]]");
    const [basicNode] = findNodes(basic, "wikilink");
    expect(basicNode.path).toBe("page");
    expect(basicNode.alias).toBe("");
    expect(basicNode.heading).toBe("");
    expect(basicNode.embedded).toBe(false);

    const alias = parse("[[page|alias]]");
    const [aliasNode] = findNodes(alias, "wikilink");
    expect(aliasNode.path).toBe("page");
    expect(aliasNode.alias).toBe("alias");

    const heading = parse("[[page#heading]]");
    const [headingNode] = findNodes(heading, "wikilink");
    expect(headingNode.path).toBe("page");
    expect(headingNode.heading).toBe("heading");

    const headingAlias = parse("[[page#heading|alias]]");
    const [headingAliasNode] = findNodes(headingAlias, "wikilink");
    expect(headingAliasNode.heading).toBe("heading");
    expect(headingAliasNode.alias).toBe("alias");

    const embed = parse("![[embed]]");
    const [embedNode] = findNodes(embed, "wikilink");
    expect(embedNode.embedded).toBe(true);
    expect(embedNode.path).toBe("embed");

    const image = parse("![[image.png|alt 100x200]]");
    const [imageNode] = findNodes(image, "wikilink");
    expect(imageNode.embedded).toBe(true);
    expect(imageNode.path).toBe("image.png");
    expect(imageNode.alias).toBe("alt 100x200");

    const escapedEmbedAlias = parse("![[image\\|800]]");
    const [escapedEmbedAliasNode] = findNodes(escapedEmbedAlias, "wikilink");
    expect(escapedEmbedAliasNode.embedded).toBe(true);
    expect(escapedEmbedAliasNode.path).toBe("image");
    expect(escapedEmbedAliasNode.alias).toBe("800");

    const escapedAlias = parse("[[page\\|alias]]");
    const [escapedAliasNode] = findNodes(escapedAlias, "wikilink");
    expect(escapedAliasNode.path).toBe("page");
    expect(escapedAliasNode.alias).toBe("alias");

    const escapedHeadingAlias = parse("![[image#heading\\|800]]");
    const [escapedHeadingAliasNode] = findNodes(
      escapedHeadingAlias,
      "wikilink",
    );
    expect(escapedHeadingAliasNode.embedded).toBe(true);
    expect(escapedHeadingAliasNode.path).toBe("image");
    expect(escapedHeadingAliasNode.heading).toBe("heading");
    expect(escapedHeadingAliasNode.alias).toBe("800");

    const blockref = parse("[[page#^blockref]]");
    const [blockrefNode] = findNodes(blockref, "wikilink");
    expect(blockrefNode.heading).toBe("^blockref");

    const emptyHeading = parse("[[page#]]");
    const [emptyHeadingNode] = findNodes(emptyHeading, "wikilink");
    expect(emptyHeadingNode.path).toBe("page");
    expect(emptyHeadingNode.heading).toBe("");

    const emptyHeadingAlias = parse("[[page#|alias]]");
    const [emptyHeadingAliasNode] = findNodes(emptyHeadingAlias, "wikilink");
    expect(emptyHeadingAliasNode.path).toBe("page");
    expect(emptyHeadingAliasNode.heading).toBe("");
    expect(emptyHeadingAliasNode.alias).toBe("alias");

    const headingOnly = parse("[[#heading]]");
    const [headingOnlyNode] = findNodes(headingOnly, "wikilink");
    expect(headingOnlyNode.path).toBe("");
    expect(headingOnlyNode.heading).toBe("heading");

    const subheading = parse("[[page#h1#h2]]");
    const [subheadingNode] = findNodes(subheading, "wikilink");
    expect(subheadingNode.heading).toBe("h1#h2");

    const incomplete = parse("[[incomplete");
    expect(findNodes(incomplete, "wikilink").length).toBe(0);
  });

  it("parses highlights", () => {
    const single = parse("==hello==");
    const [node] = findNodes(single, "highlight");
    expect(node.children[0].value).toBe("hello");

    const multi = parse("==multi word==");
    const [multiNode] = findNodes(multi, "highlight");
    expect(multiNode.children[0].value).toBe("multi word");

    const unclosed = parse("==unclosed");
    expect(findNodes(unclosed, "highlight").length).toBe(0);

    const edge = parse("===");
    expect(findNodes(edge, "highlight").length).toBe(0);
  });

  it("hides comments while keeping the node for consumers", () => {
    const single = processWithGfm("%%comment%%");
    expect(findNodes(single, "comment").length).toBeGreaterThan(0);
    expect(
      findRendered(single, "text")
        .map((n: any) => n.value)
        .join(" "),
    ).not.toContain("comment");

    const multi = processWithGfm("%%multi\nline%%");
    expect(findNodes(multi, "comment").length).toBeGreaterThan(0);
  });

  it("records how many characters each line's containers consume", () => {
    const table = (md: string, opts?: RemarkObsidianOptions) =>
      (processWithGfm(md, opts) as any).data?.lineOffsets;

    // A continuation line re-states the prefix without starting any node, so
    // no node position carries its width -- which is the reason this exists.
    expect(table("> - a\n>   b\n")).toEqual({ 1: 4, 2: 4 });

    // Nested list indentation, including the line that is only indent.
    expect(table("- x\n  - y\n    z\n")).toEqual({ 1: 2, 2: 4, 3: 4 });

    // Nested quotes contribute one prefix each on the same line.
    expect(table(">> deep\n")).toEqual({ 1: 3 });

    // An ordered marker is as wide as it is written.
    expect(table("1. one\n   cont\n")).toEqual({ 1: 3, 2: 3 });

    // Indenting a paragraph at the top level is content, not a container, so
    // the line is absent rather than zero.
    expect(table("plain\n\n   indented para\n")).toEqual({});

    expect(table("> - a\n", { lineOffsets: false })).toBeUndefined();
  });

  it("splits each line at its recorded offset", () => {
    // The table's contract: slicing a line at its offset separates the
    // containers from the content.
    const source = "> - a\n>   b\n\n- x\n  - y\n    z\n";
    const offsets = (processWithGfm(source) as any).data.lineOffsets;
    const lines = source.split("\n");
    const content = Object.entries(offsets).map(([line, width]) =>
      (lines[Number(line) - 1] ?? "").slice(Number(width)),
    );
    expect(content).toEqual(["a", "b", "x", "y", "z"]);
  });

  it("parses a comment's body into placed children", () => {
    const source = "a %%note [^1] **b**%% c\n\n[^1]: d\n";
    const [inline] = findNodes(processWithGfm(source), "comment");
    // Inline, so the body is phrasing and sits where the comment sits rather
    // than being wrapped in a block it does not occupy.
    expect(inline.children.map((c: any) => c.type)).toEqual([
      "text",
      "footnoteReference",
      "text",
      "strong",
    ]);
    expect(inline.value).toBe("note [^1] **b**");

    const [reference] = findNodes(inline, "footnoteReference");
    const { start, end } = reference.position;
    // The position has to be the document's, not the fragment's: a consumer
    // placing an edit reads the source back through it.
    expect(source.slice(start.offset, end.offset)).toBe("[^1]");

    const quoted = "> %%\n> quoted [^1]\n> %%\n\n[^1]: d\n";
    const [inQuote] = findNodes(processWithGfm(quoted), "comment");
    // Every line after the first carries a `> ` that is not part of the body,
    // so a constant shift would misplace this by a growing amount.
    const nested = findNodes(inQuote, "footnoteReference")[0].position;
    expect(quoted.slice(nested.start.offset, nested.end.offset)).toBe("[^1]");

    const off = processWithGfm(source, { parseComments: false });
    const [plain] = findNodes(off, "comment");
    expect(plain.children).toBeUndefined();
    expect(plain.value).toBe("note [^1] **b**");
  });

  it("does not let a definition inside a comment define", async () => {
    // Obsidian indexes a *reference* written in a comment but a definition
    // inside one binds nothing, so the reference stays undefined and renders
    // as its bare label.
    const tree = processWithGfm("%%\n[^1]: buried\n%%\ntext[^1] ref\n");
    expect(findNodes(tree, "footnoteDefinition")).toHaveLength(0);
    // A comment's body is read as inline text, so the label is a REFERENCE, placed where
    // `metadataCache` reports one -- the referee corpus's asymmetry (a label inside `%%` is
    // indexed as a reference), and what lets a consumer find it.
    const [comment] = findNodes(tree, "comment");
    expect(findNodes(comment, "footnoteReference")).toHaveLength(1);
  });

  it("hides block comments spanning multiple lines", () => {
    const block = processWithGfm("before\n%%\nblock\ncomment\n%%\nafter");
    expect(findNodes(block, "comment").length).toBeGreaterThan(0);
    const paragraphs = findNodes(block, "paragraph");
    const texts = paragraphs.flatMap((p: any) =>
      findNodes(p, "text").map((n: any) => n.value),
    );
    expect(texts).toContain("before");
    expect(texts).toContain("after");
  });

  it("hides block comments containing empty lines", () => {
    const block = processWithGfm(
      "before\n%%\nfirst line\n\nsecond line\n%%\nafter",
    );
    expect(findNodes(block, "comment").length).toBeGreaterThan(0);
    const paragraphs = findRendered(block, "paragraph");
    const texts = paragraphs.flatMap((p: any) =>
      findRendered(p, "text").map((n: any) => n.value),
    );
    expect(texts).toContain("before");
    expect(texts).toContain("after");
    expect(texts.join(" ")).not.toContain("first line");
  });

  it("hides block comments with only empty lines", () => {
    const block = processWithGfm("before\n%%\n\n%%\nafter");
    expect(findNodes(block, "comment").length).toBeGreaterThan(0);
    const paragraphs = findNodes(block, "paragraph");
    const texts = paragraphs.flatMap((p: any) =>
      findNodes(p, "text").map((n: any) => n.value),
    );
    expect(texts).toContain("before");
    expect(texts).toContain("after");
  });

  it("hides block comments with multiple consecutive empty lines", () => {
    const block = processWithGfm("before\n%%\nline\n\n\n\nline\n%%\nafter");
    expect(findNodes(block, "comment").length).toBeGreaterThan(0);
    const paragraphs = findNodes(block, "paragraph");
    const texts = paragraphs.flatMap((p: any) =>
      findNodes(p, "text").map((n: any) => n.value),
    );
    expect(texts).toContain("before");
    expect(texts).toContain("after");
  });

  it("keeps the rest of the note when a block comment's closer has a trailing tail", () => {
    // The closer starting its own line used to reject after consuming earlier
    // lines, which re-fired this construct on the closer line and opened a second
    // comment that ran to end of file, silently dropping every later block.
    const visibleText = (markdown: string): string[] =>
      findNodes(processWithGfm(markdown), "text").map((n: any) => n.value);

    expect(visibleText("%%\nhidden\n%% [^a]: def\n\ntail")).toContain("tail");
    expect(visibleText("%%\nhidden\n%% trailing\n\ntail")).toContain("tail");
    expect(visibleText("use me\n\n%%\nhidden\n%% [^d]: after")).toContain(
      "use me",
    );
  });

  it("still splits a mid-line closer the way Obsidian does", () => {
    // `%%\nline %%` closes, then ` nested %% line` stays visible and the next
    // `%%` opens a fresh comment. Rejecting mid-line is what reproduces this, so
    // the line-start fix above must not apply here.
    const tree = processWithGfm("%%\nline %% nested %% line\n%%\nafter");
    const texts = findRendered(tree, "text").map((n: any) => n.value);
    expect(texts.join("")).toContain("nested %% line");
    expect(texts.join("")).not.toContain("after");
  });

  it("keeps comment nodes but never renders their body", async () => {
    // `mdast-util-to-hast` turns an unknown node carrying a `value` into a text
    // node, which would publish the comment. `data.hChildren: []` makes it an
    // empty element instead; rehype-obsidian removes the element itself.
    const tree = processWithGfm("before %%secret%% after");
    expect(findNodes(tree, "comment").length).toBe(1);

    const html = await toHtml("before %%secret%% after");
    expect(html).not.toContain("secret");
    expect(html).toContain("obsidian-comment");
  });

  it("deletes comment nodes when keepComments is off", async () => {
    const tree = processWithGfm("before %%secret%% after", {
      keepComments: false,
    });
    expect(findNodes(tree, "comment").length).toBe(0);
    const html = await toHtml("before %%secret%% after", {
      keepComments: false,
    });
    expect(html).not.toContain("secret");
    expect(html).not.toContain("obsidian-comment");
  });

  it("parses inline footnotes", async () => {
    const tree = processWithGfm("text^[inline body]");
    const notes = findNodes(tree, "footnote");
    expect(notes.length).toBe(1);
    expect(findNodes(notes[0], "text").map((n: any) => n.value)).toEqual([
      "inline body",
    ]);
  });

  it("closes an inline footnote on its balanced bracket", () => {
    const tree = processWithGfm("text^[body with [a link](u)]");
    expect(findNodes(tree, "footnote").length).toBe(1);
    expect(findNodes(tree, "link").length).toBe(1);
  });

  it("refuses an inline footnote that never closes on its line", () => {
    const tree = processWithGfm("text^[never closes");
    expect(findNodes(tree, "footnote").length).toBe(0);
  });

  it("accepts an empty inline footnote, as Obsidian does", () => {
    // Measured: `^[]` renders a marker. An earlier guess here said otherwise.
    expect(findNodes(processWithGfm("a^[]b"), "footnote").length).toBe(1);
  });

  it("lets an inline footnote body span lines, as Obsidian does", () => {
    const tree = processWithGfm("a^[note\nnote]b");
    expect(findNodes(tree, "footnote").length).toBe(1);
  });

  it("lets an inline footnote body swallow a reference-shaped string", () => {
    // Obsidian reads `^[^literal]` as inline-footnote text, not a reference.
    const tree = processWithGfm("text^[^literal]");
    expect(findNodes(tree, "footnote").length).toBe(1);
    expect(findNodes(tree, "footnoteReference").length).toBe(0);
  });

  it("treats an escaped caret as a literal, leaving a real reference", () => {
    // Stock remark-footnotes gets this wrong and builds an inline footnote.
    const tree = processWithGfm("text\\^[^x]\n\n[^x]: y");
    expect(findNodes(tree, "footnote").length).toBe(0);
    expect(findNodes(tree, "footnoteReference").length).toBe(1);
  });

  it("does not parse an inline footnote inside a code span", () => {
    expect(findNodes(processWithGfm("`a^[code]`"), "footnote").length).toBe(0);
  });

  it("revives a reference whose definition was hidden in a comment", () => {
    // GFM binds references before the comment transforms put the definition
    // back, so the reference is still a text node when the definition arrives.
    const tree = processWithGfm("x[^1]\n\n%%\nhidden\n%% [^1]: freed label\n");
    expect(findNodes(tree, "footnoteDefinition").length).toBe(1);
    expect(findNodes(tree, "footnoteReference").length).toBe(1);
  });

  it("keeps a reference nothing defines, rather than baring it in the tree", () => {
    const tree = processWithGfm("see [^gone]\n");
    const refs = findNodes(tree, "footnoteReference");
    expect(refs.length).toBe(1);
    expect(refs[0].identifier).toBe("gone");
    expect(findNodes(tree, "text")[0].value).toBe("see ");
  });

  it("keeps a footnote definition one after a leading ---", () => {
    const tree = processWithGfm("---\n\nalpha\n\n[^Note]: alpha\n");
    expect(findNodes(tree, "definition").length).toBe(0);
    expect(findNodes(tree, "footnoteDefinition").length).toBe(1);
  });

  it("leaves a real link reference definition alone", () => {
    const tree = processWithGfm("---\n\n[foo]: /url\n\n[foo]\n");
    expect(findNodes(tree, "definition").length).toBe(1);
    expect(findNodes(tree, "footnoteDefinition").length).toBe(0);
  });

  it("ends a footnote label at the first bracket", () => {
    // GFM reads this as a definition named `a]b`; Obsidian stops at the first
    // `]`, finds `b` rather than `:`, and leaves the line as prose.
    const tree = processWithGfm("Alpha.\n\n[^a\\]b]: body\n");
    expect(findNodes(tree, "footnoteDefinition").length).toBe(0);
    expect(rootTypes(tree)).toEqual(["paragraph", "paragraph"]);
  });

  it("still accepts a label with no bracket in it", () => {
    const tree = processWithGfm("[^ab]: body\n");
    expect(findNodes(tree, "footnoteDefinition").length).toBe(1);
  });

  it("leaves an escaped marker written as the author escaped it", () => {
    const tree = processWithGfm("literal \\[^9] real[^7]\n\n[^7]: real\n");
    expect(
      findNodes(tree, "text")
        .map((n) => n.value)
        .join(""),
    ).toContain("[^9]");
    expect(findNodes(tree, "footnoteReference").length).toBe(1);
  });

  it("lowercases the identifier of a reference nothing defines, keeping the label", () => {
    const tree = processWithGfm("x [^Cell] y\n");
    const ref = findNodes(tree, "footnoteReference")[0];
    expect(ref.identifier).toBe("cell");
    expect(ref.label).toBe("Cell");
  });

  it("matches a definition case-insensitively when reviving", () => {
    const tree = processWithGfm("x[^Cell]\n\n%%\nhidden\n%% [^cell]: freed\n");
    expect(findNodes(tree, "footnoteReference").length).toBe(1);
  });

  it("lets an unclosed fence in a list item swallow the lazy line", () => {
    const tree = processWithGfm("- ```\n  code\nplain[^1]\n");
    const code = findNodes(tree, "code");
    expect(code.length).toBe(1);
    expect(code[0].value).toBe("code\nplain[^1]");
    expect(findNodes(tree, "paragraph").length).toBe(0);
  });

  it("leaves a closed fence in a list item alone", () => {
    const tree = processWithGfm("- ```\n  code\n  ```\nplain[^1]\n");
    expect(findNodes(tree, "code")[0].value).toBe("code");
    expect(findNodes(tree, "paragraph").length).toBe(1);
  });

  it("does not let a table interrupt a paragraph", () => {
    const tree = processWithGfm("text\n| a | b |\n| --- | --- |\n");
    expect(findNodes(tree, "table").length).toBe(0);
    expect(findNodes(tree, "paragraph").length).toBe(1);
  });

  it("keeps inline content inside a folded-back table row", () => {
    const tree = processWithGfm("text\n| *a* | b |\n| --- | --- |\n");
    expect(findNodes(tree, "table").length).toBe(0);
    expect(findNodes(tree, "emphasis").length).toBe(1);
  });

  it("still builds a table after a blank line", () => {
    const tree = processWithGfm("text\n\n| a | b |\n| --- | --- |\n");
    expect(findNodes(tree, "table").length).toBe(1);
  });

  it("heads a one-line definition sitting under a setext underline", () => {
    const tree = processWithGfm("[^1]: x\n===\n\nuse[^1]\n");
    expect(findNodes(tree, "footnoteDefinition").length).toBe(0);
    const heading = findNodes(tree, "heading");
    expect(heading.length).toBe(1);
    expect(heading[0].depth).toBe(1);
    // The heading keeps the raw line. The reference stays a node, so the
    // heading reads `1: x` only once a renderer bares it.
    expect(heading[0].children[0].type).toBe("footnoteReference");
    expect(heading[0].children[0].identifier).toBe("1");
    expect(heading[0].children[1].value).toBe(": x");
  });

  it("heads one sitting above a thematic break instead", () => {
    const tree = processWithGfm("[^1]: x\n---\n\nuse[^1]\n");
    expect(findNodes(tree, "thematicBreak").length).toBe(0);
    expect(findNodes(tree, "heading")[0].depth).toBe(2);
  });

  it("shows the short-form html comments literally", () => {
    for (const short of ["<!-->", "<!--->"]) {
      const tree = processWithGfm(`x ${short}\nreal\n`);
      expect(findNodes(tree, "html").length).toBe(0);
      expect(
        findNodes(tree, "text")
          .map((n) => n.value)
          .join(""),
      ).toContain(short);
    }
  });

  it("folds a definition whose body spans several blocks", () => {
    // The fence inside the definition makes its body two blocks, which has no
    // inline form to splice; Obsidian just reads the whole thing as prose.
    const tree = processWithGfm(
      "prose\n[^1]: lazy label\n    ```\nlive[^9] text\n",
    );
    expect(rootTypes(tree)).toEqual(["paragraph"]);
    expect(findNodes(tree, "footnoteDefinition").length).toBe(0);
  });

  it("lets a tab continue a definition inside a quote", () => {
    const tree = processWithGfm(
      "para.\n\n> [^9]: stray\n>\n>\tbody cites[^b]\n\n[^b]: bee\n",
    );
    const quoted = findNodes(tree, "footnoteDefinition")[0];
    expect(quoted.children.length).toBe(2);
    // Inside the definition it renders in the footnote list, not the body.
    expect(findNodes(tree, "paragraph").length).toBe(4);
  });

  describe("residue left by an earlier pass", () => {
    it("follows a recovered definition with its references", () => {
      // The frontmatter mis-parse labelled the definition `^1`, so `[^1]`
      // elsewhere resolved against it as a link reference rendering as `^1`.
      const tree = processWithGfm(
        "---\nfootnote-prefix: 2.\n...\nbody[^1]\n\n[^1]: d\n",
      );
      expect(findNodes(tree, "linkReference").length).toBe(0);
      expect(findNodes(tree, "footnoteReference").length).toBe(1);
    });

    it("merges two quotes with nothing between them", () => {
      const tree = processWithGfm(
        "> closing words[^1]\n[^9]: orphan\n> ---\n\n[^1]: used\n",
      );
      expect(rootTypes(tree)).toEqual(["blockquote", "footnoteDefinition"]);
    });

    it("keeps quotes separated by a blank line apart", () => {
      expect(rootTypes(processWithGfm("> a\n\n> b\n"))).toEqual([
        "blockquote",
        "blockquote",
      ]);
    });
  });

  describe("a list absorbing the line below it", () => {
    it("absorbs a definition under an empty item", () => {
      expect(rootTypes(processWithGfm("-\n[^3]: real definition\n"))).toEqual([
        "list",
      ]);
    });

    it("absorbs a definition and the table under it", () => {
      const tree = processWithGfm(
        "-      item\n[^1]: body\n| a | b |\n| --- | --- |\n",
      );
      expect(rootTypes(tree)).toEqual(["list"]);
    });

    it("absorbs a math block opened on a lazy line", () => {
      expect(rootTypes(processWithGfm("- item\nx $$\n$$ tail\n"))).toEqual([
        "list",
      ]);
    });

    it("still stops at a blank line", () => {
      expect(rootTypes(processWithGfm("- item\n\n[^3]: real\n"))).toEqual([
        "list",
        "footnoteDefinition",
      ]);
    });
  });

  describe("an unclosed block in a container", () => {
    it("lets a `$$` block in a quote swallow the lazy line", () => {
      const tree = processWithGfm("> $$\nlazy[^1]\n");
      expect(findNodes(tree, "math").length).toBe(1);
      // Swallowed, so the `[^1]` is formula text and never a reference.
      expect(findNodes(tree, "footnoteReference").length).toBe(0);
      expect(findNodes(tree, "paragraph").length).toBe(0);
    });

    it("leaves a closed `$$` block alone", () => {
      const tree = processWithGfm("> $$\n> x\n> $$\n\nafter\n");
      expect(findNodes(tree, "math").length).toBe(1);
      expect(findNodes(tree, "paragraph").length).toBe(1);
    });
  });

  describe("splitting a definition inside a quote", () => {
    it("splits at a pipeless table", () => {
      const tree = processWithGfm(
        "> [^1]: body\n> a | b\n> --- | ---\n\ntext[^1]\n",
      );
      const quote = findNodes(tree, "blockquote")[0];
      expect(findNodes(quote, "table").length).toBe(1);
      expect(findNodes(quote, "footnoteDefinition").length).toBe(1);
    });

    it("splits at a link reference definition", () => {
      const tree = processWithGfm("[^1]: body\n[foo]: /url\nmore\n\nuse[^1]\n");
      expect(rootTypes(tree).slice(0, 3)).toEqual([
        "footnoteDefinition",
        "definition",
        "paragraph",
      ]);
    });

    it("splits at a setext underline", () => {
      const tree = processWithGfm("> [^2]: body\n> cont\n> ===\n");
      expect(findNodes(tree, "heading").length).toBe(1);
      expect(findNodes(tree, "footnoteDefinition").length).toBe(1);
    });

    it("keeps the split halves on their real source lines", () => {
      const tree = processWithGfm("> [^2]: body\n> cont\n> ===\n");
      const heading = findNodes(tree, "heading")[0];
      expect(heading.position.start.line).toBe(2);
    });
  });

  describe("setext underlines", () => {
    it("needs the underline to stand alone", () => {
      expect(rootTypes(processWithGfm("H\n===\n"))).toEqual(["heading"]);
      expect(rootTypes(processWithGfm("H\n---\n"))).toEqual(["heading"]);
      // CommonMark allows indent and trailing space here; remark-parse@8 does
      // not, and Obsidian agrees with it on every variant measured.
      for (const md of ["H\n  ===\n", "H\n=== \n", "H\n===\t\n"]) {
        expect(rootTypes(processWithGfm(md))).toEqual(["paragraph"]);
      }
    });

    it("keeps a one-line heading over a definition", () => {
      expect(rootTypes(processWithGfm("H\n===\n[^1]: real\n"))).toEqual([
        "heading",
        "footnoteDefinition",
      ]);
    });

    it("merges a multi-line one into the paragraph", () => {
      expect(rootTypes(processWithGfm("para\nmore\n===\n[^2]: b\n"))).toEqual([
        "paragraph",
      ]);
    });

    it("measures content from the children, not the reported start", () => {
      // micromark reports a setext heading starting at the block before it, so
      // this one claims to begin inside the definition it never contained.
      expect(
        rootTypes(processWithGfm("[ref]: /url\npara\n===\n[^1]: x\n")),
      ).toEqual(["definition", "heading", "footnoteDefinition"]);
    });

    it("lets a definition fold into the demoted paragraph", () => {
      expect(rootTypes(processWithGfm("H\n  ===\n[^1]: real\n"))).toEqual([
        "paragraph",
      ]);
    });

    it("still ends a heading at a definition when the underline is clean", () => {
      expect(rootTypes(processWithGfm("H\n===\n[^1]: real\n"))).toEqual([
        "heading",
        "footnoteDefinition",
      ]);
    });
  });

  describe("a `$$` ending a line inside a container", () => {
    it("opens a block in a quote but not at the document level", () => {
      // Display math whose tex keeps its line endings, as Obsidian records it
      // (`math/midline-quote`: display, tex "\nx\n").
      const [quoted] = findNodes(
        processWithGfm("> tail $$\n> x\n> $$\n"),
        "inlineMath",
      );
      expect(quoted.value).toBe("\nx\n");
      expect(quoted.data.display).toBe(true);
      // At root the same three lines stay prose plus an empty formula.
      expect(
        findNodes(processWithGfm("tail $$\nx\n$$\n"), "math")[0].value,
      ).toBe("");
    });

    it("reaches an opener inside a definition nested in a quote", () => {
      const tree = processWithGfm("> [^1]: def\n> tail $$\n> x\n> $$\n");
      const definition = findNodes(tree, "footnoteDefinition")[0];
      // Inside the definition, so an unreferenced one hides it as Obsidian does.
      expect(findNodes(definition, "inlineMath").length).toBe(1);
    });

    it("keeps every construct before the opener under strict", () => {
      // The pass used to rebuild the paragraph as one text node from the source, so all of
      // these came back as their raw characters. `remark-math` keeps the code span.
      const strict = { preset: "strict" } as const;
      const listed = processWithGfm("* p `c` end.\n   2) $$\n\t$$\n", strict);
      expect(findNodes(listed, "inlineCode").map((n) => n.value)).toEqual([
        "c",
      ]);
      const quoted = processWithGfm(
        "> **bold** *em* [[w]] #tag $$\n> x\n> $$\n",
        strict,
      );
      expect(findNodes(quoted, "strong").length).toBe(1);
      expect(findNodes(quoted, "emphasis").length).toBe(1);
      expect(findNodes(quoted, "wikilink").length).toBe(1);
      expect(findNodes(quoted, "tag").length).toBe(1);
      // On the quote's last line the closing `$$` is the paragraph's text, so the formula is
      // display math inside it, as `legacy` and Obsidian read it.
      expect(findNodes(quoted, "inlineMath").map((n) => n.value)).toEqual([
        "x",
      ]);
    });

    it("renders the formula it opens, under both presets", async () => {
      // `mdast-util-to-hast` renders from `data.hChildren`, which the pass used to leave empty
      // while it filled `value`: under strict the block came out as an empty `<code>`.
      const render = async (md: string, preset: "legacy" | "strict") =>
        String(
          await unified()
            .use(remarkParse)
            .use(remarkObsidian, { preset })
            .use(remarkRehype)
            .use(rehypeStringify)
            .process(md),
        );
      for (const preset of ["legacy", "strict"] as const) {
        for (const md of [
          "1. Hello $$\n   Math\n   $$\n2.\n",
          "> Hello $$\n> Math\n> $$\n",
        ]) {
          expect(await render(md, preset)).toMatch(/math-display">\s*Math\s*</);
        }
      }
      // The list item's indentation is the container's, not the formula's.
      const listed = processWithGfm("1. Hello $$\n   Math\n   $$\n2.\n", {
        preset: "strict",
      });
      expect(findNodes(listed, "math").map((n) => n.value)).toEqual(["Math"]);
    });
  });

  describe("display math delimiter width", () => {
    it("opens an empty span for an over-long `$$` run", () => {
      // Obsidian pairs `$$` with the very next `$$`, so this is empty math
      // followed by literal text rather than a formula.
      const tree = processWithGfm("$$$$x^2$$\n");
      expect(
        findNodes(tree, "text")
          .map((n) => n.value)
          .join(""),
      ).toContain("x^2");
    });

    it("still parses an ordinary display span", () => {
      const tree = processWithGfm("$$x^2$$\n");
      expect(
        findNodes(tree, "text")
          .map((n) => n.value)
          .join(""),
      ).not.toContain("x^2");
    });
  });

  describe("table delimiter width", () => {
    it("builds a table and keeps every header cell", () => {
      const tree = processWithGfm("| a | b |\n| --- |\n[^1]: x\n");
      expect(rootTypes(tree)).toEqual(["table", "footnoteDefinition"]);
      // A short delimiter supplies alignment, it does not drop a column: a
      // real Reading View renders both cells. The detached renderer the
      // recorder uses shows one, which is a rendering difference.
      expect(findNodes(tree, "tableCell").length).toBe(2);
    });

    it("leaves a matching header and delimiter to the parser", () => {
      const tree = processWithGfm("| a | b |\n| --- | --- |\n");
      expect(findNodes(tree, "tableCell").length).toBe(2);
    });
  });

  describe("table row pipe style", () => {
    it("ends a table at a body row that drops the outer pipes", () => {
      const tree = processWithGfm("| a | b |\n| --- | --- |\nc | d\n");
      expect(rootTypes(tree)).toEqual(["table", "paragraph"]);
      expect(findNodes(tree, "tableRow").length).toBe(1);
    });

    it("keeps a pipeless body row under a pipeless header", () => {
      const tree = processWithGfm("a | b\n--- | ---\nc | d\n");
      expect(findNodes(tree, "tableRow").length).toBe(2);
    });
  });

  describe("a list under a footnote definition", () => {
    it("keeps an ordered list that cannot interrupt inside the definition", () => {
      const tree = processWithGfm(
        "text[^1] here\n\n[^1]: body\n2. item text\n",
      );
      expect(rootTypes(tree)).toEqual(["paragraph", "footnoteDefinition"]);
    });

    it("still ends the definition at a list that can interrupt", () => {
      const tree = processWithGfm(
        "text[^1] here\n\n[^1]: body\n1. item text\n",
      );
      expect(rootTypes(tree)).toEqual([
        "paragraph",
        "footnoteDefinition",
        "list",
      ]);
    });
  });

  describe("legacy link reference definitions", () => {
    it("turns a definition legacy would reject into prose", () => {
      const tree = processWithGfm("[foo]: [^9]\n\nuse[^9]\n\n[^9]: nine\n");
      expect(findNodes(tree, "definition").length).toBe(0);
      expect(rootTypes(tree)).toEqual([
        "paragraph",
        "paragraph",
        "footnoteDefinition",
      ]);
    });

    it("promotes prose legacy would read as a definition", () => {
      const tree = processWithGfm("[a[b]: /url\n[^1]: x\n");
      expect(rootTypes(tree)).toEqual(["definition", "footnoteDefinition"]);
      expect(findNodes(tree, "definition")[0].label).toBe("a[b");
    });

    it("leaves a definition legacy accepts alone", () => {
      const tree = processWithGfm("[foo]: /url\n\n[foo]\n");
      expect(findNodes(tree, "definition").length).toBe(1);
    });
  });

  describe("lexically paired comment regions", () => {
    it("gives a definition the whole region its indented opener started", () => {
      const tree = processWithGfm(
        "x[^1] y[^2]\n\n[^1]: one\n    %%\nhidden[^2] text\n%%\n\ntail\n",
      );
      expect(rootTypes(tree)).toEqual([
        "paragraph",
        "footnoteDefinition",
        "paragraph",
      ]);
    });

    it("does not let an unclosed region swallow a later definition", () => {
      const tree = processWithGfm(
        "x[^1]\n\n> %%\n> [^1]: dead\n\n[^1]: live\n",
      );
      // The quoted comment ends with its quote (F2), so the root label defines...
      expect(rootTypes(tree)).toEqual([
        "paragraph",
        "blockquote",
        "footnoteDefinition",
      ]);
      // ...and the buried one is read as a reference, as `metadataCache` indexes it.
      const [comment] = findNodes(tree, "comment");
      expect(findNodes(comment, "footnoteReference").length).toBe(1);
    });

    it("does not let a region swallow a line that opens a block", () => {
      const tree = processWithGfm(
        "a[^1]\n\n[^9]: orphan\n    %%\n[^1]: one\n%%\n",
      );
      expect(findNodes(tree, "footnoteDefinition").length).toBe(2);
    });

    it("gives a definition the whole html comment its opener started", () => {
      const tree = processWithGfm(
        "x[^1] y[^2]\n\n[^1]: one\n    <!--\nhidden[^2] text\n-->\n\ntail\n",
      );
      expect(rootTypes(tree)).toEqual([
        "paragraph",
        "footnoteDefinition",
        "paragraph",
      ]);
    });
  });

  describe("legacy highlight scanning", () => {
    const content = (md: string): string =>
      findNodes(findNodes(processWithGfm(md), "highlight")[0], "text")
        .map((n) => n.value)
        .join("");

    it("leaves the first marker of an over-long opening run literal", () => {
      expect(content("====text==\n")).toBe("=text");
      expect(content("====text====\n")).toBe("=text");
    });

    it("leaves a surplus closing run literal", () => {
      expect(
        findNodes(processWithGfm("====text====\n"), "text")
          .map((n) => n.value)
          .join(""),
      ).toBe("==text==");
    });

    it("keeps scanning past a closer that would end in whitespace", () => {
      // Stopping at the first `==` leaves `=\n[^2]: b\n`, which ends in a
      // newline; carrying on takes the next `=` into the content and lands on
      // a closer that does not. Leading whitespace has no such remedy.
      expect(legacyHighlightQueue("===\n[^2]: b\n===")).toBe("=\n[^2]: b\n=");
      expect(legacyHighlightQueue("== text==")).toBe(null);
    });

    it("answers as testing the whole content at each closer does", () => {
      // The rule as this function first ran it, quadratic per opener on a run of `==` after
      // whitespace. The speed-up test cannot see a change here, since both readers call it.
      const wholeContent = (value: string): string | null => {
        if (value.charAt(0) !== "=" || value.charAt(1) !== "=") return null;
        let queue = "";
        for (let index = 2; index < value.length; index++) {
          const character = value.charAt(index);
          if (character === "=" && value.charAt(index + 1) === "=") {
            if (!queue.trim() || /^\s/u.test(queue)) return null;
            if (!/\s$/u.test(queue)) return queue;
          }
          queue += character;
        }
        return null;
      };
      const alphabet = ["=", "a", " ", "\n", "\u00a0", "\ud83d\ude00"];
      let docs = ["=="];
      let closed = 0;
      const differ: string[] = [];
      for (let length = 1; length <= 7; length++) {
        docs = docs.flatMap((doc) => alphabet.map((c) => doc + c));
        for (const doc of docs) {
          const answer = legacyHighlightQueue(doc);
          if (answer !== null) closed++;
          if (answer !== wholeContent(doc)) differ.push(JSON.stringify(doc));
        }
      }
      expect(differ).toEqual([]);
      expect(closed).toBeGreaterThan(9_000);
    });

    it("lets a later opener close after an earlier one found no closer", () => {
      // A closer is a fact about its own `==`, so an opener that read to the end and found none
      // speaks for every later one, but not one that stopped early. Each case below starts with
      // an opener that fails, and each preset must still read what follows it.
      const units = ["==a ", "== ", "====", "==a==", "=== ", "="];
      let docs = ["x"];
      const shapes: string[] = [];
      for (let length = 1; length <= 4; length++) {
        docs = docs.flatMap((doc) => units.map((unit) => doc + unit));
        shapes.push(...docs);
      }
      shapes.push(
        "==a\n==b==",
        "== a\n==b==",
        "==a\n== b==",
        "==a \n==b",
        "==a \n==b \n==c==",
        "====\n==b==",
        "x\n==a\n==b\n==c==",
      );
      // The readings the rule gives by trying each `==` in turn, none remembered.
      const byTurns = (doc: string): string[] => {
        const bodies: string[] = [];
        let at = doc.indexOf("==");
        while (at !== -1) {
          const body = legacyHighlightQueue(doc.slice(at));
          if (body !== null) bodies.push(body);
          at = doc.indexOf("==", body === null ? at + 1 : at + 4 + body.length);
        }
        return bodies;
      };
      let highlighted = 0;
      for (const preset of ["legacy", "strict"] as const) {
        const differ = shapes.filter((doc) => {
          // By source span: `legacy` keeps a line ending in a body as a break, not in its text.
          const found = findNodes(
            processWithGfm(doc, { preset }),
            "highlight",
          ).map((node) =>
            doc.slice(
              (node.position.start.offset as number) + 2,
              (node.position.end.offset as number) - 2,
            ),
          );
          highlighted += found.length;
          return JSON.stringify(found) !== JSON.stringify(byTurns(doc));
        });
        expect(differ).toEqual([]);
      }
      expect(highlighted).toBeGreaterThan(1_000);
    }, 60_000);

    it("does not highlight content padded with whitespace", () => {
      for (const md of [
        "before == text== after\n",
        "before ==text == after\n",
      ]) {
        expect(findNodes(processWithGfm(md), "highlight").length).toBe(0);
      }
    });

    it("still nests inline syntax and spans lines", () => {
      const nested = processWithGfm("==a **b** c==\n");
      expect(findNodes(nested, "highlight").length).toBe(1);
      expect(findNodes(nested, "strong").length).toBe(1);
      expect(findNodes(processWithGfm("==a\nb==\n"), "highlight").length).toBe(
        1,
      );
    });
  });

  describe("escaped closing delimiters", () => {
    it("does not let a backslash escape a closing highlight delimiter", () => {
      const tree = processWithGfm("==text\\==\n");
      expect(findNodes(tree, "highlight").length).toBe(1);
      expect(
        findNodes(findNodes(tree, "highlight")[0], "text")
          .map((n) => n.value)
          .join(""),
      ).toBe("text\\");
    });

    it("still escapes an opening highlight delimiter", () => {
      const tree = processWithGfm("\\==text==\n");
      expect(findNodes(tree, "highlight").length).toBe(0);
    });

    it("escapes both delimiters when nothing is open", () => {
      const tree = processWithGfm("\\==text\\==\n");
      expect(findNodes(tree, "highlight").length).toBe(0);
      expect(
        findNodes(tree, "text")
          .map((n) => n.value)
          .join(""),
      ).toBe("==text==");
    });

    it("closes a wikilink on an escaped bracket", () => {
      const link = findNodes(processWithGfm("[[target\\]]\n"), "wikilink")[0];
      expect(link.path).toBe("target");
      expect(link.value).toBe("target\\");
    });

    it("closes an embed on an escaped bracket", () => {
      const link = findNodes(processWithGfm("![[target\\]]\n"), "wikilink")[0];
      expect(link.embedded).toBe(true);
      expect(link.path).toBe("target");
    });
  });

  it("opens a code block for an indented line below a quote", () => {
    const tree = processWithGfm("> quote\n> more\n    code[^1]\n\nafter\n");
    expect(rootTypes(tree)).toEqual(["blockquote", "code", "paragraph"]);
    expect(findNodes(tree, "code")[0].value).toBe("code[^1]");
  });

  it("keeps an unindented lazy line inside the quote", () => {
    const tree = processWithGfm("> quote\nlazy line\n");
    expect(rootTypes(tree)).toEqual(["blockquote"]);
  });

  it("folds a definition under prose inside a quote", () => {
    const tree = processWithGfm("> para\n> [^q]: quoted under prose\n");
    expect(findNodes(tree, "footnoteDefinition").length).toBe(0);
    const quote = findNodes(tree, "blockquote")[0];
    expect(findNodes(quote, "footnoteReference")[0].identifier).toBe("q");
    expect(
      findNodes(quote, "text")
        .map((n) => n.value)
        .join(""),
    ).toContain(": quoted under prose");
  });

  it("re-tokenizes a delimiter a fold pulled into a paragraph", () => {
    // The `===` lines arrive after inline tokenizing has run, so the `==`
    // highlight across them is only found by re-tokenizing the fold.
    const tree = processWithGfm("para\n[^1]: a\n===\n[^2]: b\n===\n[^3]: c\n");
    expect(findNodes(tree, "highlight").length).toBe(1);
  });

  it("leaves a paragraph the tokenizer already judged alone", () => {
    const tree = processWithGfm("a == b\nc == d\n");
    expect(findNodes(tree, "highlight").length).toBe(0);
  });

  it("absorbs an indented continuation into a definition split off a closer", () => {
    const tree = processWithGfm("%%\nx\n%% [^1]: body\n\n    more\n");
    expect(findNodes(tree, "code").length).toBe(0);
    const [definition] = findNodes(tree, "footnoteDefinition");
    expect(findNodes(definition, "text").map((n: any) => n.value)).toContain(
      "more",
    );
  });

  it("leaves an unclosed fence after a definition where it is", () => {
    const tree = processWithGfm("[^1]: def\n\n```\nfake\n");
    expect(findNodes(tree, "code").length).toBe(1);
  });

  it("still starts a definition after a blank line inside a quote", () => {
    const tree = processWithGfm("> para\n>\n> [^q]: real\n");
    expect(findNodes(tree, "footnoteDefinition").length).toBe(1);
  });

  it("carries a definition into a blockquote's lazy continuation", () => {
    const tree = processWithGfm(
      "> [^1]: quoted def\nplain column-0 line\n[^2]: second\n\ntail\n",
    );
    expect(rootTypes(tree)).toEqual(["blockquote", "paragraph"]);
  });

  it("still folds a definition under a list item into its paragraph", () => {
    const tree = processWithGfm("- item\n[^3]: under the item\n");
    expect(rootTypes(tree)).toEqual(["list"]);
    expect(findNodes(tree, "footnoteDefinition").length).toBe(0);
  });

  it("lets a definition freed from a comment read the line below it", () => {
    const tree = processWithGfm("%%\nhidden\n%%[^1]: def\ntext ref\n");
    const definitions = findNodes(tree, "footnoteDefinition");
    expect(definitions.length).toBe(1);
    const inside = findNodes(definitions[0], "text")
      .map((n) => n.value)
      .join("");
    expect(inside).toContain("def");
    expect(inside).toContain("text ref");
  });

  it("still treats a real html comment as html", () => {
    const tree = processWithGfm("x <!-- hidden -->\nreal\n");
    expect(findNodes(tree, "html").length).toBe(1);
  });

  it("leaves a definition with a continuation line alone", () => {
    const tree = processWithGfm("[^1]: x\n    y\n--\n\nuse[^1]\n");
    expect(findNodes(tree, "heading").length).toBe(0);
    expect(findNodes(tree, "footnoteDefinition").length).toBe(1);
  });

  it("round-trips an inline footnote back to markdown", async () => {
    expect(await toMd("text^[inline body]")).toContain("^[inline body]");
  });

  it("promotes a callout blockquote into a callout node", () => {
    const [callout] = findNodes(
      processWithGfm("> [!note] Title\n> Body"),
      "callout",
    );
    expect(callout.calloutType).toBe("note");
    expect(callout.title).toBe("Title");
    expect(callout.collapsed).toBe(null);
    // The title keeps its own nodes under `calloutTitle`, so the callout holds
    // both the title and the body rather than the body alone.
    const [titleNode] = findNodes(callout, "calloutTitle");
    expect(findNodes(titleNode, "text").map((n: any) => n.value)).toEqual([
      "Title",
    ]);
    const body = callout.children.filter((c: any) => c.type !== "calloutTitle");
    expect(
      body.flatMap((b: any) => findNodes(b, "text").map((n: any) => n.value)),
    ).toEqual(["Body"]);
  });

  it("spans the title and the body where they really are", () => {
    const source = "> [!note] Title\n> Body";
    const [callout] = findNodes(processWithGfm(source), "callout");
    const slice = (n: any) =>
      source.slice(n.position.start.offset, n.position.end.offset);
    const [titleNode] = findNodes(callout, "calloutTitle");
    const body = callout.children.find((c: any) => c.type === "paragraph");
    expect(slice(titleNode)).toBe("Title");
    expect(slice(body)).toBe("Body");
  });

  it("spans the body correctly when the callout is nested in a list", () => {
    const source = "- item\n  > [!note]\n  > body";
    const [callout] = findNodes(processWithGfm(source), "callout");
    const body = callout.children.find((c: any) => c.type === "paragraph");
    expect(
      source.slice(body.position.start.offset, body.position.end.offset),
    ).toBe("body");
  });

  it.each([
    [">[!note] T\n> b\n", true, "one space is the most a marker may follow"],
    [">  [!note] T\n> b\n", false, "two spaces put it past the marker column"],
    [
      "> [!note]x\n> y\n",
      false,
      "the marker must end the line or be followed by space",
    ],
    ["> [!note]-x\n> a\n", false, "a fold marker needs the same boundary"],
    ["> [! note]\n> a\n", true, "the type may hold inner whitespace"],
    ["> [!]\n> x\n", false, "the type may not be empty"],
    ["> [!note]\n> b\n", true, "a titleless marker ends the line"],
  ])("%s is a callout: %s", (markdown, expected) => {
    expect(findNodes(processWithGfm(markdown), "callout").length > 0).toBe(
      expected,
    );
  });

  it.each([
    ["%% 50%\nstill text\n", false, "a stray percent disqualifies the opener"],
    ["%%%\ntext\n", false, "so does a third percent"],
    ["%%\nhidden\n%%\n", true, "a clean opener still opens"],
    ["> %%\n> hidden\n> %%\n", true, "container prefixes come first"],
  ])("%s opens a block comment: %s", (markdown, expected) => {
    expect(findNodes(processWithGfm(markdown), "comment").length > 0).toBe(
      expected,
    );
  });

  it.each([
    // A `|` after leading whitespace is a piped row (Obsidian 1.16.2; 1.15 read none here).
    [" | a |\n| --- |\n", true, "a leading space still opens a piped row"],
    ["| a |\n | --- |\n", true, "and so does an indented delimiter"],
    ["a | b\n | --- |\n", false, "the delimiter must match the header"],
    ["| a |\n| --- |\n", true, "agreeing rows build a table"],
    [
      "> [!note]\n> | a |\n> | --- |\n",
      true,
      "a container prefix is not content",
    ],
  ])("%s builds a table: %s", (markdown, expected) => {
    expect(findNodes(processWithGfm(markdown), "table").length > 0).toBe(
      expected,
    );
  });

  it.each([
    ["> [!note] [^1]: x\n", "the remainder is a definition, so no title"],
    ["- > [!note] [^1]: x\n", "a list marker is container prefix too"],
    ["> > [!note] [^1]: x\n", "and so is a second quote level"],
  ])("%s makes the title line a block", (markdown) => {
    const tree = processWithGfm(markdown);
    expect(findNodes(tree, "callout").length).toBe(1);
    expect(findNodes(tree, "footnoteDefinition").length).toBe(1);
  });

  it("still reads a prose remainder as the title", () => {
    const [callout] = findNodes(
      processWithGfm("> [!note] Title\n> B\n"),
      "callout",
    );
    expect(callout.title).toBe("Title");
    expect(findNodes(callout, "footnoteDefinition").length).toBe(0);
  });

  it("makes a footnote reference inside an inline note inert", () => {
    const tree = processWithGfm("^[see [^1]]\n\n[^1]: x\n");
    const [note] = findNodes(tree, "footnote");
    expect(findNodes(note, "footnoteReference").length).toBe(0);
    expect(
      findNodes(note, "text")
        .map((n: any) => n.value)
        .join(""),
    ).toContain("[^1]");
  });

  it("leaves a reference outside an inline note alone", () => {
    const tree = processWithGfm("see [^1]\n\n[^1]: x\n");
    expect(findNodes(tree, "footnoteReference").length).toBe(1);
  });

  // Obsidian 1.16.2 closes frontmatter only on a bare `---`; 1.15 closed on a fence with a tail
  // and read the tail as Markdown.
  it("closes no frontmatter on a fence that carries a tail", () => {
    const tree = processWithGfm("---\na: b\n---[^2]: x\n");
    expect(rootTypes(tree)).toEqual(["thematicBreak", "paragraph"]);
    expect(findNodes(tree, "yaml").length).toBe(0);
  });

  it("reads a fence with a tail as frontmatter content", () => {
    expect(
      rootTypes(processWithGfm("---\na: b\n--- trailing\nc\n---\nBody\n")),
    ).toEqual(["yaml", "paragraph"]);
  });

  it("leaves a bare closing fence to the extension", () => {
    expect(rootTypes(processWithGfm("---\na: b\n---\n\nBody\n"))).toEqual([
      "yaml",
      "paragraph",
    ]);
  });

  it("does not let a %% end a footnote definition", () => {
    const tree = processWithGfm("[^1]: a\n%%\nb\n");
    expect(rootTypes(tree)).toEqual(["footnoteDefinition"]);
    // The `%%` opens a comment INSIDE the definition (D5, F2), which is how Obsidian reads
    // `fuzz:20261003-711`: the label under such a `%%` is indexed as a reference.
    const [definition] = findNodes(tree, "footnoteDefinition");
    expect(findNodes(definition, "comment").length).toBe(1);
  });

  it("still opens a comment after a blank line", () => {
    const tree = processWithGfm("[^1]: a\n\n%%\nb\n%%\n");
    expect(findNodes(tree, "comment").length).toBe(1);
  });

  it("records the fold marker", () => {
    const [folded] = findNodes(processWithGfm("> [!note]- C\n> H"), "callout");
    const [open] = findNodes(processWithGfm("> [!note]+ E\n> S"), "callout");
    expect(folded.collapsed).toBe(true);
    expect(open.collapsed).toBe(false);
  });

  it("leaves the title empty when absent, rather than inventing one", () => {
    // Obsidian *displays* the capitalised type; the node keeps what was written.
    const [callout] = findNodes(
      processWithGfm("> [!warning]\n> Body"),
      "callout",
    );
    expect(callout.title).toBe("");
    expect(callout.calloutType).toBe("warning");
  });

  it("reads a title that carries markup, keeping the markup node", () => {
    const [callout] = findNodes(processWithGfm("> [!note] **a**"), "callout");
    expect(callout.title).toBe("a");
    expect(findNodes(callout, "strong").length).toBe(1);
  });

  it("accepts an unknown callout type, as Obsidian does", () => {
    const [callout] = findNodes(
      processWithGfm("> [!custom] C\n> B"),
      "callout",
    );
    expect(callout.calloutType).toBe("custom");
  });

  it("handles a callout nested in a list item", () => {
    // Inside a list item the newline stays in the text value instead of becoming
    // a break node, which previously made the body get read as the title.
    const [callout] = findNodes(
      processWithGfm("- item\n  > [!note]\n  > body"),
      "callout",
    );
    expect(callout.title).toBe("");
    expect(findNodes(callout, "text").map((n: any) => n.value)).toEqual([
      "body",
    ]);
  });

  it("nests callouts", () => {
    const callouts = findNodes(
      processWithGfm("> [!question] Outer\n> > [!todo] Inner\n> > Body"),
      "callout",
    );
    expect(callouts.length).toBe(2);
    expect(callouts.map((c: any) => c.calloutType)).toEqual([
      "question",
      "todo",
    ]);
  });

  it("leaves an ordinary blockquote alone", () => {
    const tree = processWithGfm("> just a quote");
    expect(findNodes(tree, "callout").length).toBe(0);
    expect(findNodes(tree, "blockquote").length).toBe(1);
  });

  it("hoists a multi-line comment out of the paragraph that swallowed it", () => {
    // Obsidian reports a block comment as its own section even when its closing
    // `%%` sits mid-line, with the rest of that line continuing as a paragraph.
    const tree = processWithGfm("%%\nline %% nested %% line\n%%\nafter");
    expect(findNodes(tree, "root")[0].children.map((n: any) => n.type)).toEqual(
      ["comment", "paragraph", "comment"],
    );
  });

  it("leaves a single-line comment inline", () => {
    const tree = processWithGfm("%%note%% tail");
    expect(findNodes(tree, "root")[0].children.map((n: any) => n.type)).toEqual(
      ["paragraph"],
    );
  });

  it("does not let a footnote definition interrupt a paragraph", () => {
    // Obsidian reads the label as lazy continuation, the way CommonMark treats a
    // link reference definition in the same position; micromark's gfm-footnote
    // lets it interrupt.
    const tree = processWithGfm("a[^1]\nmore text\n[^1]: mid");
    expect(findNodes(tree, "root")[0].children.map((n: any) => n.type)).toEqual(
      ["paragraph"],
    );
    expect(findNodes(tree, "footnoteDefinition").length).toBe(0);
  });

  it("still takes a definition after a blank line", () => {
    const tree = processWithGfm("a[^1]\n\n[^1]: real");
    expect(findNodes(tree, "footnoteDefinition").length).toBe(1);
  });

  it("leaves a multi-block definition body alone", () => {
    // No unambiguous inline form, so folding it would be a guess.
    const tree = processWithGfm("a[^1]\n[^1]: one\n\n    fenced\n");
    expect(findNodes(tree, "root")[0].children.length).toBeGreaterThan(0);
  });

  it("re-parses what follows a block comment's closing %% on the same line", () => {
    // Obsidian ends the comment at its closer and reads the rest of the line as
    // a new block. The tokenizer absorbs that tail on purpose (rejecting there
    // used to drop every later line), so the split is restored here.
    const tree = processWithGfm("%%\nhidden\n%% [^1]: def");
    expect(findNodes(tree, "root")[0].children.map((n: any) => n.type)).toEqual(
      ["comment", "footnoteDefinition"],
    );
  });

  it("keeps later blocks when a comment tail is re-parsed", () => {
    const tree = processWithGfm("%%\nhidden\n%% [^a]: def\n\ntail");
    expect(findNodes(tree, "root")[0].children.map((n: any) => n.type)).toEqual(
      ["comment", "footnoteDefinition", "paragraph"],
    );
  });

  it("leaves a comment with nothing after its closer alone", () => {
    const tree = processWithGfm("%%\nhidden\n%%\n\ntail");
    expect(findNodes(tree, "root")[0].children.map((n: any) => n.type)).toEqual(
      ["comment", "paragraph"],
    );
  });

  it("extends a container over the unindented line that follows it", () => {
    // CommonMark ends the blockquote there; Obsidian keeps the line inside.
    const tree = processWithGfm("> ```\n> fake\n> ```\nreal");
    expect(findNodes(tree, "root")[0].children.map((n: any) => n.type)).toEqual(
      ["blockquote"],
    );
  });

  it("stops at a blank line, which still ends the container", () => {
    // An unclosed fence pulls the list's span over the following newline, so
    // this has to be judged from the source rather than from line numbers.
    const tree = processWithGfm("- ```\n  code\n\nplain");
    expect(findNodes(tree, "root")[0].children.map((n: any) => n.type)).toEqual(
      ["list", "paragraph"],
    );
  });

  it("absorbs into the last item of a list", () => {
    const tree = processWithGfm("- ```\n  code\n  ```\nreal");
    expect(findNodes(tree, "root")[0].children.map((n: any) => n.type)).toEqual(
      ["list"],
    );
  });

  it("ends a footnote definition where a table begins", () => {
    const tree = processWithGfm("[^1]: body\n| a | b |\n| --- | --- |");
    expect(findNodes(tree, "root")[0].children.map((n: any) => n.type)).toEqual(
      ["footnoteDefinition", "table"],
    );
  });

  it("splits on a pipeless table too", () => {
    const tree = processWithGfm("[^1]: body\na | b\n--- | ---\nc | d");
    expect(findNodes(tree, "table").length).toBe(1);
  });

  it("needs the header and delimiter rows to agree about outer pipes", () => {
    // Obsidian reads a pipeless header under a piped delimiter as plain
    // continuation, not a table.
    const tree = processWithGfm("[^1]: body\na | b\n| --- | --- |\nc | d");
    expect(findNodes(tree, "table").length).toBe(0);
  });

  it("does not split a definition that is really lazy continuation", () => {
    // The label belongs to the paragraph above, and a table cannot interrupt a
    // paragraph either, so the whole run stays one block.
    const tree = processWithGfm("prose\n[^1]: lazy\n| a | b |\n| --- | --- |");
    expect(findNodes(tree, "root")[0].children.map((n: any) => n.type)).toEqual(
      ["paragraph"],
    );
  });

  it("keeps a reference whose definition was folded away", () => {
    // GFM binds references while parsing, so the node survives the fold that
    // turns the definition into lazy continuation. Obsidian never saw a
    // definition there and renders the bare name -- but that is the renderer's
    // job. Baring it here would rewrite `[^1]` to `1` in the tree, and a
    // formatter serialising that writes the loss back into the file.
    const tree = processWithGfm("para\n[^1]: a\n\nx[^1]");
    expect(findNodes(tree, "footnoteDefinition").length).toBe(0);
    expect(
      findNodes(tree, "footnoteReference").map((n: any) => n.identifier),
    ).toEqual(["1", "1"]);
  });

  it("keeps a reference bound when its definition survives", () => {
    const tree = processWithGfm("x[^1]\n\n[^1]: real");
    expect(findNodes(tree, "footnoteDefinition").length).toBe(1);
    expect(findNodes(tree, "footnoteReference").length).toBe(1);
  });

  it("folds a definition under a list item into that item", () => {
    const tree = processWithGfm("- item\n[^3]: under the item");
    expect(findNodes(tree, "root")[0].children.map((n: any) => n.type)).toEqual(
      ["list"],
    );
    expect(findNodes(tree, "footnoteDefinition").length).toBe(0);
  });

  it("folds a run of definitions, not just the first", () => {
    // Folding one extends the paragraph, which is what lets the next fold in
    // turn. Iterating backwards left the second behind.
    const tree = processWithGfm("a[^1] b[^2]\n[^2]: first\n[^1]: mid");
    expect(findNodes(tree, "root")[0].children.map((n: any) => n.type)).toEqual(
      ["paragraph"],
    );
    expect(findNodes(tree, "footnoteDefinition").length).toBe(0);
  });

  it("ends a footnote definition at a setext underline", () => {
    // The underline makes the line above it a heading, which ends the
    // definition just as a table header does.
    const tree = processWithGfm("[^1]: body\npara\n===\n    code");
    expect(findNodes(tree, "root")[0].children.map((n: any) => n.type)).toEqual(
      ["footnoteDefinition", "heading", "code"],
    );
  });

  it("leaves no empty title node on a titleless callout", () => {
    // An empty `calloutTitle` still reads as "has a title" downstream, which
    // suppressed the type name Obsidian shows in its place.
    const [callout] = findNodes(processWithGfm("> [!note]\n> body"), "callout");
    expect(findNodes(callout, "calloutTitle").length).toBe(0);
    expect(callout.title).toBe("");
  });

  it("does not crash on flow comment with lazy continuation", () => {
    expect(() => parse("> %%\nlazy line\n%%")).not.toThrow();
  });

  it("does not crash on unterminated flow comment at EOF", () => {
    expect(() => parse("%%\nunclosed comment")).not.toThrow();
    expect(() => parse("%%")).not.toThrow();
    expect(() => parse("before\n%%\nfirst\n\nsecond")).not.toThrow();
  });

  it("does not crash on flow comment with CRLF line endings", () => {
    expect(() => parse("%%\r\ncomment\r\n%%")).not.toThrow();
    expect(() => parse("%%\r\nunclosed")).not.toThrow();
    expect(() => parse("before\r\n%%\r\nblock\r\n%%\r\nafter")).not.toThrow();
  });

  // Regression: a text construct that consumes line endings without emitting
  // `lineEnding` tokens desynchronizes micromark's chunked token chain, so
  // `subtokenize` scans past its splice buffer and throws a RangeError.
  it("does not crash on inline comment spanning multiple line endings", () => {
    expect(() => parse("a%%\nb%%")).not.toThrow();
    expect(() => parse("a%%\nb\nc%%")).not.toThrow();
    expect(() => parse("a%%\nb\nc\nd%%")).not.toThrow();
    expect(() =>
      parse("Note text %%TODO\nfix this\nlater%% end."),
    ).not.toThrow();
  });

  it("does not crash on inline comment spanning lines inside containers", () => {
    expect(() => parse("> a%%\n> b\n> c%%")).not.toThrow();
    expect(() => parse("- a%%\n  b\n  c%%")).not.toThrow();
    expect(() => parse("| a%%\nb\nc%% |")).not.toThrow();
  });

  it("does not crash on inline comment with CRLF line endings", () => {
    expect(() => parse("a%%\r\nb\r\nc%%")).not.toThrow();
    expect(() => parse("a%%\r\nb\r\nc\r\nd%%")).not.toThrow();
  });

  it("does not crash on unterminated inline comment", () => {
    expect(() => parse("a%%\nb\nc")).not.toThrow();
    expect(() => parse("a%%b")).not.toThrow();
    expect(() => parse("a%%")).not.toThrow();
  });

  it("does not crash on inline comment with lazy continuation", () => {
    expect(() => parse("> a%%\nlazy line\nmore%%")).not.toThrow();
    expect(() => parse("- a%%\nlazy line\nmore%%")).not.toThrow();
  });

  it("does not crash on highlights spanning CRLF line endings", () => {
    expect(() => parse("a==b\r\nc\r\nd==")).not.toThrow();
    expect(() => parse("a==b\r\nc\r\nd\r\ne==")).not.toThrow();
    expect(() => parse("a==b\nc\nd==")).not.toThrow();
  });

  // Regression: the legacy ports decide a whole match up front and then consume
  // it, which swallowed line endings inside the span's text token. That
  // desynchronizes micromark's chunked token chain and surfaces as
  // `expected no next token` from `subtokenize`, nowhere near the construct.
  it("does not crash on emphasis spanning line endings", () => {
    for (const eol of ["\n", "\r\n"]) {
      expect(() => parse(`a*b${eol}c${eol}d*`)).not.toThrow();
      expect(() => parse(`a**b${eol}c${eol}d**`)).not.toThrow();
      expect(() => parse(`a*b${eol}c${eol}d${eol}e*`)).not.toThrow();
    }
  });

  it("does not crash on wikilinks spanning CRLF line endings", () => {
    expect(() => parse("a[[b\r\nc\r\nd]]")).not.toThrow();
    expect(() => parse("a[[b\r\nc\r\nd\r\ne]]")).not.toThrow();
    expect(() => parse("a[[b\nc\nd]]")).not.toThrow();
  });

  it("does not treat line-broken wikilinks as markup", () => {
    expect(findNodes(parse("a[[b\r\nc]]"), "wikilink").length).toBe(0);
  });

  // Obsidian highlights span line endings: `==a\nb==` yields a single highlight
  // containing "a\nb". Verified against Obsidian 1.13.7 by the parity harness
  // (`highlight/across-newline`, `token/highlight/newline-body`).
  it("treats line-broken highlights as markup, like Obsidian", () => {
    const highlights = findNodes(parse("a==b\r\nc=="), "highlight");
    expect(highlights.length).toBe(1);
    const text = findNodes(highlights[0], "text")
      .map((n: any) => n.value)
      .join("");
    expect(text).toContain("b");
    expect(text).toContain("c");
  });

  it("parses nested emphasis inside a highlight", () => {
    const [node] = findNodes(parse("==a **b** c=="), "highlight");
    expect(node).toBeDefined();
    expect(findNodes(node, "strong").length).toBe(1);
  });

  it("requires highlight delimiters to flank their content, like Obsidian", () => {
    expect(findNodes(parse("before ==text == after"), "highlight").length).toBe(
      0,
    );
    expect(findNodes(parse("before == text== after"), "highlight").length).toBe(
      0,
    );
    expect(findNodes(parse("== =="), "highlight").length).toBe(0);
    expect(findNodes(parse("==text=="), "highlight").length).toBe(1);
  });

  it("classifies $$..$$ as display math wherever it appears, like Obsidian", () => {
    const inline = processWithGfm("$$E=mc^2$$");
    const [node] = findNodes(inline, "inlineMath");
    expect(node.data?.display).toBe(true);
    expect(node.data?.hProperties?.className).toContain("math-display");

    const [single] = findNodes(processWithGfm("text $x^2$ text"), "inlineMath");
    expect(single.data?.display).toBeUndefined();
  });

  it("reparses a task body as block markdown, like Obsidian", () => {
    const ordered = processWithGfm("- [ ] 1.");
    const [item] = findNodes(ordered, "listItem");
    expect(item.children[0].type).toBe("list");

    const quote = processWithGfm("- [ ] > quote");
    const [quoteItem] = findNodes(quote, "listItem");
    expect(quoteItem.children[0].type).toBe("blockquote");

    // A body that stays a paragraph is where both agree; leave it alone.
    const plain = processWithGfm("- [ ] just text");
    const [plainItem] = findNodes(plain, "listItem");
    expect(plainItem.children[0].type).toBe("paragraph");
  });

  it("ends a tag at the next hash and starts one after an inline construct", () => {
    expect(
      findNodes(parse("#tag#tag"), "tag").map((n: any) => n.value),
    ).toEqual(["tag", "tag"]);
    expect(
      findNodes(parse("a**b**#next"), "tag").map((n: any) => n.value),
    ).toEqual(["next"]);
    expect(findNodes(parse("foo#next"), "tag").length).toBe(0);
    expect(findNodes(parse("(foo)#next"), "tag").length).toBe(0);
  });

  it("rejects `[[` inside a wikilink target, like Obsidian", () => {
    expect(
      findNodes(parse("[[[[target]]"), "wikilink").map((n: any) => n.path),
    ).toEqual(["[target"]);
    expect(
      findNodes(parse("![[![[target]]]]"), "wikilink").map((n: any) => ({
        path: n.path,
        embedded: n.embedded,
      })),
    ).toEqual([{ path: "target", embedded: true }]);
    // A single `[` is still a legal target character.
    expect(
      findNodes(parse("[[a[b]]"), "wikilink").map((n: any) => n.path),
    ).toEqual(["a[b"]);
  });

  it("keeps both lines of a highlight, its line ending a positioned break", () => {
    // `parse` alone already returns the finished legacy tree: remark-parse 8 reads the break.
    const [node] = findNodes(parse("==a\nb=="), "highlight");
    expect(node.children.map((c: any) => c.type)).toEqual([
      "text",
      "break",
      "text",
    ]);
    expect(node.children[1].position.start.offset).toBe(3);
  });

  it("does not treat a currency amount as inline math", () => {
    expect(findNodes(parse("$5 and $10"), "inlineMath").length).toBe(0);
    expect(findNodes(parse("costs $20,000 today"), "inlineMath").length).toBe(
      0,
    );
    expect(findNodes(parse("text $x^2$ text"), "inlineMath").length).toBe(1);
  });

  it("does not pair a mid-line %% with one on a later line", () => {
    // F1: `x %%` is no opener, and an inline pair closes on its own line. Obsidian renders
    // `callout/title-comment-crosses-body`'s `T %%` / `hidden` as text for the same reason.
    const block = processWithGfm("before a%%\nhidden\nmore hidden%% after");
    expect(findNodes(block, "comment").length).toBe(0);
    const texts = findRendered(block, "text").map((n: any) => n.value);
    expect(texts.join(" ")).toContain("before a%%");
    expect(texts.join(" ")).toContain("hidden");
  });

  it("keeps text following a mid-line %% intact", () => {
    const tree = processWithGfm("start %%c1\nc2\nc3%% [[link]] end");
    expect(findNodes(tree, "comment").length).toBe(0);
    const [link] = findNodes(tree, "wikilink");
    expect(link.path).toBe("link");
    expect(
      findNodes(tree, "text")
        .map((n: any) => n.value)
        .join(" "),
    ).toContain("end");
  });

  it("does not parse highlights inside code", () => {
    const fenced = parse("```\n==not a highlight==\n```");
    expect(findNodes(fenced, "highlight").length).toBe(0);

    const inline = parse("`==not a highlight==`");
    expect(findNodes(inline, "highlight").length).toBe(0);
  });

  it("does not parse comments inside math blocks", () => {
    const processor = unified()
      .use(remarkParse)
      .use(remarkMath)
      .use(remarkObsidian);

    const mathBlock = processor.parse("$$\n%%not a comment%%\n$$");
    expect(findNodes(mathBlock, "comment").length).toBe(0);

    const inlineMath = processor.parse("$%%not a comment%%$");
    expect(findNodes(inlineMath, "comment").length).toBe(0);
  });

  it("parses tags", () => {
    const tags = parse("#tag #nested/tag #tag-with-dashes #tag_underscores");
    const tagNodes = findNodes(tags, "tag");
    expect(tagNodes.map((node) => node.value)).toEqual([
      "tag",
      "nested/tag",
      "tag-with-dashes",
      "tag_underscores",
    ]);

    const numeric = parse("#123");
    expect(findNodes(numeric, "tag").length).toBe(0);

    const afterSpace = parse("hello #tag");
    const [afterSpaceNode] = findNodes(afterSpace, "tag");
    expect(afterSpaceNode.value).toBe("tag");
  });

  it("reads a tag's characters as Obsidian does, under both presets", () => {
    // Asked of Obsidian 1.15.0. A tag runs through anything but whitespace, ASCII punctuation
    // other than `/ _ -`, and the General and Supplemental Punctuation blocks -- so `§`, `€`,
    // arrows and CJK punctuation continue it, `’` and `…` end it, and a ZWJ emoji sequence ends
    // at its first joiner. Issue #1: an astral emoji, `#📚`, starts one. No recorded document
    // holds any of these, so this is their only gate.
    const cases: Array<[string, string[]]> = [
      ["#📚/status/finished", ["📚/status/finished"]],
      ["#🗓️/2024/01/07", ["🗓️/2024/01/07"]],
      ["#§section x", ["§section"]],
      ["#a€b x", ["a€b"]],
      ["#a→b x", ["a→b"]],
      ["#a「b」 x", ["a「b」"]],
      ["#a，b x", ["a，b"]],
      ["#a’b x", ["a"]],
      ["#a…b x", ["a"]],
      ["#👨‍👩‍👧 x", ["👨"]],
      ["#/a x", ["/a"]],
      ["#٠١ x", ["٠١"]],
      ["#123 x", []],
    ];
    for (const preset of ["legacy", "strict"] as const) {
      for (const [md, expected] of cases) {
        const tree = processWithGfm(md, { preset });
        expect(
          findNodes(tree, "tag").map((node) => node.value),
          `${preset} ${md}`,
        ).toEqual(expected);
      }
    }
  });

  it("parses tags immediately followed by wikilink on next line", () => {
    // Regression: tag followed by wikilink without blank line caused
    // "Invalid code point -4" because isTagChar didn't guard against
    // negative micromark codes (lineFeed = -4).
    const tagThenEmbed = parse("#tag\n![[image.jpg]]");
    const tagNodes = findNodes(tagThenEmbed, "tag");
    expect(tagNodes.length).toBe(1);
    expect(tagNodes[0].value).toBe("tag");
    const wikiNodes = findNodes(tagThenEmbed, "wikilink");
    expect(wikiNodes.length).toBe(1);
    expect(wikiNodes[0].path).toBe("image.jpg");

    const multiTags = parse("#foo #bar\n![[img.png]]");
    const multiTagNodes = findNodes(multiTags, "tag");
    expect(multiTagNodes.map((n: any) => n.value)).toEqual(["foo", "bar"]);
    expect(findNodes(multiTags, "wikilink").length).toBe(1);

    const withBlank = parse("#tag\n\n![[image.jpg]]");
    expect(findNodes(withBlank, "tag").length).toBe(1);
    expect(findNodes(withBlank, "wikilink").length).toBe(1);
  });

  it("parses mixed inline syntax", () => {
    const mixed = parse("Mix [[page]] ==hi== #tag");
    expect(findNodes(mixed, "wikilink").length).toBe(1);
    expect(findNodes(mixed, "highlight").length).toBe(1);
    expect(findNodes(mixed, "tag").length).toBe(1);
  });

  it("respects options", () => {
    const noWiki = parse("[[page]]", { wikilinks: false });
    expect(findNodes(noWiki, "wikilink").length).toBe(0);

    const noHighlight = parse("==hello==", { highlights: false });
    expect(findNodes(noHighlight, "highlight").length).toBe(0);

    const noTags = parse("#tag", { tags: false });
    expect(findNodes(noTags, "tag").length).toBe(0);
  });

  it("parses custom task characters", () => {
    const md = [
      "- [?] question",
      "- [!] important",
      "- [>] forwarded",
      "- [/] partial",
      "- [s] special",
      "- [-] cancelled",
      "- [x] done",
      "- [ ] todo",
    ].join("\n");

    const tree = processWithGfm(md);
    const items = findNodes(tree, "listItem");
    expect(items).toHaveLength(8);

    expect(items[0].checked).toBe(true);
    expect(items[0].data.taskChar).toBe("?");
    expect(items[1].checked).toBe(true);
    expect(items[1].data.taskChar).toBe("!");
    expect(items[2].checked).toBe(true);
    expect(items[2].data.taskChar).toBe(">");
    expect(items[3].checked).toBe(true);
    expect(items[3].data.taskChar).toBe("/");
    expect(items[4].checked).toBe(true);
    expect(items[4].data.taskChar).toBe("s");
    expect(items[5].checked).toBe(true);
    expect(items[5].data.taskChar).toBe("-");

    expect(items[6].checked).toBe(true);
    expect(items[6].data.taskChar).toBe("x");
    expect(items[7].checked).toBe(false);
    expect(items[7].data.taskChar).toBe(" ");

    const getText = (item: any) =>
      findNodes(item, "text")
        .map((n: any) => n.value)
        .join("");
    expect(getText(items[0])).toBe("question");
    expect(getText(items[6])).toBe("done");
    expect(getText(items[7])).toBe("todo");
  });

  it("preserves uppercase X in task checkboxes", () => {
    const md = ["- [X] done uppercase", "- [x] done lowercase"].join("\n");

    const tree = processWithGfm(md);
    const items = findNodes(tree, "listItem");
    expect(items).toHaveLength(2);

    expect(items[0].checked).toBe(true);
    expect(items[0].data.taskChar).toBe("X");
    expect(items[1].checked).toBe(true);
    expect(items[1].data.taskChar).toBe("x");
  });

  it("respects customTaskChars option", () => {
    const md = "- [?] question";
    const disabled = processWithGfm(md, { customTaskChars: false });
    const items = findNodes(disabled, "listItem");
    expect(items[0].checked).toBeNull();
    expect(items[0].data).toBeUndefined();
  });

  it("renders custom task characters as checkboxes in HTML output", async () => {
    const md = [
      "- [?] question",
      "- [!] important",
      "- [x] done",
      "- [ ] todo",
    ].join("\n");

    const html = await toHtml(md);

    expect(html).toContain('class="task-list-item"');
    expect(html).toContain('class="contains-task-list"');

    expect(html).toContain('data-task-char="?"');
    expect(html).toContain('data-task-char="!"');
    expect(html).toContain('data-task-char="x"');
    expect(html).toContain('data-task-char=" "');

    const checkboxCount = (html.match(/type="checkbox"/g) || []).length;
    expect(checkboxCount).toBe(4);

    expect(html).toContain("checked");
  });

  describe("math support", () => {
    it("parses inline math into inlineMath nodes", () => {
      const tree = parse("$x_i$");
      const nodes = findNodes(tree, "inlineMath");
      expect(nodes.length).toBe(1);
      expect(nodes[0].value).toBe("x_i");
    });

    it("parses display math into math nodes", () => {
      const tree = parse("$$\nx_{ij} = y\n$$");
      const nodes = findNodes(tree, "math");
      expect(nodes.length).toBe(1);
      expect(nodes[0].value).toBe("x_{ij} = y");
    });

    it("round-trips inline math without escaping underscores", async () => {
      expect(await toMd("$x_i$")).toBe("$x_i$\n");
    });

    it("round-trips inline math with multiple subscripts", async () => {
      expect(await toMd("$a_{ij} + b_{kl}$")).toBe("$a_{ij} + b_{kl}$\n");
    });

    it("round-trips display math without escaping", async () => {
      const input = "$$\nx_{ij} = y\n$$";
      const result = await toMd(input);
      expect(result).toContain("x_{ij} = y");
      expect(result).not.toContain("\\_");
    });

    it("round-trips inline math with equals sign", async () => {
      expect(await toMd("$a = b$")).toBe("$a = b$\n");
    });

    it("does not parse math when math option is false", () => {
      const tree = parse("$x_i$", { math: false });
      expect(findNodes(tree, "inlineMath").length).toBe(0);
    });
  });

  describe("toMarkdown serialization", () => {
    it("round-trips basic wikilinks", async () => {
      expect(await toMd("[[page]]")).toBe("[[page]]\n");
    });

    it("round-trips wikilinks with alias", async () => {
      expect(await toMd("[[page|display name]]")).toBe(
        "[[page|display name]]\n",
      );
    });

    it("round-trips wikilinks with heading", async () => {
      expect(await toMd("[[page#heading]]")).toBe("[[page#heading]]\n");
    });

    it("round-trips wikilinks with heading and alias", async () => {
      expect(await toMd("[[page#heading|alias]]")).toBe(
        "[[page#heading|alias]]\n",
      );
    });

    it("round-trips embedded wikilinks", async () => {
      expect(await toMd("![[embed]]")).toBe("![[embed]]\n");
    });

    it("round-trips embedded wikilinks with alias", async () => {
      expect(await toMd("![[image.png|alt 100x200]]")).toBe(
        "![[image.png|alt 100x200]]\n",
      );
    });

    it("round-trips block references", async () => {
      expect(await toMd("[[page#^blockref]]")).toBe("[[page#^blockref]]\n");
    });

    it("round-trips heading-only links", async () => {
      expect(await toMd("[[#heading]]")).toBe("[[#heading]]\n");
    });

    it("round-trips highlights", async () => {
      expect(await toMd("==hello==")).toBe("==hello==\n");
    });

    it("round-trips tags", async () => {
      const result = await toMd("hello #tag");
      expect(result).toBe("hello #tag\n");
    });

    it("round-trips mixed inline syntax", async () => {
      const result = await toMd("Mix [[page]] ==hi== #tag");
      expect(result).toBe("Mix [[page]] ==hi== #tag\n");
    });

    it("round-trips unchecked task list items", async () => {
      expect(await toMd("- [ ] unchecked")).toBe("* [ ] unchecked\n");
    });

    it("round-trips checked task list items", async () => {
      expect(await toMd("- [x] checked")).toBe("* [x] checked\n");
    });

    it("round-trips uppercase X task list items", async () => {
      expect(await toMd("- [X] done")).toBe("* [X] done\n");
    });

    it("round-trips custom task characters", async () => {
      const input = "- [/] in progress\n- [-] cancelled\n- [>] forwarded\n";
      const result = await toMd(input);
      expect(result).toContain("[/] in progress");
      expect(result).toContain("[-] cancelled");
      expect(result).toContain("[>] forwarded");
    });

    it("round-trips mixed task and non-task items", async () => {
      const input = "- [ ] task\n- regular\n- [x] done\n";
      const result = await toMd(input);
      expect(result).toContain("[ ] task");
      expect(result).toContain("regular");
      expect(result).toContain("[x] done");
    });

    it("round-trips nested task lists", async () => {
      const input = "- [ ] parent\n    - [x] child\n";
      const result = await toMd(input);
      expect(result).toContain("[ ] parent");
      expect(result).toContain("[x] child");
    });

    it("serializes comments when not stripped", async () => {
      // Use lower-level API: parse with comment syntax but don't run
      // the plugin's tree transform that strips comments
      const processor = unified()
        .use(remarkParse)
        // `strict`: the comment syntax is registered by hand below as a micromark extension,
        // and under `legacy` the parser is remark-parse 8, which reads none -- the text would
        // stay text, and a literal `%%` is now escaped on the way out.
        .use(remarkObsidian, {
          preset: "strict",
          comments: false,
          customTaskChars: false,
        })
        .use(remarkStringify);

      const data = processor.data();
      const { commentSyntax, commentFromMarkdown, commentToMarkdown } =
        await import("../src/index.js");
      data.micromarkExtensions ??= [];
      data.fromMarkdownExtensions ??= [];
      data.toMarkdownExtensions ??= [];
      data.micromarkExtensions.push(commentSyntax());
      data.fromMarkdownExtensions.push(commentFromMarkdown());
      data.toMarkdownExtensions.push(commentToMarkdown());

      const result = await processor.process("%%hidden%%");
      expect(String(result)).toBe("%%hidden%%\n");
    });

    it("preserves line endings in multiline comment values", async () => {
      const processor = unified()
        .use(remarkParse)
        // `strict`: the comment syntax is registered by hand below as a micromark extension,
        // and under `legacy` the parser is remark-parse 8, which reads none -- the text would
        // stay text, and a literal `%%` is now escaped on the way out.
        .use(remarkObsidian, {
          preset: "strict",
          comments: false,
          customTaskChars: false,
        })
        .use(remarkStringify);

      const data = processor.data();
      const { commentSyntax, commentFromMarkdown, commentToMarkdown } =
        await import("../src/index.js");
      data.micromarkExtensions ??= [];
      data.fromMarkdownExtensions ??= [];
      data.toMarkdownExtensions ??= [];
      data.micromarkExtensions.push(commentSyntax());
      data.fromMarkdownExtensions.push(commentFromMarkdown());
      data.toMarkdownExtensions.push(commentToMarkdown());

      // A comment opening a line spans lines; one opened mid-line closes on its own line or is
      // text, as Obsidian renders `a%%b` / `c%%` (asked of 1.15.0).
      expect(String(await processor.process("%%b\nc%%"))).toBe("%%b\nc%%\n");
      expect(String(await processor.process("%%b\nc\nd%%"))).toBe(
        "%%b\nc\nd%%\n",
      );
      expect(String(await processor.process("a%%b\nc%%"))).toBe(
        "a\\%%b\nc\\%%\n",
      );
      expect(String(await processor.process("%%\nblock\ncomment\n%%"))).toBe(
        "%%\nblock\ncomment\n%%\n",
      );
    });
  });

  describe("legacy emphasis", () => {
    function shapes(md: string, opts?: RemarkObsidianOptions): string[] {
      const out: string[] = [];
      visit(parse(md, opts), (node) => {
        if (node.type !== "strong" && node.type !== "emphasis") return;
        let text = "";
        visit(node, (inner) => {
          if (inner.type === "text") text += (inner as { value: string }).value;
        });
        out.push(`${node.type === "strong" ? "strong" : "em"}:${text.trim()}`);
      });
      return out;
    }

    function plainText(md: string, opts?: RemarkObsidianOptions): string {
      let text = "";
      visit(parse(md, opts), (node) => {
        if (node.type === "text") text += (node as { value: string }).value;
      });
      return text;
    }

    // Every expectation below was recorded from Obsidian 1.13.7 via the parity
    // harness; they are the cases where remark-parse@8 and CommonMark disagree.
    it.each([
      ["*a*", ["em:a"]],
      ["**a**", ["strong:a"]],
      ["***a**", ["strong:*a"]],
      ["**a***", ["strong:a*"]],
      ["***a*", ["em:**a"]],
      ["*a***", []],
      ["***a***", ["strong:a", "em:a"]],
      ["a * b * c", ["em:b"]],
      ["a_b_c", []],
      ["a *b* c", ["em:b"]],
      ["_a_", ["em:a"]],
      ["*text**", []],
      ["_text__", []],
      ["**a **b** c**", ["strong:a", "strong:c"]],
      ["*a **b* c**", ["em:a **b"]],
      ["**a\\**", []],
    ])("parses %j the way Obsidian does", (md, expected) => {
      expect(shapes(md as string)).toEqual(expected);
    });

    it("leaves a marker that opens nothing as literal text", () => {
      expect(plainText("a * b")).toBe("a * b");
      expect(plainText("x_y_z")).toBe("x_y_z");
      expect(plainText("a*b")).toBe("a*b");
    });

    it("keeps whitespace at the end of a span", () => {
      expect(plainText("a* b *c")).toBe("a b c");
      expect(plainText("**a **b** c**")).toBe("a b c");
    });

    it("nests strong outside emphasis, inverting CommonMark", () => {
      expect(shapes("***a***")).toEqual(["strong:a", "em:a"]);
      expect(shapes("***a***", { preset: "strict" })).toEqual([
        "em:a",
        "strong:a",
      ]);
    });

    it("follows CommonMark attention under the strict preset", () => {
      expect(shapes("***a**", { preset: "strict" })).toEqual(["strong:a"]);
      expect(shapes("*text**", { preset: "strict" })).toEqual(["em:text"]);
    });
  });
});

describe("reparse recursion", () => {
  /**
   * A pass that locates a body by matching a marker hands back the text it was
   * given when the match fails, and the chain then re-enters itself on identical
   * input. `taskReparseTransform` does that for a nested item whose paragraph
   * already starts past its own marker.
   *
   * Found by sweeping the fuzz generator: 55 of 4000 documents overflowed the
   * stack, 37 frames deep. The depth bound in `reparse` is what stops it, and a
   * crash is worse than any divergence, so this guards the invariant directly
   * rather than through the parity corpus.
   */
  it("does not overflow the stack on a self-reproducing fragment", () => {
    const markdown =
      "- [ ] [[target]]\n" +
      "- [ ] [[a#^blk\na#^blk]] [[a#h\\]]](<https://e.test>\t\\$$y^2$$\n" +
      "- [ ] [\\![[d.pdf#page=3]]](u)\n" +
      "===\n";
    expect(() => processWithGfm(markdown)).not.toThrow();
  });

  it("still nests the blocks a task body reparses into", () => {
    const tree = processWithGfm("- [ ] 1.\n");
    const kinds: string[] = [];
    visit(tree, (node) => {
      kinds.push(node.type);
    });
    expect(kinds).toContain("list");
  });
});

describe("legacy autolinks", () => {
  const links = (md: string) => {
    const found: { url: string; text: string }[] = [];
    visit(processWithGfm(md), "link", (node: any) => {
      found.push({
        url: node.url,
        text: (node.children ?? []).map((c: any) => c.value).join(""),
      });
    });
    return found;
  };

  it("keeps a backslash inside an email autolink", () => {
    expect(links("<foo\\+@bar.example.com>")).toEqual([
      {
        url: "mailto:foo\\+@bar.example.com",
        text: "foo\\+@bar.example.com",
      },
    ]);
  });

  /**
   * The reason this is on by default. CommonMark escapes the `b`, leaves `<a\` as
   * text, and GFM then autolinks the remaining `b@c.test` -- a working link to an
   * address that is not in the document. Runs with gfm registered because that
   * bare-email extension is what makes the wrong link reachable.
   */
  it("does not leave a bare email behind after an escape", () => {
    expect(links("<a\\b@c.test>")).toEqual([
      { url: "mailto:a\\b@c.test", text: "a\\b@c.test" },
    ]);
  });

  it("does not let a backslash escape the closing bracket", () => {
    // `<a\>b>` ends its first run at the `>`, which is neither `@` nor `://`,
    // so legacy forms no autolink either and the line stays literal.
    expect(links("<a\\>b>")).toEqual([]);
  });

  it("leaves every autolink without a backslash to micromark", () => {
    expect(links("<a@b.test>")).toEqual([
      { url: "mailto:a@b.test", text: "a@b.test" },
    ]);
    expect(links("<https://e.test/a\\+b>")).toEqual([
      { url: "https://e.test/a\\+b", text: "https://e.test/a\\+b" },
    ]);
    expect(links("<not a url>")).toEqual([]);
    expect(links("<>")).toEqual([]);
  });

  // `legacy` parses with remark-parse 8; the CommonMark reading is `strict`'s.
  it("follows CommonMark under the strict preset", () => {
    const off = (md: string) => {
      const found: string[] = [];
      visit(processWithGfm(md, { preset: "strict" }), "link", (n: any) => {
        found.push(n.url);
      });
      return found;
    };
    // Not "no link": CommonMark escapes the plus, the brackets stay literal, and
    // GFM then autolinks the bare email inside them. The backslash is what is lost.
    const urls = off("<foo\\+@bar.example.com>");
    expect(urls).toContain("mailto:foo+@bar.example.com");
    expect(urls.every((url) => !url.includes("\\"))).toBe(true);
  });
});

describe("legacy code spans", () => {
  const code = async (md: string, opts?: RemarkObsidianOptions) =>
    (await toHtml(md, { wikilinks: false, highlights: false, ...opts }))
      .trim()
      .replace(/\n/g, "");

  it("retries a wider opener against a shorter closer", async () => {
    // One backtick is shed, and it renders as itself.
    expect(await code("``code`")).toBe("<p>`<code>code</code></p>");
    // The opener drops straight to the closer's width rather than by one.
    expect(await code("```code`")).toBe("<p>``<code>code</code></p>");
  });

  /**
   * The asymmetry that makes this a rule: an opener shrinks, never grows. Without
   * it the retry would happily "fix" input Obsidian leaves alone.
   */
  it("never grows a short opener", async () => {
    expect(await code("`code``")).toBe("<p>`code``</p>");
    expect(await code("`code```")).toBe("<p>`code```</p>");
  });

  /**
   * The first control to check, because an exact-width closer must outrank the
   * retry even when a shorter run appears earlier. Here the width-2 closer sits
   * after a width-1 run, so a retry that fired on the first candidate it saw
   * would produce a code span holding `a` and lose the rest.
   */
  it("prefers an exact-width closer over a retry", async () => {
    expect(await code("``a` and ``b`")).toBe("<p><code>a` and </code>b`</p>");
    expect(await code("`a``b`")).toBe("<p><code>a``b</code></p>");
    expect(await code("``a`b``")).toBe("<p><code>a`b</code></p>");
  });

  /**
   * The property that decides this belongs in the tokenizer. A repair pass over
   * the tree would meet an `emphasis` node that must not exist, because the span
   * shields its own body.
   */
  it("shields the retried span's body from other constructs", async () => {
    expect(await code("``a *b* c`")).toBe("<p>`<code>a *b* c</code></p>");
    expect(await code("``a&amp;b`")).toBe("<p>`<code>a&#x26;amp;b</code></p>");
    expect(await code("``a\\b`")).toBe("<p>`<code>a\\b</code></p>");
  });

  /**
   * The line ending is consumed inside the span, so it becomes a space rather
   * than reaching `breakPositionsTransform` and turning into a `break`.
   */
  it("keeps a line ending inside a retried span", async () => {
    expect(await code("``a\nb`")).toBe("<p>`<code>a b</code></p>");
    expect(await code("``a\r\nb`")).toBe("<p>`<code>a b</code></p>");
    expect(await code("> ``a\n> b`")).toBe(
      "<blockquote><p>`<code>a b</code></p></blockquote>",
    );
  });

  it("leaves stock padding and normalisation alone", async () => {
    expect(await code("`` a ``")).toBe("<p><code>a</code></p>");
    expect(await code("`` ` ``")).toBe("<p><code>`</code></p>");
    expect(await code("` `` `")).toBe("<p><code>``</code></p>");
    expect(await code("` foo `` bar `")).toBe("<p><code>foo `` bar</code></p>");
    expect(await code("`a\nb`")).toBe("<p><code>a b</code></p>");
  });

  it("leaves a run with no usable closer literal", async () => {
    expect(await code("`code")).toBe("<p>`code</p>");
    expect(await code("`")).toBe("<p>`</p>");
    expect(await code("``")).toBe("<p>``</p>");
  });

  it("retries in every context, since the rule is context-free", async () => {
    expect(await code("*``code`*")).toBe("<p><em>`<code>code</code></em></p>");
    expect(await code("**``code`**")).toBe(
      "<p><strong>`<code>code</code></strong></p>",
    );
    expect(await code("# ``code`")).toBe("<h1>`<code>code</code></h1>");
    expect(await code("- ``code`")).toBe(
      "<ul><li>`<code>code</code></li></ul>",
    );
  });

  // `legacy` parses with remark-parse 8; the CommonMark reading is `strict`'s.
  it("follows CommonMark under the strict preset", async () => {
    expect(await code("``code`", { preset: "strict" })).toBe("<p>``code`</p>");
  });
});

describe("footnote definition lazy continuation", () => {
  const blocks = (md: string) =>
    (processWithGfm(md) as any).children.map((c: any) => c.type);

  /**
   * Lazy continuation needs an open paragraph to continue, and a definition whose
   * first line is empty or a bare container opener has none -- so micromark ends
   * the definition and leaves the next line behind as a sibling.
   */
  it("takes the next line into a definition that opened nothing", () => {
    expect(blocks("[^1]: \nb\n")).toEqual(["footnoteDefinition"]);
    expect(blocks("[^1]: >\nb\n")).toEqual(["footnoteDefinition"]);
    expect(blocks("[^1]: -\nb\n")).toEqual(["footnoteDefinition"]);
    expect(blocks("[^1]: > >\nb\n")).toEqual(["footnoteDefinition"]);
  });

  it("leaves alone what already continues", () => {
    expect(blocks("[^1]: one\nb\n")).toEqual(["footnoteDefinition"]);
    expect(blocks("[^1]: > x\nb\n")).toEqual(["footnoteDefinition"]);
    expect(blocks("[^1]: - x\nb\n")).toEqual(["footnoteDefinition"]);
  });

  it("stops at a blank line", () => {
    expect(blocks("[^1]: one\n\nb\n")).toEqual([
      "footnoteDefinition",
      "paragraph",
    ]);
    expect(blocks("[^1]: >\n\nb\n")).toEqual([
      "footnoteDefinition",
      "paragraph",
    ]);
  });

  /**
   * Only a paragraph. Widening this to any block gains nothing and breaks 16 parity
   * cases, because an interrupting block genuinely ends a definition.
   */
  it("does not absorb an interrupting block", () => {
    expect(blocks("[^1]: >\n# h\n")).toEqual(["footnoteDefinition", "heading"]);
    expect(blocks("[^1]: >\n[^2]: x\n")).toEqual([
      "footnoteDefinition",
      "footnoteDefinition",
    ]);
  });
});

describe("empty list item continuation", () => {
  const shape = (md: string) => {
    const f = (n: any): string => {
      const kids = (n.children ?? []).map(f).join(" ");
      return n.type + (kids ? `(${kids})` : "");
    };
    return (processWithGfm(md) as any).children.map(f).join(" + ");
  };

  /**
   * CommonMark says an empty list item takes no further content -- cmark's example
   * 280 reads this as a list *and* a paragraph. Obsidian reads one list.
   */
  it("absorbs an indented block after a blank line", () => {
    expect(shape("-\n\n  foo\n")).toBe("list(listItem(paragraph(text)))");
    expect(shape("- \n\n  foo\n")).toBe("list(listItem(paragraph(text)))");
    expect(shape("-\n\n\n  foo\n")).toBe("list(listItem(paragraph(text)))");
    expect(shape("1.\n\n   foo\n")).toBe("list(listItem(paragraph(text)))");
  });

  /**
   * Dedented by the item's content column, so what was an indented code block at
   * root becomes the paragraph it is inside the item.
   */
  it("reparses the block at the item's content column", () => {
    expect(shape("-\n\n    deep\n")).toBe("list(listItem(paragraph(text)))");
  });

  it("needs the indent to reach the content column", () => {
    expect(shape("-\n\nfoo\n")).toBe("list(listItem) + paragraph(text)");
  });

  /** A list rule, not a container rule: both quote forms are left alone. */
  it("does not touch a blockquote", () => {
    expect(shape(">\n\nfoo\n")).toBe("blockquote + paragraph(text)");
  });

  it("leaves alone an item that already has content", () => {
    expect(shape("- a\n\n  foo\n")).toBe(
      "list(listItem(paragraph(text) paragraph(text)))",
    );
    expect(shape("-\n\n- b\n")).toBe(
      "list(listItem listItem(paragraph(text)))",
    );
  });
});

/**
 * GFM's tokenizer marks the paragraph after an EMPTY list item as the item's first content, so
 * its task check fires at root: stock `remark-parse` + `remark-gfm` throw under the
 * `development` condition and otherwise delete the box (`-` / `[ ] x` read ` x`, with
 * `checked` on the root). Found by the mutant census, 29 seeds.
 */
describe("frontmatter fences with carriage returns", () => {
  // Each top-level block's type and offsets.
  const blocks = (tree: any) =>
    tree.children.map(
      (node: any) =>
        `${node.type}@${node.position.start.offset}-${node.position.end.offset}`,
    );

  // micromark ends a line at `\r` and `\r\n` too; the repairs split on `\n` only, so a re-parse
  // was a line off its map, or the fence test failed on `---\r`.
  it.each([
    ["---\n\r-\n", ["thematicBreak@0-3", "list@5-6"]],
    ["---\n\rx\n", ["thematicBreak@0-3", "paragraph@5-6"]],
    ["---\r\n-\n", ["thematicBreak@0-3", "list@5-6"]],
    ["---\r-\r", ["thematicBreak@0-3", "list@4-5"]],
    ["---\r\n> q\r\n", ["thematicBreak@0-3", "blockquote@5-8"]],
  ])("reads %j as legacy and stock do under strict", (md, expected) => {
    expect(blocks(processWithGfm(md, { preset: "strict" }))).toEqual(expected);
    expect(blocks(processWithGfm(md))).toEqual(expected);
  });

  it("closes on a bare CRLF fence with trailing spaces, and not on one with a tail", () => {
    const bare: any = processWithGfm("---\r\na: 1\r\n---  \r\nb\r\n", {
      preset: "strict",
    });
    expect(blocks(bare)).toEqual(["yaml@0-16", "paragraph@18-19"]);
    expect(bare.children[0].value).toBe("a: 1");
    const tail = processWithGfm("---\r\na: 1\r\n---[^2]: two\r\n", {
      preset: "strict",
    });
    expect(findNodes(tail, "yaml").length).toBe(0);
  });

  // `mapLines`: a comment body in a container, re-parsed over lines ended by a bare CR. It placed
  // the body's paragraph at 4-9, ending inside its own text.
  it.each(["> %%note\rnote%%\r", "- %%note\rnote%%\r"])(
    "places a CR-ended comment body in %j",
    (md) => {
      const tree: any = processWithGfm(md, { preset: "strict" });
      const body = findNodes(tree, "comment")[0].children[0];
      expect(body.position.start.offset).toBe(4);
      expect(body.position.end.offset).toBe(13);
    },
  );
});

describe("an ordered item opening with a list, formatted under legacy", () => {
  // remark-parse 8 reads a one-digit `N. ` as 4 wide, so the inner item's fence or comment,
  // written at CommonMark's width, lost its closer.
  it.each(["2) - %%\n", "2) + ```\n", "1. 0.     a\n", "2) *     a\n"])(
    "keeps %j's tree",
    async (md) => {
      const before = processWithGfm(md, { preset: "legacy" });
      const written = await toMd(md, { preset: "legacy" });
      const after = processWithGfm(written, { preset: "legacy" });
      expect(rootTypes(after)).toEqual(rootTypes(before));
      for (const type of ["code", "comment"]) {
        expect(findNodes(after, type).length, written).toBe(
          findNodes(before, type).length,
        );
      }
    },
  );
});

describe("a quote opening with an escaped callout marker", () => {
  const paragraphs = (md: string) =>
    findNodes(processWithGfm(md, { preset: "strict" }), "paragraph").length;

  // Not a callout, so its first line is no title to split off: the reading pass tested the
  // decoded text, where `\[!a]` and `&#91;!a]` read `[!a]`, and skipped the marker's column.
  it.each(["> \\[!a]\n> a\n", "> &#91;!a]\n> a\n", ">  [!a]\n> a\n"])(
    "keeps %j one paragraph under strict",
    (md) => {
      expect(paragraphs(md)).toBe(1);
      expect(
        findNodes(processWithGfm(md, { preset: "strict" }), "callout"),
      ).toEqual([]);
    },
  );

  // The body's block starts on its own line whatever inline opens it; a body line opening with
  // emphasis or a wikilink left it starting inside the title.
  it.each([
    [">[!a] a\n*a*\n>=\n", 8],
    [">[!a] a\n[[a]]\n>-\n", 8],
    ["> [!a] a\n> *b* c\n", 11],
  ])("starts the body of %j on its own line", (md, start) => {
    const callout = findNodes(
      processWithGfm(md, { preset: "strict" }),
      "callout",
    )[0];
    expect(callout.children[1].position.start.offset).toBe(start);
  });

  // A quote opening the body is written after a blank `>` line: straight under the title,
  // micromark read a `2.` item opening it as a paragraph, so formatting lost the list.
  it.each(["strict", "legacy"] as const)(
    "keeps a list in a quote opening a callout body when formatting (%s)",
    async (preset) => {
      const written = await toMd("> [!a]\n>\n> > 2) x\n", { preset });
      expect(written).toBe("> [!a]\n>\n> > 2. x\n");
      const tree: any = processWithGfm(written, { preset });
      expect(findNodes(tree, "list")).toHaveLength(1);
    },
  );

  it("still gives a callout's title its own line", () => {
    const tree: any = processWithGfm("> [!a]\n> a\n", { preset: "strict" });
    expect(findNodes(tree, "callout")).toHaveLength(1);
  });
});

describe("a quote indented inside a footnote definition", () => {
  const definition = (md: string) =>
    findNodes(
      processWithGfm(md, { preset: "strict" }),
      "footnoteDefinition",
    )[0];

  // Four columns in, the quote is the definition's own content. The pass that ends a definition
  // at a quoted opener read it as one at the definition's level and cut the definition back to
  // its first line, leaving its children past it (the `structure` census's largest family).
  it.each([
    ["[^a]:\n    >  >\n", 14],
    ["[^3]:\n\t>* \n", 10],
    ["[^a]:\n    >[^]:\n", 15],
    ["[^a]:\n    >+ \n", 13],
    ["> [^1]: d\n>     > - x\n", 21],
  ])("keeps %j whole under strict", (md, end) => {
    const node = definition(md);
    expect(node.position.end.offset).toBe(end);
    for (const child of node.children) {
      expect(child.position.end.offset).toBeLessThanOrEqual(end);
    }
  });

  // `[]:`, `[ ]:` and `[^]:` label nothing: the definition carries on over them, as `legacy`
  // (Obsidian) reads it, where the pass ended it on the line above.
  it.each([
    ["[^a]: \n[]:\n", 10],
    ["[^a]: x\n[]:\n", 11],
    ["[^a]: x\n[ ]:\n", 12],
    ["[^a]: x\n[^]:\n", 12],
  ])("carries %j over an empty label", (md, end) => {
    const node = definition(md);
    expect(node.position.end.offset).toBe(end);
    expect(definition(md).position).toEqual(
      findNodes(processWithGfm(md), "footnoteDefinition")[0].position,
    );
  });

  it("still ends a definition at a label", () => {
    expect(definition("[^a]: x\n[b]: /u\n").position.end.offset).toBe(7);
    expect(definition("[^a]: x\n[^b]: y\n").position.end.offset).toBe(7);
  });

  // Quote depth as CommonMark counts it: a nested marker up to three spaces in, and quotes the
  // definition's line hides behind a list marker. Both read a line at the definition's own depth
  // as deeper, ending it on its first line.
  it.each([
    [">>  >[^a]:\n>>>     a\n", 20],
    [">2) >[^a]:a\n>    >$a$\n", 21],
  ])("keeps %j whole at its own quote depth", (md, end) => {
    expect(definition(md).position.end.offset).toBe(end);
  });

  // A line opening with a list marker or a label counts no quote of its own, and the "deeper"
  // rule stays off there: with the definition's quote ancestors counted, a line `>>` under it
  // read as deeper and ended these definitions on their first line.
  it.each([
    "0. >[^a]:a\n       >>\n   >     $$\n",
    "+ >[^a]:>a\n      >>\n  >     0.\n",
    "[^a]:>[^a]:a\n        >>http://a\n",
    "2) >[^a]:>a\n\t   >>\n\t>     >>\n",
  ])("keeps every child of %j inside its definition", (md) => {
    const tree: any = processWithGfm(md, { preset: "strict" });
    for (const node of findNodes(tree, "footnoteDefinition")) {
      for (const child of node.children) {
        expect(child.position.end.offset).toBeLessThanOrEqual(
          node.position.end.offset,
        );
      }
    }
  });

  // A lazy line indented four columns is paragraph text, however many `>` follow.
  it.each([">[^a]:a\n    >>\n>     >\n", ">[^a]:>[!a]\n    >>\n"])(
    "keeps %j whole over a lazy indented line",
    (md) => {
      const node = definition(md);
      expect(node.position.end.offset).toBeGreaterThan(md.indexOf("\n"));
      for (const child of node.children) {
        expect(child.position.end.offset).toBeLessThanOrEqual(
          node.position.end.offset,
        );
      }
    },
  );

  it("still ends a quoted definition at a quoted list item", () => {
    expect(definition("> [^1]: def\n> - item\n").position.end.offset).toBe(11);
  });
});

describe("display math over lines, formatted", () => {
  // Written unpadded, a closer opening a line opened a math block, and a formula with
  // whitespace at both ends lost a space at each end every format: both presets drop one.
  // A formula of whitespace alone keeps its padding, so padding it grew it every format.
  it.each(["strict", "legacy"] as const)(
    "settles a formula of a line ending (%s)",
    async (preset) => {
      const once = await toMd("a$$\n$$a$\n", { preset });
      expect(await toMd(once, { preset })).toBe(once);
    },
  );

  it.each(["strict", "legacy"] as const)(
    "keeps each formula as written (%s)",
    async (preset) => {
      for (const md of [
        "a$$ a\n    $$\n",
        "a$$   a\n      $$\n",
        "a$$   \na    $$\n",
        "a$$  x\ny  $$\n",
      ]) {
        expect(await toMd(md, { preset }), md).toBe(md);
      }
    },
  );

  // Its closing pad would land at a line start, as indentation: the value grew every format.
  it("settles a formula ending in a bare line ending (legacy)", async () => {
    for (const md of [
      "1. a$$a\n$$\n",
      "1. $a$$$a\n$$\n",
      "[^a]:1. $a$$a$$$a\n    $$\n",
    ]) {
      const once = await toMd(md, { preset: "legacy" });
      expect(await toMd(once, { preset: "legacy" }), md).toBe(once);
    }
  });
});

describe("task box after an empty list item", () => {
  const text = (tree: any) =>
    findNodes(tree, "paragraph").map((node) =>
      node.children.map((child: any) => child.value ?? "").join(""),
    );

  it.each([
    ["-\n[ ] x\n", "[ ] x"],
    ["-\n[x] x\n", "[x] x"],
    ["1.\n[X] y\n", "[X] y"],
    ["> -\n> [ ] x\n", "[ ] x"],
    ["-\n[\n] x\n", "[\n] x"],
  ])("keeps %j as text under strict", (md, expected) => {
    const tree: any = processWithGfm(md, { preset: "strict" });
    expect(text(tree)).toEqual([expected]);
    expect("checked" in tree).toBe(false);
    expect(findNodes(tree, "listItem").map((item) => item.checked)).toEqual([
      null,
    ]);
    const box = findNodes(tree, "text")[0];
    expect(box.position.start.offset).toBe(md.indexOf("["));
  });

  it("still makes a task of a box inside the item", () => {
    for (const md of ["- [ ] x\n", "-\n  [ ] x\n"]) {
      const tree: any = processWithGfm(md, { preset: "strict" });
      expect(findNodes(tree, "listItem")[0].checked, md).toBe(false);
      expect(text(tree), md).toEqual(["x"]);
    }
  });

  // What the writer makes of that text in an item, `* \[ ] x`, was a box again under `strict`:
  // the custom task pass matched the decoded value. GFM and `legacy` read text.
  it.each([
    ["- \\[ ] x\n", "[ ] x"],
    ["- \\[?] x\n", "[?] x"],
    ["- &#91; ] x\n", "[ ] x"],
    ["[^1]: -\n[ ] x\n", "[ ] x"],
  ])("reads an escaped box %j as text under strict", (md, expected) => {
    for (const preset of ["strict", "legacy"] as const) {
      const tree: any = processWithGfm(md, { preset });
      expect(findNodes(tree, "listItem")[0].checked, preset).toBe(null);
      expect(text(tree), preset).toEqual([expected]);
    }
    expect(
      findNodes(
        processWithGfm("- [?] x\n", { preset: "strict" }),
        "listItem",
      )[0].checked,
    ).toBe(true);
  });

  it("holds with remark-gfm used after this plugin", () => {
    const processor = unified()
      .use(remarkParse)
      .use(remarkObsidian, { preset: "strict" })
      .use(remarkGfm);
    const md = "-\n[ ] x\n";
    const tree: any = processor.runSync(processor.parse(md), md);
    expect(text(tree)).toEqual(["[ ] x"]);
    expect(
      findNodes(processor.runSync(processor.parse("- [ ] y\n")), "listItem")[0]
        .checked,
    ).toBe(false);
  });

  it("is upstream's: stock remark-gfm throws on it", () => {
    expect(() =>
      unified().use(remarkParse).use(remarkGfm).parse("-\n[ ] x\n"),
    ).toThrow(/Expected value to be truthy/u);
  });
});

describe("short indent with a tab", () => {
  const spans = (md: string) =>
    (processWithGfm(md) as any).children.map(
      (c: any) =>
        `${c.type}@${c.position?.start?.offset}..${c.position?.end?.offset}`,
    );

  /**
   * `remark-parse@8` does not count a tab that follows a space, so one to three
   * spaces plus a tab is content rather than indented code. The block is re-parsed
   * without that whitespace, and it has to be placed back *past* it.
   *
   * A footnote DEFINITION is the exception, and it is the arbiter losing to an oracle.
   * ` \t[^1]: def` was asserted at offset 2 on the arbiter's reading; real Obsidian
   * reports a definition at its containing block's content column, which is 0 at root,
   * and the referee corpus carries 106 tab-prefixed rows saying so -- `  \t[^ä]:
   * Definition` is column 0 there. Honouring it moved 25 of those documents into
   * agreement with no parity regressions. The legacy stack is an arbiter, not an oracle;
   * where the two disagree the recorded Obsidian answers win.
   *
   * The paragraph rows above are untouched, so the placement rule itself still holds --
   * only this node type overrides it.
   */
  it("starts the paragraph at its line, as Obsidian places it", () => {
    // Obsidian reports an indented paragraph from its line's start (`compute` gives ` ^blk`
    // `paragraph@0:0`), which is where remark-parse 8 starts the node.
    expect(spans("  \tfoo\n")).toEqual(["paragraph@0..6"]);
    expect(spans("   \tfoo\n")).toEqual(["paragraph@0..7"]);
    expect(spans("  \tfoo\tbaz\t\tbim\n")).toEqual(["paragraph@0..15"]);
    expect(spans(" \t[^1]: def\n")).toEqual(["footnoteDefinition@0..11"]);
  });

  it("leaves real indented code alone", () => {
    expect(spans("\tfoo\n")).toEqual(["code@0..4"]);
    expect(spans("    foo\n")).toEqual(["code@0..7"]);
  });
});

describe("footnote reference labels", () => {
  const refs = (md: string) => {
    const found: string[] = [];
    // A block body on purpose: `found.push` returns a number, and
    // `unist-util-visit` reads a numeric return as the index to continue from, so
    // an expression body makes it revisit and report every node twice.
    visit(processWithGfm(md), "footnoteReference", (n: any) => {
      found.push(
        `${n.identifier}@${n.position?.start?.offset}..${n.position?.end?.offset}`,
      );
    });
    return found;
  };

  /**
   * Obsidian parses nothing inside a reference's label, so the label is whatever the
   * source holds. We let it tokenise, and whatever formed there took the closing
   * bracket out of reach -- leaving no reference at all rather than a wrong one.
   */
  it("rejoins a reference a construct split apart", () => {
    expect(refs("[^%%note%%]\n")).toEqual(["%%note%%@0..11"]);
    expect(refs("[^==mark==]\n")).toEqual(["==mark==@0..11"]);
    expect(refs("[^<br>]\n")).toEqual(["<br>@0..7"]);
    expect(refs("[^$x$]\n")).toEqual(["$x$@0..6"]);
    expect(refs("([^_under_]\n")).toEqual(["_under_@1..11"]);
  });

  it("leaves an ordinary reference alone", () => {
    expect(refs("[^1]\n")).toEqual(["1@0..4"]);
    expect(refs("a[^1]b\n\n[^1]: d\n")).toEqual(["1@1..5"]);
  });

  /**
   * A label *may* hold a bracket, and it runs to the first `]` rather than being
   * balance-scanned -- so this is a reference to `![[img.png` with `]]` left as
   * text. `bracketLabelReferences` owns that reading; the pass above only rejoins a
   * run some construct split.
   */
  it("claims a label containing brackets, up to the first bracket", () => {
    expect(refs("[^![[img.png]]]\n")).toEqual(["![[img.png@0..13"]);
  });
});

describe("wikilink whitespace", () => {
  const parts = (md: string) => {
    const found: string[] = [];
    visit(processWithGfm(md), "wikilink", (n: any) => {
      found.push(`${n.path}|${n.heading}|${n.alias}`);
    });
    return found;
  };

  /**
   * Obsidian trims the inner text once, as a whole, and splits afterwards -- so the
   * first part present loses only its leading whitespace and the last only its
   * trailing. Trimming each part separately ate two spaces Obsidian keeps.
   */
  it("trims the inner text as a whole", () => {
    expect(parts("[[  Note  #^id  ]]\n")).toEqual(["Note  |^id|"]);
    expect(parts("[[a#  h  ]]\n")).toEqual(["a|  h|"]);
    // Except the part an alias follows, whose end is trimmed too: `[[  a  |  b  ]]` links to
    // `a` (recorded, 1.15.0).
    expect(parts("[[  a  |  b  ]]\n")).toEqual(["a||  b"]);
  });

  /** A lone path is both first and last, so it is trimmed at both ends. */
  it("still trims a lone path at both ends", () => {
    expect(parts("[[ page ]]\n")).toEqual(["page||"]);
    expect(parts("[[ ]]\n")).toEqual(["||"]);
  });

  it("keeps the trailing-backslash rule", () => {
    expect(parts("[[target\\]]\n")).toEqual(["target||"]);
    expect(parts("[[a#^blk\\]]\n")).toEqual(["a|^blk|"]);
  });

  // Neither form had a test: an empty heading before an alias, and `\|` (as written inside a
  // table) closing a heading.
  it("reads an empty heading before an alias, and \\| after a heading", () => {
    expect(parts("[[page#|alias]]\n")).toEqual(["page||alias"]);
    expect(parts("[[a#b\\|c]]\n")).toEqual(["a|b|c"]);
    expect(parts("[[a#b\\]c]]\n")).toEqual(["a|b\\]c|"]);
  });
});

// The `strict` tokenizer (`syntax/wikilink.ts`) is reached by few fixed cases outside the
// golden comparison; these pin its branches under both presets.
describe("wikilink parts at the edges", () => {
  const parts = (md: string, preset: "legacy" | "strict") => {
    const found: string[] = [];
    visit(processWithGfm(md, { preset }), "wikilink", (n: any) => {
      found.push(`${n.embedded ? "!" : ""}${n.path}|${n.heading}|${n.alias}`);
    });
    return found;
  };
  const cases: ReadonlyArray<readonly [string, string[]]> = [
    // Every line ending ends it, U+2028 and U+2029 included, in any part
    ["[[a\rb]]", []],
    ["[[a b]]", []],
    ["[[a#b c]]", []],
    ["[[a|b c]]", []],
    // A single bracket is literal in every part
    ["[[a[b]]", ["a[b||"]],
    ["[[a]b]]", ["a]b||"]],
    ["[[a#b[c]]", ["a|b[c|"]],
    ["[[a#b]c]]", ["a|b]c|"]],
    ["[[a|b[c]]", ["a||b[c"]],
    ["[[a|b]c]]", ["a||b]c"]],
    // Only the first # and | split
    ["[[a#b#c]]", ["a|b#c|"]],
    ["[[a|b#c]]", ["a||b#c"]],
    ["![[a|b|c]]", ["!a||b|c"]],
    // A leading | is the target's (golden `wikilink/empty-target-with-alias`)
    ["[[|al]]", ["|al||"]],
    ["[[#h]]", ["|h|"]],
    ["[[]]", []],
  ];
  for (const preset of ["legacy", "strict"] as const) {
    it(`splits every case the same way under ${preset}`, () => {
      expect(cases.map(([md]) => parts(`${md}\n`, preset))).toEqual(
        cases.map(([, expected]) => expected),
      );
    });
  }
});

describe("demoted setext heading content", () => {
  const shape = (md: string) => {
    const f = (n: any): string => {
      const kids = (n.children ?? []).map(f).join(" ");
      return n.type + (kids ? `(${kids})` : "");
    };
    return (processWithGfm(md) as any).children.map(f).join(" + ");
  };

  /**
   * Only one content line makes a setext heading in Obsidian, so a multi-line one
   * is demoted to a paragraph. Rebuilding it line by line gave each `*` no partner
   * to pair with, losing emphasis CommonMark's own examples 81 and 82 carry.
   */
  it("keeps an inline construct spanning the demoted lines", () => {
    expect(shape("Foo *bar\nbaz*\n====\n")).toBe(
      "paragraph(text emphasis(text break text) break text)",
    );
    expect(shape("Foo *bar\nbaz*\n----\n")).toBe(
      "paragraph(text emphasis(text break text)) + thematicBreak",
    );
  });

  it("leaves the underline's own handling alone", () => {
    // Reparsed on its own, so the indent is still dropped from the text.
    expect(shape("H\n  ===\n")).toBe("paragraph(text break text)");
    expect(shape("H\n===\t\n")).toBe("paragraph(text break text)");
    expect(shape("a\nb\n---\n")).toBe(
      "paragraph(text break text) + thematicBreak",
    );
  });

  it("does not make one inside a container either", () => {
    // One content line makes a setext heading; two do not, in a quote as at the root
    // (`commonmark/setext-headings/82` is a paragraph to Obsidian).
    expect(shape("> a\n> b\n> ===\n")).toBe(
      "blockquote(paragraph(text break text break text))",
    );
  });
});

describe("callout title boundary", () => {
  const shape = (md: string) => {
    const f = (n: any): string => {
      const kids = (n.children ?? []).map(f).join(" ");
      return n.type + (kids ? `(${kids})` : "");
    };
    return (processWithGfm(md) as any).children.map(f).join(" + ");
  };

  /**
   * A construct spanning the title's line ending swallows the `break` the split
   * looks for, so no top-level break exists and the whole construct was taken as
   * the title. Obsidian forms no such construct: the title ends at the line ending
   * and the two markers land in different blocks.
   */
  it("does not carry a construct across the boundary", () => {
    expect(shape("> [!note] *em\nem*\n")).toBe(
      "callout(calloutTitle(text) paragraph(text))",
    );
    expect(shape("> [!note] _under\nunder_\n")).toBe(
      "callout(calloutTitle(text) paragraph(text))",
    );
  });

  it("keeps a construct that fits on the title line", () => {
    expect(shape("> [!note] *em*\nbody\n")).toBe(
      "callout(calloutTitle(emphasis(text)) paragraph(text))",
    );
  });

  /** A quoted body is its own block, so a construct inside it is untouched. */
  it("leaves a quoted body alone", () => {
    expect(shape("> [!note] t\n> *em\n> em*\n")).toBe(
      "callout(calloutTitle(text) paragraph(emphasis(text break text)))",
    );
  });

  it("leaves the ordinary forms alone", () => {
    expect(shape("> [!note] title\n")).toBe("callout(calloutTitle(text))");
    expect(shape("> [!note] a\nb\n")).toBe(
      "callout(calloutTitle(text) paragraph(text))",
    );
    expect(shape("> [!note] # h\n")).toBe(
      "callout(calloutTitle heading(text))",
    );
  });
});

describe("thematic break with a tab", () => {
  const shape = (md: string) => {
    const f = (n: any): string => {
      const kids = (n.children ?? []).map(f).join(" ");
      return n.type + (kids ? `(${kids})` : "");
    };
    return (processWithGfm(md) as any).children.map(f).join(" + ");
  };
  const spans = (md: string) => {
    const found: string[] = [];
    visit(processWithGfm(md), "listItem", (n: any) => {
      found.push(`${n.position?.start?.offset}..${n.position?.end?.offset}`);
    });
    return found;
  };

  /**
   * `remark-parse@8` accepts only spaces between the markers, so a tab drops the
   * line to the list tokenizer. CommonMark counts a tab as whitespace and reports a
   * break.
   */
  it("becomes nested list items", () => {
    expect(shape("*\t*\t*\t\n")).toBe(
      "list(listItem(list(listItem(list(listItem)))))",
    );
    expect(shape("-\t-\t-\t\n")).toBe(
      "list(listItem(list(listItem(list(listItem)))))",
    );
  });

  /** Each item starts at its marker and runs to the end of the line. */
  it("places every item as the metadata cache reports it", () => {
    expect(spans("*\t*\t*\t\n")).toEqual(["0..6", "2..6", "4..6"]);
  });

  it("is cancelled by a trailing tab alone", () => {
    expect(shape("* * *\t\n")).toBe(
      "list(listItem(list(listItem(list(listItem)))))",
    );
  });

  /** `_` opens no list, so the line is simply prose. */
  it("leaves an underscore run as a paragraph", () => {
    expect(shape("_\t_\t_\t\n")).toBe("paragraph(text)");
  });

  it("leaves a space-separated break alone", () => {
    expect(shape("* * *\n")).toBe("thematicBreak");
    expect(shape("***\n")).toBe("thematicBreak");
    expect(shape("*  *  *\n")).toBe("thematicBreak");
  });

  it("does not disturb a setext heading or an ordinary list", () => {
    expect(shape("para\n---\n")).toBe("heading(text)");
    expect(shape("- a\n- b\n")).toBe(
      "list(listItem(paragraph(text)) listItem(paragraph(text)))",
    );
  });
});

describe("doubled bracket in a wikilink alias", () => {
  const links = (md: string) => {
    const found: string[] = [];
    visit(processWithGfm(md), "wikilink", (n: any) => {
      found.push(`${n.path}|${n.alias}|${n.embedded}`);
    });
    return found;
  };

  /**
   * A `[[` is no more legal in an alias than in a target. Accepting it made
   * `![[a|[[b]]]]` an embed of `a` aliased `[[b`, indexing a target Obsidian does
   * not report and losing the one it does: the inner link to `b`.
   */
  it("lets the inner link win", () => {
    expect(links("![[a|[[b]]]]\n")).toEqual(["b||false"]);
    expect(links("![[a|![[b]]]]\n")).toEqual(["b||true"]);
  });

  it("leaves an ordinary alias alone", () => {
    expect(links("![[a|b]]\n")).toEqual(["a|b|true"]);
    expect(links("[[a|b]]\n")).toEqual(["a|b|false"]);
    expect(links("[[a|b|c]]\n")).toEqual(["a|b|c|false"]);
  });

  /** The target side already rejected it, and still does. */
  it("keeps the target rule", () => {
    expect(links("![[![[a]]]]\n")).toEqual(["a||true"]);
    expect(links("[[[[x]]\n")).toEqual(["[x||false"]);
  });
});

describe("callout with a block title", () => {
  const shape = (md: string) => {
    const f = (n: any): string => {
      const kids = (n.children ?? []).map(f).join(" ");
      return n.type + (kids ? `(${kids})` : "");
    };
    return (processWithGfm(md) as any).children.map(f).join(" + ");
  };

  /**
   * `titleLineIsBlock` reparses the title line only, and whatever followed it in the
   * same paragraph used to go with the paragraph it replaced -- losing the body
   * outright on input anyone might write.
   */
  it("keeps the body under a block title", () => {
    expect(shape("> [!note] # h\n> body\n")).toBe(
      "callout(calloutTitle heading(text) paragraph(text))",
    );
    expect(shape("> [!note] # h\nbody\n")).toBe(
      "callout(calloutTitle heading(text) paragraph(text))",
    );
    expect(shape("> [!note] - item\n> body\n")).toBe(
      "callout(calloutTitle list(listItem(paragraph(text))) paragraph(text))",
    );
  });

  /** A body in a separate paragraph was dropped by a second, narrower bug. */
  it("keeps a body separated by a blank quote line", () => {
    expect(shape("> [!note] # h\n>\n> body\n")).toBe(
      "callout(calloutTitle heading(text) paragraph(text))",
    );
  });

  it("still handles a block title with no body", () => {
    expect(shape("> [!note] # h\n")).toBe(
      "callout(calloutTitle heading(text))",
    );
  });

  it("places the empty title it creates", () => {
    const [callout] = (processWithGfm("> [!note] # h\n") as any).children;
    const [title] = callout.children;
    expect(title.type).toBe("calloutTitle");
    expect(title.position?.start?.offset).toBe(title.position?.end?.offset);
    expect(title.position?.start?.offset).toBeTypeOf("number");
  });
});

describe("highlight across a line ending", () => {
  const marks = (md: string) => {
    const found: string[] = [];
    visit(processWithGfm(md), "highlight", (n: any) => {
      const parts: string[] = [];
      visit(n, "text", (t: any) => {
        parts.push(t.value);
      });
      found.push(parts.join("\n"));
    });
    return found;
  };

  /**
   * A paragraph's continuation line loses its indent everywhere else in micromark,
   * so a construct consuming raw characters has to drop it too.
   */
  it("drops the continuation line's indent", () => {
    expect(marks("> ==a\n>     b==\n")).toEqual(["a\nb"]);
    expect(marks("==a\n    b==\n")).toEqual(["a\nb"]);
    expect(marks("==a\nb==\n")).toEqual(["a\nb"]);
  });
});

describe("label precedence", () => {
  const read = (md: string, opts?: RemarkObsidianOptions) => {
    const tree = processWithGfm(md, opts) as any;
    const txt: string[] = [];
    const urls: string[] = [];
    visit(tree, (n: any) => {
      if (n.type === "text") txt.push(n.value);
      if (n.type === "link") urls.push(n.url);
    });
    return { text: txt.join(""), urls };
  };

  /**
   * Obsidian finds a label by raw balanced-bracket scanning, so the outermost pair
   * wins. CommonMark forbids a link inside a link and resolves it the other way
   * round, by letting the inner one win.
   */
  it("gives the outermost pair the link", () => {
    expect(read("[a [b](u) c](v)\n")).toEqual({
      text: "a [b](u) c",
      urls: ["v"],
    });
    expect(read("[foo [bar](u)](v)\n")).toEqual({
      text: "foo [bar](u)",
      urls: ["v"],
    });
    expect(read("[[a](u)](v)\n")).toEqual({ text: "[a](u)", urls: ["v"] });
  });

  it("takes the outermost of three", () => {
    expect(read("[a [b [c](u) d](v) e](w)\n")).toEqual({
      text: "a [b [c](u) d](v) e",
      urls: ["w"],
    });
  });

  /**
   * Only a link written in bracket form is demoted. An autolink and a GFM literal
   * URL are `link` nodes too, and demoting one left text `remark-stringify` escapes
   * as `\<` -- so formatting twice kept adding a backslash.
   */
  it("reads an autolink inside the label as text", () => {
    // remark-parse 8 reads no link inside a link, so the autolink is the label's text -- and
    // formatting settles after one pass (`\\<` is written once and then read back as `<`).
    const { urls, text } = read("[a <https://e.test/x> b](u)\n");
    expect(urls).toEqual(["u"]);
    expect(text).toBe("a <https://e.test/x> b");
  });

  it("leaves an ordinary link alone", () => {
    expect(read("[a](u)\n")).toEqual({ text: "a", urls: ["u"] });
    expect(read("[a [b] c](u)\n")).toEqual({ text: "a [b] c", urls: ["u"] });
    expect(read("[a](u) [b](v)\n")).toEqual({ text: "a b", urls: ["u", "v"] });
  });

  // `legacy` parses with remark-parse 8; the CommonMark reading is `strict`'s.
  it("follows CommonMark under the strict preset", () => {
    // CommonMark's own reading: the inner link wins and the outer brackets stay as
    // text, which is what the `[` and `](v)` either side of it become.
    expect(read("[a [b](u) c](v)\n", { preset: "strict" })).toEqual({
      text: "[a b c](v)",
      urls: ["u"],
    });
  });
});

describe("label retraction", () => {
  const read = (md: string) => {
    const tree = processWithGfm(md) as any;
    const txt: string[] = [];
    const urls: string[] = [];
    visit(tree, (n: any) => {
      if (n.type === "text") txt.push(n.value);
      if (n.type === "link") urls.push(n.url);
    });
    return { text: txt.join(""), urls };
  };

  /**
   * CommonMark lets a code span own a `]` and carries the label past it. Obsidian's
   * scan looks inside nothing, so that `]` closes the label -- and a backtick then
   * follows it, which opens no link.
   */
  it("forms no link when the label closes inside a construct", () => {
    expect(read("[a`]`b](u)\n").urls).toEqual([]);
    expect(read("[a$x]y$b](u)\n").urls).toEqual([]);
    expect(read('[a<i x="]">b](u)\n').urls).toEqual([]);
  });

  /**
   * Our tree has no link here at all -- the code span swallows `](u)` -- so this is
   * built by the label-driven pass rather than retracted by this one. It needed the
   * full destination parser before it could be: the trigger that reaches a label the
   * tree found no link for is the same one that claims images and wikilinks.
   */
  it("builds a link the code span swallowed", () => {
    expect(read("[foo`](u)\n").urls).toEqual(["u"]);
  });

  /**
   * An angle destination may hold unbalanced parens, so the label close cannot be
   * found by counting delimiters back from the tail -- doing that put it inside the
   * destination and demoted CommonMark's own example 499.
   */
  it("keeps a link whose angle destination holds unbalanced parens", () => {
    expect(read("[link](<foo(and(bar)>)\n").urls).toEqual(["foo(and(bar)"]);
  });
});

describe("setext underline under a definition", () => {
  const shape = (md: string) => {
    const f = (n: any): string => {
      const kids = (n.children ?? []).map(f).join(" ");
      return n.type + (kids ? `(${kids})` : "");
    };
    return (processWithGfm(md) as any).children.map(f).join(" + ");
  };

  /**
   * The gap check used `trim()`, which a blank line passes -- so a definition
   * absorbed a thematic break two lines down and reported one heading spanning both.
   * Highest-frequency cluster across two independent fuzz ranges.
   */
  it("stops at a blank line", () => {
    expect(shape("[^1]:\n\n---\n")).toBe("footnoteDefinition + thematicBreak");
    expect(shape("[^1]: x\n\n---\n")).toBe(
      "footnoteDefinition(paragraph(text)) + thematicBreak",
    );
  });

  it("still takes an adjacent underline", () => {
    expect(shape("[^1]: x\n---\n")).toBe("heading(footnoteReference text)");
    expect(shape("[^1]: x\n===\n")).toBe("heading(footnoteReference text)");
  });
});

describe("callout inside a footnote definition", () => {
  // Obsidian renders `[^1]: > [!note] T` as a callout in the footnote list (recorded, 1.15.0,
  // 2026-11-08), and `legacy` builds one. Under `strict` the label's prefix failed the marker
  // column check, so the callout stayed a plain quote.
  const kinds = (md: string, preset: "legacy" | "strict") => {
    const tree = processWithGfm(md, { preset }) as any;
    const definition = tree.children.find(
      (n: any) => n.type === "footnoteDefinition",
    );
    return definition.children.map((n: any) => n.type);
  };
  it.each(["legacy", "strict"] as const)("forms it under %s", (preset) => {
    expect(kinds("x[^1]\n\n[^1]: > [!note] T\n    > body\n", preset)).toEqual([
      "callout",
    ]);
    expect(kinds("x[^1]\n\n[^1]: > quote\n", preset)).toEqual(["blockquote"]);
  });
});

describe("callout over \\r\\n line endings", () => {
  // Under `strict` the marker's lookahead took no `\r`, so a title-less `> [!note]` over a
  // `\r\n` line ending formed no callout, and kept as the line's end the `\r` read as a title
  // written empty. The tree must be the `\n` one, positions aside.
  const shape = (md: string, preset: "legacy" | "strict") =>
    JSON.stringify(processWithGfm(md, { preset }), (key, value) =>
      key === "position" || key === "lineOffsets" ? undefined : value,
    );
  it.each(["legacy", "strict"] as const)(
    "reads as over \\n, under %s",
    (preset) => {
      for (const md of [
        "> [!note]\n> body\n",
        "> [!note]-\n> body\n",
        "> [!note] \n> body\n",
        "> [!note] T\n> body\n",
        "> [!tip]+ Title\n> body\n\nafter\n",
      ]) {
        expect(shape(md.replace(/\n/gu, "\r\n"), preset), md).toBe(
          shape(md, preset),
        );
      }
    },
  );
});

describe("callout marker extent", () => {
  const shape = (md: string) => {
    const f = (n: any): string => {
      const kids = (n.children ?? []).map(f).join(" ");
      return n.type + (kids ? `(${kids})` : "");
    };
    return (processWithGfm(md) as any).children.map(f).join(" + ");
  };

  /**
   * The type pattern was `[^\]]+`, which matches a newline -- so an unclosed `[!`
   * found its `]` on the next line and produced a callout whose type spanned both.
   * Obsidian reads an unclosed marker as ordinary prose.
   */
  it("does not let the type span a line ending", () => {
    expect(shape("> [!n\nnote]\n")).toBe(
      "blockquote(paragraph(text break text))",
    );
    expect(shape("> [!\nnote]\n")).toBe(
      "blockquote(paragraph(text break text))",
    );
  });

  it("still reads the ordinary markers", () => {
    expect(shape("> [!note]\n")).toBe("callout");
    expect(shape("> [!note]-\n")).toBe("callout");
    expect(shape("> [!note] t\n")).toBe("callout(calloutTitle(text))");
  });
});

describe("setext underline indent inside a container", () => {
  const shape = (md: string) => {
    const f = (n: any): string => {
      const kids = (n.children ?? []).map(f).join(" ");
      return n.type + (kids ? `(${kids})` : "");
    };
    return (processWithGfm(md) as any).children.map(f).join(" + ");
  };

  /**
   * `remark-parse@8` allows no indent before a setext underline, which is why this
   * pass demotes one. But the indent a list item puts in front of its own underline
   * belongs to the list, and CommonMark and Obsidian both read a heading there.
   */
  it("keeps a heading whose underline sits at the content column", () => {
    expect(shape("- item\n  ===\n")).toBe("list(listItem(heading(text)))");
    expect(shape("1. item\n   ===\n")).toBe("list(listItem(heading(text)))");
  });

  /**
   * At root an indented paragraph also starts past column one, so the indent cannot
   * be read off the heading alone -- doing that made a heading of CommonMark's
   * example 84, which is a paragraph.
   */
  it("still demotes a sloppy underline at root", () => {
    expect(shape("H\n  ===\n")).toBe("paragraph(text break text)");
    expect(shape("  Foo\n  ===\n")).toBe("paragraph(text break text)");
    expect(shape("H\n===\t\n")).toBe("paragraph(text break text)");
  });

  it("leaves the plain forms alone", () => {
    expect(shape("H\n===\n")).toBe("heading(text)");
    expect(shape("> q\n> ===\n")).toBe("blockquote(heading(text))");
    expect(shape("- item\n===\n")).toBe("list(listItem(heading(text)))");
  });
});

describe("container setext heading", () => {
  const shape = (md: string) => {
    const f = (n: any): string => {
      const kids = (n.children ?? []).map(f).join(" ");
      return n.type + (kids ? `(${kids})` : "");
    };
    return (processWithGfm(md) as any).children.map(f).join(" + ");
  };
  const span = (md: string, type: string) => {
    let found = "";
    visit(processWithGfm(md), type, (n: any) => {
      if (!found) {
        found = `${n.position?.start?.offset}..${n.position?.end?.offset}`;
      }
    });
    return found;
  };

  /**
   * The reparsed children used to keep the fragment's own offsets, and
   * `contentStart` in `setext-underline.ts` trusts a heading's children over its
   * span -- so an unshifted child reported offset 0, that pass read the whole
   * document as the heading's content, counted three lines and demoted the heading
   * it had just been handed.
   */
  it("places the heading's children on the document", () => {
    expect(span("- item\n===\n", "text")).toBe("2..6");
    expect(shape("- a\n- b\n===\n")).toBe(
      "list(listItem(paragraph(text)) listItem(heading(text)))",
    );
  });

  /**
   * The underline must be the second line, but content after it is fine. Capping
   * the whole paragraph at two lines conflated that with a run on the fourth line,
   * which Obsidian does not treat as an underline at all.
   */
  it("keeps what follows the underline", () => {
    expect(shape("- item\n===\nmore\n")).toBe(
      "list(listItem(heading(text) paragraph(text)))",
    );
  });

  it("leaves the plain forms alone", () => {
    expect(shape("- item\n===\n")).toBe("list(listItem(heading(text)))");
    expect(shape("> q\n===\n")).toBe("blockquote(heading(text))");
  });
});

describe("html setext inside a container", () => {
  const shape = (md: string) => {
    const f = (n: any): string => {
      const kids = (n.children ?? []).map(f).join(" ");
      return n.type + (kids ? `(${kids})` : "");
    };
    return (processWithGfm(md) as any).children.map(f).join(" + ");
  };

  /**
   * At root the html block swallows the underline, so both lines are inside one
   * node. Inside a container they are not: the html node is just the tag and the
   * run arrives as the next sibling paragraph.
   */
  it("takes the underline from the next sibling", () => {
    expect(shape("- <br>\n===\n")).toBe("list(listItem(heading(html)))");
    expect(shape("1. <br>\n===\n")).toBe("list(listItem(heading(html)))");
    expect(shape("> <br>\n===\n")).toBe("blockquote(heading(html))");
  });

  /** A blank line ends the container's block, so the run is prose of its own. */
  it("requires the underline on the very next line", () => {
    expect(shape("- <br>\n\n===\n")).toBe(
      "list(listItem(html)) + paragraph(text)",
    );
    // The html SWALLOWS the plain line, which is the point of the control: no heading forms
    // either way, and the line below an html block inside a container is that block's content
    // rather than a paragraph of its own.
    //
    // This read `list(listItem(html paragraph(text)))` and was asserting our own behaviour
    // rather than the app's. Asked of live 1.14.4, Obsidian indexes NOTHING on that line for
    // `<br>`, `<div>` or `<span>` alike -- their B4, "HTML blocks inside items and quotes run
    // on through column-0 lines" -- so `itemHtmlExtentTransform` was widened to match and this
    // expectation moved with it.
    expect(shape("- <br>\nplain\n")).toBe("list(listItem(html))");
  });

  it("still handles the root form", () => {
    expect(shape("<br>\n===\n")).toBe("heading(html)");
    expect(shape("<pre>\n---\n</pre>\n")).toBe("heading(html) + html");
  });
});

describe("label precedence destination parsing", () => {
  const urls = (md: string) => {
    const found: string[] = [];
    visit(processWithGfm(md), "link", (n: any) => {
      found.push(n.url);
    });
    return found;
  };

  /**
   * The naive reader returned whatever sat between the parens, so a title landed in
   * the url -- which is why widening this pass once cost 35 regressions.
   */
  it("keeps a title out of the url", () => {
    expect(urls('[a [b](u) c](v "t")\n')).toEqual(["v"]);
    expect(urls("[a [b](u) c](v 't')\n")).toEqual(["v"]);
    expect(urls("[a [b](u) c](v (t))\n")).toEqual(["v"]);
  });

  it("reads an angle destination and refuses an unterminated title", () => {
    expect(urls("[a [b](u) c](<v w>)\n")).toEqual(["v w"]);
    expect(urls('[a [b](u) c](v "unterminated\n')).toEqual(["u"]);
  });

  /**
   * An image, a wikilink and a footnote reference all begin with a bracket and are
   * indistinguishable from a link's at this level, so the guard asks the tree.
   */
  it("leaves another construct's bracket alone", () => {
    // The image owns both brackets, so there is no `link` node here at all.
    expect(urls("![a [b](u) c](v)\n")).toEqual([]);
    expect(urls("[a [[w]] b](u)\n")).toEqual(["u"]);
  });

  /** Whichever construct opened first wins. */
  it("does not claim a bracket an earlier construct encloses", () => {
    expect(urls("*[foo*](/uri)\n")).toEqual([]);
    expect(urls("[foo *bar](u)*\n")).toEqual(["u"]);
  });
});

describe("label precedence with a reference destination", () => {
  const refs = (md: string) => {
    const found: string[] = [];
    visit(processWithGfm(md), "linkReference", (n: any) => {
      found.push(n.identifier);
    });
    return found;
  };
  const text = (md: string) => {
    const parts: string[] = [];
    visit(processWithGfm(md), "text", (n: any) => {
      parts.push(n.value);
    });
    return parts.join("");
  };

  /** The same outermost-pair rule, with `[r]` where `(u)` would be. */
  it("takes a full reference after the outermost label", () => {
    expect(refs("[a [b](u)][r]\n\n[r]: /r\n")).toEqual(["r"]);
    expect(text("[a [b](u)][r]\n\n[r]: /r\n")).toBe("a [b](u)");
  });

  /**
   * A reference destination is itself a bracket pair, so the scan offers it as the
   * next label -- `[bar]` here is already spent as `[foo]`'s destination and was
   * being relabelled and pointed at `[baz]`.
   */
  it("does not relabel a pair already spent as a destination", () => {
    expect(text("[foo][bar][baz]\n\n[baz]: /url1\n[bar]: /url2\n")).toBe(
      "foobaz",
    );
  });
});

describe("footnote label holding a bracket", () => {
  const refs = (md: string) => {
    const found: string[] = [];
    visit(processWithGfm(md), "footnoteReference", (n: any) => {
      found.push(n.label ?? n.identifier);
    });
    return found;
  };
  const other = (md: string) => {
    const found: string[] = [];
    visit(processWithGfm(md), (n: any) => {
      if (n.type === "wikilink") found.push(`wikilink:${n.path}`);
      if (n.type === "link") found.push(`link:${n.url}`);
    });
    return found;
  };

  /**
   * A footnote label runs to the **first** `]`, not balance-scanned the way a link
   * label is, and nothing parses inside it. `[^a[b]c]` renders `a[bc]` -- the label
   * `a[b` with `c]` left as text -- which nothing else explains.
   */
  it("runs to the first bracket", () => {
    expect(refs("[^a[b]c]\n")).toEqual(["a[b"]);
    expect(refs("[^[[a]]]\n")).toEqual(["[[a"]);
    expect(refs("[^![[img.png]]]\n")).toEqual(["![[img.png"]);
  });

  /** Nothing inside it parses, so the wikilink that used to form does not. */
  it("suppresses a construct inside the label", () => {
    expect(other("[^[[a]]]\n")).toEqual([]);
  });

  /** An outer link outranks the reading: `[^[note]](url)` is a link. */
  it("declines when an outer link forms", () => {
    expect(refs("[^[note]](https://example.com)\n")).toEqual([]);
    expect(other("[^[note]](https://example.com)\n")).toEqual([
      "link:https://example.com",
    ]);
  });

  it("leaves a label with no bracket to the passes above", () => {
    expect(refs("[^1]\n")).toEqual(["1"]);
    expect(refs("a[^1]b\n\n[^1]: d\n")).toEqual(["1"]);
  });
});

describe("block comments over \\r and \\r\\n line endings", () => {
  for (const preset of ["legacy", "strict"] as const) {
    it(`reads the whole block as one comment under ${preset}`, () => {
      for (const eol of ["\r", "\r\n"]) {
        const markdown = `%%${eol}block${eol}%%${eol}`;
        const tree = processWithGfm(markdown, { preset });
        const comments = findNodes(tree, "comment");
        expect(comments, JSON.stringify(markdown)).toHaveLength(1);
        // legacy reads line endings as \n, strict keeps them as written
        expect(comments[0].value).toBe(
          preset === "legacy" ? "\nblock\n" : `${eol}block${eol}`,
        );
        expect(rootTypes(tree)[0]).toBe("comment");
      }
    });
  }
});

describe("the parsed body of an empty comment", () => {
  const comments = (markdown: string, preset: "legacy" | "strict") =>
    findNodes(processWithGfm(markdown, { preset }), "comment").map((n: any) => [
      n.value,
      n.children?.length ?? 0,
    ]);

  it("holds nothing under legacy", () => {
    expect(comments("%%%%\n", "legacy")).toEqual([["", 0]]);
    expect(comments("a %%%% b\n", "legacy")).toEqual([["", 0]]);
  });

  // `%%%%` is closed: its span is exactly two markers, not an unclosed comment holding `%%`.
  it("holds nothing under strict", () => {
    expect(comments("%%%%\n", "strict")).toEqual([["", 0]]);
    expect(comments("a %%%% b\n", "strict")).toEqual([["", 0]]);
  });

  it("holds nothing in a quote or list item, nor with a marker to spare", () => {
    for (const preset of ["legacy", "strict"] as const) {
      expect(comments("> %%%%\n", preset)).toEqual([["", 0]]);
      expect(comments("- %%%%\n", preset)).toEqual([["", 0]]);
      expect(comments("%%%%%\n", preset)).toEqual([["", 0]]);
    }
  });

  it("still parses a one-character body", () => {
    for (const preset of ["legacy", "strict"] as const) {
      expect(comments("%%a%%\n", preset)).toEqual([["a", 1]]);
    }
  });
});

describe("a kept comment inside a list item", () => {
  // Seventeen documents in the referee corpus crashed on these, all one bug:
  // `trailingEmptyItem` read `item.children.length` on a `list` child that was a
  // kept `%%` comment, which is a leaf. The types say that cannot happen.
  const CRASHERS = [
    "- <!--\n  hidden\nplain[^1]\n-->\n\n[^1]: one",
    "- [^1]: def\n  %%\n  x[^2]\n  %%\n\nuse[^1] use[^2] use[^3]\n",
    "- [^1]: def\n    %%\n    x[^2]\n    %%\n\nuse[^1] use[^2] use[^3]\n",
    "- [^9]: orphan\n  %%\n  [^1]: one\n  %%\n\nuse[^1] use[^2] use[^3]\n",
  ];

  for (const markdown of CRASHERS) {
    it(`parses ${JSON.stringify(markdown).slice(0, 44)} without throwing`, () => {
      expect(() => parse(markdown)).not.toThrow();
    });
  }
});

describe("strict with every option the transform was once gated on off", () => {
  // The transform used to be skipped outright when these were all off, which silently dropped
  // passes that depend on none of them.
  const off = {
    preset: "strict",
    comments: false,
    customTaskChars: false,
    math: false,
    callouts: false,
  } as const;

  it("still converts a soft line ending when positionedBreaks is on", () => {
    const md = "a\nb\n";
    expect(
      findNodes(
        processWithGfm(md, { ...off, positionedBreaks: true }),
        "break",
      ),
    ).toHaveLength(1);
    expect(findNodes(processWithGfm(md, off), "break")).toHaveLength(0);
  });

  it("still declines a `--- ` opener as frontmatter", () => {
    const tree = processWithGfm("--- \ntitle: x\n---\n", off);
    expect(findNodes(tree, "yaml")).toHaveLength(0);
  });
});

/** A node's text, without depending on `mdast-util-to-string`, which is not a direct dependency. */
const plain = (node: any): string =>
  typeof node.value === "string"
    ? node.value
    : (node.children ?? []).map(plain).join("");

describe("strict: a highlight crossing emphasis", () => {
  // Obsidian's Reading view lets whichever construct opens first take its span (1.14.5
  // recorded, 1.15.0 asked). Live Preview styles both, which no tree can hold.
  const shape = (markdown: string) => {
    const tree = processWithGfm(markdown, { preset: "strict" });
    const out: string[] = [];
    visit(tree, (node: any) => {
      if (
        node.type === "strong" ||
        node.type === "emphasis" ||
        node.type === "highlight"
      ) {
        out.push(`${node.type}:${plain(node)}`);
      }
    });
    return out;
  };

  it("lets emphasis that opened first win", () => {
    expect(shape("**a==b**c==\n")).toEqual(["strong:a==b"]);
    expect(shape("*a==b*c==\n")).toEqual(["emphasis:a==b"]);
  });

  it("lets a highlight that opened first win", () => {
    expect(shape("==a**b==c**\n")).toEqual(["highlight:a**b"]);
  });

  it("still nests either way round", () => {
    expect(shape("**a ==b== c**\n")).toEqual(["strong:a b c", "highlight:b"]);
    expect(shape("==*b*==\n")).toEqual(["highlight:b", "emphasis:b"]);
  });

  // Whether the emphasis closes inside the highlight is micromark's own flanking rule, so `_`
  // (no intraword closing), a run of another marker or size, and an opener already closed decide
  // it as they would decide the emphasis alone.
  it("asks micromark's flanking rules whether the emphasis closes inside", () => {
    expect(shape("_a==b_ c==\n")).toEqual(["emphasis:a==b"]);
    expect(shape("_a==b_c==\n")).toEqual(["highlight:b_c"]);
    expect(shape("*a ==b_ c==\n")).toEqual(["highlight:b_ c"]);
    expect(shape("**a ==b* c==\n")).toEqual(["emphasis:a ==b"]);
    expect(shape("*a ==b** c==\n")).toEqual(["emphasis:a ==b"]);
    expect(shape("*a* ==b*c==\n")).toEqual(["emphasis:a", "highlight:b*c"]);
    expect(shape("==a *b== c*\n")).toEqual(["highlight:a *b"]);
  });
});

describe("strict: a reference opener before an inline footnote", () => {
  const types = (markdown: string, options = {}) => {
    const tree = processWithGfm(markdown, { preset: "strict", ...options });
    return (
      findNodes(tree, "footnoteReference").length +
      ":" +
      findNodes(tree, "footnote").length
    );
  };

  it("is a reference when its label is defined", () => {
    expect(types("x[^[^1] y\n\n[^[^1]: d\n")).toBe("1:0");
  });

  it("is a reference when nothing defines it, as Obsidian 1.16.2 reads one", () => {
    expect(types("x[^[^1] y\n")).toBe("1:0");
  });

  it("is literal text when nothing defines it and bare references are off, as in GFM", () => {
    expect(types("x[^[^1] y\n", { bareFootnoteRefs: false })).toBe("0:0");
    expect(
      plain(
        processWithGfm("x[^[^1] y\n", {
          preset: "strict",
          bareFootnoteRefs: false,
        }),
      ),
    ).toBe("x[^[^1] y");
  });

  it("is a reference anyway when bare references are on", () => {
    expect(types("x[^[^1] y\n", { bareFootnoteRefs: true })).toBe("1:0");
  });
});

describe("where a tag starts", () => {
  // Asked of Obsidian 1.15.0: a tag starts at the start of a line, after whitespace, or where a
  // construct has just ended -- a bracket pair counting as one whether or not it is defined.
  const tags = (markdown: string, preset: "legacy" | "strict") =>
    findNodes(processWithGfm(markdown, { preset }), "tag").map(
      (node: any) => node.value,
    );

  const cases: ReadonlyArray<readonly [string, string[]]> = [
    ["##tag\n", []],
    ["x##tag\n", []],
    ["#a##b\n", ["a"]],
    ["#a#b\n", ["a", "b"]],
    ["a*#tag\n", []],
    ["a~~#tag\n", []],
    ["&amp;#tag\n", []],
    ["\\*#tag\n", ["tag"]],
    ["[x\\]#tag\n", ["tag"]],
    ["[x]#tag\n", ["tag"]],
    ["[x][]#tag\n", ["tag"]],
    ["[]#tag\n", []],
    ["x]#tag\n", []],
    ["[x]]#tag\n", []],
    ["[a [b] c]#tag\n", []],
    ["[#tag]\n", ["tag"]],
    ["[#tag\n", []],
  ];

  for (const preset of ["legacy", "strict"] as const) {
    it(`reads every case as Obsidian does under ${preset}`, () => {
      expect(cases.map(([markdown]) => tags(markdown, preset))).toEqual(
        cases.map(([, expected]) => expected),
      );
    });
  }
});

// The rules `tag.ts` states in its comments, none of which had a case: what may stand before
// the `#` (every line ending, a tab -- micromark's virtual spaces after it --, the end of a
// construct), and what the tag needs (a non-digit, a slash counting as one; astral characters).
describe("tag boundaries and content", () => {
  const tags = (markdown: string, preset: "legacy" | "strict") =>
    findNodes(processWithGfm(markdown, { preset }), "tag").map(
      (node: any) => node.value,
    );
  const cases: ReadonlyArray<readonly [string, string[]]> = [
    ["a\t#tag\n", ["tag"]],
    ["rd\t#tag\n", ["tag"]],
    ["a\n#tag\n", ["tag"]],
    ["a\r\n#tag\n", ["tag"]],
    ["a\r#tag\n", ["tag"]],
    ["foo#next\n", []],
    ["a **b**#next\n", ["next"]],
    ["a[[t]]#next\n", ["next"]],
    ["#123\n", []],
    ["#0\n", []],
    ["#9a\n", ["9a"]],
    ["#a9\n", ["a9"]],
    ["#123/456\n", ["123/456"]],
    ["#a/\n", ["a/"]],
    ["#a//b\n", ["a//b"]],
    ["#📚/status/finished\n", ["📚/status/finished"]],
    ["#😀x\n", ["😀x"]],
    // after any Unicode whitespace, as Obsidian 1.15.1's tag index reports (dev-mode
    // obsidian-bases-probe, `app.metadataCache` and the reading view agree); a zero-width
    // space is not whitespace
    ["a\u00a0#nbsp\n", ["nbsp"]],
    ["a\u2003#emsp\n", ["emsp"]],
    ["a\u202f#nnbsp\n", ["nnbsp"]],
    ["a\u3000#ideo\n", ["ideo"]],
    ["a\u2009#thin\n", ["thin"]],
    ["a\u200b#zwsp\n", []],
    ["a(#paren\n", []],
  ];
  for (const preset of ["legacy", "strict"] as const) {
    it(`reads every case as the tokenizer's rules say under ${preset}`, () => {
      expect(cases.map(([markdown]) => tags(markdown, preset))).toEqual(
        cases.map(([, expected]) => expected),
      );
    });
  }
});

// The cases the root-level `test-crash.js` / `test-hashtag-wikilink.js` scripts once probed by
// hand (a tag running into an embed used to crash the tokenizer), as assertions.
describe("a tag straight before a wikilink or embed", () => {
  for (const preset of ["legacy", "strict"] as const) {
    it(`ends the tag at [[ or ![[ under ${preset}`, () => {
      for (const [markdown, embedded] of [
        ["#tag![[image.jpg]]", true],
        ["#tag[[note]]", false],
        ["#tag ![[image.jpg]]", true],
        ["#tag\n![[image.jpg]]", true],
        ["#tag\r![[image.jpg]]", true],
        ["#tag\r\n![[image.jpg]]", true],
      ] as const) {
        const tree = processWithGfm(markdown, { preset });
        expect(
          findNodes(tree, "tag").map((n) => n.value),
          JSON.stringify(markdown),
        ).toEqual(["tag"]);
        const links = findNodes(tree, "wikilink");
        expect(
          links.map((n) => [n.value, n.embedded]),
          JSON.stringify(markdown),
        ).toEqual([[embedded ? "image.jpg" : "note", embedded]]);
      }
    });
  }
});

describe("strict: a footnote label after a task box", () => {
  const read = (markdown: string, options = {}) => {
    const tree = processWithGfm(markdown, { preset: "strict", ...options });
    const [item] = findNodes(tree, "listItem");
    const [definition] = findNodes(tree, "footnoteDefinition");
    return { item, definition };
  };

  it("is a definition inside the task item, which keeps its box", () => {
    const { item, definition } = read("- [x] [^2]: two\n\nuse[^2]\n");
    expect(item.checked).toBe(true);
    expect(item.data.taskChar).toBe("x");
    expect(definition.label).toBe("2");
    expect(definition.position.start).toEqual({
      line: 1,
      column: 7,
      offset: 6,
    });
    expect(read("- [ ] [^2]: two\n").item.checked).toBe(false);
  });

  it("holds for any character in the box while custom task characters are on", () => {
    const { item, definition } = read("- [-] [^2]: two\n");
    expect(item.checked).toBe(true);
    expect(item.data.taskChar).toBe("-");
    expect(definition?.label).toBe("2");
    expect(
      read("- [-] [^2]: two\n", { customTaskChars: false }).definition,
    ).toBeUndefined();
  });

  it("ends there, so a label on the next line is a definition of its own", () => {
    const tree = processWithGfm(
      "- [ ] [^2]: two\n  [^3]: three\n\nuse[^2][^3]\n",
      { preset: "strict" },
    );
    expect(
      findNodes(tree, "footnoteDefinition").map((node: any) => node.label),
    ).toEqual(["2", "3"]);
  });
});

describe("strict: a frontmatter closer with a tail", () => {
  // Obsidian 1.16.2: `---[^2]: two` closes nothing, so with no bare `---` below the note has no
  // frontmatter (sections `thematicBreak@0`, `paragraph@1-2`); 1.15 closed there.
  it("closes nothing, and with no bare closer there is no frontmatter", () => {
    const tree: any = processWithGfm("---\na: 1\n---[^2]: two\n\nuse[^2]\n", {
      preset: "strict",
    });
    expect(tree.children.map((node: any) => node.type)).toEqual([
      "thematicBreak",
      "paragraph",
      "paragraph",
    ]);
    expect(findNodes(tree, "footnoteDefinition")).toHaveLength(0);
  });

  it("is frontmatter content before a bare closer", () => {
    const tree: any = processWithGfm("---\na: 1\n---[^2]: two\n---\nb\n", {
      preset: "strict",
    });
    expect(tree.children.map((node: any) => node.type)).toEqual([
      "yaml",
      "paragraph",
    ]);
    expect((tree.children[0] as any).value).toBe("a: 1\n---[^2]: two");
  });
});

describe("a callout's marker column, measured from its own quote", () => {
  // Measured from the line's start, four columns of a list item's or a definition's indent read
  // as indented code, so `strict` left a plain quote where legacy, Obsidian's reader, builds a
  // callout; the `⇥` spelling passed, so formatting it lost the callout.
  it.each([
    "10. a\n    > [!a]\n",
    "- a\n    > [!a]\n",
    "[^1]:\n    > [!note] T\n",
    "[^1]: x\n    > [!note] T\n",
    "10. a\n\t>[!a]\n",
  ])("builds a callout in %j under both presets", (md) => {
    for (const preset of ["strict", "legacy"] as const) {
      expect(
        findNodes(processWithGfm(md, { preset }), "callout"),
        preset,
      ).toHaveLength(1);
    }
  });

  it.each(["1. a\n   >  [!a]\n", "[^1]:\n    >  [!a]\n"])(
    "leaves %j a plain quote: two spaces after the `>`",
    (md) => {
      expect(
        findNodes(processWithGfm(md, { preset: "strict" }), "callout"),
      ).toHaveLength(0);
    },
  );

  it.each(["10. a\n\t>[!a]\n", "- - a\n\t>[!a]\n", "[^a]:a\n\t>[!a]\n"])(
    "keeps %j a callout once formatted (strict)",
    async (md) => {
      const once = String(
        await unified()
          .use(remarkParse)
          .use(remarkGfm)
          .use(remarkObsidian, { preset: "strict" })
          .use(remarkStringify)
          .process(md),
      );
      expect(
        findNodes(processWithGfm(once, { preset: "strict" }), "callout"),
        once,
      ).toHaveLength(1);
    },
  );
});

describe("a callout over carriage returns", () => {
  // Split on `\n` alone, the title took the body, or the body was read twice.
  it.each(["\r", "\r\n", "\n"])(
    "splits its title from its body (%j)",
    (eol) => {
      const md = ["a", "", "> [!note] T", "> body", ""].join(eol);
      const [callout] = findNodes(
        processWithGfm(md, { preset: "strict" }),
        "callout",
      );
      expect(callout.children.map((child: any) => child.type)).toEqual([
        "calloutTitle",
        "paragraph",
      ]);
      expect(
        findNodes(callout.children[0], "text")
          .map((t: any) => t.value)
          .join(""),
      ).toBe("T");
    },
  );
});

describe("a callout marker against a construct", () => {
  // `MARKER`'s lookahead matched the end of the lead text, where a construct glued to the marker
  // begins; Obsidian (and legacy) keep a plain quote, as for `>[!a]x`.
  it.each([
    ">[!a]^[x]\n",
    ">[!a]**b**\n",
    ">[!a][[w]]\n",
    ">[!a]`c`\n",
    ">[!a]$x$\n",
  ])("keeps %j a plain quote under both presets", (md) => {
    for (const preset of ["strict", "legacy"] as const) {
      expect(
        findNodes(processWithGfm(md, { preset }), "callout"),
        preset,
      ).toHaveLength(0);
    }
  });

  it.each([">[!a] **b**\n", ">[!a]\t$x$\n", ">[!a]\n**b**\n"])(
    "still builds %j under both presets",
    (md) => {
      for (const preset of ["strict", "legacy"] as const) {
        expect(
          findNodes(processWithGfm(md, { preset }), "callout"),
          preset,
        ).toHaveLength(1);
      }
    },
  );
});

describe("a callout title over a lazy line", () => {
  // A lazy line's `>` is text: stripped as a prefix, the body was empty and the title kept the
  // line, or a blank line went in spelled `····>`, which is more text.
  const format = async (md: string) =>
    String(
      await unified()
        .use(remarkParse)
        .use(remarkGfm)
        .use(remarkObsidian, { preset: "strict" })
        .use(remarkStringify)
        .process(md),
    );
  it.each([
    ">[!a] ^[]\n    >\n",
    ">    >[!a] ^[]\n    >\n",
    "> >[!a] a*http://.a\n>  a\n",
    ">    >[!a] ^[]http://.a\n    >>\n",
    "> >[!a] ^[\n  >     ]\n",
    "> >[!a] ^[\n  >     >]\n",
    // A break below a lazy line is not the title's line end.
    ">[!a] [^1]\na  \na\n",
    ">[!a] *a\na*\\\na\n",
    "[^1]:\n    >[!a] [^1]\na  \na\n",
  ])("keeps %j's tree and words once formatted (strict)", async (md) => {
    // Its tree and words; line endings are the census's to measure (AGENTS.md, round 7).
    expect(
      (await invariantViolations(md, { preset: "strict" })).filter(
        (kind) => !kind.startsWith("line endings:"),
      ),
    ).toEqual([]);
    const once = await format(md);
    expect(await format(once), once).toBe(once);
  });
});

describe("a task box after an ordered list, formatted", () => {
  // The writer alternates to `N)` for an ordered list straight after another, and the box was
  // injected only after `N.`.
  it.each(["strict", "legacy"] as const)(
    "keeps the box (%s)",
    async (preset) => {
      for (const md of ["1.\n2) [a] a\n", "2)\n0. [a] a\n"]) {
        const out = String(
          await unified()
            .use(remarkParse)
            .use(remarkGfm)
            .use(remarkObsidian, { preset })
            .use(remarkStringify)
            .process(md),
        );
        expect(out, md).toContain("[a] a");
      }
    },
  );
});

describe("a legacy definition's label, formatted", () => {
  // remark-parse 8 takes the identifier from the raw label, so an escaped `[` defined another.
  it.each(["[[]: a\n", "[a[b]: u\n", "[&amp;]: u\n"])(
    "writes %j as spelled",
    async (md) => {
      expect(await toMd(md, { preset: "legacy" })).toBe(md);
    },
  );
});

describe("a footnote definition nested in a definition", () => {
  // The vendored construct's indent check read the outer definition's indent token when the inner
  // one consumed nothing, so the inner took every later block at four columns.
  it.each([
    ["[^a]: [^b]:\n\n    a\n", 0],
    ["[^a]: [^b]: x\n\n    a\n", 0],
    ["[^a]: [^b]:\n\n        a\n", 1],
  ])("gives %j's last block to the right definition", (md, inner) => {
    for (const preset of ["strict", "legacy"] as const) {
      const [outer] = findNodes(
        processWithGfm(md, { preset }),
        "footnoteDefinition",
      );
      const nested = outer.children[0];
      expect(nested.type).toBe("footnoteDefinition");
      expect(
        findNodes(nested, "text").filter((t: any) => t.value === "a"),
        preset,
      ).toHaveLength(inner);
    }
  });
});

describe("a comment in a quoted task item", () => {
  // The item's width was measured to its paragraph, past the box, so a `%%` line at the item's
  // own indent read as a lazy opener, and its blank line split the quote in two.
  it.each([
    "> * [x] a\n>   %%\n>   %%\n",
    "> * [x] a\n>   %%\n>   b\n>   %%\n",
  ])("keeps %j's comment in the item (strict)", (md) => {
    const tree: any = processWithGfm(md, { preset: "strict", comments: true });
    expect(tree.children.map((child: any) => child.type)).toEqual([
      "blockquote",
    ]);
    expect(findNodes(findNodes(tree, "listItem")[0], "comment")).toHaveLength(
      1,
    );
  });
});

describe("a legacy definition holding a quote in a list item, formatted", () => {
  // Written 3 wide, remark-parse 8 read the quote's second line as a quote of its own.
  it.each(["1. [^a]:>a\na\n", "2) [^a]:>a\na\n", "- [^a]:>a\na\n"])(
    "keeps %j's quote whole",
    async (md) => {
      const once = String(
        await unified()
          .use(remarkParse)
          .use(remarkGfm)
          .use(remarkObsidian, { preset: "legacy" })
          .use(remarkStringify)
          .process(md),
      );
      const tree: any = processWithGfm(once, { preset: "legacy" });
      expect(findNodes(tree, "blockquote"), once).toHaveLength(1);
    },
  );
});

describe("a formula's whitespace, formatted", () => {
  const format = async (md: string, preset: "strict" | "legacy") =>
    String(
      await unified()
        .use(remarkParse)
        .use(remarkGfm)
        .use(remarkObsidian, { preset })
        .use(remarkStringify)
        .process(md),
    );
  // Padded at both ends though it holds a `$`: written `a$$ $ $$`, ` $ ` read back `$`.
  // And a `$` after a tab on a lazy line: written after `> `, the tab reached three columns.
  it.each(["strict", "legacy"] as const)(
    "keeps each formula (%s)",
    async (preset) => {
      for (const md of [
        "a$$\n $  $$\n",
        "a$$\n   a$a    $$\n",
        "$$    a$a    $$\n",
        ">$\n\t $$\n",
      ]) {
        expect(await invariantViolations(md, { preset }), md).toEqual([]);
        const once = await format(md, preset);
        expect(await format(once, preset), md).toBe(once);
      }
    },
  );
});

describe("census families: autolinks, tags, labels and lazy joins", () => {
  // Each settles with its words and tree under formatting; every case failed before its fix.
  it.each([
    // A GFM email literal whose domain opens with a dot: `<a@.a>` is no CommonMark autolink.
    ["strict", "a@.a\n"],
    // remark-parse 8's `<...>` reader, not CommonMark's: `mailto:` stripped from the text, and
    // an address CommonMark's scheme rule rejects.
    ["legacy", "<mailto:@a>\n"],
    ["legacy", "<<://>\n"],
    // A text `<` that opens remark-parse 8's autolink once its `[` is escaped.
    ["legacy", "[<:@a>]\n"],
    ["legacy", "\\<http://a.>\n"],
    // A wikilink body ending in `]`.
    ["strict", "[[a] ]]\n"],
    ["legacy", "[[a] ]]\n"],
    // Footnote labels written raw with inline footnotes off.
    ["all-off", "[^\\]:\n"],
    ["all-off", "[^[]:\n"],
    // Punctuation before a tag, escaped in the source.
    ["strict", "\\^#a\n"],
    ["legacy", "\\]#a\n"],
    ["strict", "[*a*]#a\n"],
    ["legacy", "[*a*]#a\n"],
    // Whitespace opening emphasis before a tag, after a word.
    ["legacy", "a* #a*\n"],
    ["legacy", "a*\t#a*\n"],
    // A nested label sliced to its content's outermost start, not into a highlight.
    ["strict", "[^a]:\n    [^a]:==a==\n"],
    // A quote, a list or a callout before a paragraph in a tight item.
    ["strict", "* >a\n  >\n  a\n"],
    ["strict", ">- 0. a\n>\n>   a\n"],
    ["strict", "* > [!a] t\n  >\n  a\n"],
    // Formulas over lines: a tab in a lazy line's indent, a line that would underline, and
    // whitespace at a `$` formula's edge that strict read from line endings.
    ["strict", ">$\n\t>$\n"],
    ["strict", "$\n=$\n"],
    ["legacy", "$\n=$\n"],
    ["strict", "$\n a\na\n$\n"],
    // ...but not where those line endings would change the reading: a closer's indent that is
    // a tab, a first line opening a block, a `$` against a fence.
    ["strict", "$a\n\t$\n"],
    ["strict", "$*\ta\n\\ $\n"],
    ["strict", "$```\n\\ $\n"],
    ["strict", "$a\n\\ $$\n$\n"],
    // A leading-dot email literal under legacy keeps its angles.
    ["legacy", "*]*a@.a\n"],
    ["legacy", "<a@.a>a\n"],
    // A `]` closing an earlier text's `[` before a tag stays bare.
    ["legacy", "[\n]#a~~]~~\n"],
    // An empty wikilink target before an alias keeps its space.
    ["strict", "[[ |a]]\n"],
    ["legacy", "[[\\|a]]\n"],
    ["legacy", "[[#|a]]\n"],
    // A text's last `=` before a highlight stays escaped.
    ["strict", "a\\===a==\n"],
    ["legacy", "a\\===a==\n"],
    // A `$` whose escape the writer drops before another escape.
    ["strict", "\\$_$a$\n"],
    ["legacy", "\\$_$a$\n"],
    // A footnote definition before a paragraph in a tight item.
    ["strict", ">>- [^a]:a\n>>\n>>   a\n"],
    // A list that cannot interrupt a paragraph, first in a quote after one or under a title.
    ["strict", "1. a\n   >\n   >0.\n"],
    ["strict", "- a\n  >\n  >-\n"],
    ["strict", ">[!a]\n>\n>* 2)\n"],
    // A comment closer whose tail is whitespace alone.
    ["strict", "%%\n%% \n"],
    // A line opening `:` then `|`, a delimiter row to remark-parse 8.
    ["legacy", "| a\n:|\n"],
    // A table cell ending in whitespace, which a nested attention stack needs to keep for the
    // checked writer's repair to be stable (the nightly invariants, seed 71948079).
    ["legacy", "||\n|-|\n|*_**g**_ *\\ |\n"],
    ["legacy", "||\n|-|\n|a&#x20;|\n"],
    ["strict", "||\n|-|\n|a&#9;|\n"],
    // An inline note whose comment holds surplus `]`, balanced by a bracket before a footnote
    // label (the nightly invariants, seed 51554386).
    ["legacy", "^[[^][^][[%%[[]]]]%%]\n"],
    ["legacy", "^[[^1][^d][[%%[[]]]]%%]\n"],
    ["quartz-strict", "^[[^1][^d][[%%[[]]]]%%]\n"],
    // A web address opening emphasis after a tag, before strikethrough, where an open `[`
    // stopped GFM's literal (the nightly invariants, seed 27623286).
    ["strict", "- [ ] [[[[target]] | #tag*https://e.test/p*~~del~~\n"],
    ["strict", "[ #tag*https://e.test/p*~~del~~\n"],
    // Attention after a tag whose content the writer respells to open with punctuation: an
    // email, a `www.` address, an address after an open `[`, in a callout title, and an astral
    // symbol under nested markers (an enumeration of tag, marker, content and context).
    ["strict", "#tag*a@e.test*\n"],
    ["strict", "#tag~~a@e.test~~\n"],
    ["strict", "#tag**www.e.test**\n"],
    ["strict", "[ #tag*https://e.test/p*q*\n"],
    ["strict", "> [!note] #tag*a@e.test* x\n"],
    ["strict", "#tag***\u{1F600}x***\n"],
    // An image reference's alt over lines, a bare `&` after the `&#x20;` opening a line (the
    // nightly invariants, seed 73234980).
    ["legacy", " ![[!\n ^[]\n &[[]]]][1]\n"],
    ["legacy", " ![[!\n      ^[inline]\n      &amp;.  \n    [[a#h]]]][^1]\n"],
    // Nested attention after a tag.
    ["strict", "#aa***a***\n"],
    // A `$$` formula over lines whose whitespace includes a no-break space, which `strict`'s reader
    // counts as data: padded, it keeps its spaces (the nightly sharded sweep, seed 2246050).
    ["strict", "2$$    \u00a0\n   $$$"],
    ["strict", "y^2$$\n    \u00a0\n    $$https://e.test/p$$. $$y^2$\n"],
    // A space, then a no-break space, at a table cell's end: only spaces are encoded there (the
    // nightly sharded sweep, seed 23476866).
    [
      "strict",
      "| a | b |\n| --- | --- |\n] - _under_  #a/b*https://e.test/p* \u00a0 | c |\n",
    ],
    ["strict", "#a/b*https://e.test/p* \u00a0\n"],
    // A dotless domain GFM still takes, and a heading with no spelling of its own but the
    // source's (the nightly sharded sweep, seed 9039699).
    ["strict", "# #/b*http://m*"],
    ["strict", "# #/b*http://e*;*"],
    ["strict", "> # #a*http://e*;*\n"],
    // A wikilink ending in a backslash inside link text the writer balances keeps it, as inside
    // an inline footnote (the nightly sharded sweep, seed 109135511).
    ["legacy", "[[[[]]](![[\\]]]]()"],
    [
      "legacy",
      "  [[[[a#^blk]]\n  \u65e5\u672c\u8a9e](![[i.png|100x200\\]]\t[[a|b]]]][`^blk`](u)\n",
    ],
    // A no-break space after attention ends GFM's literal, so the address stays bare after a tag,
    // in a table cell too (the nightly sharded sweep, seeds 53498782 and 87418063).
    ["strict", "| a |\n| --- |\n| #a/b*https://e.test/p*\u00a0 |\n"],
    ["strict", "#a/b*https://e.test/p*\u2003x\n"],
    // Inline HTML after attention ends the literal too, here in a setext heading (seed 81533453).
    ["strict", "#tag*https://e.test/p*<br>\n---\n"],
    // A task item's one-line paragraph with a tag before attention, written as spelled beside a
    // sibling item: its own text alone, not the item's marker or box (the nightly sharded
    // sweep, seed 53498782).
    ["strict", "- [ ] #a/b**https://e.test/p**. \u00a0\n- [ \n"],
    ["strict", "- [ ] #a/b**https://e.test/p**.\u00a0\n- [ \n"],
    // A web address with a `*` in its path, opening attention after a tag (the nightly
    // invariants, seed 50543108).
    ["strict", "#a/b*https://e.test/p**em*\n"],
    ["strict", "#a**https://e.test/p**q**\n"],
    // ...whose text opens with a character neither whitespace nor punctuation (the nightly
    // invariants, seed 89855024).
    ["strict", "> > #a/b***\u200B***\n"],
    ["strict", "#a***\u00AD***\n"],
    // Adjacent attention.
    ["legacy", "*a*_*_\n"],
    ["legacy", "**#a**_a_\n"],
    ["legacy", "**_a_**_a_\n"],
    ["legacy", "_a_***a***\n"],
    // A highlight whose body holds escaped `*`, inside strong.
    ["strict", "**==**a==**\n"],
    ["strict", "**==a *==**\n"],
    // A task box over an empty paragraph, from a no-break space after it.
    ["strict", "- [ ]\u00A0\n"],
    // An empty inline note after a text ending in `[`.
    ["strict", "[^[ ]\n"],
    // A `<` that opens remark-parse 8's autolink once written.
    ["legacy", "[<<:@a>]\n"],
    ["legacy", "[<*://>]\n"],
    // A wikilink body starting with one `]`.
    ["legacy", "- [[ ] a]]\n"],
    // A footnote label holding `*` inside emphasis, with bare references.
    ["quartz-strict", "_[^*]_\n"],
    // Link text holding an escaped backtick keeps its brackets balanced.
    ["legacy", "[[[[]]]`]()\n"],
    ["legacy", "[`[[[]]]]()\n"],
    // A definition interrupting a one-line callout title holds its empty list item.
    ["strict", ">[!a]\n>\n>[^a]:0.\n"],
    // A comment closer behind indentation, with a tail.
    ["strict", "%%$\n>$\n %%a\n"],
  ] as const)("%s: formats %j keeping it", async (config, md) => {
    expect(await invariantViolations(md, CONFIGS[config]!)).toEqual([]);
  });

  it("reads no tag chained after one that is text (strict)", async () => {
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, { preset: "strict" });
    const md = "x [#a#b#c\n";
    const tree = processor.runSync(processor.parse(md), md);
    expect(JSON.stringify(tree)).not.toContain('"type":"tag"');
  });

  it.each([
    ["> [!a]\n> [^a]: 0.\n", '"type":"list"'],
    ["%%x\ny\n %%a\n", '"type":"comment","value":"x\\ny\\n "'],
  ])("reads %j as legacy does (strict)", (md, holds) => {
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, { preset: "strict" });
    expect(
      JSON.stringify(processor.runSync(processor.parse(md), md)),
    ).toContain(holds);
  });
});

describe("census families, round 4", () => {
  // Each settles with its words and tree under formatting; every case failed before its fix.
  it.each([
    // A text `<` left open before a link written in angles; an `&` that starts no reference.
    ["legacy", "<]http://a.a\n"],
    ["legacy", "<#@&>\n"],
    // GFM's narrower email local part, and an email written in angles before more text.
    ["legacy", "<$@a.a_a>\n"],
    ["legacy", "<a@_.a>-\n"],
    // URI autolinks as micromark reads them: inside link text, and with a digit in the scheme.
    ["strict", "[<aa:]>]()\n"],
    ["strict", "[<a1:>]()\n"],
    // Emphasis markers: content ending in `_`, emphasis around emphasis ending in `*`, a
    // strong as emphasis's only child, emphasis inside a pinned one, an autolink holding `*`.
    ["legacy", "*_*_a_\n"],
    ["legacy", "*_**_*\n"],
    ["legacy", "_**a*g***_\n"],
    ["legacy", "***u_a_***\n"],
    ["legacy", "_<a@*>_\n"],
    ["legacy", "_http://e.*p_\n"],
    // A `_` the writer leaves bare inside attention, before a character remark-parse 8 does
    // not count as a word's.
    ["legacy", "_er\\_語*_\n"],
    // An `&` after a reference the encoder or the label colon writes.
    ["all-off", "**\n&.*\n"],
    ["all-off", "*%*a&;\n"],
    ["all-off", "a~~~&$~~\n"],
    ["legacy", "|\n[^1]:&.\n"],
    // A formula opening with a digit (strict reads `$1$` as text).
    ["strict", "$\n1\n$\n"],
    // Empty items and quotes: before a block opening with a bullet character, and before a
    // block in a tight item; and a definition's paragraph there.
    ["legacy", "- \n---\n"],
    ["legacy", "-\n\n_a_\n"],
    ["legacy", "-\n -\n  \n a\n"],
    ["legacy", "- >\n   \n  a\n"],
    ["legacy", "-\n -\n  \n >\n"],
    ["legacy", "- a\n=\n[^a]:a\n   \n  a\n"],
    // A wikilink path ending in a backslash, and a link label holding nothing decoded.
    ["legacy", "[[\\#]]\n"],
    ["all-off", "[][\n=]\n"],
    // Inline footnotes: a `[` before one, and brackets inside code, which `strict` counts and
    // `legacy` does not; link text, where remark-parse 8 counts them.
    ["strict", "[^[a ]\n"],
    ["strict", "^[`[[]`]]\n"],
    ["legacy", "^[[[\\]]]`a`]\n"],
    ["legacy", "[`[[]`]]()\n"],
    // A quote opening with a quote that opens an empty item, under a paragraph.
    ["strict", "+ a\n\t>\n\t>>2)\n"],
    // Delimiter-row lines: a no-break space before `-|`, and `:` then a space and `-`.
    ["legacy", "| a\n\u00A0-|\n"],
    ["legacy", "| a\n: -|\n"],
    // Tags: content ending in `#` before a closing `_`, a tag character after a tag, an empty
    // bracket pair before one, and a `#` opening an inline footnote.
    ["strict", "**a*#*\n"],
    ["legacy", "#a&ap;\n"],
    ["strict", "#a&ap;\n"],
    ["legacy", "[\\]#a\n"],
    ["legacy", "^[\\#a]\n"],
    // Inner emphasis at the edge of emphasis written `*` (strict); trailing whitespace closing
    // emphasis before a line break and a tag or an `&` (legacy).
    ["strict", "~*_a__*\n"],
    ["legacy", "*a *\n#a\n"],
    ["legacy", "_a _\n&-\n"],
    // `%` runs before a closer in the same text.
    ["legacy", "%\\%%a%%\n"],
    ["strict", "%\\%%a%%\n"],
  ] as const)("%s: formats %j keeping it", async (config, md) => {
    expect(await invariantViolations(md, CONFIGS[config]!)).toEqual([]);
  });
});

describe("a tab before a closing $ (strict)", () => {
  // Asked of Obsidian 1.15.0 live (`obsidian-live`): a tab blocks a single-dollar closer as a
  // space does, but the columns a list item's indent leaves of a tab do not.
  it.each([
    ["x $a\t$ y", false],
    ["x $a\t\t$ y", false],
    ["$\n\t$", false],
    ["x $a\tb$ y", true],
    ["+ $\n\t$", true],
    ["+ $a\n\t$", true],
    ["1. $a\n\t$", true],
    ["x $a$ y", true],
    ["x $a $ y", false],
  ] as const)("%j holds math: %s", (md, math) => {
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, { preset: "strict" });
    expect(
      JSON.stringify(processor.runSync(processor.parse(md), md)).includes(
        '"type":"inlineMath"',
      ),
    ).toBe(math);
  });

  it.each([["strict", "x $a\t$ y\n"]] as const)(
    "%s: formats %j keeping it",
    async (config, md) => {
      expect(await invariantViolations(md, CONFIGS[config]!)).toEqual([]);
    },
  );
});

describe("strict $ and $$ as Obsidian reads them (round 5)", () => {
  // Each answer asked of Obsidian 1.15.0 live (`obsidian-live`).
  const read = (md: string) => {
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, { preset: "strict" });
    const found: string[] = [];
    const walk = (node: { type: string; value?: string; children?: [] }) => {
      if (node.type === "math" || node.type === "inlineMath") {
        found.push(`${node.type}:${JSON.stringify(node.value)}`);
      }
      for (const child of node.children ?? []) walk(child);
    };
    walk(processor.runSync(processor.parse(md), md) as never);
    return found;
  };
  it.each([
    // A last-line `$$` holds no block but closes a formula opened above.
    ["$\n  $$", ['inlineMath:"\\n  $"']],
    ["+ $\n  $$", ['inlineMath:"\\n"']],
    // The columns an item's indent leaves of a tab are no part of the value.
    ["+ $\n\t$", ['inlineMath:"\\n"']],
    ["+ $\n\t  $$", ['inlineMath:"\\n  $"']],
    // `$$` and text on the last line: no block either.
    ["$\n$$a", ['inlineMath:"\\n"']],
    ["$$a", []],
    ["> $$a", []],
    // ...but a block wherever a line follows, a lazy one too.
    ["> $$a\n> more", ['math:"a\\nmore"']],
    ["> $$a\nlazy", ['math:"a\\nlazy"']],
    ["- $$a\n  more", ['math:"a\\nmore"']],
    [">$\n>$$a\n$", ['math:"a\\n$"']],
    // Every line ending micromark counts.
    ["$$\r2\r$$", ['math:"2"']],
    [">$$2\r=", ['math:"2\\n="']],
  ] as const)("reads %j as %j", (md, math) => {
    expect(read(md)).toEqual(math);
  });

  it.each([
    ["strict", "+ $\n\t$\n"],
    ["strict", "+ $\n\t  $$\n"],
    ["strict", "$\n  $$\n"],
    ["strict", ">$\n>$$a\n$\n"],
    ["strict", ">$$2\r="],
    ["quartz-strict", "[^$[]$$a$\n"],
    ["quartz-strict", "[^$[$$]$$a$\n"],
    // A `[` pairing with a label's unpaired `[`, after the reference or the attention ending
    // in it.
    ["quartz-strict", "[^[[][[[[]]]]\n"],
    ["quartz-strict", "*[^[[]*[]\n"],
    // Formulas holding `$`, written in a spelling the preset's reader reads back.
    ["legacy", "$$$\\$$a$$\n"],
    ["legacy", "$\\$\\$$2$\n"],
    ["strict", "$$$\\$$2$$\n"],
    ["strict", "$$\\$$\\$$$\n"],
    // A paragraph after a list or quote ending in a paragraph, in a tight item (legacy).
    ["legacy", "-\n - a\n  \n a\n"],
    ["legacy", "- >a\n   \n  a\n"],
    // A tag before attention opening with a literal `~` (strict).
    ["strict", "#aa*~*\n"],
    ["strict", "#aa**~a**\n"],
    // An autolink holding an `&` that names no reference (legacy).
    ["legacy", "<#@&a>\n"],
    // The CI census's new seeds on the round's first head: a `[` before `^` stays escaped, a
    // formula line opening a quote, a comment or a `$$` block is written four columns in, and
    // the closing stand-in stays off after a lazy line or before a following one.
    ["quartz-strict", "[^[]\\[^1]\n"],
    ["strict", ">1. $\n>\t\t >$\n"],
    ["strict", ">>* $\n> > \t  >$\n"],
    ["strict", "+ $\n\t  >$\n"],
    ["strict", "-\n\t$\n\t  >$\n"],
    ["strict", "*\n\t$\n\t  %%$\n"],
    ["strict", ">$\n>  $$\n\t>\n"],
    ["strict", ">$$\n\t$^\n>  $$\n"],
    ["strict", "2) ]$$\nb\n\t   $$\n"],
    ["strict", ">[\n[^3]:$$\n>  $$\n"],
    ["strict", ">>[\n[^3]:$$\n>>[\n>>  $$\n"],
  ] as const)("%s: formats %j keeping it", async (config, md) => {
    expect(await invariantViolations(md, CONFIGS[config]!)).toEqual([]);
  });
});

describe("census families, round 8 (the pool seed space)", () => {
  // Each settles with its words and tree under formatting; every case failed before its fix.
  // Line endings are the census's to measure (AGENTS.md, round 7).
  it.each([
    // `mdast-util-gfm-autolink-literal`'s email pattern admits `_` after a dot (strict).
    ["strict", "a@a._a\n"],
    ["strict", "x a@b._c y\n"],
    // A wikilink target ending in a backslash, before an alias.
    ["strict", "[[\\\\|a]]\n"],
    ["legacy", "[[\\\\|a]]\n"],
    ["legacy", "[[a#b\\\\|c]]\n"],
    // ...and in a table cell, where the pipe's escape holds it.
    ["strict", "| [[a\\\\\\|b]] |\n|-|\n"],
    // A paragraph an empty definition takes lazily is that definition's (strict).
    ["strict", "[^a]: \na\n[^a]:\n"],
    // A lazy line under a definition on a callout's title line is the callout's.
    ["strict", ">[!a] [^a]:a\n[\n"],
    // A block comment on a callout's title line ends with the line.
    ["strict", ">[!a] [^a]:%%\n"],
    ["legacy", ">[!a] [^a]:%%\n"],
    // A label under a list rule 2 dissolves into a definition's text is a definition (strict).
    ["strict", "[^a]:a\n2)\ta\n[^a]:\n"],
    // A link label ends a definition only as a link definition (strict).
    ["strict", "[^a]: \n[a]:\n"],
    // Whitespace between attention and a tag stays whitespace (legacy).
    ["legacy", "**a\n**\t#a\n"],
    ["legacy", "**a\n** #a\n"],
    // A lifted `%%` takes what follows it out of every container (strict).
    ["strict", "- [^a]:a\n%%\n  a\n"],
    // An HTML block a blank line cannot end takes a definition's lazy line (strict).
    ["strict", "[^a]:<!a\na\n"],
    ["strict", "[^a]:<!a\n--\n"],
    // ...but not one already closed.
    ["strict", "[^1]:<!-->\no\n"],
    // A label line ends a definition only where its span can end there (strict).
    ["strict", "[^a]:a\n[a]:a\t#a\n"],
    ["strict", "[^a]:- a\n%%\n[^a]:-\n"],
    ["strict", "[^a]:- a\n[==a==]:a\n"],
    // A `%%` under a definition's text, then a comment below: one D5 edit a round (strict).
    ["strict", "[^a]:a\n%%\n%%\n\n%%\n[^a]:a\n%%\n"],
    // A label decoding changes is written as spelled (strict).
    ["strict", "[\\%]:a\n"],
    ["strict", "[x][a&amp;]\n\n[a&amp;]: u\n"],
    // A lazy line under an empty definition on a callout's title line is the callout's (strict).
    ["strict", ">[!a] [^a]: \na\n[\n"],
    // A formula over lines opening with whitespace keeps its own lines (strict).
    ["strict", "$\n 1\na\n$\n"],
    // A formula ending in a backslash, or holding `⇥$`, written as a reader reads it back.
    ["strict", "$\n\\\n$\n"],
    ["strict", "$\n\t$\n$\n"],
  ] as const)("%s: formats %j keeping it", async (config, md) => {
    expect(
      (await invariantViolations(md, CONFIGS[config]!)).filter(
        (kind) => !kind.startsWith("line endings:"),
      ),
    ).toEqual([]);
  });

  // A literal URL in a bare reference's label: GFM's spliced nodes are placed through a
  // character reference, a quote's item indent and `\r`, and never past the next placed node.
  it.each([
    "[^http://.a] \\\na\n",
    "[^http://.p]\n[$]\n[$\n",
    ">- a\n[^http://.p]\n",
    "[^http://.p]\n x\n",
    // A quote inside a definition inside a quote: whitespace between the markers.
    "2) >[^a]:>a\n   >  [^http://.a]\n",
    ">>>-\n>>>   >a\n>  [^http://.a]\n",
  ])("keeps a bare reference to a URL in %j (quartz-strict)", async (md) => {
    expect(await invariantViolations(md, CONFIGS["quartz-strict"]!)).toEqual(
      [],
    );
  });

  it.each([
    // An undefined `[^x]` before a tag: its label is read raw (legacy, no bare references).
    ["legacy", { bareFootnoteRefs: false }, "[^\\]#a\n"],
    ["legacy", { bareFootnoteRefs: false }, "[^&amp;]#a\n"],
    // ...and `[^]`, no call and no pair, keeps its escapes (legacy).
    ["legacy", {}, "\\[^\\]#a\n"],
    // Whitespace closing emphasis before a line ending and a tag, the break spelled either way.
    ["legacy", { escapedLineBreaks: true }, "*a *\n#a\n"],
    ["legacy", { positionedBreaks: false }, "*a *\n#a\n"],
    // An item a removed comment empties, under a paragraph (strict).
    ["strict", { keepComments: false }, "1. a\n   * %%\n"],
    // An HTML block in a definition closing on an earlier lazy line (strict).
    ["strict", {}, "[^1]:<!--\n-->\n->\n"],
    ["strict", {}, "[^1]:<!--\nx\n-->\n**a**\n"],
    // A lazy `%%` line under a comment two quotes deep opens a comment of its own (strict).
    ["strict", { parseComments: false }, ">>%%\n%%\n"],
    // A `$$` a definition in a list item takes leaves the list's later items in it (strict).
    ["strict", {}, "- [^y]:\n  $$\n\n-\n"],
    // A paragraph left holding only whitespace by removing its comments goes too.
    ["legacy", { keepComments: false }, "%%%%\n%%%%\n"],
    ["legacy", { keepComments: false }, "\\\n%%%%\n"],
    // A destination opening with `<` keeps its escape.
    ["strict", {}, "[a]:\\<>\n"],
    ["legacy", {}, "[a]:\\<>\n"],
    ["strict", {}, "[x](\\<>)\n"],
    ["legacy", {}, "![x](\\<a)\n"],
    // A lone surrogate beside a marker stays raw (legacy).
    ["legacy", {}, "_=_\udd34\n"],
    // An email literal after a bare backslash stays bare (legacy).
    ["legacy", {}, "\\o@_.a>\n"],
    // A whitespace run closing emphasis before a line ending and a tag (legacy).
    ["legacy", {}, "*a  *\n#a\n"],
    // An `=` run before a break written `\` + line ending.
    ["legacy", { escapedLineBreaks: true }, "===\n==a\n"],
    [
      "strict",
      { escapedLineBreaks: true, positionedBreaks: true },
      ">===\n==\n",
    ],
    // A `^` opening a link reference's text (legacy).
    ["legacy", {}, "[\\^][a]\n"],
    // A label over lines, written as spelled.
    ["legacy", {}, "[\n>]:a\n"],
    ["strict", {}, "[\n~]:a\n"],
    // A `#` straight after a tag (both).
    ["legacy", {}, "#a\\#a\n"],
    ["strict", {}, "#a\\#a\n"],
    // A definition over lines under an empty callout title stays below it (strict).
    ["strict", {}, ">[!a] \n>[^a]:a\n$\n"],
    // An upper-case protocol after an escaped character stays text (legacy).
    ["legacy", {}, "<HTTP://a.a\n"],
    // A `$$` formula's closer after a tab, on a lazy line under a quote (strict).
    ["strict", {}, ">$$\n\t$$\n\t$$\n"],
    ["strict", {}, ">a$$a\n\t$$\n"],
    ["strict", {}, ">a$$\n\t$$\n"],
    // A quote opening with code, under an empty callout title, goes below the title (legacy).
    ["legacy", {}, ">[!a] >\ta\n"],
    // An escaped `[` or `<` before a bare reference (quartz-strict).
    ["quartz-strict", {}, "[^%%%%\\]\n"],
    ["quartz-strict", {}, "<!\\--[^a]-->\n"],
    // A comment removed after a line ending leaves no break ending the paragraph (strict).
    [
      "strict",
      { keepComments: false, positionedBreaks: true, escapedLineBreaks: true },
      "a\n%%%%\n",
    ],
    // A break written `\` + line ending before inline HTML (legacy).
    ["legacy", { escapedLineBreaks: true }, ".\n    <div>\n"],
    // A paragraph then a table in a tight item (strict).
    ["strict", {}, ">- [|b\n-|-\n>   -|-\n"],
    // A shortcut reference whose text opens with an escaped `^` keeps its form (legacy).
    ["legacy", {}, "[\\^1]:a\n[\\^1]\n"],
    ["legacy", {}, "[\\^1]:a\n[\\^1][]\n"],
    // A task item a removed comment empties keeps its box (strict).
    ["strict", { keepComments: false }, "- [ ] %%%%\n"],
    ["strict", { keepComments: false }, "- [ ] %%a%% %%b%%\n"],
    // Not where the item holds more: the box moves onto the next block (both presets).
    ["strict", { keepComments: false }, "- [ ] [\n\n  %%%%\n"],
    ["legacy", { keepComments: false }, "- [ ] %%%%\n\n  u\n"],
    ["strict", { keepComments: false }, ">2) [ ] =\n>\n>    %%%%\n"],
    // A `$$` closer after a tab outside a quote keeps the tab (strict).
    ["strict", {}, "a$$\na\n\t$$\n"],
  ] as const)("%s %j: formats %j keeping it", async (config, options, md) => {
    expect(
      await invariantViolations(md, { ...CONFIGS[config]!, ...options }),
    ).toEqual([]);
  });

  it("reads an absorbed HTML line's indent the same at any line ending (strict)", async () => {
    expect(
      await invariantViolations("[^1]:<!--\na\n a\n", CONFIGS.strict!),
    ).toEqual([]);
  });

  it("keeps a line's leading whitespace before a tag raw (legacy, positionedBreaks off)", async () => {
    // ...and a line ending opening attention before one (`a*` / `#a*`).
    for (const md of [
      "a\n #a\n",
      "[\n #a\n",
      "a\n\t#a\n",
      "a*\n#a*\n",
      "**\n#a*\n",
    ]) {
      expect(
        await invariantViolations(md, {
          preset: "legacy",
          positionedBreaks: false,
        }),
        md,
      ).toEqual([]);
    }
  });

  it("writes a break closing emphasis without a backslash, escapedLineBreaks or not", async () => {
    for (const md of ["_é\n_\n", "*=\n*=\n"]) {
      expect(
        await invariantViolations(md, {
          preset: "legacy",
          escapedLineBreaks: true,
        }),
        md,
      ).toEqual([]);
    }
  });

  it("writes a line ending inside an inline note without a backslash (strict, escapedLineBreaks)", async () => {
    for (const md of ["^[\n]\n", "^[a\nb]\n"]) {
      expect(
        await invariantViolations(md, {
          preset: "strict",
          positionedBreaks: true,
          escapedLineBreaks: true,
        }),
        md,
      ).toEqual([]);
    }
  });
});

describe("census families, round 6", () => {
  // Each settles with its words and tree under formatting; every case failed before its fix.
  it.each([
    // A label's unpaired `$` or `[` pairs with the first one in the text after it.
    ["quartz-strict", "[^$[]a$$a$\n"],
    ["quartz-strict", "[^[[]a[[[[]]]]\n"],
    // A tag before attention opening with `~~` (strict).
    ["strict", "#aa*~~*\n"],
    // Whitespace opening strong or emphasis before a tag stays under `legacy`.
    ["legacy", "a **\t#a**\n"],
    ["legacy", "a _ #a_\n"],
    ["legacy", "a\n**\t#a**\n"],
    // A last-line `$$` with a line after it closes a formula with its first `$` only (strict).
    ["strict", ">$\n>$$\n    a$\n"],
    // ...but not after a `^` or another bracket, which pair differently.
    ["quartz-strict", "[^[]\\^[]\n"],
    ["quartz-strict", "[^[]^[\\]\n"],
    // ...and a last-line `$$` closes nothing before lazy text, a `$$` line, or after a lazy
    // line at another depth.
    ["strict", ">>>>$\n    >\n>>>>]\n>>>>$$\n$$"],
    ["strict", ">>>>$\n>>>>$$[\n$$"],
    ["strict", ">>>>$\n>>>>$$[\n>m"],
  ] as const)("%s: formats %j keeping it", async (config, md) => {
    expect(await invariantViolations(md, CONFIGS[config]!)).toEqual([]);
  });

  it("settles a quoted $$ block with lineOffsets off (strict)", async () => {
    expect(
      await invariantViolations("> $$\n> > a\n", {
        ...CONFIGS.strict!,
        lineOffsets: false,
      } as never),
    ).toEqual([]);
  });

  it.each(["\r\n", "\r"])(
    "reads a definition's lazy line after a break the same with %j",
    (ending) => {
      const processor = unified()
        .use(remarkParse)
        .use(remarkGfm)
        .use(remarkObsidian, { preset: "strict" });
      const md = `[^2]:---${ending}b`;
      const tree = processor.runSync(processor.parse(md), md) as unknown as {
        children: Array<{ type: string }>;
      };
      expect(tree.children.map((child) => child.type)).toEqual([
        "footnoteDefinition",
      ]);
    },
  );
});

describe("keepComments: false leaves nothing a comment emptied", () => {
  // Found by drawing option sets per census seed: every case failed before its fix.
  it.each([
    "%%x%%\n",
    "==%%x%%==\n",
    "~~%%x%%~~\n",
    "*%%x%%*\n",
    "a *%%x%%* b\n",
    ">[!a] %%a\n",
  ])("formats %j keeping it, under both presets", async (md) => {
    for (const preset of ["legacy", "strict"] as const) {
      expect(
        await invariantViolations(md, { preset, keepComments: false }),
      ).toEqual([]);
    }
  });

  it("keeps an empty strikethrough that held nothing (legacy)", () => {
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, { keepComments: false });
    const md = "a ~~~~ b\n";
    expect(
      JSON.stringify(processor.runSync(processor.parse(md), md)),
    ).toContain('"type":"delete"');
  });
});

describe("strict reads \\r and \\r\\n as it reads \\n (round 7)", () => {
  // Each a line-ending invariant failure (the document read with `\r\n` or `\r` against `\n`);
  // every case failed before its fix.
  const shape = (md: string, config: string) => {
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, CONFIGS[config]!);
    return JSON.stringify(
      shapeOf(processor.runSync(processor.parse(md), md) as never),
      (_key, value: unknown) =>
        typeof value === "string" ? value.replace(/\r\n?/gu, "\n") : value,
    );
  };
  it.each([
    ["strict", ">>%%\n\n_"],
    ["strict", "%%\n%%h"],
    ["strict", "[^3]:\n    [^1]:"],
    ["strict", "1. Hello $$\n   Math\n   $$\n2.\n"],
    ["quartz-strict", "[^\n[]"],
    ["quartz-strict", "k\n [^1\\]"],
    ["quartz-strict", "[^1]: x\n\n    ```\n    a\n      \n    b\n    ```\n"],
    // The reading pass's blank line went in as `\n`, which a lone `\r` above joined into one
    // `\r\n`: the lazy `%%` stayed in the quote (the census's largest line-ending family).
    ["strict", ">a\n %%\n"],
    ["strict", ">a\n%%\n%%\n"],
    ["strict", "[^a]:%%\n\n    a\n"],
    // A frontmatter opener with trailing whitespace opens nothing, whatever ends its line.
    ["strict", "--- \n---\n"],
    ["strict", "--- \na: 1\n---\n"],
    // `%%` folded back into a definition's text; a fence after indented code; a `$$` opener
    // under a definition (round 8, from the `pool` census).
    ["strict", " [^a]:a\n%%\n"],
    ["strict", "\ta\n```\n"],
    ["strict", "1. [^a]:\n   $$\n\n\n$$\n"],
    // An indented block after one blank line under a definition, in a comment's tail.
    ["strict", "%%\n%%[^1]:\n\n    a\n"],
  ] as const)("%s: %j", (config, md) => {
    const expected = shape(md, config);
    for (const ending of ["\r\n", "\r"]) {
      expect(shape(md.replace(/\n/gu, ending), config)).toBe(expected);
    }
  });
});

describe("census families, round 10 (the pool seed space)", () => {
  it.each([
    // The text before a bracket label's reference holds a reference of its own (quartz-strict).
    ["quartz-strict", {}, "[^a[]]#a[^a[]\n"],
    // An ordered item whose first block holds an indented verbatim line is written 4 wide (legacy).
    ["legacy", {}, "2) <a\n    a>\n"],
    ["legacy", {}, "1. <a>\n     a\n"],
    ["legacy", {}, "2) %%a\n    a\n"],
    // An empty last item before a paragraph opening with `1.` takes a tab (legacy).
    ["legacy", {}, "*\t\n\n1.a\n"],
    ["legacy", {}, "2)\t\n\n0.a\n"],
    // Two quotes in a tight item stay two (legacy).
    ["legacy", {}, "0. >a\n     \n\t>\n"],
    // Inline HTML's continuation line, and HTML after a link definition (strict).
    ["strict", {}, "<a\n    a>\n"],
    ["strict", {}, "[a]:a\n<a>\n"],
    ["strict", {}, "[1]:a\n    <!-->\n"],
    // A last-line `$$` in a definition inside a list item (strict).
    ["strict", {}, "1. [^a]:$\n    $$\n"],
    // Not one a paragraph above makes text: its `$$` closes the paragraph's span (strict).
    ["strict", {}, "- a$$\n[^a]:$$\n"],
    // A formula over lines holding `$` is asked of the reader (legacy).
    ["legacy", {}, "$$$\\$$\n$$a$\n"],
    // Not under strict, where the candidates skip the tab conversion and misread `$$` runs.
    ["strict", {}, ">$\n\t$$\n$\n"],
    ["strict", {}, ">$\n\t> $$\n"],
    ["strict", {}, "$$a$\n$$$a $\n $$a$\n"],
    // A break opening a highlight is written `\` + line ending (both presets).
    ["strict", {}, "==\\\na==\n"],
    ["legacy", {}, "==\\\na==\n"],
    // A lazy `[^]:a` under a title re-read as a heading stays text (strict).
    ["strict", {}, ">[!a] #\n[^]:a\n"],
  ] as const)("%s %j: formats %j keeping it", async (config, options, md) => {
    expect(
      await invariantViolations(md, { ...CONFIGS[config]!, ...options }),
    ).toEqual([]);
  });

  it("reads a last-line `$$` in a definition inside a list item as legacy does (strict)", () => {
    const shape = (md: string, config: string) => {
      const options = CONFIGS[config]!;
      const processor = unified()
        .use(remarkParse)
        .use(remarkGfm)
        .use(remarkObsidian, options);
      const tree = processor.runSync(processor.parse(md), md);
      const types: string[] = [];
      visit(tree, (node: { type: string }) => {
        types.push(node.type);
      });
      return types.join(" ");
    };
    for (const md of [
      "1. [^a]: $\n       $$\n",
      "1. [^a]: $\n       $$\n\n   b\n",
      "[^a]: $\n    $$\n",
    ]) {
      expect(shape(md, "strict")).toBe(shape(md, "legacy"));
    }
  });
});

describe("census families, round 11 (what round 10 left, across spaces)", () => {
  const off = { keepComments: false } as const;
  it.each([
    // A paragraph a removed comment leaves opening with HTML that would open a block.
    ["strict", off, "<a>%%%%\n"],
    ["legacy", off, "%%%%<a>\n"],
    ["strict", off, "1. %%%%<a>\n"],
    ["strict", off, "%%%%<div> b\n"],
    // A callout title a removed comment empties names nothing (strict).
    ["strict", off, ">[!a] %%a%%\n=\n"],
    ["strict", off, ">[!a] x %%a%%\nb\n"],
    // Whitespace a removed comment leaves at a block's edge, or a wrapper's.
    ["strict", off, "%%%%\n#a\n"],
    ["legacy", off, "# %%%%\t#a\n"],
    ["strict", off, "*http://e.a*\t%%%%\n"],
    ["legacy", off, "==%%%%\ta==\n"],
    // An empty task under GFM's own box (strict, `customTaskChars` off).
    ["strict", { ...off, customTaskChars: false }, "- [ ] %%%%\n"],
    ["strict", { ...off, customTaskChars: false }, "[^1]:- [ ] %%%%\n"],
    // An undefined `[^x]` before a tag, its label holding a character the raw label cannot
    // keep (legacy, `bareFootnoteRefs` off).
    ["legacy", { bareFootnoteRefs: false }, "[^_]#a\n"],
    ["legacy", { bareFootnoteRefs: false }, "[^<a]#b\n"],
    ["legacy", { bareFootnoteRefs: false }, "x [^_a_]#a\n"],
    // A label's unpaired `[` pairs with the first `[` after it, through attention and past
    // wikilinks (quartz-strict).
    ["quartz-strict", {}, "[^[[]*[]*\n"],
    ["quartz-strict", {}, "[^[[]a[[a]][]\n"],
    ["quartz-strict", {}, "[^[[]~~a~~[]\n"],
    ["quartz-strict", {}, "[^[[]==a==[]\n"],
    // A hard break after a literal closing attention is written with two spaces (strict).
    [
      "strict",
      { escapedLineBreaks: true, positionedBreaks: true },
      "*<http://e.a>*\nb\n",
    ],
    [
      "strict",
      { escapedLineBreaks: true, positionedBreaks: true },
      "- _http://e.a_\n=\n",
    ],
    // Encoded whitespace a removed comment leaves stays where it keeps a line from opening a
    // block (the first version of the edge rule made these new).
    ["strict", off, "%%%%\t<a>\na\n=\n"],
    ["legacy", off, ">[!a] %%%%\t<a>\n"],
    ["legacy", off, "- [a] %%%%\t<a>\n"],
    ["strict", off, ">[!a] <a>\t%%%%\n"],
    ["strict", off, ">[!a] <a> %%%%\n"],
    ["legacy", off, "%%%%\t~~~~a\n"],
    ["legacy", off, "1. %%%% ~~~~\n"],
    // A wikilink path ending in whitespace keeps its empty heading's `#` (legacy).
    ["legacy", {}, "[[a #]]\n"],
    // A last one-line item before a paragraph opening with `1.` takes a tab (legacy).
    ["legacy", {}, "*\ta\n\n1..\n"],
    ["legacy", {}, " - a\n\n1.0\n"],
  ] as const)("%s %j: formats %j keeping it", async (config, options, md) => {
    expect(
      await invariantViolations(md, { ...CONFIGS[config]!, ...options }),
    ).toEqual([]);
  });
});

describe("census families, round 12 (what round 11 left)", () => {
  it.each([
    // A paragraph opening with an ordinal after a list is written with the `.` escaped
    // (legacy): remark-parse 8 takes it into the last item over the blank line.
    ["legacy", {}, "-\ta\na\n\n2.a\n"],
    ["legacy", {}, " - a\n   #\n\n1.0\n"],
    ["legacy", {}, "2)  <!--\na\n\n10.[\n"],
    // A `<` before a wrapper opening with an autolink is escaped (legacy).
    ["legacy", {}, "<_http://e.p_\n"],
    ["legacy", {}, "<~~http://e.a~~\n"],
    ["legacy", {}, "<^[http://e.p]\n"],
    // Three nested lists after another list are no thematic break.
    ["legacy", {}, "-\n* *\t*\n"],
    ["strict", {}, "*\n\n- * *\n"],
    // An empty last item before a block opening with whitespace keeps its space (legacy).
    ["legacy", {}, "- \n\n <a>\n"],
    ["legacy", {}, "-\n \n_a_\n"],
    // A callout or definition ending in an empty quote takes a blank line before the next
    // paragraph in a tight item (legacy).
    ["legacy", {}, "-\n[^1]:>\n  \n $\n"],
    ["legacy", {}, "- >[!a]\n   \n  _\n"],
    // A comment's tail inside a definition is read after its closer (strict).
    ["quartz-strict", {}, "[^1]:%%\n    %%%%\n"],
    ["quartz-strict", {}, ">>>>[^3]:%%\n>>>>     %%%%\n"],
    // A comment after a definition ending in a paragraph takes a blank line (strict).
    ["quartz-strict", {}, ">* [^3]:[\n>\n>   %%\n"],
    ["quartz-strict", {}, ">0. [^1]:|\n>\n>    %%\n"],
    // A block read off a callout title whose text arrives unplaced (strict).
    ["quartz-strict", {}, "\n>[!a] %%a\\@a.a\n"],
    ["quartz-strict", {}, " >[!a] [1]:x\na\\@a.a\n"],
    // A label's unpaired `[` or `$` pairs past line breaks, and `$` behind any character
    // (quartz-strict).
    ["quartz-strict", {}, "[^[[]==a\n[]==\n"],
    ["quartz-strict", {}, "[^[[]\n[[a]][]\n"],
    ["quartz-strict", {}, "[^$[]]$$~$\n"],
    ["quartz-strict", {}, "[^$[]\n$$^$\n"],
    // A formula over lines holding `$` whose writer chose a `$$$` fence (strict).
    ["quartz-strict", {}, "$$$\\$$\n2$$\n"],
    ["quartz-strict", {}, "$$\\$$\n\\$$$\n"],
    // A formula line that reads as a table's delimiter row is written four columns in.
    ["strict", {}, ">$||\n-|-\n$\n"],
    ["strict", {}, "0. $^\n-|\n$\n"],
    // An email read from behind an escape keeps it (strict).
    ["quartz-strict", {}, "\\+@a.a._a\n"],
    ["quartz-strict", {}, "\\+@a.e_a#a\n"],
    // A break a removed comment leaves ending a setext heading goes (strict).
    ["strict", { keepComments: false, positionedBreaks: true }, "a\n%%%%\n-\n"],
    // A destination holding a no-break space goes in angles (legacy).
    ["legacy", {}, "[1]:<\u00a0>\n"],
    ["legacy", {}, "[](<u\u00a0v>)\n"],
    // A line ending in a setext heading's text is written encoded (legacy).
    ["legacy", {}, ";&#10;;\n=\n"],
    // A `%` ending a text before a comment is escaped.
    ["legacy", {}, "%\\%%%%%\n"],
    // A paragraph opening with `|` after a table in a tight item.
    ["legacy", {}, "- ]|\n-|\n||\n"],
    // A label's unpaired `[` pairs past tags, comments and autolinks, and behind a tab, `!` or
    // `,` (quartz-strict).
    ["quartz-strict", {}, "[^[[]#a[]\n"],
    ["quartz-strict", {}, "[^[[]%%%%[]\n"],
    ["quartz-strict", {}, "[^[[]<to:>[]\n"],
    ["quartz-strict", {}, "[^[[]\t[[[[]]]]\n"],
    ["quartz-strict", {}, "[^[[]![[[[]]]]\n"],
    // A formula's last line of `$` alone is written four columns in.
    ["quartz-strict", {}, ">$\n $$2$$\n>$$\n"],
    // A callout type is written with the escapes it was read with (strict).
    ["quartz-strict", {}, ">[!\\_a_]\n"],
    ["quartz-strict", {}, ">[!`]\t``\n"],
    // A `$` before an escaped character keeps its escape before a formula past a break, and
    // after one.
    ["legacy", {}, "\\$_\n$^$\n"],
    ["legacy", {}, "[$~]\n$2$\n"],
    ["legacy", {}, "$\n$\\$~\n"],
    // A text `[^x]` before a tag keeps its caret escaped (legacy, `bareFootnoteRefs` on).
    ["legacy", {}, "[\\^1]#a\n"],
    ["legacy", {}, "%%%[\\^1]#a\n"],
    // A link definition or a table after a block ending in a paragraph, in a tight item (strict).
    ["quartz-strict", {}, ">* 1. ]\n>\n>   a||\n>   -|-\n"],
    ["quartz-strict", {}, ">1. >_\n>    >\n>    [1]:[\n"],
    ["quartz-strict", {}, ">*\n>   >/\n>   >\n>   [3]:>\n"],
    // A text `[^x]` before a tag keeps its caret escaped under `strict` too.
    ["strict", { bareFootnoteRefs: false }, "[^1]:[^1\\]#a\n"],
    // A text ending in a run of `=` before a highlight.
    ["legacy", {}, "=\\===a==\n"],
    ["quartz-strict", {}, "=\\===a==\n"],
    // Display math after a task box: a value holding `$` (strict's reading pass counted the
    // span's fences in text micromark had already paired) or `$$` (the writer's `$$$` fence).
    ["quartz-strict", {}, "1. [ ] $$\n    $\n   $$\n"],
    ["quartz-strict", {}, "- [x] $$\n$$]$$\n\t$$\n"],
    ["quartz-strict", {}, "0. [ ] $$\n$$2$$\n   $$\n"],
    // A colon after a line-opening link reference, defined or not, is encoded.
    ["legacy", {}, "[foo]:/\n[foo]: \n"],
    // What the census on the batches above found (each fails on the commit before):
    // an escaped callout type is placed as spelled, so it grows no empty title (strict);
    ["strict", {}, ">[![]\n"],
    // a text `[^x]` before a tag in an inline note under `bareFootnoteRefs` stays bare;
    ["quartz-strict", {}, "^[[^1]#a]\n"],
    // a delimiter-row formula line is indented under `strict` only;
    ["legacy", {}, "$|\n|-\n$\n"],
    // a comment's tail splits in a definition only where the comment ends it;
    ["strict", {}, "[^1]:%%\n    %%a\n    %%\n\n#b\n"],
    ["quartz-strict", {}, "[^1]: \n    %%\n    %% #b\n    %%\n\n"],
    // a label's `$` pairs only with `bareFootnoteRefs`;
    ["strict", {}, "[^a$]:[^a$]\n$$\\$$\n"],
    // and an empty pair leaves the label's `[` to the next one (one spelling failed on main).
    ["quartz-strict", {}, "[^[[]\n[]a[[[[]]]]\n"],
    ["quartz-strict", {}, "[^[[][]a[[[[]]]]\n"],
  ] as const)("%s %j: formats %j keeping it", async (config, options, md) => {
    expect(
      await invariantViolations(md, { ...CONFIGS[config]!, ...options }),
    ).toEqual([]);
  });
});

describe("census families, round 13 (what round 12 left)", () => {
  it.each([
    // An autolink's text is written raw: `<\#@a>` is text.
    ["strict", {}, "<#@a>\n"],
    // A `$` before an escaped character keeps its escape before a `$` in any later text.
    ["quartz-strict", {}, "$*\n $*\n"],
    ["quartz-strict", {}, "$[\n $[\n"],
    // A backtick after a label holding one is written `&#x60;` (strict, `bareFootnoteRefs`).
    ["quartz-strict", {}, "[^`]``\n"],
    // Only where no backtick follows: the escaped one closes the label's code span, which the
    // reference pass rebuilds (the round's first census).
    ["quartz-strict", {}, "[^`[]`[^`[]\n"],
    ["quartz-strict", {}, "[^`[]` `a`\n"],
    ["quartz-strict", {}, "[^`[]`\n`]`\n"],
    // A `legacy` edge space the encoder spelled before a closer, a line ending's stand-in after.
    ["legacy", {}, "***a*b **\n#a\n"],
    // An email read from behind an escaped `@` keeps it (strict).
    ["strict", {}, "a\\@a.e._a\n"],
    ["strict", {}, "a\\@a.e_a#a\n"],
    // A `legacy` email after a character its address could take goes in angles.
    ["legacy", {}, "\\++@_.a\n"],
    // A container ending in a callout title or a link definition, in a tight item, takes a
    // blank line before a paragraph (legacy).
    ["legacy", {}, "- >[!a] a\n   \n  _\n"],
    ["legacy", {}, "-\n[^1]:>!\n  \n $\n"],
    ["legacy", {}, "-\n>[a]:#\n  \n [\n"],
    // A break between attention and a tag goes out raw (legacy).
    ["legacy", {}, "_m\n_\n#a\n"],
    ["legacy", {}, "*<a> *\n#a\n"],
    // A callout opening its body with HTML that cannot interrupt a paragraph takes a blank
    // `>` line after the marker (strict).
    ["strict", {}, ">[!a]\n>\n><a>\n>-\n"],
    ["strict", {}, ">>[!a]\n>>\n>><a>\n>>=\n"],
    // A callout with no title node ends in its marker line, which takes a lazy line.
    ["strict", {}, "2)\n   >[!a]\n   >\n   [\n"],
    ["strict", {}, ">>*\n>>   >[!a]\n>>   >\n>>   a\n"],
    ["strict", {}, ">2) >[!a]\n>    >\n>    ]\n"],
    // Display math after a task box, read as `legacy` reads it (strict).
    ["strict", {}, "- [x] $$\n  $$\n  $$\n  $\n"],
    ["quartz-strict", {}, ">+ [x] $$\n>   $$\n>   $$\n>   $\n"],
    ["strict", {}, "0. [?] $$\n   $$\n   $$\n   $\n"],
  ] as const)("%s %j: formats %j keeping it", async (config, options, md) => {
    expect(
      await invariantViolations(md, { ...CONFIGS[config]!, ...options }),
    ).toEqual([]);
  });

  it("reads a `$$` ending a task box's line as display math in the item (strict)", () => {
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, CONFIGS.strict!);
    const md = "- [?] $$\n  $$\n  $$\n  $\n";
    const item = (
      processor.runSync(processor.parse(md), md) as unknown as {
        children: Array<{
          children: Array<{
            checked: boolean;
            children: Array<{ type: string; value?: string }>;
          }>;
        }>;
      }
    ).children[0]!.children[0]!;
    expect(item.checked).toBe(true);
    expect(item.children.map((c) => [c.type, c.value])).toEqual([
      ["math", ""],
      ["math", "$"],
    ]);
  });
});

describe("a comment opened in a closer's tail", () => {
  // Asked of Obsidian 1.15.0 (Reading view, `ask-dom.mts`), each with its visible text. After a
  // closer, a tail that opens a comment (after any whitespace `%%`, no other `%`: F1) runs on over
  // the lines below, through blank lines, until a closer or its container's end. `strict` read
  // the tail alone and showed what it hides.
  const visible = (md: string, preset: "legacy" | "strict") => {
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, { preset });
    const shown = (node: {
      type: string;
      value?: unknown;
      children?: unknown[];
    }): string =>
      node.type === "comment" || node.type === "footnoteDefinition"
        ? ""
        : node.children
          ? node.children.map((child) => shown(child as never)).join(" ")
          : node.type === "footnoteReference"
            ? "[fn]"
            : typeof node.value === "string"
              ? node.value
              : "";
    return shown(processor.runSync(processor.parse(md), md) as never)
      .replace(/\s+/gu, " ")
      .trim();
  };
  it.each([
    ["%%\n%%%%\nsecret\n\n# h\n", ""],
    ["%%\n%%\nshown\n", "shown"],
    ["%%\nh\n%%%%\nsecret\n%%\nshown\n", "shown"],
    ["> %%\n> %%%%\n> secret\n\nshown\n", "shown"],
    ["- %%\n  %%%%\n  secret\n- shown\n", "shown"],
    ["%%\nh\n%%  %%\nsecret\n", ""],
    ["%%\nh\n%%%% y\nsecret\n", ""],
    // Controls: no comment opens.
    ["%%\nh\n%% a %%\nshown\n", "a %% shown"],
    ["%%\nh\n%%%%%\nsecret\n", "%%% secret"],
    ["%%\nh\n%% x\nshown\n", "x shown"],
  ] as const)("%j shows %j", (md, shown) => {
    expect(visible(md, "strict")).toBe(shown);
    expect(visible(md, "legacy")).toBe(shown);
  });

  it("keeps positions on the source", () => {
    const md = "> %%\n> %%%%\n> secret\n\nshown\n";
    const tree = parse(md, { preset: "strict" });
    const quote = tree.children[0] as { children: unknown[] };
    const [first, second] = quote.children as Array<{
      position: { start: { offset: number }; end: { offset: number } };
    }>;
    // The first comment ends at its closer, the second starts at the tail's `%%`.
    expect([first!.position.start.offset, first!.position.end.offset]).toEqual([
      2, 9,
    ]);
    expect(second!.position.start.offset).toBe(9);
    expect(
      md.slice(second!.position.start.offset, second!.position.end.offset),
    ).toBe("%%\n> secret");
  });
});

describe("the words check reads a formula as a word of its own", () => {
  it("does not count a formula's edge line endings, which strict strips once written", async () => {
    expect(
      await invariantViolations(">$\n>I\n>\t$$\n", { preset: "strict" }),
    ).toEqual([]);
    expect(
      await invariantViolations("1.\n   $\na\n\t$$\n", { preset: "strict" }),
    ).toEqual([]);
  });

  it("still counts the words inside one", async () => {
    const { wordsOf } = await import("../src/lib/mdast/shape.js");
    const tree = (value: string) =>
      ({
        type: "root",
        children: [
          {
            type: "paragraph",
            children: [
              { type: "inlineMath", value },
              { type: "text", value: "$" },
            ],
          },
        ],
      }) as never;
    expect(wordsOf(tree("\nI\n"))).toEqual(wordsOf(tree("I")));
    expect(wordsOf(tree("a b"))).not.toEqual(wordsOf(tree("ab")));
  });
});

describe("an empty callout title's line", () => {
  // Forms the `owners.ts` triage gave to the callout pass, each a title a removed comment left
  // empty or holding HTML alone (`keepComments: false`, drawn options of the census). Held with
  // the check off too: these are the writer's own rules, not the check's repairs.
  it.each([
    // A table goes below an `&#x20;` title: on the title line its header row was title text.
    [305722, ">[!a] %%\nx\n-|\n"],
    // A title of HTML alone is written behind `&#x20;`: `> [!a] <a>` is an HTML block.
    [210279, ">[!a] <a>%%%%\n"],
    // A quote over lines goes below: `strict` reads the title line alone, so it ended there.
    [36433, ">[!a]%%%%\n>>>\n>>=\n"],
  ] as const)("drawn %i %j", async (seed, md) => {
    const options = drawnOptions(seed);
    expect(await invariantViolations(md, options)).toEqual([]);
    expect(
      await invariantViolations(md, { ...options, checkedWriting: false }),
    ).toEqual([]);
  });

  it("measures a list without changing its bullet", () => {
    const format = (md: string) =>
      String(
        unified()
          .use(remarkParse)
          .use(remarkGfm)
          .use(remarkObsidian, { preset: "strict" })
          .use(remarkStringify)
          .processSync(md),
      );
    expect(format("> [!note] - item\n")).toBe("> [!note] * item\n");
  });
});

describe("checked writing (checkedWriting)", () => {
  const format = (md: string, options: RemarkObsidianOptions) =>
    String(
      unified()
        .use(remarkParse)
        .use(remarkGfm)
        .use(remarkObsidian, options)
        .use(remarkStringify)
        .processSync(md),
    );

  // Forms the plain writer could not keep, each repaired by the check: a respelled character,
  // a pair of them, or an edit at line level.
  it.each([
    ["quartz-strict", "**~*a*_*\n"],
    ["quartz-strict", "[^`]*``*\n"],
    ["all-off", "-\n - `\n  \n >\n"],
  ] as const)(
    "%s %j: keeps it, and only with the check",
    async (config, md) => {
      const options = CONFIGS[config]!;
      expect(await invariantViolations(md, options)).toEqual([]);
      expect(
        await invariantViolations(md, { ...options, checkedWriting: false }),
      ).not.toEqual([]);
    },
  );

  it("leaves output that already reads back right exactly as the plain writer writes it", () => {
    for (const md of [
      "# Title\n\nSome *text* with [[link]] and #tag.\n",
      "> [!note] T\n> body $x$\n",
      "- [ ] task\n- [x] done\n",
    ]) {
      for (const preset of ["legacy", "strict"] as const) {
        expect(format(md, { preset })).toBe(
          format(md, { preset, checkedWriting: false }),
        );
      }
    }
  });

  it("returns a stable respelling: formatting it again changes nothing", () => {
    const options = CONFIGS["quartz-strict"]!;
    const once = format("**~*a*_*\n", options);
    expect(format(once, options)).toBe(once);
  });
});

describe("callout body on a lazy line (strict)", () => {
  it("places a lazy line's `>` where it is, as text", async () => {
    const md = ">[!a]\n    > \n";
    expect(await invariantViolations(md, CONFIGS.strict!)).toEqual([]);
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, CONFIGS.strict!);
    const text = findNodes(
      processor.runSync(processor.parse(md), md),
      "text",
    )[0];
    expect(text.value).toBe(">");
    expect([text.position.start.offset, text.position.end.offset]).toEqual([
      10, 11,
    ]);
  });
});

describe("checked writing turns attention markers round", () => {
  // A run of adjacent emphasis and strong needs each marker chosen against its neighbours'
  // (`**a**_]_**/**` needs `**` first, so the emphasis can take `_`, so the last strong can stay
  // `**`), which no rule per node follows. The check rewrites with one or two nodes' preference
  // turned round. Forms of the `legacy` blame group the census left open.
  it.each([
    "- **strong**_\\[^1]_**#/b**\n",
    "**a**_]_**/**\n",
    "_$*$#_\n",
    "1. **__under___**\n",
    "***@*\n**_*_\n",
  ])("legacy %j: keeps it", async (md) => {
    expect(await invariantViolations(md, { preset: "legacy" })).toEqual([]);
  });
  // The control: these still need the check. `mdast-util-to-markdown` 2.2.3 reworked its
  // attention writing and writes `**a**_]_**/**` and `1. **__under___**` right on its own, so
  // those two control nothing there.
  it.each(["- **strong**_\\[^1]_**#/b**\n", "_$*$#_\n", "***@*\n**_*_\n"])(
    "legacy %j: only with the check",
    async (md) => {
      expect(
        await invariantViolations(md, {
          preset: "legacy",
          checkedWriting: false,
        }),
      ).not.toEqual([]);
    },
  );
});

describe("checked writing's source skip", () => {
  // A note formatted before and formatted again writes the text it was parsed from, whose
  // reading is the tree being written: no re-read. Counted by a transformer after ours, which
  // runs once for the processor's own run and once more for every re-read.
  const counting = (preset: "legacy" | "strict") => {
    let runs = 0;
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, { preset })
      .use(() => () => {
        runs += 1;
      })
      .use(remarkStringify);
    return {
      format: (md: string) => {
        runs = 0;
        const out = String(processor.processSync(md));
        return { out, runs };
      },
    };
  };

  it.each(["legacy", "strict"] as const)(
    "%s: formats its own output without re-reading it",
    (preset) => {
      const md =
        "# T\n\nSome *text* with [[a link]] and a tag #t.\n\n- [ ] a task\n";
      const first = counting(preset).format(md);
      // A fresh processor: no reading remembered from the first format.
      const again = counting(preset).format(first.out);
      expect(again.out).toBe(first.out);
      expect(again.runs).toBe(1);
      // Control: text that formats differently is re-read.
      expect(counting(preset).format("- a\n").runs).toBe(2);
    },
  );
});

describe("checked writing's read budget", () => {
  it("re-reads a long text a few times at most, then returns it as written", async () => {
    const { checkWritten } =
      await import("../src/lib/mdast/checked-writing.js");
    const written = `${"a [b] *c* d\n\n".repeat(20_000)}x`;
    let reads = 0;
    // A reading that never matches the tree, so every candidate fails.
    const read = () => {
      reads += 1;
      return {
        type: "root",
        children: [
          {
            type: "paragraph",
            children: [{ type: "text", value: String(reads) }],
          },
        ],
      } as never;
    };
    const tree = { type: "root", children: [] } as never;
    expect(checkWritten(tree, written, read, () => written)).toBe(written);
    // The check, then four whole re-reads (`MIN_READS`) for a text past the character budget.
    expect(reads).toBeLessThanOrEqual(1 + 4 + 1);
  });
});

describe("a comment opener after a quote marker with no space (strict)", () => {
  it("keeps `> x` / `>%%` / `>a%%` one quote, as `legacy` reads it", () => {
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, CONFIGS.strict!);
    const md = "> x\n>%%\n>a%%\n";
    const tree = processor.runSync(processor.parse(md), md) as any;
    expect(tree.children.map((c: any) => c.type)).toEqual(["blockquote"]);
    expect(tree.children[0].children.map((c: any) => c.type)).toEqual([
      "paragraph",
      "comment",
    ]);
  });

  it("still ends the quote at a lazy opener", () => {
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, CONFIGS.strict!);
    const md = "> q\n%%\n";
    const tree = processor.runSync(processor.parse(md), md) as any;
    expect(tree.children.map((c: any) => c.type)).toEqual([
      "blockquote",
      "comment",
    ]);
  });
});

describe("checked writing drops a line's indent", () => {
  // An HTML block keeps its indent in its value, and written after a list that indent put it
  // inside the last item. Without the indent it renders the same (the tree check sets an HTML
  // block's edge whitespace aside) and stays outside.
  it("keeps an indented HTML block out of the list above it", async () => {
    const md = "-  a\n  <div\n";
    expect(await invariantViolations(md, CONFIGS.strict!)).toEqual([]);
    const written = String(
      unified()
        .use(remarkParse)
        .use(remarkGfm)
        .use(remarkObsidian, CONFIGS.strict!)
        .use(remarkStringify)
        .processSync(md),
    );
    expect(written).toBe("* a\n\n<div\n");
  });
});

describe("a bare web address opens with a letter or digit (strict)", () => {
  // GFM's literal takes no punctuation straight after `//` (micromark-extension-gfm-autolink-
  // literal, `afterProtocol`), so `http://-.a` written bare is text; `http://a.-a` is a link.
  it.each(["*<http://-.a>*\n", "*<https://-.test>*\n"])("%j", async (md) => {
    expect(await invariantViolations(md, CONFIGS.strict!)).toEqual([]);
  });

  it("still writes a literal opening attention bare", () => {
    const md = "*https://e.test/p*\n";
    const written = String(
      unified()
        .use(remarkParse)
        .use(remarkGfm)
        .use(remarkObsidian, CONFIGS.strict!)
        .use(remarkStringify)
        .processSync(md),
    );
    expect(written).toBe(md);
  });
});

describe("a shortcut reference's label as spelled (strict)", () => {
  const format = (md: string) =>
    String(
      unified()
        .use(remarkParse)
        .use(remarkGfm)
        .use(remarkObsidian, CONFIGS.strict!)
        .use(remarkStringify)
        .processSync(md),
    );

  // `[bar\\⇥]` matches `[bar\\]` (trailing whitespace goes), and its text written differs from
  // its decoded label, so upstream wrote it in full with that label, `[bar\⇥]`, naming nothing.
  it("keeps a shortcut whose decoded label names nothing", async () => {
    const md = "[bar\\\\]:a\n[bar\\\\\t]\n";
    expect(await invariantViolations(md, CONFIGS.strict!)).toEqual([]);
    expect(format(md)).toBe("[bar\\\\]: a\n\n[bar\\\\\t]\n");
  });

  it.each(["[\\%]: a\n\n[\\%][]\n", "[\\%]: a\n\n[\\%]\n"])(
    "keeps the form where upstream keeps it: %j",
    (md) => {
      expect(format(md)).toBe(md);
    },
  );
});

describe("a highlight's closer guard leaves code alone", () => {
  // Inside a code span neither reader closes the highlight, and `&#x3D;` there is literal text.
  it.each(["legacy", "strict"] as const)("%s", async (config) => {
    const md = "==` ==`==\n";
    expect(await invariantViolations(md, CONFIGS[config]!)).toEqual([]);
    const written = String(
      unified()
        .use(remarkParse)
        .use(remarkGfm)
        .use(remarkObsidian, CONFIGS[config]!)
        .use(remarkStringify)
        .processSync(md),
    );
    expect(written).toBe(md);
  });
});

describe("checked writing adds a space after quote markers", () => {
  // A second space after `>` keeps a marker or a block start off the quote's content column:
  // `>  [!\]` / `]:a` is a quote holding a definition, `> [!\]` a callout.
  it.each([
    [">  [!\\]\n]:a\n", "legacy"],
    [">$\n$$$ |$\n>     $$\n", "strict"],
    ["[^3]:>]$$\n2$\n    >     $$\n", "strict"],
  ] as const)("%j (%s)", async (md, config) => {
    expect(await invariantViolations(md, CONFIGS[config]!)).toEqual([]);
  });
});

describe("checked writing indents a line one space more", () => {
  // `- ]` / blank / `⇥- 1.` / `⇥<a>`: written two columns in, the nested list's content column
  // took the HTML block into the item; three columns in keeps it where it was.
  it("keeps an HTML block out of a nested list", async () => {
    expect(
      await invariantViolations("- ]\n\n\t- 1.\n\t<a>\n", CONFIGS.strict!),
    ).toEqual([]);
  });
});

describe("checked writing adds a blank line inside a quote", () => {
  // The writer drops a quote's blank lines between blocks it joins tight. A bare blank line ends
  // the quote; one spelled with the next line's `>` ends only what is inside it.
  it.each([
    [">>[!a]\n>>\n>>* [^1]:0.\n", "strict"],
    [">2) 0. %%%\n>\n>    %%\n", "strict"],
    [">- [^3]:#||\n>       -|-\n>\n>   a||\n>   -|-\n", "strict"],
    [">>>1. [ ] [^1]:**\n>>>    %%\n--\n", "legacy"],
  ] as const)("%j (%s)", async (md, config) => {
    expect(await invariantViolations(md, CONFIGS[config]!)).toEqual([]);
  });
});

describe("checked writing indents four columns after quote markers", () => {
  // A formula's last line behind `>` that would open a `$$` block once written at the quote's
  // content column stays inside the formula four columns further in.
  it.each([">$ $$$\n\t$$\n", ">>>>>\\$$$$\n> > > > \t$$\n"])(
    "%j",
    async (md) => {
      expect(await invariantViolations(md, CONFIGS.strict!)).toEqual([]);
    },
  );
});

describe("checked writing respells a strikethrough or a code fence", () => {
  // A bare footnote label holding `~~` or backticks pairs with the strikethrough or code after
  // it once those are written as upstream spells them; `~x~` and a wider fence do not pair.
  it.each(["[^~~]~]~\n", "[^\\``]`` ``\n", "- [^~~[link](u)~]~\n"])(
    "%j",
    async (md) => {
      expect(await invariantViolations(md, CONFIGS["quartz-strict"]!)).toEqual(
        [],
      );
    },
  );

  it("keeps a table cell's code pipe escaped, as GFM's handler does", () => {
    const md = "| f\\|oo  |\n| ------ |\n| b `\\|` az |\n";
    const written = String(
      unified()
        .use(remarkParse)
        .use(remarkGfm)
        .use(remarkObsidian, CONFIGS.strict!)
        .use(remarkStringify)
        .processSync(md),
    );
    expect(written).toContain("`\\|`");
  });
});

describe("checked writing passes over an unstable repair", () => {
  // A blank `>` line before `[^a]:` reads right but loosens the list, whose reading writes back
  // with more blank lines: unstable. The search goes on to `[^&#x61;]:`, which is stable
  // (structure seed 4425, which a stability check made after the search stopped lost).
  it("finds the stable repair after it", async () => {
    const md = ">>>0. a\n>>>    >a\n>>>    >\n>>>    [^a]:\n";
    expect(await invariantViolations(md, CONFIGS.strict!)).toEqual([]);
  });
});

describe("checked writing tries a formula's own fence", () => {
  // The math writer asks the reader about its spelling with one character of context, which
  // cannot see a last-line `$$` decided by the text after it: `$$$\$$` / `$$a$` holds `$\$$⏎`,
  // and its `$$$` fence, which `strict` never reads, grew every format.
  it.each(["$$$\\$$\n$$a$\n", "$$$\\$$\n$$ $\n"])("%j", async (md) => {
    expect(await invariantViolations(md, CONFIGS.strict!)).toEqual([]);
  });
});

describe("checked writing pads a formula ending in a backslash", () => {
  // Unpadded, `$$\\$$` before another formula reads `\\$` under `legacy`; padded, two formulas.
  it.each(["$$ \\\\ $$$$$$\n", "$$$$$$ \\\\ $$$,$\n"])("%j", async (md) => {
    expect(await invariantViolations(md, CONFIGS.legacy!)).toEqual([]);
  });
});

describe("adjacent texts are merged (strict)", () => {
  // The reference pass left `$` and `~` as two texts where the escaped spelling reads one `$~`;
  // the writer escapes each text against its own characters, so the two spellings wrote each
  // other and formatting found no fixed point.
  it("leaves no adjacent texts after a bare reference", () => {
    const md = "[^$$[]$~\n";
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, CONFIGS["quartz-strict"]!);
    const tree = processor.runSync(processor.parse(md), md) as any;
    expect(
      tree.children[0].children.map((c: any) => [c.type, c.value]),
    ).toEqual([
      ["footnoteReference", undefined],
      ["text", "$~"],
    ]);
  });

  it("formats to a fixed point", async () => {
    expect(
      await invariantViolations("[^$$[]$~\n", CONFIGS["quartz-strict"]!),
    ).toEqual([]);
  });
});

describe("a comment's tail opener read after the lazy lines settle (strict)", () => {
  // Before rule 7 gives `a` its `>`, micromark reads line 3's `%%` as an opener, so line 4's
  // `%%%%a` looked like a closer with an opening tail. Once the lines settle, line 3 closes the
  // first comment and line 4 is a paragraph, as `legacy` reads it (structure seed 59732).
  it("keeps `%%%%a` a paragraph under a closed comment", async () => {
    const md = ">%%\na\n>>>>%%\n>>>>%%%%a\n";
    expect(await invariantViolations(md, CONFIGS.strict!)).toEqual([]);
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, CONFIGS.strict!);
    const tree = processor.runSync(processor.parse(md), md) as any;
    let deepest = tree.children[0];
    while (deepest.children.at(-1)?.type === "blockquote") {
      deepest = deepest.children.at(-1);
    }
    expect(deepest.children.map((c: any) => c.type)).toEqual(["paragraph"]);
  });
});

describe("checked writing writes a callout title's lazy lines lazily (strict)", () => {
  // A title whose highlight closes on a lazy `===` line holds those lines; written with `> `
  // on each, the title is its first line alone and the highlight breaks. Written lazily, with
  // the line's `=` no longer encoded (a lazy line underlines nothing), it reads back.
  it.each([
    ">[!a] ==.\n^\n===\n",
    ">[!a] ===\n!\n===\n",
    ">[!>] ==]\nx\n===\n",
    ">[!a]\t==a\nt\n===\n",
  ])("%j", async (md) => {
    expect(await invariantViolations(md, CONFIGS.strict!)).toEqual([]);
  });
});

describe("a lazy comment in nested quotes holds what it swallows whole (strict)", () => {
  // `quoteCommentLazy` moves the blocks below a `>>%%` opener into the comment, and micromark's
  // block can run past the pass's bound (a paragraph over a lazy `=`, an unclosed `$$`). The
  // comment and its quotes end where the block does. Before, they ended at the bound: with
  // comments unparsed a child ended after its parent, and parsed, the comment was rebuilt from
  // the bound and formatting dropped the rest of the block's text.
  it.each([">>%%\n$$\n", ">>%%\n>a\na\n=\n", ">>%%\n    >\n    >\n    \n"])(
    "keeps spans inside the comment, comments unparsed: %j",
    async (md) => {
      expect(
        await invariantViolations(md, {
          ...CONFIGS.strict!,
          parseComments: false,
        }),
      ).toEqual([]);
    },
  );

  it.each([
    [">>%%\n>a\na\n=\n", "> > %%\n> > a\n> > a\n> > =%%\n"],
    [
      ">>%%\n       > > $$\n       > > a\n       > > $$\n\n       > $$\n       > zz\n       > $$\n",
      "> > %%\n> > $$\n> > a\n> > $$\n> >\n> > $$\n> > zz\n> > $$%%\n",
    ],
  ])("formats %j without dropping text", (md, written) => {
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, CONFIGS.strict!)
      .use(remarkStringify);
    expect(
      String(
        processor.stringify(
          processor.runSync(processor.parse(md), md) as any,
          md,
        ),
      ),
    ).toBe(written);
  });
});

describe("legacy whitespace opening emphasis before a tag", () => {
  // Dropped where the emphasis opened a line, since `* #a*` there is a list item. A first child
  // of other attention opens no line (a marker stands before it), and emphasis the checked
  // writer turns round to `_` makes no item, so both keep it.
  it.each(["*****_* #a*_\n", "**b\n\t*\t#b***\n", "a\n_ #a_\n", "*_**_ *\n"])(
    "%j",
    async (md) => {
      expect(await invariantViolations(md, CONFIGS.legacy!)).toEqual([]);
    },
  );
});

describe("a reference opener before an inline footnote keeps what follows its label (quartz-strict)", () => {
  // `[^` before `^[` is a reference, and what the inline footnote held past the label's `]` is
  // content again. Rebuilt as one text slice it lost every construct there, which the writer
  // could not spell back.
  it.each([
    "[^[[a] | ![[_[[t]]_]]\n",
    "> > [^[[target]![[\\~~del~~]] ​[[a#h\na#h]]\n",
  ])("%j", async (md) => {
    expect(await invariantViolations(md, CONFIGS["quartz-strict"]!)).toEqual(
      [],
    );
  });

  // Controls: an empty note ends on the label's own `]`, which is the reference's closer.
  it.each(["[^[]\\^[]\n", "[^[]^[[]\n", "[\\[^[]]()\n"])("%j", async (md) => {
    expect(await invariantViolations(md, CONFIGS["quartz-strict"]!)).toEqual(
      [],
    );
  });
});

describe("a footnote label's open `$` run pairs with a run as long (quartz-strict)", () => {
  // micromark closes a `$$` only with `$$`: `[^$$[[t]]$$]` holds the label `$$[[t`, whose run
  // pairs with the text's `$$`. Escaped, the label's run paired with the next line's and lost
  // that formula.
  it.each([
    "[^$$[[t]]$$]\n$$y$$\n",
    "> > [^$$[[target]]$$]\n> > $$y^2$$ [[a#h]]\n",
  ])("%j", async (md) => {
    expect(await invariantViolations(md, CONFIGS["quartz-strict"]!)).toEqual(
      [],
    );
  });
});

describe("a last-line `$$` under a deeper quote closes a formula on its first `$` (strict)", () => {
  // The `$$` line is the inner quote's lazy line. Obsidian 1.15.0 (live, Reading view) closes the
  // single-dollar formula above on its first `$` and leaves the second as text; `legacy` agrees.
  // A line above with fewer markers is still lazy text, where neither dollar closes.
  const mathOf = (md: string): unknown[] => {
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, CONFIGS.strict!);
    const found: unknown[] = [];
    visit(processor.runSync(processor.parse(md), md) as any, (node: any) => {
      if (node.type === "inlineMath" || node.type === "math") {
        found.push([node.type, node.value]);
      }
    });
    return found;
  };
  it.each([
    [">>$\n>$$\n", [["inlineMath", "\n"]]],
    [">>>$\n>$$\n", [["inlineMath", "\n"]]],
    [">>$\n> $$\n", [["inlineMath", "\n"]]],
    [">>a $x\n>$$\n", [["inlineMath", "x\n"]]],
    [">>$\n>$$\n    $$\n", [["inlineMath", "\n"]]],
    // Control: a line inside the quote after it makes the block.
    [">>$\n>$$\nx\n", [["math", "x"]]],
  ])("%j", (md, math) => {
    expect(mathOf(md)).toEqual(math);
  });
});

describe("a `$$` block keeps a lazy line holding some of its quote markers (strict)", () => {
  // Obsidian 1.15.0 (live, Reading view) reads `>a` under `>>$$` as the block's line; `legacy`
  // agrees. Rule 7 read such a line whole, as a quote, and stopped there.
  const mathOf = (md: string): unknown[] => {
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, CONFIGS.strict!);
    const found: unknown[] = [];
    visit(processor.runSync(processor.parse(md), md) as any, (node: any) => {
      if (node.type === "inlineMath" || node.type === "math") {
        found.push([node.type, node.value]);
      }
    });
    return found;
  };
  it.each([
    [">>$\n>>$$\n>$\n", [["math", "$"]]],
    ["> > $$\n> x\n> > $$\n", [["math", "x"]]],
    [">>$$\n>a\n>b\n", [["math", "a\nb"]]],
    [">>>$$\n>a\n>>b\n>>>$$\n", [["math", "a\nb"]]],
    [">>$$\n>a\n\nc\n", [["math", "a"]]],
  ])("%j", (md, math) => {
    expect(mathOf(md)).toEqual(math);
  });
});

describe("the pool census's comment and label leftovers (strict)", () => {
  // Each formats to a fixed point that keeps its tree; each failed on the commit before.
  const shape = (md: string, config: string): unknown => {
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, CONFIGS[config]!);
    const strip = (node: any): unknown =>
      node.children
        ? [node.type, ...node.children.map(strip)]
        : node.type === "text"
          ? node.value
          : [node.type, node.label ?? node.value ?? null];
    return (processor.runSync(processor.parse(md), md) as any).children.map(
      strip,
    );
  };
  it.each([
    // A quote's optional space after `>` is no part of its width: the `>%%` line is the quote's,
    // not a lazy opener that split it (rule 5).
    ["> [!a]\n>%%\na%%a\n", "strict", ["callout"]],
    ["> x\n>%%\na%%a\n", "strict", ["blockquote"]],
    // A comment's tail in a definition split off a container is read as blocks.
    [
      ">\n[^a]:a\n%%\n%%a\n",
      "strict",
      ["blockquote", "footnoteDefinition", "comment", "paragraph"],
    ],
    // A no-break space after a closer is text, as `legacy` reads it.
    [">%%\n>%% \n", "strict", ["blockquote"]],
  ])("%j (%s) holds %j", async (md, config, top) => {
    expect((shape(md, config) as unknown[][]).map((node) => node[0])).toEqual(
      top,
    );
    expect(await invariantViolations(md, CONFIGS[config]!)).toEqual([]);
  });

  it("ends the quote's comment at its closer, before a no-break space", () => {
    expect(shape(">%%\n>%% \n", "strict")).toEqual([
      ["blockquote", ["comment"], ["paragraph", " "]],
    ]);
  });

  it.each([
    // A tail's link definition of `^1` leaves `[^1]` as text, as it leaves `[foo]`.
    ["[^1]\n%%\n%%[ ^1]:a\n", "quartz-strict", [["paragraph", "[^1]"]]],
    // A definition inside a comment defines nothing: the reference micromark linked to it is a
    // footnote reference under `bareFootnoteRefs`, on by default since Obsidian 1.16.2.
    [
      "+ %%\n>[ ^note]:a\n\n[^note]\n",
      "strict",
      [["paragraph", ["footnoteReference", "note"]]],
    ],
    [
      "+ %%\n>[ ^note]:a\n\n[^note]\n",
      "quartz-strict",
      [["paragraph", ["footnoteReference", "note"]]],
    ],
    // A second split label after a rejoined one is rejoined too.
    [
      "[^%%%%]  \n[^_a_]\n",
      "quartz-strict",
      [
        [
          "paragraph",
          ["footnoteReference", "%%%%"],
          ["break", null],
          ["footnoteReference", "_a_"],
        ],
      ],
    ],
  ])("%j (%s)", async (md, config, paragraphs) => {
    const found = (shape(md, config) as unknown[][]).filter(
      (node) => node[0] === "paragraph",
    );
    expect(found).toEqual(paragraphs);
    expect(await invariantViolations(md, CONFIGS[config]!)).toEqual([]);
  });

  it("writes a strict shortcut reference whose text the writer escapes with its raw label", async () => {
    const md = "[^a$]\n\n[\n^a$]:a\n";
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, CONFIGS.strict!)
      .use(remarkStringify);
    expect(String(await processor.process(md))).toMatch(/^\[\^a\$\]\n/u);
    expect(await invariantViolations(md, CONFIGS.strict!)).toEqual([]);
  });
});

describe("a setext heading under a link definition starts on its own line (strict)", () => {
  // Stock micromark starts it at the definition (spec example 215: 0-19 over 0-11, siblings
  // overlapping); remark-parse 8, `legacy` and Obsidian start it at its text.
  const spans = (md: string): string[] => {
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, CONFIGS.strict!);
    const found: string[] = [];
    visit(processor.runSync(processor.parse(md), md) as any, (node: any) => {
      if (node.type === "heading" || node.type === "definition") {
        found.push(
          `${node.type}@${node.position.start.offset}-${node.position.end.offset}`,
        );
      }
    });
    return found;
  };
  it.each([
    ["[foo]: /url\nbar\n===\n[foo]\n", ["definition@0-11", "heading@12-19"]],
    [
      "[a]: a\n[b]: b\nx\n===\n",
      ["definition@0-6", "definition@7-13", "heading@14-19"],
    ],
    [">[a]:a\na\n>=\n", ["definition@1-6", "heading@7-11"]],
    // Control: a heading with nothing before it keeps its start.
    ["bar\n===\n", ["heading@0-7"]],
  ])("%j", async (md, expected) => {
    expect(spans(md)).toEqual(expected);
    expect(await invariantViolations(md, CONFIGS.strict!)).toEqual([]);
  });
});

describe("a multi-line comment opening a later line of a paragraph ends it (strict)", () => {
  // Obsidian 1.15.0's cache: `x` / `%%` / `a%%a` is a paragraph, a comment and a paragraph, as
  // `legacy` reads it. `strict` read one paragraph holding an inline comment.
  const blocks = (md: string): string[] => {
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, CONFIGS.strict!);
    const tree = processor.runSync(processor.parse(md), md) as any;
    return tree.children.map(
      (node: any) =>
        `${node.type}@${node.position.start.offset}-${node.position.end.offset}`,
    );
  };
  it.each([
    ["x\n%%\na%%a\n", ["paragraph@0-1", "comment@2-8", "paragraph@8-9"]],
    [
      "x\n%%\nhid\nb%%c\n",
      ["paragraph@0-1", "comment@2-12", "paragraph@12-13"],
    ],
    ["x\n%%\na%% c\n", ["paragraph@0-1", "comment@2-8", "paragraph@8-10"]],
    ["x\n%%\na%%a\nd\n", ["paragraph@0-1", "comment@2-8", "paragraph@8-11"]],
    // Controls, unchanged: no paragraph above, and a closer ending its line.
    ["%%\na%%a\n", ["comment@0-6", "paragraph@6-7"]],
    ["x\n%%\na%%\n", ["paragraph@0-1", "comment@2-8"]],
  ])("%j", async (md, expected) => {
    expect(blocks(md)).toEqual(expected);
    expect(await invariantViolations(md, CONFIGS.strict!)).toEqual([]);
  });
});

describe("a bare `$$` on a list item's last line is text, blank quote lines after it or not (strict)", () => {
  // Obsidian 1.15.0 (live, Reading view): `>2) $$` / `>    $$` / `>    $$` / `>` renders one
  // formula and the text `$$`; `legacy` agrees. A sibling item after a blank line keeps it a
  // block, and so does a plain quote's own blank `>` line.
  const mathOf = (md: string): string[] => {
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, CONFIGS.strict!);
    const found: string[] = [];
    visit(processor.runSync(processor.parse(md), md) as any, (node: any) => {
      if (node.type === "math") found.push(`math:${node.value}`);
      if (node.type === "text" && node.value.includes("$")) {
        found.push(`text:${node.value}`);
      }
    });
    return found;
  };
  it.each([
    [">2) $$\n>    $$\n>    $$\n>\n", ["math:", "text:$$"]],
    ["> - $$\n>   $$\n>   $$\n>\n", ["math:", "text:$$"]],
    ["> - [x] $$\n>   $$\n>   $$\n>\n", ["math:", "text:$$"]],
    ["2) [x] $$\n    $$\n    $$\n\n", ["math:", "text:$$"]],
    // Controls: a sibling item follows, a plain quote, the root.
    ["- $$\n  $$\n  $$\n\n- b\n", ["math:", "math:"]],
    ["> $$\n> $$\n> $$\n>\n", ["math:", "math:"]],
    ["$$\n$$\n$$\n\n", ["math:", "math:"]],
    // A `$$` closing a span over a blank line stays its closer.
    ["1. a\n    *  $$\n      Text\n\n       $$\n\n", ["math:Text"]],
  ])("%j", (md, expected) => {
    expect(mathOf(md)).toEqual(expected);
  });
});

describe("night batch: parse spans that ended past their parent (strict)", () => {
  // `definitionEndBeforeLabel` clamped a definition's end while an empty container it held
  // started past the new end; it now declines, leaving CommonMark's reading.
  it.each([
    [">>[^a]:a\n[1]:a\n>>\t\t>\n", "strict"],
    [">>[^3]:\n>>     >[^1]:%%\n>>     >\n>>>\n", "strict"],
    [
      ">>[^3]:\n>>     >[^3]:\n>>     >     %%\n>>     >\n>>>\n",
      "quartz-strict",
    ],
  ])("%j (%s)", async (md, config) => {
    expect(await invariantViolations(md, CONFIGS[config]!)).toEqual([]);
  });
});

describe("night batch: an unparsed comment holds no children (strict, parseComments off)", () => {
  // The lazy-absorb passes left the blocks they took as the comment's children, which only the
  // body parse replaces: a list item inside a comment, a quote ending past it.
  it.each([["[^1]:1. %%\n    1.\n"], [">>>2)\n>>>    %%\n    |\n>|\n>\n"]])(
    "%j",
    async (md) => {
      expect(
        await invariantViolations(md, {
          preset: "strict",
          parseComments: false,
        }),
      ).toEqual([]);
    },
  );
});

describe("night batch: a `$$` fence on a footnote label line strips the definitions' columns only (strict)", () => {
  // `legacy` (so Obsidian) strips four columns per definition; `strict` counted the label as
  // the fence's indent, and formatting, moving the fence, lost two spaces every pass.
  const mathOf = (md: string): string[] => {
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, CONFIGS.strict!);
    const found: string[] = [];
    visit(processor.runSync(processor.parse(md), md) as any, (node: any) => {
      if (node.type === "math") found.push(node.value);
    });
    return found;
  };
  it.each([
    ["[^3]:$$\n      a\n    $$\n", ["  a"]],
    ["[^abc]: $$\n      a\n    $$\n", ["  a"]],
    ["[^1]:[^2]:$$a\n", ["a"]],
    ["> [^1]: $$\n>       a\n>     $$\n", ["  a"]],
    // Control: a fence on a line of its own.
    ["[^3]:\n    $$\n      a\n    $$\n", ["  a"]],
  ])("%j", async (md, expected) => {
    expect(mathOf(md)).toEqual(expected);
    expect(await invariantViolations(md, CONFIGS.strict!)).toEqual([]);
  });
});

describe("night batch: \\r\\n reads as \\n (quartz-strict)", () => {
  // `commentInDefinition` took one character for the line ending before a folded comment, and
  // GFM's task box removes one character after `[ ]`: under `\r\n` both left a `\r` or `\n`
  // behind, and the bare-reference pass lost escapes and labels.
  it.each([
    ["- [ ]\n [^1\\]\n"],
    [" [^a]:\\[^*]\n%%\n"],
    [" [^a]:a\n%%[^1\\]\n"],
  ])("%j", async (md) => {
    expect(await invariantViolations(md, CONFIGS["quartz-strict"]!)).toEqual(
      [],
    );
  });
  it("reads a lazy label after a task box raw", () => {
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, CONFIGS["quartz-strict"]!);
    const labels: string[] = [];
    for (const md of ["- [ ]\n [^1\\]\n", "- [ ]\r\n [^1\\]\r\n"]) {
      visit(processor.runSync(processor.parse(md), md) as any, (node: any) => {
        if (node.type === "footnoteReference") labels.push(node.label);
      });
    }
    expect(labels).toEqual(["1\\", "1\\"]);
  });
});

describe("night batch: an empty comment separates what a removed comment left (keepComments off)", () => {
  // The reader removes `%%%%` again, so it keeps two nodes apart that no spelling of either can.
  it.each([
    ["a%%%%#a\n", { preset: "strict" as const, keepComments: false }],
    [
      "`a`%%%%` `\n",
      { preset: "strict" as const, keepComments: false, parseComments: false },
    ],
    ["- [ ] %%%%<a>\n", { preset: "legacy" as const, keepComments: false }],
  ])("%j", async (md, options) => {
    expect(await invariantViolations(md, options)).toEqual([]);
  });
});

describe("night batch: a formula after a text ending in `$` keeps its line endings (strict)", () => {
  // A formula opening with a digit is spelled over lines (`$1$` is text under `strict`); the
  // writer declined after any `$`, though text writes its `$` escaped.
  it.each([["~$$\n1\n$\n"], ["l~~$$\n1 [[\n$x^2$\n"]])("%j", async (md) => {
    expect(await invariantViolations(md, CONFIGS.strict!)).toEqual([]);
  });
});

describe("night batch: a digit formula before another formula (strict)", () => {
  it("formats `$` / `2` / `$$b$` to a fixed point", async () => {
    expect(await invariantViolations("$\n2\n$$b$\n", CONFIGS.strict!)).toEqual(
      [],
    );
  });
});

describe("a writer gap is left as the writer wrote it (no source fallback)", () => {
  // The source fallback, which wrote a block the writer could not spell as the note spelled it,
  // is gone: every census seed formats with the writer alone. A handler broken on purpose stands
  // in for a writer gap, and its output stands.
  it("keeps the plain writer's output where no respelling reads back", () => {
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, CONFIGS.strict!)
      .use(remarkStringify, {
        handlers: { inlineMath: () => "BROKEN" } as never,
      });
    expect(
      String(processor.processSync("para one\n\nan $x^2$ here\n\n- item\n")),
    ).toBe("para one\n\nan BROKEN here\n\n* item\n");
  });
});

describe("night batch: a code info string holding a backtick goes behind tildes", () => {
  // Behind backticks it was encoded, `&#x60;`, and remark-parse 8 then read a later `&` as that
  // reference.
  it.each([
    ["~~~~ a`b &c\nx\n~~~~\n", "legacy"],
    [
      "[^1]:   ~~~~$x^2$~~~~. code`. [[~~&amp;~~]][[![[i.png|100x200]]]]\n",
      "legacy",
    ],
    ["~~~~ a`b &c\nx\n~~~~\n", "strict"],
  ])("%j (%s)", async (md, config) => {
    expect(
      await invariantViolations(md, {
        ...CONFIGS[config]!,
      }),
    ).toEqual([]);
  });
});

describe("night batch: a wikilink's brackets inside an inline footnote are balanced as the reader counts them", () => {
  // A wikilink's own `[[`/`]]` count as raw brackets but are never rewritten, and the `]` right
  // after a target's backslash counts for nothing, as the reader steps over `\]`.
  it.each([
    ["^[[[[[]]]][[\\]]]]\n"],
    ["^[[[a]][[\\]]]]\n"],
    ["^[[[[[target]]]]]\n"],
    ["  [^1] ^[![[[^[^1]]]]\n[[a#^blk\\]]]\n*](*em*\n"],
  ])("%j", async (md) => {
    for (const config of [
      "legacy",
      "strict",
      "quartz-strict",
      "quartz-legacy",
    ]) {
      expect(
        await invariantViolations(md, {
          ...CONFIGS[config]!,
        }),
        config,
      ).toEqual([]);
    }
  });
});

describe("night batch: a task box holding a line ending (strict)", () => {
  // GFM reads `[` / `]` as an unchecked box; the box character search skipped it and took a
  // `[x]` further on.
  it.each([["- [\r\n]\n[[]\n"], ["- [\n]\n[[]\n"]])("%j", async (md) => {
    expect(
      await invariantViolations(md, {
        ...CONFIGS.strict!,
      }),
    ).toEqual([]);
  });
});

describe("night batch: the lazy candidate at each quote marker boundary (strict)", () => {
  // `> ⇥>` holds the formula text `⇥>`; the greedy marker run took it as a second marker.
  it("formats `>$` / `⇥>` / `p` / `$` with the writer alone", async () => {
    expect(
      await invariantViolations(">$\n\t>\np\n$\n", {
        ...CONFIGS.strict!,
      }),
    ).toEqual([]);
  });
});

describe("night batch: a formula flip together with a lazy line (strict)", () => {
  it.each([[">[!a] $\n\\\n=\n\t$$\n"], [">$^$$$^$\n>$$\n    $$\n"]])(
    "%j",
    async (md) => {
      expect(
        await invariantViolations(md, {
          ...CONFIGS.strict!,
        }),
      ).toEqual([]);
    },
  );
});

describe("night batch: a definition's lazy tail is read through the reading pass (strict)", () => {
  // `[^]:x` split off a definition after an empty quote was read raw: a link definition of `^`,
  // which footnote rule 3 keeps text.
  it("keeps `[^]:x` text", async () => {
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, CONFIGS.strict!);
    const md = ">\n[^1]:]\n[^]:x\n";
    const types: string[] = [];
    visit(processor.runSync(processor.parse(md), md) as any, (node: any) => {
      types.push(node.type);
    });
    expect(types).not.toContain("definition");
    expect(
      await invariantViolations(md, {
        ...CONFIGS.strict!,
      }),
    ).toEqual([]);
  });
});

describe("night batch: a backslash break respelled as a bare line ending (escapedLineBreaks)", () => {
  it("formats `[^`[]` / `[^`]` with the writer alone", async () => {
    expect(
      await invariantViolations("[^`[]\n[^`]\n", {
        preset: "strict",
        bareFootnoteRefs: true,
        positionedBreaks: true,
        escapedLineBreaks: true,
      }),
    ).toEqual([]);
  });
});

describe("night batch: a list item's first content moved under its marker (strict)", () => {
  it("formats `*` / `   <!--` / `   -` with the writer alone", async () => {
    expect(
      await invariantViolations("*\n   <!--\n   -\n", {
        ...CONFIGS.strict!,
      }),
    ).toEqual([]);
  });
});

describe("night batch: a nested inline footnote's escaped brackets are its own", () => {
  it.each([
    ["^[[[[[target]]]](~~del~~\t[^^blk], ^[inline\\]\n|b]]\t$\n"],
    ["^[a ^[b\\]] c]\n"],
  ])("%j", async (md) => {
    for (const config of ["legacy", "strict"]) {
      expect(
        await invariantViolations(md, {
          ...CONFIGS[config]!,
        }),
        config,
      ).toEqual([]);
    }
  });
});

describe("night batch: a list item's following lines move with its first content (legacy)", () => {
  it("formats `2)` / `   <a>` / `   >` with the writer alone", async () => {
    expect(
      await invariantViolations("2)\n   <a>\n   >\n", {
        ...CONFIGS.legacy!,
      }),
    ).toEqual([]);
  });
});

describe("night batch: checked writing never undoes a consumer's edit", () => {
  // The key passes over `data` and list looseness; a block the writer cannot spell, edited in one
  // of those, was once written as its old source (by the source fallback, since removed).
  const format = (
    md: string,
    options: RemarkObsidianOptions,
    edit: (tree: any) => void,
  ) => {
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, options)
      .use(remarkStringify);
    const tree: any = processor.runSync(processor.parse(md), md);
    edit(tree);
    return String(processor.stringify(tree));
  };
  it("keeps an edited task character", () => {
    const md = ">[!a] %%\n>+ [?] |\n";
    const out = format(
      md,
      {
        preset: "strict",
        math: false,
        frontmatter: false,
        keepComments: false,
        callouts: true,
      },
      (tree) =>
        visit(tree, "listItem", (node: any) => {
          node.data = { ...node.data, taskChar: "!" };
        }),
    );
    expect(out).toContain("[!]");
    expect(out).not.toContain("[?]");
  });
  // A list whose formula a handler broken on purpose cannot write.
  const brokenFormat = (md: string, edit: (tree: any) => void) => {
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, CONFIGS.strict!)
      .use(remarkStringify, {
        handlers: { inlineMath: () => "BROKEN" } as never,
      });
    const tree: any = processor.runSync(processor.parse(md), md);
    edit(tree);
    return String(processor.stringify(tree));
  };
  const listMd = "- an $x^2$ here\n- b\n";
  it("does not write an edited list's block as its old source", () => {
    const out = brokenFormat(listMd, (tree) =>
      visit(tree, "list", (node: any) => {
        node.spread = true;
      }),
    );
    expect(out).not.toBe(listMd);
    expect(out).toContain("BROKEN");
  });
});

describe("writer gaps: formulas the writer spells itself", () => {
  // A whitespace formula over lines padded with tabs, a formula line that would underline
  // indented past it in the over-lines spelling, and a highlight's `=` guard leaving a formula's
  // value alone.
  it.each([
    ["0.   + ]$$\n\t$$$$\n \t$$\n", "strict"],
    ["[^3]:$\n |\n --\n$\n", "strict"],
    ["====]]. $$\n    > ==$x^2$==, $\n", "legacy"],
  ])("%j (%s)", async (md, config) => {
    expect(
      await invariantViolations(md, {
        ...CONFIGS[config]!,
      }),
    ).toEqual([]);
  });
});

describe("writer gaps: pairs of the writer's own escapes", () => {
  it.each([
    ["*****{\n***{****{**\n", "strict"],
    ["# ~~[^[[[a|b\\]]]~~\t*![[]]*<mailto:a@e.test>\n", "quartz-strict"],
  ])("%j (%s)", async (md, config) => {
    expect(
      await invariantViolations(md, {
        ...CONFIGS[config]!,
      }),
    ).toEqual([]);
  });
});

describe("writer gaps: a callout's body split reads a lazy line past a literal autolink (strict)", () => {
  // The blank line after the title went in spelled with the lazy line's own `>`, so the body
  // gained a `>`.
  it("keeps one `>`", () => {
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, CONFIGS.strict!);
    const md = ">[!a] x\n    >http://.p\n    >-\n";
    const tree: any = processor.runSync(processor.parse(md), md);
    expect(toString(tree.children[0].children[1])).toBe(">http://.p\n>-");
  });
});

describe("writer gaps: a callout's re-read body runs the comment passes (strict)", () => {
  const html = (md: string) =>
    String(
      unified()
        .use(remarkParse)
        .use(remarkGfm)
        .use(remarkObsidian, CONFIGS.strict!)
        .use(remarkRehype)
        .use(rehypeStringify)
        .processSync(md),
    );
  it("hides a comment opening a callout's title line", () => {
    expect(html("> [!note] %%a\nbody\n")).not.toMatch(/>a</u);
    expect(html("> [!note] %%[[target]]%%\n===\n")).not.toContain("target");
  });
  it("reads a lazy comment line under a block title as the quote does", async () => {
    expect(
      await invariantViolations(">[!a] ***\n    >%%\n, %%%\n", {
        ...CONFIGS.strict!,
      }),
    ).toEqual([]);
  });
});

describe("writer gaps: more of the checked writer's candidates", () => {
  // A hard break spelled with two spaces where line endings break anyway; a padded `$$` formula
  // whose value opens or ends with `$`; a definition holding fenced code below a callout's title;
  // a whitespace line wider than the next line's indent (`legacy` keeps the item tight); a blank
  // line removed; a flip and one respelling together; a `strict` title written lazily.
  it.each([
    ["[^\\\n[^[ ]\n", "quartz-strict"],
    ["$ $$\n%\n\\$$ $$\n", "strict"],
    ["[^3]:>[!a] \n    >[^2]:>     $\n", "strict"],
    ["- `\n=\n[^1]:#\n   \n  l\n", "legacy"],
    ["-\n<!--\n%%\n", "strict"],
    ["****)*\n**#*)*\n", "strict"],
  ])("%j (%s)", async (md, config) => {
    expect(
      await invariantViolations(md, {
        ...CONFIGS[config]!,
      }),
    ).toEqual([]);
  });
  it("leaves a soft line ending soft without positionedBreaks", () => {
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, {
        ...CONFIGS.strict!,
        positionedBreaks: false,
      })
      .use(remarkStringify);
    expect(String(processor.processSync("[^\\\n[^[ ]\n"))).not.toMatch(
      / {2}\n/u,
    );
  });
});

describe("writer gaps: a `--- ` opener re-reads the whole note (strict)", () => {
  // Stock micromark-extension-frontmatter declines the opener and then lets no quote interrupt
  // the paragraph below it.
  it.each([["--- \nx\n>y\n"], ["--- \n---<!--\n>-->\n"]])("%j", (md) => {
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, CONFIGS.strict!);
    const tree: any = processor.runSync(processor.parse(md), md);
    expect(tree.children.map((node: any) => node.type)).toEqual([
      "thematicBreak",
      "paragraph",
      "blockquote",
    ]);
  });
});

describe("writer gaps: a callout body's text keeps its escape and its place (strict)", () => {
  const read = (md: string) => {
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, CONFIGS.strict!);
    return processor.runSync(processor.parse(md), md) as any;
  };
  it("keeps `\\==` text after a title", () => {
    const body = read("> [!note] **strong**\n\\==mark#==\n").children[0]
      .children[1];
    expect(body.children.map((node: any) => node.type)).toEqual(["text"]);
  });
  it("keeps a node crossing the title's line end in the body", () => {
    const body = read("> [!note] ![[==$x^2\nx^2$==]]\t^blk\n").children[0]
      .children[1];
    expect(toString(body)).toBe("x^2$==]]\t^blk");
  });
  it("places a lazy `>` before a literal autolink at its own character", () => {
    // `http://a.p`, not `http://.p`: `mdast-util-gfm-autolink-literal` 2.1.0 declines a host
    // opening with punctuation, as micromark's tokenizer always did.
    const md = ">>[!a] []()\n>     >http://a.p\n";
    const text = read(md).children[0].children[0].children[1].children[0];
    expect(md.slice(text.position.start.offset, text.position.end.offset)).toBe(
      ">",
    );
  });
});

describe("writer gaps: a run of escapes, and an alt text's `&`", () => {
  // A bare label's `]` run also closes the link's own brackets, so only its first escape stays;
  // and under `legacy` an alt text's bare `&` after the writer's own `&#x20;` read as a space.
  it.each([
    ["[[^[[[[\\]]]]]][[2]]]()\n", "quartz-strict"],
    [
      "> [!note] [^[link](u)\t[^[[[[a#h\\]]]]]](![[$$y^2]] \\ link](u)\n",
      "quartz-strict",
    ],
    [
      "![[i\n  <https://e.test>%%[^&amp;]%%[[a#h]] \\ 日本語\n[[target]]. [i.png|100x200]]](u)\n",
      "all-off",
    ],
  ])("%j (%s)", async (md, config) => {
    expect(
      await invariantViolations(md, {
        ...CONFIGS[config]!,
      }),
    ).toEqual([]);
  });
});

describe("a callout title ends at its line with unplaced nodes below (strict)", () => {
  // Asked of 1.15.0: `> [!note] a ==mark` / `mark== b` holds no highlight (a plain quote
  // over the same lines does), and a `$` on the title line pairs with no `$` on a lazy line.
  // The split gave up where GFM's literal autolinks left unplaced nodes after the line end,
  // so the title kept the lazy lines and the construct across them.
  const read = (md: string) => {
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, CONFIGS.strict!);
    return processor.runSync(processor.parse(md), md) as any;
  };
  it("keeps a formula across a lazy line out of the title", () => {
    const callout = read(">[!a] $\n\t-\n]$a\\@a.e\n").children[0];
    expect(toString(callout.children[0])).toBe("$");
    expect(toString(callout.children[1])).toBe("-\n]$a@a.e");
  });
  it("keeps a highlight across a lazy line out of the title", () => {
    const callout = read(
      "> [!note] [a, <br> \\ $$y^2$$\t==mark\nmark==\n> [!note] https://e.test/p\n[^1]\t\n===\n",
    ).children[0];
    expect(toString(callout.children[0])).toBe("[a, <br> \\ y^2\t==mark");
    expect(callout.children[1].children[0].type).toBe("text");
  });
  it.each([
    ">[!a] $\n\t-\n]$a\\@a.e\n",
    "> [!note] [link, <br> \\ $$y^2$$\t==mark\nmark==\n> [!note] https://e.test/p\n[^1]\t\n===\n",
  ])("formats %j to the same reading", async (md) => {
    expect(
      await invariantViolations(md, {
        ...CONFIGS.strict!,
      }),
    ).toEqual([]);
  });
});

describe("a callout title's split never lands inside a code block (strict)", () => {
  // Under `> [!a]` / `> 2. ```` the item is title text until the title stands alone, so a fence
  // closed early and `> >[!a]` below read as a nested callout. Its split, decided in the same
  // round, put a blank `>` line into the code block once the fences paired as written.
  const codes = (md: string) => {
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, CONFIGS.strict!);
    const values: string[] = [];
    visit(processor.runSync(processor.parse(md), md), "code", (node: any) => {
      values.push(node.value);
    });
    return values;
  };
  it.each([
    "> [!a]\n> 2. ```\n>    ```\n>\n> ```\n> >[!a]\n> >*\n> ```\n",
    "[^1]:>>>[!a]\n    >>>2) ```\n    >>>```\n    >>>>[!a]\n    >>>>*\n",
  ])("%j keeps the code as written", (md) => {
    expect(codes(md)).toEqual(["", ">[!a]\n>*"]);
  });
  it("formats to the same reading", async () => {
    expect(
      await invariantViolations(
        "[^1]:>>>[!a]\n    >>>2) ```\n    >>>```\n    >>>>[!a]\n    >>>>*\n",
        { ...CONFIGS.strict! },
      ),
    ).toEqual([]);
  });
});

describe("a last-line `$$` as Obsidian reads it after a formula opened above (strict)", () => {
  // Asked of 1.15.0 (about 75 probes, `legacy` agreeing on all but one it misreads too): a
  // quote's or item's last-line `$$` makes a block taking the lines below unless the next line
  // ends a lazy run (rule 7's interrupters), where its first `$` closes the formula instead; a
  // lazy line above stops that only where it would end the quote; and a `$$` whose first `$`
  // cannot close, or that the re-read no longer leaves on a last line, stays a block. Each of
  // these had left a single-dollar formula holding `$$`, which nothing can write.
  const math = (md: string) => {
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, CONFIGS.strict!);
    const out: string[] = [];
    visit(processor.runSync(processor.parse(md), md), (node: any) => {
      if (node.type === "inlineMath" || node.type === "math") {
        out.push(`${node.type} ${JSON.stringify(node.value.trim())}`);
      }
    });
    return out;
  };
  it.each([
    [">$\n>$$\n-\n", ['inlineMath ""']],
    [">$\n>$$\n# h\n", ['inlineMath ""']],
    [">$\n>$$\n$\n-\n", ['inlineMath ""']],
    ["~\n>$\n>$$\n", ['inlineMath ""']],
    [">$\na\n>$$\n", ['inlineMath "a"']],
    ["10.  $\n\t  $$\n\t$$\n", ['math ""']],
    // Controls: a block taking the lines below, and a lazy line above that ends the quote.
    [">$\n>$$\na\n", ['math "a"']],
    [">$\n>$$\n2. a\n", ['math "2. a"']],
    ["- $\n  $$\n$$\n", ['math ""']],
    [">$\n    >\n>$$\n", []],
  ])("%j", (md, expected) => {
    expect(math(md)).toEqual(expected);
  });
  it.each([
    ">$\n>$$\n$\n-\n",
    "~\n>$\n>$$\n$\n-\n",
    ">$\n $\n>$$\n\t$$\n",
    "10.  $\n\t  $$\n\t$$\n",
    ">$$\n    $$\n>$$\n    $$\n",
    ">>2) 0. $\n>>        $$\n    $$\n",
  ])("formats %j to the same reading", async (md) => {
    expect(
      await invariantViolations(md, {
        ...CONFIGS.strict!,
      }),
    ).toEqual([]);
  });
});

describe("a code span over lines can be written on one line", () => {
  // The writer kept the line ending and dropped the continuation's indent, so its closing
  // ``` opened a fence. CommonMark renders a code span's line ending as a space.
  it.each(["strict", "legacy", "all-off", "quartz-strict"])(
    "(%s)",
    async (config) => {
      expect(
        await invariantViolations(">>>:```\n~`a``\n>>>     ```\n", {
          ...CONFIGS[config]!,
        }),
      ).toEqual([]);
    },
  );
  it("writes it on one line only when the lines do not read back", () => {
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, CONFIGS.strict!)
      .use(remarkStringify);
    expect(String(processor.processSync("a `b\nc` d\n"))).toBe("a `b\nc` d\n");
  });
});

describe("a blank line and a block back at the outer item's column", () => {
  // `legacy` reads an HTML block after a tight item's nested list as the inner paragraph's lazy
  // line, and after a blank line at the written five columns as the inner item's. Only both
  // edits together, the block at the outer item's column, keep it the outer item's.
  it.each(["legacy", "quartz-legacy", "all-off"])("(%s)", async (config) => {
    expect(
      await invariantViolations("^[~~d\n--\n-\n    - ``\n    \n    <br>\n", {
        ...CONFIGS[config]!,
      }),
    ).toEqual([]);
  });
});

describe("a comment's closing tail inside a footnote definition or a quote (strict)", () => {
  // The flow construct closes at the first `%%` of a later line and absorbs the rest of that
  // line; the tail pass splits it back out. In a definition it did so only for a comment ending
  // the definition, so `[^3]:%%` / `····%%%%%%%%` / `····x` hid `%%`, and a tail never took
  // the line below inside a container. `legacy` reads both as Obsidian does.
  const read = (md: string) => {
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, CONFIGS.strict!);
    const out: string[] = [];
    visit(processor.runSync(processor.parse(md), md), (node: any) => {
      if (node.type === "comment") {
        out.push(`comment ${JSON.stringify(node.value)}`);
        return "skip";
      }
      if (node.type === "paragraph")
        out.push(`paragraph ${JSON.stringify(toString(node))}`);
    });
    return out;
  };
  it("splits the tail in a definition with more below", () => {
    expect(read("[^3]:%%\n    %%%%%%%%\n    x\n")).toEqual([
      'comment "\\n"',
      'paragraph "%%\\nx"',
      'comment ""',
    ]);
  });
  it.each([
    "[^1]:%%\n    %%a\n    b\n",
    "> %%\n> %%a\n> b\n",
    "- %%\n  %%a\n  b\n",
  ])("%j: the tail takes the line below", (md) => {
    expect(read(md)).toEqual(['comment "\\n"', 'paragraph "a\\nb"']);
  });
  it("keeps the census case the definition guard was for", () => {
    expect(read("[^1]:%%\n    %%a\n    %%\n\n#b\n")).toEqual([
      'comment "\\n%%a"',
      'comment "\\n"',
      'paragraph "b"',
    ]);
  });
  it("formats the writer-gap form to the same reading", async () => {
    expect(
      await invariantViolations(">[^3]:%%\n>     %%%%%%%%\n>     %\n", {
        ...CONFIGS.strict!,
      }),
    ).toEqual([]);
  });
});

describe("placing a literal autolink's text after a character beyond the BMP (strict)", () => {
  // `restoreInlinePositions` searched again one UTF-16 unit past each match, and under the `u`
  // flag a `lastIndex` inside a surrogate pair matches from the pair's start again: an empty text
  // before `👩` never moved on, and the census's pool shard 500,000-624,999 hung (seed 619120).
  // Run in a child with a budget, so a regression fails here instead of hanging the suite.
  it("parses `👩<\\+@r.e` and places its link", async () => {
    const { execFile } = await import("node:child_process");
    const script = [
      'import { unified } from "unified";',
      'import remarkParse from "remark-parse";',
      'import remarkGfm from "remark-gfm";',
      'import remarkObsidian from "./src/index.ts";',
      'const md = "\\u{1F469}<\\\\+@r.e";',
      'const p = unified().use(remarkParse).use(remarkGfm).use(remarkObsidian, { preset: "strict" });',
      "const t = p.runSync(p.parse(md), md);",
      "process.stdout.write(JSON.stringify(t.children[0].children.map((n) => [n.type, n.position?.start.offset, n.position?.end.offset])));",
    ].join("\n");
    const stdout = await new Promise<string>((resolve, reject) => {
      execFile(
        process.execPath,
        [
          "--import",
          "tsx",
          "--conditions=development",
          "--input-type=module",
          "-e",
          script,
        ],
        { timeout: 30_000 },
        (error, out) => (error ? reject(error) : resolve(out)),
      );
    });
    expect(JSON.parse(stdout)).toEqual([
      ["text", 0, 3],
      ["link", 4, 9],
    ]);
  }, 40_000);
});

describe("a comment opening a later line of a quoted paragraph (strict)", () => {
  // A multi-line comment opening a later line of a paragraph ends it (`x` / `%%` / `a%%a`,
  // settled live). In a quote the text before it ends past the next line's markers, so the
  // check that its line ending is the source's failed and the paragraph went on around the
  // comment: `>>$` / `>>%%` / `a%%·` (`structure` seed 27727), which no spelling but the source's
  // reads back so.
  const shape = (md: string) => {
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, { ...CONFIGS.strict!, parseComments: false });
    const tree = processor.runSync(processor.parse(md), md) as any;
    let node = tree;
    while (node.children?.[0]?.type === "blockquote") node = node.children[0];
    return node.children.map((child: any) => child.type);
  };
  it.each([
    ">>$\n>>%%\na%% \n",
    "> x\n> %%\n> a%% \n",
    "x\n%%\na%% \n",
    // A literal web address before the line ending: GFM splits the text after it off without
    // a position (`pool` seed 977773, `grammar` seed 678630).
    "http://.p\n%%\na%% \n",
    ">>http://.p\n>>%%\na%% \n",
  ])("%j is a paragraph, then a comment", (md) => {
    expect(shape(md)).toEqual(["paragraph", "comment"]);
  });
  it("hoists a comment opening the paragraph a later comment was split from", () => {
    // Resumed past the piece before the split, its own multi-line comment stayed inline
    // (`structure` seed 29347).
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, { ...CONFIGS.strict!, parseComments: false });
    const md = "[^3]:%%\n    a %%_\n    %%\n    ]%%]\n";
    const tree = processor.runSync(processor.parse(md), md) as any;
    expect(tree.children[0].children.map((child: any) => child.type)).toEqual([
      "comment",
      "paragraph",
      "comment",
      "paragraph",
    ]);
  });
  it.each([
    ">>$\n>>%%\na%% \n",
    "http://.p\n%%\na%% \n",
    ">>http://.p\n>>%%\n$%%a\n",
  ])("formats %j", async (md) => {
    expect(
      await invariantViolations(md, {
        ...CONFIGS.strict!,
      }),
    ).toEqual([]);
  });
});

describe("a placeholder the attention encoder spells in an inline footnote", () => {
  // Inside an inline footnote a wikilink writes its brackets as placeholders until the note is
  // balanced. Upstream's attention encoder decides by the character after a closing marker, sees
  // a private-use character where the bracket would be punctuation, and spelled it as a
  // reference: `^[*_*[[^]]]` came back `^[*\_*&#xE01A;[^]]]` (`structure` seed 17956).
  it.each(["legacy", "strict"] as const)(
    "is a bracket again (%s)",
    async (preset) => {
      expect(
        await invariantViolations("^[*_*[[^]]]\n", {
          preset,
          checkedWriting: false,
        }),
      ).toEqual([]);
      const processor = unified()
        .use(remarkParse)
        .use(remarkGfm)
        .use(remarkObsidian, { preset })
        .use(remarkStringify);
      expect(String(processor.processSync("^[*_*[[^]]]\n"))).not.toMatch(
        /&#xE01/u,
      );
    },
  );
});

describe("a callout title over two lazy lines ending in `===` (strict)", () => {
  // A lazy line never continues a callout title (#114, settled live). The title split reads a
  // crossing node's rest inline, but `^` / `===` read alone is a setext heading, with a character
  // ahead too, so it gave up and the title kept a highlight across both lazy lines. Read behind a
  // quote line they are the lazy lines they are, which underline nothing. All 96 forms pairs that
  // failed with the source fallback off were this shape.
  const read = (md: string) => {
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, CONFIGS.strict!);
    const tree = processor.runSync(processor.parse(md), md) as any;
    const callout = tree.children[0];
    return [
      callout.type,
      toString(callout.children[0]),
      callout.children[1]?.type,
      toString(callout.children[1] ?? { type: "text", value: "" }),
    ];
  };
  it.each([
    [">[!a] ==.\n^\n===\n", "==."],
    ["> [!a] ==.\n^\n===\n", "==."],
    [">[!>] ==]\nx\n===\n", "==]"],
  ])("%j keeps its title to its line", (md, title) => {
    const lines = md.split("\n");
    expect(read(md)).toEqual([
      "callout",
      title,
      "paragraph",
      `${lines[1]}\n${lines[2]}`,
    ]);
  });
  it("ends a title opening with a construct before a lazy `> ` line (seed 26740)", () => {
    // The body's first text was trimmed, then compared with the source up to its untrimmed end,
    // so a lazy `> ` before `$$` never matched and the title kept the lazy line.
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, CONFIGS.strict!);
    const md = ">[^1]:>[!a] ^[]\n    > $$\n>     $$\n";
    const tree = processor.runSync(processor.parse(md), md) as any;
    const callout = tree.children[0].children[0].children[0];
    expect(callout.children.map((child: any) => child.type)).toEqual([
      "calloutTitle",
      "paragraph",
      "math",
    ]);
    expect(
      callout.children[0].children.map((child: any) => child.type),
    ).toEqual(["footnote"]);
  });
  it.each([">[!a] ==.\n^\n===\n", ">[!a] ===\n!\n===\n"])(
    "%j formats to the same tree",
    async (md) => {
      expect(
        await invariantViolations(md, {
          ...CONFIGS.strict!,
        }),
      ).toEqual([]);
    },
  );
});

describe("checked writing reads a candidate's region before the whole text", () => {
  // A note no candidate repairs tried every candidate in full, ~300 whole reads to the read
  // budget (400,000 characters, 2.3 s here). The region of top-level blocks around the first
  // difference, read first, turns most candidates away, so far fewer characters are read.
  it("reads well under the budget for `structure` seed 44660 (strict, fallback off)", async () => {
    const { GENERATORS } = await import("./parity/fuzz/mutate.js");
    const md = GENERATORS.structure!(44660);
    let chars = 0;
    const counter = () => (tree: any) => {
      chars += tree.position?.end?.offset ?? 0;
    };
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, { preset: "strict" })
      .use(counter)
      .use(remarkStringify);
    const tree = processor.runSync(processor.parse(md), md);
    chars = 0;
    processor.stringify(tree as never);
    expect(chars).toBeGreaterThan(0);
    expect(chars).toBeLessThan(300_000);
  }, 60_000);
});

describe("the plain writer spells what the checked writer used to repair", () => {
  // Groups of the checked writer's repairs on the forms corpus and the `structure` seeds, taught
  // to the writer so the search no longer runs for them. Each must read back with the check off.
  const plain = (md: string, preset: "legacy" | "strict") =>
    invariantViolations(md, {
      preset,
      checkedWriting: false,
    });
  it.each(["legacy", "strict"] as const)(
    "a `!` before a wikilink in an inline footnote (%s)",
    async (preset) => {
      expect(await plain("a ^[x \\![[img.png]]]\n", preset)).toEqual([]);
      expect(await plain("a ^[\\![[img.png]]]\n", preset)).toEqual([]);
    },
  );
  it.each(["legacy", "strict"] as const)(
    "a `=` run before a construct, with a `==` later in the block (%s)",
    async (preset) => {
      expect(await plain("===[[~]]\n==(\n", preset)).toEqual([]);
      expect(await plain("**===**c**=*==\n", preset)).toEqual([]);
    },
  );
  it("a block that cannot interrupt a paragraph, in a tight item (strict)", async () => {
    expect(await plain(">* + [\n>\n>   [^1]:\n", "strict")).toEqual([]);
  });
  it("a comment after a quote ending in a paragraph, in a tight item (strict)", async () => {
    expect(
      await plain(">>>+ ]\n>>>   >1\n>>>   >\n>>>   %%\n", "strict"),
    ).toEqual([]);
  });
  it("leaves a tight item tight where the next block interrupts", () => {
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, { preset: "strict" })
      .use(remarkStringify);
    expect(String(processor.processSync("- a\n  - b\n"))).toBe("* a\n  * b\n");
    expect(String(processor.processSync("* [^9]: orphan\n  [^1]: one\n"))).toBe(
      "* [^9]: orphan\n  [^1]: one\n",
    );
  });
});

describe("writer gaps the source fallback hid (census)", () => {
  const format = (md: string, options: RemarkObsidianOptions) =>
    String(
      unified()
        .use(remarkParse)
        .use(remarkGfm)
        .use(remarkObsidian, { ...options })
        .use(remarkStringify)
        .processSync(md),
    );
  const holds = async (md: string, options: RemarkObsidianOptions) =>
    expect(await invariantViolations(md, { ...options })).toEqual([]);

  it.each([
    ["legacy", "==$2$*;*==\n"],
    ["strict", "==$^$*;*==\n"],
    ["legacy", "==$_$_)_==\n"],
    ["legacy", "==~~]~~$2$==\n"],
    ["legacy", "==*^*$$$$==\n"],
  ] as const)(
    "a formula in a highlight keeps no bracket placeholder (%s, %j)",
    async (preset, md) => {
      // The math writer brackets a formula in a highlight with U+E01E / U+E01F; upstream's
      // attention encoder spelled one touching a marker as a reference, which the highlight
      // then kept (grammar seeds 122064, 239350, 704163, 896692; mutant 574698).
      expect(format(md, { preset, checkedWriting: false })).not.toMatch(
        /&#xE01/iu,
      );
      await holds(md, { ...CONFIGS[preset]! });
    },
  );

  it("an empty callout title goes above a setext heading", async () => {
    // With comments removed the title is empty and the body a heading over lines. Its first
    // line on the title line was the title (grammar seed 346090).
    const options: RemarkObsidianOptions = {
      preset: "strict",
      keepComments: false,
    };
    expect(format(">[!a] %%%%\n**\n!\n=\n", options)).toBe(
      "> [!a] &#x20;\n> \\*\\*\n> !\n> =\n",
    );
    await holds(">[!a] %%%%\n**\n!\n=\n", options);
    // An ATX heading still fits on the title line.
    expect(format(">[!a] %%%%\n> # h\n", options)).toBe("> [!a] # h\n");
  });

  it("a web address opening strong stays in angles before a paragraph's last space", async () => {
    // That space is written `&#x20;`, which ends no literal: bare, `**http://e.a**.&#x20;` read
    // back as one literal through `&#x20` (structure seed 60621).
    const options: RemarkObsidianOptions = {
      preset: "strict",
      keepComments: false,
    };
    expect(format("**<http://e.a>**. %%%%\n", options)).toBe(
      "**<http://e.a>**.&#x20;\n",
    );
    await holds("[^1]**<http://e.a>**. %%%%\n", options);
    // Before more text it is still written bare, as after a tag.
    expect(format("#tag*https://e.test/p* x\n", { preset: "strict" })).toBe(
      "#tag*https://e.test/p* x\n",
    );
  });
});

describe("callouts and comments inside each other (census)", () => {
  const format = (md: string, options: RemarkObsidianOptions) =>
    String(
      unified()
        .use(remarkParse)
        .use(remarkGfm)
        .use(remarkObsidian, { ...options })
        .use(remarkStringify)
        .processSync(md),
    );
  const holds = async (md: string, options: RemarkObsidianOptions) =>
    expect(await invariantViolations(md, { ...options })).toEqual([]);

  it.each([
    [385182, ">[!a] %%\n    >[!a]\n^\n"],
    [57524, "[^3]:>[!a]%%%%\n    >>[!a] %\n    >>>\n"],
  ])(
    "a callout under an empty title goes below it (seed %i)",
    async (seed, md) => {
      // With comments removed the title is empty and the body opens with a callout over lines.
      // On the title line its body was a quote of its own (`> [!a] > [!a]` / `> > ^`): a callout
      // is measured as a quote is (mutant seed 385182, structure seed 57524).
      const options = drawnOptions(seed);
      expect(format(md, options)).toMatch(/^(?:\[\^3\]: )?> \[!a\] &#x20;\n/u);
      await holds(md, options);
    },
  );

  it("an empty comment keeps a tag off text far from the first difference", async () => {
    // The separator's positions were tried nearest the first difference, a paragraph's start
    // here, so its `#` was never reached (structure seed 36134).
    const options = drawnOptions(36134);
    expect(format(">[^1]:>$\n%%%%note%%%%#a\n", options)).toBe(
      "> [^1]: > $\n>     > note%%%%#a\n",
    );
    await holds(">[^1]:>$\n%%%%note%%%%#a\n", options);
  });

  it("a web address opening emphasis keeps its angles before a space and a line ending", async () => {
    // A removed comment leaves the space and the line ending as two texts. The space before a
    // line ending is written `&#x20;`, which ends no literal (structure seed 60621).
    const options: RemarkObsidianOptions = {
      preset: "strict",
      keepComments: false,
    };
    const md = "[^1]*<http://e.a>* %%%%\n    >\n";
    expect(format(md, options)).toContain("*<http://e.a>*&#x20;");
    await holds(md, options);
    await holds(
      ">[^1]:\n    >\n[^1]*<http://e.a>* %%%%\n    >\n\n*\n",
      drawnOptions(60621),
    );
  });
});

describe("a formula over lines resting on layout the tree does not keep", () => {
  // The reader keeps the source lines of a paragraph holding a formula over lines beside the tree,
  // and the checked writer offers them where its own spelling does not read
  // back, while the paragraph's content is the one read (`formula-spelling.ts`).
  const processorFor = (options: RemarkObsidianOptions) =>
    unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, { ...options })
      .use(remarkStringify);
  const holds = async (md: string, options: RemarkObsidianOptions) =>
    expect(await invariantViolations(md, { ...options })).toEqual([]);

  it.each([
    [
      "strict",
      "[^3]:\n[\n>[^3]$\n$$$ |$\n>     $$\n1.\n",
      ">[^3]$\n$$$ |$\n>     $$\n",
      false,
    ],
    ["strict", ">>2$$\na\n        x2$  em wo\n    $$\n", ">>2$$\na\n", false],
    [
      77200,
      "1. a\n.\n10.  $$\n\t.  $$\nb\n\t$$\n",
      "10.  $$\n\t.  $$\nb\n\t$$\n",
      false,
    ],
    [
      76891,
      "1. arent\n10.  $$\n\t10  $$\n    `\n\t$$\n",
      "10.  $$\n\t10  $$\n",
      false,
    ],
  ] as const)("%s: %j keeps its lines", async (config, md, kept, mustKeep) => {
    // Lazy lines, a tab's column, an ordered item's width and a last-line `$$` decide these
    // formulas (structure seeds 85297, 92504, 77200; pool seeds 77200, 76891).
    const options =
      typeof config === "number"
        ? drawnOptions(config)
        : ({ ...CONFIGS[config]! } as RemarkObsidianOptions);
    // The two pool seeds also read back through a wider item, a line edit tried before the
    // recorded lines (#132), and seed 85297 through a blank line and one more space after a
    // `>`, once the region pre-check reads past the definition above it. Seed 92504 reads back
    // as the plain writer writes it since a last-line `$$` closes the display span it opened.
    if (mustKeep) {
      expect(String(processorFor(options).processSync(md))).toContain(kept);
    }
    await holds(md, options);
  });

  it("writes seed 92504's formula as the plain writer does, edited or not", () => {
    const processor = processorFor({ preset: "strict" });
    const md = ">>2$$\na\n        x2$  em wo\n    $$\n";
    const tree = processor.runSync(processor.parse(md), md) as any;
    // The source's lines were the only spelling that read back while a last-line `$$` closed a
    // `$$` span as one `$`; it closes the span whole now, so the writer's own spelling does,
    // padded so its closer sits four columns in.
    expect(String(processor.stringify(tree))).toBe(
      "> > 2$$ a\n> >         x2$  em wo\n> >     $$\n",
    );
    // An edit to the formula is written by the same rules.
    visit(tree, "inlineMath", (node: any) => {
      node.value = "a";
    });
    expect(String(processor.stringify(tree))).toBe("> > 2$$a$$\n");
  });

  it("writes a legacy email autolink at a line start in full", async () => {
    // `<?@.>` opens an HTML block at a line's start, which interrupts the paragraph
    // (mutant seed 773805).
    const md = "[^1]:1. $$$$^$$\n<mailto:?@.>\n";
    expect(String(processorFor(CONFIGS.legacy!).processSync(md))).toContain(
      "<mailto:?@.>",
    );
    await holds(md, CONFIGS.legacy!);
    await holds(md, CONFIGS["all-off"]!);
  });
});

describe("an HTML block keeping columns of indent in a list item", () => {
  const format = (md: string, options: RemarkObsidianOptions) =>
    String(
      unified()
        .use(remarkParse)
        .use(remarkGfm)
        .use(remarkObsidian, { ...options })
        .use(remarkStringify)
        .processSync(md),
    );
  const holds = async (md: string, options: RemarkObsidianOptions) =>
    expect(await invariantViolations(md, { ...options })).toEqual([]);

  it("is written under an empty marker at the column the reader strips (legacy)", async () => {
    // `2)` / `····<a>` / `···>` holds `··<a>⏎·>`. Written from a four-wide item, the move under
    // the marker took the value's own spaces for the item's (pool seed 308409).
    const md = "2)\n    <a>\n   >\n";
    expect(format(md, CONFIGS.legacy!)).toBe("2.\n    <a>\n   >\n");
    await holds(md, CONFIGS.legacy!);
    await holds(md, CONFIGS["all-off"]!);
  });

  it("stays the outer item's past a wider inner item (strict)", async () => {
    // The HTML holds `··<a>` in the outer item; at the inner item's content column it was the
    // inner item's, so the inner item is written wider (structure seed 69173).
    const md = "-\n\t- 1. ~~~\n\t<a>\n";
    const options = drawnOptions(69173);
    expect(format(md, options)).toMatch(/^\* \*\s{3}1\. /u);
    await holds(md, options);
  });
});

describe("a comment body line of `%` runs in a quoted definition", () => {
  // The comment writer closes a body ending in `%` on a line of its own, whose `%%` then closed
  // the comment early. The run closes at its first `%%` at the root and at its last inside a
  // definition, so the checked writer asks the reader with the closer joined to the line above
  // (structure seeds 21972, 45200).
  it.each([
    [21972, ">[^3]:%%\n>     %%%%%\n>     %%\n", "strict"],
    [45200, ">>>>>[^3]:%%\n>>>>>     %%%%%\n>>>>>     %%\n", "drawn"],
  ] as const)("seed %i", async (seed, md, config) => {
    const options: RemarkObsidianOptions = {
      ...(config === "drawn" ? drawnOptions(seed) : CONFIGS[config]!),
    };
    const out = String(
      unified()
        .use(remarkParse)
        .use(remarkGfm)
        .use(remarkObsidian, options)
        .use(remarkStringify)
        .processSync(md),
    );
    expect(out).toContain("     %%%%%\n");
    expect(await invariantViolations(md, options)).toEqual([]);
  });
});

describe("emphasis runs around highlights", () => {
  const holds = async (md: string, options: RemarkObsidianOptions) =>
    expect(await invariantViolations(md, { ...options })).toEqual([]);

  it("drops two of the writer's escapes together (strict)", async () => {
    // Two `\*` the writer added split two star runs; each escape had two respellings, and the
    // pair budget went on the first escapes' combinations (pool seeds 193341, 889173).
    await holds("**==={****{*\n***=****==={**\n", CONFIGS.strict!);
  });

  it("keeps a `$` escaped before a formula past a break (legacy)", async () => {
    // The formula's fence is a `$` its value does not hold (mutant seed 738170).
    const md = "  **  .#=]] \\$_\n-$$$$**\n";
    const out = String(
      unified()
        .use(remarkParse)
        .use(remarkGfm)
        .use(remarkObsidian, { ...CONFIGS.legacy! })
        .use(remarkStringify)
        .processSync(md),
    );
    expect(out).toContain("\\$\\_");
    await holds(md, CONFIGS.legacy!);
  });
});

describe("brackets and labels paired by their neighbours", () => {
  const format = (md: string, options: RemarkObsidianOptions) =>
    String(
      unified()
        .use(remarkParse)
        .use(remarkGfm)
        .use(remarkObsidian, { ...options })
        .use(remarkStringify)
        .processSync(md),
    );
  const holds = async (md: string, options: RemarkObsidianOptions) =>
    expect(await invariantViolations(md, { ...options })).toEqual([]);

  it.each(["legacy", "strict"] as const)(
    "a wikilink ending in a backslash inside an inline footnote keeps its space (%s)",
    async (preset) => {
      // The note's bracket scan steps over `\]`, so `^[[[\]]]` never closed (structure seed 34013).
      expect(format("^[[[\\ ]]]\n", CONFIGS[preset]!)).toBe("^[[[\\ ]]]\n");
      await holds("^[[[[[]]]][[\\ ]]]\n", CONFIGS[preset]!);
    },
  );

  it("drops every break's backslash together where line endings break", async () => {
    // Two labels holding a backtick, each before a break (structure seed 872128).
    const options = drawnOptions(872128);
    expect(format("``\n[^`[]\n[^`[]\n", options)).toBe(
      "\\`\\`\n[^`[]\n[^`[]\n",
    );
    await holds("``\n[^`[]\n[^`[]\n", options);
  });

  it("keeps every `$` of an image's alt escaped", async () => {
    // The writer dropped the escape of a `$` straight before an escaped `]` (structure seed 45116).
    const md = "#/ \\\n![[.|[[$$^$$$$]]]]()$`\n";
    const options = drawnOptions(45116);
    expect(format(md, options)).toContain("\\$\\$\\$\\$\\]");
    await holds(md, options);
  });
});

describe("the region pre-check and definitions outside the region", () => {
  it("reads a candidate whole where the text defines a label outside the region", async () => {
    // Read alone, the region's `[^3]` was text, and the repair was turned away (structure seed
    // 85297).
    expect(
      await invariantViolations(
        "[^3]:\n+ >\n>\n  >[^3]$\n$$$ |$\n>     $$\n1.\n",
        { ...CONFIGS.strict! },
      ),
    ).toEqual([]);
  });
});

describe("an item's split and widened spellings come after the other line edits", () => {
  it("still reaches one more space after a quote marker", async () => {
    // The item's own edits took the turns of the quote's (structure seed 85297).
    expect(
      await invariantViolations("+\n  >=  \n$\n$$$ |$\n  >     $$\n", {
        ...CONFIGS.strict!,
      }),
    ).toEqual([]);
  });
});

describe("what a removed comment leaves, written back", () => {
  const holds = async (md: string, seed: number) =>
    expect(
      await invariantViolations(md, {
        ...drawnOptions(seed),
      }),
    ).toEqual([]);

  it("tries a separator near the difference even where code fences fill the region", async () => {
    // The fences' backticks took every turn before the `~` (structure seed 83120).
    await holds(">[!a] %%%%~~~~~\n>>```\n>```\n    [[#`\n", 83120);
  });

  it("writes a backslash before a space as read when more text follows", async () => {
    // `\·` and `a` side by side read back as one text, written without the escape (structure
    // seed 36134).
    await holds("\\ %%%%a%%%%#a\n", 36134);
  });
});

describe("an inline note's brackets around wikilinks and comments", () => {
  const holds = async (md: string, options: RemarkObsidianOptions) =>
    expect(await invariantViolations(md, { ...options })).toEqual([]);

  it.each(["legacy", "strict"] as const)(
    "a target opening with `]` and ending in `\\` keeps the closer's step (%s)",
    async (preset) => {
      // The space before the closer left the note one `]` short (mutant seed 119066).
      await holds("^[[[]\\]]]\n", CONFIGS[preset]!);
    },
  );

  it.each(["legacy", "strict"] as const)(
    "a wikilink target's escaped bracket is never rewritten (%s)",
    async (preset) => {
      // The balancer turned target `\]` into `]` (structure seed 34013).
      await holds("^[[[[[]]]][[\\] ]]]\n", CONFIGS[preset]!);
    },
  );

  it.each(["legacy", "strict"] as const)(
    "a comment's escaped bracket is never rewritten (%s)",
    async (preset) => {
      // The balancer turned the comment's `\]` into `]` (structure seed 34013).
      await holds("^[[[[[]]]][[]] %%[\\]%%[[]]]]\n", CONFIGS[preset]!);
    },
  );
});

describe("escape pairs nearest the first difference first", () => {
  it("drops two escapes below a line of the writer's own escapes", async () => {
    // In document order the first line's escapes spent the budget (pool seeds 193341, 889173).
    expect(
      await invariantViolations("_**\n**===****{*\n***==****==={**\n", {
        ...CONFIGS.strict!,
      }),
    ).toEqual([]);
  });
});

describe("a last-line `$$` closing a `$$` span opened midline (strict)", () => {
  // On its container's last line a bare `$$` holds no block, so it is the paragraph's text and
  // closes what the paragraph left open, as two dollars there would: a `$$` span as display
  // math, stepping over a `$` inside. Asked of 1.15.0 over 720 probes (openers `x$`, `x$$`,
  // `x$$$`, `x $$`, `$$x`; closers `$$`, `  $$`, `$$$`; root, quoted and lazy; last line or
  // not; with and without a final line ending), where `legacy` agreed on all 720 and `strict`
  // on 578. Formula values are compared trimmed: their edge line endings are a separate gap.
  const formulas = (md: string, preset: "legacy" | "strict") => {
    const found: string[] = [];
    visit(processWithGfm(md, { preset }) as any, (node: any) => {
      if (node.type === "math" || node.type === "inlineMath") {
        found.push(`${node.type}:${String(node.value).trim()}`);
      }
    });
    return found;
  };

  it.each([
    "> x$$\n> a$\n> $$\n",
    "> x$$$\n> a\n> $$\n",
    "> x$$\n> a\n> $$$\n",
    "> x$\n> a\n> $$$\n",
    "> x$$\n> a$$b\n> $$$\n",
    "x$$\na$\n$$",
    "> x$$\n> a$\n$$",
    " > > [!wng]\n> > 2$$\n> > ]\n> > [^1]:2$ \n> >    $$\n",
    // A blank `>` line above the inner quote ends no span inside it: census seed 83044 wrote
    // `>a` / `>>2) ]$$ x` / `>  $$` so, and read it back as a paragraph and a block.
    "> a\n>\n> > 2\\) ]$$ x\n> > $$\n",
    ">a\n>>2) ]$$  x\n>  $$",
  ])("reads %j as legacy and Obsidian do", (md) => {
    expect(formulas(md, "strict")).toEqual(formulas(md, "legacy"));
  });

  it.each(["> x$$\n> a$\n> $$\n> b\n", "x$$\na$\n$$\n", "> x$\n> a$\n> $$\n"])(
    "leaves %j as it was (controls)",
    (md) => {
      expect(formulas(md, "strict")).toEqual(formulas(md, "legacy"));
    },
  );

  it("formats census seed 83044's form", async () => {
    const md = ">a\n>>2) ]$$  rk word\n>  $$";
    const options = { ...CONFIGS.strict! };
    expect(await invariantViolations(md, options)).toEqual([]);
  });

  it("needs no checked writing for a form it repaired before", async () => {
    // `*⇥ ^$$` / `⇥$$` and a backtick: the writer's own spelling now reads back.
    const md = "*\t ^$$\n\t$$`\n";
    const options = CONFIGS["quartz-strict"]!;
    expect(await invariantViolations(md, options)).toEqual([]);
    expect(
      await invariantViolations(md, { ...options, checkedWriting: false }),
    ).toEqual([]);
  });
});

describe("a `$$` formula's closer kept off a fence line", () => {
  it("pads a strict formula holding a `$` whose last line is short whitespace", async () => {
    // Its closer, three columns in with a line after it, opened a math block; padded, it sits
    // four columns in, paragraph text in Obsidian and `strict` (structure seed 92504).
    for (const config of ["strict", "quartz-strict"]) {
      expect(
        await invariantViolations(
          " > > [!w]\n2$$\n>]\n  > [^2]: $ c \n    $$\n.",
          {
            ...CONFIGS[config]!,
          },
        ),
      ).toEqual([]);
    }
  });
});

describe("an item widened over only its first following lines", () => {
  it("keeps the outer item's HTML below a quote of the inner item", async () => {
    // The quote's closing fence moves with the inner item, the HTML stays the outer item's
    // (structure seed 69173).
    for (const config of ["strict", "quartz-strict"]) {
      expect(
        await invariantViolations("-\n\t- >1. ~~~\n\t<a>\n", {
          ...CONFIGS[config]!,
        }),
      ).toEqual([]);
    }
  });
});

describe("writer gaps the source fallback hid on spec examples and the referee", () => {
  // The last documents only the source fallback formatted, found by fingerprinting the corpus,
  // spec and referee before removing it: the census reaches none of them.
  const format = (md: string, config: string) =>
    String(
      unified()
        .use(remarkParse)
        .use(remarkGfm)
        .use(remarkObsidian, CONFIGS[config]!)
        .use(remarkStringify)
        .processSync(md),
    );
  it.each([
    [
      '![foo *bar*]\n\n[foo *bar*]: train.jpg "train & tracks"\n',
      "![foo *bar*]\n",
    ],
    [
      '![foo *bar*][]\n\n[foo *bar*]: train.jpg "train & tracks"\n',
      "![foo *bar*][]\n",
    ],
    ['![*foo* bar][]\n\n[*foo* bar]: /url "title"\n', "![*foo* bar][]\n"],
    [
      "[Foo*bar\\]]:my_(url) 'title (with parens)'\n\n[Foo*bar\\]]\n",
      "\n[Foo*bar\\]]\n",
    ],
  ])(
    "keeps the form of a shortcut or collapsed reference in %j",
    (md, kept) => {
      for (const config of ["strict", "legacy"]) {
        expect(format(md, config), config).toContain(kept);
      }
    },
  );
  it("writes an edited reference's text in full", () => {
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, CONFIGS.strict!)
      .use(remarkStringify);
    const md = '![foo *bar*]\n\n[foo *bar*]: train.jpg "t"\n';
    const tree: any = processor.runSync(processor.parse(md), md);
    visit(tree, "imageReference", (node: any) => {
      node.alt = "other";
    });
    expect(String(processor.stringify(tree))).toContain("![other][foo *bar*]");
  });
  it("keeps a task's HTML block's opening spaces after the box (legacy)", async () => {
    const md =
      "- [ ]  <!--\n\t[^2]: amet <!-- c [^x] --> lv[^1]!\n       -->\n";
    expect(format(md, "legacy")).toMatch(/^\* \[ \] {2}<!--/u);
    expect(await invariantViolations(md, CONFIGS.legacy!)).toEqual([]);
  });
});

describe("census seeds the source fallback hid (pool 79252, 841292; structure 15425)", () => {
  // The full census on the removal found three `quartz-strict` seeds formatting changed the
  // words of, each failing on `main` with the fallback off.
  const tree = (md: string, config: string) => {
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, CONFIGS[config]!);
    const strip = (node: any): any => {
      const { position, data, ...rest } = node;
      if (rest.children) rest.children = rest.children.map(strip);
      return rest;
    };
    return strip(processor.runSync(processor.parse(md), md)).children;
  };
  it("reads an escaped `[` before an inline footnote as text, as legacy does", () => {
    const want = [
      {
        type: "paragraph",
        children: [
          { type: "text", value: "[" },
          { type: "footnote", children: [{ type: "text", value: "x" }] },
        ],
      },
    ];
    for (const config of ["legacy", "strict", "quartz-strict"]) {
      expect(tree("\\[^[x]", config), config).toEqual(want);
    }
    // Control: an escaped backslash leaves the `[` the opener.
    expect(tree("\\\\[^[x]", "quartz-strict")[0].children[1].type).toBe(
      "footnoteReference",
    );
  });
  it.each([
    "+@b.m>\no\\+@c.m>~[^[[^[x]",
    ".>\n[^Ω]:\no\\+@r.e.>[[^[[]]",
    "[^`]```\n    ```",
    "[^`]``~~d~~```",
    // A fence as long as a run in the label pairs with it (grammar seed 13955).
    "[^``]`e`",
  ])("formats %j keeping its words (quartz-strict)", async (md) => {
    expect(await invariantViolations(md, CONFIGS["quartz-strict"]!)).toEqual(
      [],
    );
  });
  it("widens a code span after a label holding a backtick without the checked writer (quartz-strict)", () => {
    const out = String(
      unified()
        .use(remarkParse)
        .use(remarkGfm)
        .use(remarkObsidian, {
          ...CONFIGS["quartz-strict"]!,
          checkedWriting: false,
        })
        .use(remarkStringify)
        .processSync("[^`] ``x``\n"),
    );
    expect(out).toContain("``x``");
  });
});

describe("a wikilink target before its alias, as Obsidian resolves it", () => {
  // The nightly differential fuzz: Obsidian trims the whitespace ending the part an alias follows,
  // and does not split a target of whitespace alone (recorded, 1.15.0).
  const links = (md: string, preset: "legacy" | "strict") => {
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, { preset });
    const out: { path: string; heading: string; alias: string }[] = [];
    visit(
      processor.runSync(processor.parse(md), md),
      "wikilink",
      (node: any) => {
        out.push({ path: node.path, heading: node.heading, alias: node.alias });
      },
    );
    return out;
  };

  it.each(["legacy", "strict"] as const)(
    "%s: trims the part the alias follows",
    (preset) => {
      expect(links("[[a | b]]", preset)).toEqual([
        { path: "a", heading: "", alias: " b" },
      ]);
      expect(links("[[a#h | b]]", preset)).toEqual([
        { path: "a", heading: "h", alias: " b" },
      ]);
      expect(links("[[a # h | b]]", preset)).toEqual([
        { path: "a ", heading: " h", alias: " b" },
      ]);
      expect(links("[[a　|b]]", preset)).toEqual([
        { path: "a", heading: "", alias: "b" },
      ]);
      expect(links("![[i.png | 100]]", preset)).toEqual([
        { path: "i.png", heading: "", alias: " 100" },
      ]);
      // Controls: without an alias, and an alias's own whitespace.
      expect(links("[[a|b ]]", preset)).toEqual([
        { path: "a", heading: "", alias: "b" },
      ]);
    },
  );

  it.each(["legacy", "strict"] as const)(
    "%s: a target of whitespace alone takes the body",
    (preset) => {
      expect(links("[[ |y]]", preset)).toEqual([
        { path: "|y", heading: "", alias: "" },
      ]);
      expect(links("[[  | y]]", preset)).toEqual([
        { path: "| y", heading: "", alias: "" },
      ]);
      expect(links("[[ |y]]", preset)).toEqual([
        { path: "|y", heading: "", alias: "" },
      ]);
      // The body reads as the whole wikilink, its leading `|` the path's: `[[ |a#b]]` links to
      // `|a`, heading `b`, and `[[ |#]]` to `|` (recorded, 1.15.0; pool seeds 610707, 661899).
      expect(links("[[ |a#b]]", preset)).toEqual([
        { path: "|a", heading: "b", alias: "" },
      ]);
      expect(links("[[ |#]]", preset)).toEqual([
        { path: "|", heading: "", alias: "" },
      ]);
      // Controls: an empty target with a heading marker or an escaped pipe keeps the alias.
      expect(links("[[#|a]]", preset)).toEqual([
        { path: "", heading: "", alias: "a" },
      ]);
      expect(links("[[ #h|a]]", preset)).toEqual([
        { path: "", heading: "h", alias: "a" },
      ]);
    },
  );

  it.each(Object.keys(CONFIGS))(
    "%s: formats each to a fixed point that reads the same",
    async (config) => {
      for (const md of [
        "[[a | b]]\n",
        "[[a#h |b]]\n",
        "[[ |y]]\n",
        "[[ |#]]\n",
        "[[\u00a0|#]]\n",
        "[[ |a#b]]\n",
        "![[i.png | 100]]\n",
        "[[a |b]]\n",
      ]) {
        expect(await invariantViolations(md, CONFIGS[config]!)).toEqual([]);
      }
    },
  );
});

describe("callout metadata after a `|` in the type, as Obsidian splits it", () => {
  // The nightly `pool` sweep: `[!not|e]` is a `not` callout with metadata `e`
  // (`data-callout="not" data-callout-metadata="e"`, title `Not`; recorded, 1.15.0).
  const processor = (preset: "legacy" | "strict") =>
    unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, { preset })
      .use(remarkStringify);
  const callouts = (md: string, preset: "legacy" | "strict") => {
    const run = processor(preset);
    const out: { type: string; metadata?: string }[] = [];
    visit(run.runSync(run.parse(md), md), "callout", (node: any) => {
      out.push(
        node.calloutMetadata === undefined
          ? { type: node.calloutType }
          : { type: node.calloutType, metadata: node.calloutMetadata },
      );
    });
    return out;
  };

  it.each(["legacy", "strict"] as const)(
    "%s: splits the type at the first `|`",
    (preset) => {
      expect(callouts("> [!not|e]\n", preset)).toEqual([
        { type: "not", metadata: "e" },
      ]);
      expect(callouts("> [!note|a|b]\n", preset)).toEqual([
        { type: "note", metadata: "a|b" },
      ]);
      expect(callouts("> [!tip| wide ]- T\n> x\n", preset)).toEqual([
        { type: "tip", metadata: "wide" },
      ]);
      expect(callouts("> [!|e]\n", preset)).toEqual([
        { type: "", metadata: "e" },
      ]);
    },
  );

  it.each(["legacy", "strict"] as const)(
    "%s: leaves a type without `|` alone",
    (preset) => {
      expect(callouts("> [!note]\n", preset)).toEqual([{ type: "note" }]);
      expect(callouts("> [!a-b] T\n", preset)).toEqual([{ type: "a-b" }]);
    },
  );

  it.each(["legacy", "strict"] as const)(
    "%s: writes the metadata back",
    (preset) => {
      for (const md of ["> [!not|e]\n", "> [!tip|wide]- T\n> x\n"]) {
        const written = String(processor(preset).processSync(md));
        expect(written).toContain(md.slice(2, md.indexOf("]") + 1));
        expect(callouts(written, preset)).toEqual(callouts(md, preset));
      }
    },
  );
});

describe("strict: a tag before attention opening with a literal web address", () => {
  // The nightly invariants (seed 11495568): `](` after the closers sent the address into angles,
  // and the flanking character the writer then encoded was the tag's own, `#ta&#x67;`.
  const format = (md: string) =>
    String(
      unified()
        .use(remarkParse)
        .use(remarkGfm)
        .use(remarkObsidian, { preset: "strict" })
        .use(remarkStringify)
        .processSync(md),
    );
  const tags = (md: string) => {
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, { preset: "strict" });
    const out: string[] = [];
    visit(processor.runSync(processor.parse(md), md), "tag", (node: any) => {
      out.push(node.value);
    });
    return out;
  };

  it("keeps the tag when `](` follows the closers", () => {
    for (const md of [
      "#t**https://e.test/p**](**#t**]\n",
      "1. #tag**https://e.test/p**](**#tag**]([[a|b]]\n",
    ]) {
      const written = format(md);
      expect(tags(written)).toEqual(tags(md));
      expect(format(written)).toBe(written);
    }
  });

  it("keeps an address inside a link's text in angles", () => {
    // The nightly invariants (seed 11489260): written bare, `[*<https://e.test>*, l](u)` read
    // back as emphasis of text, since GFM forms no literal inside a link.
    for (const md of [
      "[i.pn\n*<https://e.test>*, link](u). #a/b\n",
      "[*<https://e.test>*, l](u)\n",
    ]) {
      const written = format(md);
      expect(written).toContain("<https://e.test>");
      expect(format(written)).toBe(written);
    }
  });

  it("keeps the tag before nested attention opening with one", () => {
    // The nightly invariants (seed 40081145): the encoder judged the outer `**` alone, followed
    // by the inner one, and spent itself on the tag's last letter (`#ta&#x67;****…`).
    for (const md of [
      "[^1]: > #tag****https://e.test/p**** | #tag\n",
      "#tag****https://e.test/p****\n",
    ]) {
      const written = format(md);
      expect(tags(written)).toEqual(tags(md));
      expect(format(written)).toBe(written);
    }
  });
});

describe("wikilinks: a leading `|` and a heading with no path", () => {
  // Recorded on 1.15.0 (the nightly `pool` sweep, 2026-12-12).
  const parts = (md: string, preset: "legacy" | "strict") => {
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, { preset });
    const out: string[][] = [];
    visit(
      processor.runSync(processor.parse(md), md),
      "wikilink",
      (node: any) => {
        out.push([node.path, node.heading, node.alias, node.value]);
      },
    );
    return out;
  };

  for (const preset of ["legacy", "strict"] as const) {
    it(`a body opening with \`|\` holds no alias (${preset})`, () => {
      expect(parts("[[||b]]\n", preset)).toEqual([["||b", "", "", "||b"]]);
      expect(parts("[[ ||b]]\n", preset)).toEqual([["||b", "", "", "||b"]]);
      expect(parts("[[|a#b|c]]\n", preset)).toEqual([
        ["|a", "b|c", "", "|a > b|c"],
      ]);
      // Controls: one leading `|`, and a `|` after a path.
      expect(parts("[[|b]]\n", preset)).toEqual([["|b", "", "", "|b"]]);
      expect(parts("[[a||b]]\n", preset)).toEqual([["a", "", "|b", "|b"]]);
    });

    it(`a heading with no path keeps its leading whitespace (${preset})`, () => {
      expect(parts("[[# h]]\n", preset)).toEqual([["", " h", "", "h"]]);
      expect(parts("[[#  h  |a]]\n", preset)).toEqual([["", "  h", "a", "a"]]);
      expect(parts("[[#\th\\]]\n", preset)).toEqual([["", "\th", "", "h\\"]]);
      // Control: after a path the heading's whitespace was always kept.
      expect(parts("[[a# h]]\n", preset)).toEqual([["a", " h", "", "a >  h"]]);
    });
  }
});

describe("callout markers followed by any whitespace", () => {
  // Recorded on 1.15.0 (the nightly `pool` sweep, 2026-12-13): one whitespace character after the
  // marker separates the title, a no-break space included, and spaces and tabs left over are no title.
  const title = (md: string, preset: "legacy" | "strict") => {
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, { preset });
    const tree: any = processor.runSync(processor.parse(md), md);
    const node = tree.children[0];
    if (node.type !== "callout") return node.type;
    const head = node.children[0];
    if (head?.type !== "calloutTitle") return "type";
    const text = head.children
      .map((child: any) => child.value ?? "")
      .join("")
      .trim();
    return text === "" ? "blank" : text;
  };

  for (const preset of ["legacy", "strict"] as const) {
    it(`reads them as Obsidian does (${preset})`, () => {
      expect(title("> [!note] x\n", preset)).toBe("x");
      expect(title("> [!note]　x\n", preset)).toBe("x");
      expect(title("> [!note] \n> x\n", preset)).toBe("type");
      expect(title("> [!note]  \n> x\n", preset)).toBe("type");
      expect(title("> [!note]  \n> x\n", preset)).toBe("type");
      expect(title("> [!note]  \n> x\n", preset)).toBe("blank");
      expect(title("> [!note]  \n> x\n", preset)).toBe("blank");
      expect(title("> [!note] &#x20;\n> x\n", preset)).toBe("blank");
      // Control: a zero-width space is no whitespace, so no callout.
      expect(title("> [!note]​x\n", preset)).toBe("blockquote");
    });
  }
});

describe("legacy: a $$ formula closes after an even run of backslashes", () => {
  // Recorded on 1.15.0 (the nightly `pool` sweep, 2026-12-13): `$$\\$$$!` holds `\\` and leaves `$!`.
  const formulas = (md: string) => {
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, { preset: "legacy" });
    const out: string[] = [];
    visit(
      processor.runSync(processor.parse(md), md),
      "inlineMath",
      (node: any) => {
        out.push(node.value);
      },
    );
    return out;
  };

  it("counts the backslashes before the closer", () => {
    expect(formulas("$$\\\\$$$!\n")).toEqual(["\\\\"]);
    expect(formulas("$$a\\\\$$b$$\n")).toEqual(["a\\\\"]);
    // Controls: an odd run escapes the dollar, and no backslash closes as before.
    expect(formulas("$$a\\\\\\$$$!\n")).toEqual(["a\\\\\\$"]);
    expect(formulas("a $$x$$ b\n")).toEqual(["x"]);
  });
});

describe("wikilinks: an alias displayed without its leading whitespace", () => {
  // Recorded on 1.15.0 (the nightly `pool` sweep, 2026-12-13): `x[[l| y]]` displays `xy`.
  const shown = (md: string, preset: "legacy" | "strict") => {
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, { preset });
    const out: string[][] = [];
    visit(
      processor.runSync(processor.parse(md), md),
      "wikilink",
      (node: any) => {
        out.push([node.alias, node.value]);
      },
    );
    return out;
  };

  for (const preset of ["legacy", "strict"] as const) {
    it(`trims the display, not the alias (${preset})`, () => {
      expect(shown("x[[l| y]]\n", preset)).toEqual([[" y", "y"]]);
      expect(shown("x[[l|\t y]]\n", preset)).toEqual([["\t y", "y"]]);
      expect(shown("x[[l#h| y]]\n", preset)).toEqual([[" y", "y"]]);
      // Controls: an empty alias displays nothing, and an embed displays its path.
      expect(shown("x[[a|]]y\n", preset)).toEqual([["", ""]]);
      expect(shown("x![[l| y]]\n", preset)).toEqual([[" y", "l"]]);
    });
  }
});

describe("wikilinks: an escaped # in a heading stays as written", () => {
  // Recorded on 1.15.0 (the nightly `wide` sweep, 2026-12-13): `[[a#b\#c]]` links to `a` under
  // `b\#c` and displays `a > b\ > c`.
  const parts = (md: string, preset: "legacy" | "strict") => {
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, { preset });
    const out: string[][] = [];
    visit(
      processor.runSync(processor.parse(md), md),
      "wikilink",
      (node: any) => {
        out.push([node.path, node.heading, node.value]);
      },
    );
    return out;
  };

  for (const preset of ["legacy", "strict"] as const) {
    it(`keeps the backslash (${preset})`, () => {
      expect(parts("[[a#b\\#c]]\n", preset)).toEqual([
        ["a", "b\\#c", "a > b\\ > c"],
      ]);
      expect(parts("[[#a\\#b]]\n", preset)).toEqual([["", "a\\#b", "a\\ > b"]]);
      // Control: before the first `#` the escaped one still splits, the backslash in the path.
      expect(parts("[[a\\#b]]\n", preset)).toEqual([["a\\", "b", "a\\ > b"]]);
    });
  }
});

describe("callouts: any whitespace after the marker starts the title (legacy)", () => {
  // Recorded on 1.15.0 (the nightly `pool` sweep, 2026-12-13): `> [!note]⍽[^1]: def` defines `1`
  // under an empty title, as with a space.
  const kids = (md: string, preset: "legacy" | "strict") => {
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, { preset });
    const tree: any = processor.runSync(processor.parse(md), md);
    return tree.children[0].children.map((child: any) => child.type);
  };

  for (const preset of ["legacy", "strict"] as const) {
    it(`reads a label after a no-break space as a definition (${preset})`, () => {
      expect(kids("> [!note] [^1]: def\n", preset)).toEqual([
        "calloutTitle",
        "footnoteDefinition",
      ]);
      // Control: a space reads the same.
      expect(kids("> [!note] [^1]: def\n", preset)).toEqual([
        "calloutTitle",
        "footnoteDefinition",
      ]);
    });
  }
});

describe("formatting: a run of = in an image's alt text", () => {
  // The nightly invariant sweep (2026-12-13): an alt of `====m===` was written `\====m\===`, the
  // writer dropping the escape on every second `=`, and its `==` pairs read back as a highlight.
  for (const preset of ["legacy", "strict"] as const) {
    it(`keeps the alt (${preset})`, () => {
      const processor = () =>
        unified()
          .use(remarkParse)
          .use(remarkGfm)
          .use(remarkObsidian, { preset })
          .use(remarkStringify);
      const alt = (md: string) => {
        const tree: any = processor().runSync(processor().parse(md), md);
        return tree.children[0].children.at(-1).alt;
      };
      for (const md of ["---:---![[.|]([[====m===]]]()\n", "![a====b](u)\n"]) {
        const before = alt(md);
        const written = processor().stringify(
          processor().runSync(processor().parse(md), md) as any,
        );
        expect(alt(written)).toBe(before);
      }
    });
  }
});

describe("formatting: a web address in a callout title is written bare", () => {
  // The nightly invariant sweep (2026-12-13): `> [!note] #a/b*https://e.test/p*` was written with
  // the address in angles, and the encoder spent the tag's last letter (`#a/&#x62;`), splitting it.
  it("keeps the tag (strict)", () => {
    const processor = () =>
      unified()
        .use(remarkParse)
        .use(remarkGfm)
        .use(remarkObsidian, { preset: "strict" })
        .use(remarkStringify);
    const md = "> [!note] #a/b*https://e.test/p*\n";
    const written = processor().stringify(
      processor().runSync(processor().parse(md), md) as any,
    );
    expect(written).toBe(md);
  });
});

describe("formatting: a legacy item holding a formula line the writer indents", () => {
  // The nightly invariant sweep (2026-12-13): `1. x^2$t` / `%%2$$%%` was written `1. ` with the
  // `%%` line indented, and the next format widened the item, so the first output was no fixed
  // point and checked writing refused a repair elsewhere in the note.
  it("is written four wide at once (legacy)", () => {
    const processor = () =>
      unified()
        .use(remarkParse)
        .use(remarkGfm)
        .use(remarkObsidian, { preset: "legacy" })
        .use(remarkStringify);
    const format = (md: string) =>
      processor().stringify(
        processor().runSync(processor().parse(md), md) as any,
      );
    const once = format("1. x^2$t\n%%2$$%%\n");
    expect(format(once)).toBe(once);
  });
});

describe("strict: a doubled opener's label cutting a wikilink keeps what follows", () => {
  // The nightly invariant sweep (2026-12-13): under `quartz-strict`, `[^[[[[|]]*http://.>*]]`
  // flattened the emphasis after the reference into text, GFM's literal pass then linked
  // `http://.>*`, and every format nested that link once more.
  it("holds the reference, the cut wikilink's rest, the emphasis and the closers", () => {
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, {
        preset: "strict",
        bareFootnoteRefs: true,
        inlineFootnotes: true,
      });
    const md = "[^[[[[|]]*em*]]\n";
    const tree: any = processor.runSync(processor.parse(md), md);
    expect(tree.children[0].children.map((child: any) => child.type)).toEqual([
      "footnoteReference",
      "text",
      "emphasis",
      "text",
    ]);
  });
});

describe("formatting: a tag-like # in an image's alt text", () => {
  // The nightly invariant sweep (2026-12-14): an alt of `![[#t]` was written `!\[\[#t\]]`, whose
  // `#t` read back as a tag inside the brackets, leaving the alt `![[t]` (strict).
  it("keeps the alt (strict)", () => {
    const processor = () =>
      unified()
        .use(remarkParse)
        .use(remarkGfm)
        .use(remarkObsidian, { preset: "strict" })
        .use(remarkStringify);
    const alt = (md: string) => {
      const tree: any = processor().runSync(processor().parse(md), md);
      let found: string | undefined;
      visit(tree, "image", (node: any) => {
        found ??= node.alt;
      });
      return found;
    };
    const md = ">|\n[![[\n<i[[d.pdf#page=3]]\n$![[#t$]]()\n";
    const written = processor().stringify(
      processor().runSync(processor().parse(md), md) as any,
    );
    expect(alt(written)).toBe(alt(md));
  });
});

describe("legacy: a link label's whitespace collapses as remark-parse 8 collapses it", () => {
  // Recorded on 1.15.0 (the nightly `pool` sweep, 2026-12-14): `[a⍽b]` names `[a b]` (a no-break
  // space), as remark-parse 8 collapses `\s+`.
  it("resolves the reference", () => {
    const processor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkObsidian, { preset: "legacy" });
    const md = "[a b]\n\n[a b]: /u\n";
    const tree: any = processor.runSync(processor.parse(md), md);
    const reference = tree.children[0].children[0];
    expect(reference.type).toBe("linkReference");
    expect(reference.identifier).toBe(tree.children[1].identifier);
  });
});

describe("Obsidian 1.16.2's readings (legacy)", () => {
  const rows = (md: string) =>
    findNodes(processWithGfm(md), "tableRow").map((row: any) =>
      row.children
        .map((cell: any) =>
          findNodes(cell, "text")
            .map((text: any) => text.value)
            .join(""),
        )
        .join("|"),
    );

  // Recorded live: `·| a |` / `| --- |` is a table of `a` (1.15 read no table), and a label
  // under it is a definition.
  it("reads a header indented one to three spaces as a piped table", () => {
    const tree = processWithGfm(" | a |\n| --- |\n[^2]: two\n");
    expect(rootTypes(tree)).toEqual(["table", "footnoteDefinition"]);
    expect(rows("  | a\n  | ---\n")).toEqual(["a"]);
  });

  it("continues a piped table over a row indented four columns or by a tab", () => {
    expect(rows("| a |\n| --- |\n    | c | d |\n")).toEqual(["a", "c|d"]);
    expect(rows("| a |\n| --- |\n\t| c |\n")).toEqual(["a", "c"]);
  });

  it("takes a row with one `|` only behind whitespace", () => {
    expect(rows("| a |\n| --- |\n  | c\n")).toEqual(["a", "c"]);
    expect(rows("| a | b |\n| --- | --- |\n| c\n")).toEqual(["a|b"]);
  });

  // `·|` / `·|-` renders one empty header cell; with none, formatting wrote nothing for the table
  // (pool census seeds 2593, 4489, 6385, 8281, 10177, 19657).
  it("gives a row of a lone `|` one empty cell", () => {
    const [table] = findNodes(processWithGfm(" |\n |-\n"), "table");
    expect(table.children.map((row: any) => row.children.length)).toEqual([1]);
  });

  it("keeps a pipeless table's indented `|` line as code", () => {
    const tree = processWithGfm("a | b\n--- | ---\n    | c | d\n");
    expect(rootTypes(tree)).toEqual(["table", "code"]);
  });

  it("closes frontmatter on a bare fence with trailing spaces only", () => {
    expect(rootTypes(processWithGfm("---\na: 1\n---  \nb\n"))).toEqual([
      "yaml",
      "paragraph",
    ]);
    expect(rootTypes(processWithGfm("---\na: 1\n----\nb\n"))).toEqual([
      "thematicBreak",
      "heading",
      "paragraph",
    ]);
  });
});

// `strict` reads undefined references by default since Obsidian 1.16.2, which made the bare-label
// writer's gaps reachable without `bareFootnoteRefs` (the full census on #401).
describe("bare labels holding `[`, formatted (strict)", () => {
  it.each([
    // Pool seed 591492: an inline note after the text makes its last `[` one before `^`.
    ["[^[]\\\n\\[^[e]", { preset: "strict" }],
    // Pool seed 87058: a label may hold a no-break space, so `[^[⍽]` is a reference whatever
    // the line above holds.
    ["[^\\\n[^[\u00a0]", { preset: "strict" }],
    // Grammar and mutant seed 240566: every bracket of the highlight escaped.
    ["[^[[]==[[![[]]]]==", { preset: "strict", wikilinks: false }],
    ["[^^[[]`e`[[]\\]]", { preset: "strict", wikilinks: false, math: false }],
  ] as const)("%j keeps its words", async (markdown, options) => {
    expect(
      await invariantViolations(markdown, options as RemarkObsidianOptions),
    ).toEqual([]);
  });

  it("reads `[^[⍽]` as a reference after an escaped `[^` on the line above", () => {
    const tree = processWithGfm("\\[^\n[^[\u00a0]\n", { preset: "strict" });
    expect(findNodes(tree, "footnoteReference")).toHaveLength(1);
    expect(findNodes(tree, "footnote")).toHaveLength(0);
  });
});
