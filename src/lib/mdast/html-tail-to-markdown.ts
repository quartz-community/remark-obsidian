import type { Options } from "mdast-util-to-markdown";
import type { Html, Parents } from "mdast";
import type { Node } from "unist";
import { parentOf } from "./attention-to-markdown.js";

/** Whether `parent` holds phrasing content, where an `html` node is inline HTML. */
function phrasing(parent: Parents): boolean {
  return (
    !["root", "blockquote", "listItem", "footnoteDefinition"].includes(
      parent.type as string,
    ) && (parent.type as string) !== "callout"
  );
}

/**
 * Whether `node` opens a paragraph straight after a link definition, which the writer joins on
 * (`quoteBeforeLazyToMarkdown`). The line was the definition's paragraph content; four columns
 * in, it stays so whatever HTML opens it, where at a line start `<!-->` opened a block
 * (`[1]:a` / `····<!-->`, about 10 `pool` census seeds).
 */
function opensAfterDefinition(
  node: Html,
  parent: Parents | undefined,
): boolean {
  if (parent?.type !== "paragraph" || parent.children[0] !== node) return false;
  const siblings = (parentOf.get(parent) as { children?: Node[] } | undefined)
    ?.children;
  if (siblings === undefined) return false;
  return siblings[siblings.indexOf(parent) - 1]?.type === "definition";
}

/**
 * An html block is written without its trailing line endings.
 *
 * Stock's handler is `return node.value || ''`, and micromark gives an *unclosed* html
 * block a span that runs through the line ending after it -- so the value ends `\n`
 * while the block separator writes one too. Written raw, the two are added together,
 * and because the comment is unclosed it re-absorbs the surplus on the next parse:
 *
 *     [^9]: x
 *         <!--
 *     [^1]: one
 *     -->
 *
 * gains two line endings per format pass, forever. Reproduced on bare
 * `remark-parse` + `remark-gfm` + `remark-stringify` with none of this package
 * loaded, so the defect is upstream and this is a guard rather than a repair of our
 * own output; the report is held with the others.
 *
 * Only the *trailing* endings go. An html value's interior line endings are its
 * content, and a node whose value is entirely line endings keeps one so the block does
 * not vanish.
 *
 * Counted rather than matched: the ReDoS lint reads a trailing-anchored `\n+$` as a
 * second-degree polynomial, and a loop is the substitution it accepts.
 */
export function htmlTailToMarkdown(
  options: { readonly strict?: boolean } = {},
): Options {
  return {
    handlers: {
      html(node: Html, parent: Parents | undefined) {
        // Inline HTML's continuation lines take three more columns under `strict`: micromark
        // strips up to three from a paragraph's continuation line, so `<a` / `····a>` holds
        // `<a\n·a>`, which written as it reads lost its space (`pool` census seeds). `legacy`
        // keeps a paragraph line's indent in the value.
        const value =
          options.strict === true &&
          parent?.type !== undefined &&
          phrasing(parent)
            ? (node.value || "").replace(/(\r\n?|\n)(?=[ \t])/gu, "$1   ")
            : node.value || "";
        let end = value.length;
        while (end > 0 && value[end - 1] === "\n") end -= 1;
        const written = end === 0 ? value : value.slice(0, end);
        return options.strict === true && opensAfterDefinition(node, parent)
          ? `    ${written}`
          : written;
      },
    },
  };
}
