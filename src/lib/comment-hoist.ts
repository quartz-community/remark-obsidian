import type { Paragraph, Root, RootContent } from "mdast";
import type { Node, Point } from "unist";
import { visit } from "./visit.js";
import type { Comment } from "./types.js";
import { pointAt } from "./normalize-points.js";

interface ParentNode extends Node {
  children: Node[];
}

const spansLines = (node: Node): boolean =>
  (node.position?.end?.line ?? 0) > (node.position?.start?.line ?? 0);

const MARKER = "%%";
const CONTAINERS = new Set(["list", "blockquote", "callout"]);

/**
 * Lift a multi-line `%%` comment out of the paragraph that swallowed it.
 *
 * Obsidian reports a block comment as its own section, even when its closing `%%`
 * sits mid-line and the rest of that line continues as a paragraph:
 * `%%\nline %% nested %% line` is a comment, then a paragraph. A flow construct
 * in micromark owns whole lines and cannot stop mid-line, so the comment is
 * tokenized inline and ends up as the paragraph's first child instead.
 *
 * Hoisting restores the block split without rewriting the source, so positions
 * stay true to the document the author wrote. Only a comment that spans lines
 * moves: a single-line `%%note%% tail` is inline in Obsidian too.
 */
export function commentHoistTransform(tree: Root, source: string): void {
  visit(tree, "paragraph", (node: Node, index, parent) => {
    if (!parent || typeof index !== "number") return;

    const paragraph = node as Paragraph;
    const split = splitAtLineComment(paragraph, source);
    if (split) {
      (parent as ParentNode).children.splice(index, 1, ...split);
      // The paragraph before the comment is visited again: a multi-line comment opening it is
      // a block of its own too, and resumed past it, `[^3]:%%` / `····a %%_` / `····%%` /
      // `····]%%]` kept the first comment inline (`structure` seed 29347).
      return index;
    }
    const lead = paragraph.children[0] as Node | undefined;
    if (!lead || lead.type !== "comment" || !spansLines(lead)) return;
    if (lead.position?.start?.offset !== paragraph.position?.start?.offset) {
      return;
    }

    paragraph.children.shift();

    // The paragraph now starts where the comment ended, or the source slice taken
    // from its position would still cover the comment.
    if (paragraph.position && lead.position?.end) {
      paragraph.position.start = { ...lead.position.end };
    }

    // A comment that is already a container's DIRECT child is a different shape and is
    // handled by `liftContainerComment` below, which this guard never reaches: the comment
    // there is not a paragraph's first child.
    const siblings = (parent as ParentNode).children;
    const remaining = paragraph.children.length > 0;
    siblings.splice(index, remaining ? 0 : 1, lead as Comment);
    return index + (remaining ? 2 : 1);
  });

  liftContainerComment(tree, source);
}

/**
 * A multi-line comment opening a LATER line of the paragraph ends it, as one opening the
 * paragraph does: `x` / `%%` / `a%%a` is a paragraph, a comment and a paragraph to Obsidian
 * (its cache's sections, 1.15.0) and to `legacy`, and `x` / `%%` / `hid` / `b%%c` hides `hid`
 * between two paragraphs. micromark's flow construct declines a closer with text after it, so
 * the comment was read inline and the paragraph went on around it, one paragraph where
 * Obsidian has two. Only a comment straight after a line ending (a text ending in one, or a
 * `break`); the text construct spans lines only for an opener with no other `%` on its line.
 * The paragraph before keeps the children up to the line ending, the one after those past the
 * comment; the second goes only when the comment ends the paragraph.
 */
function splitAtLineComment(
  paragraph: Paragraph,
  source: string,
): Node[] | undefined {
  const children = paragraph.children as Node[];
  for (let at = 1; at < children.length; at++) {
    const comment = children[at]!;
    if (comment.type !== "comment" || !spansLines(comment)) continue;
    const previous = children[at - 1]!;
    const before = children.slice(0, at);
    let headEnd: Point | undefined;
    if (previous.type === "break") {
      before.pop();
    } else if (previous.type === "text") {
      const value = (previous as unknown as { value: string }).value;
      const ending = /(?:\r\n|\r|\n)[ \t]*$/u.exec(value);
      // A text GFM's literal transform split off after a link carries no position; it still
      // ends where the comment starts (`http://.p` / `%%` / `a%%·` stayed one paragraph).
      const end =
        previous.position?.end.offset ?? comment.position?.start.offset;
      if (!ending || end === undefined) continue;
      // The ending is the source's: a line ending, then spaces and, in a quote, the next line's
      // markers, which the text's end passes over (`>>$` / `>>%%` / `a%%·`: the text `$\n`
      // ends after `>>`, so the paragraph was never split there, while at the root it was).
      const tail = /(?:\r\n|\r|\n)[ \t>]*$/u.exec(
        source.slice(Math.max(0, end - ending[0].length - 64), end),
      );
      const lineEnding = /^(?:\r\n|\r|\n)/u.exec(ending[0])![0];
      if (!tail?.[0].startsWith(lineEnding)) continue;
      const lineEndAt = end - tail[0].length;
      const trimmed = value.slice(0, ending.index);
      if (trimmed === "") {
        before.pop();
      } else {
        before[before.length - 1] = {
          ...previous,
          value: trimmed,
          ...(previous.position
            ? {
                position: {
                  start: { ...previous.position.start },
                  end: pointAt(source, lineEndAt),
                },
              }
            : {}),
        } as Node;
      }
      if (!previous.position) headEnd = pointAt(source, lineEndAt);
    } else {
      continue;
    }
    const lastEnd = headEnd ?? before[before.length - 1]?.position?.end;
    if (!lastEnd || !comment.position || !paragraph.position) {
      return undefined;
    }
    const head = {
      ...paragraph,
      children: before,
      position: {
        start: { ...paragraph.position.start },
        end: { ...lastEnd },
      },
    } as Node;
    const after = children.slice(at + 1);
    if (after.length === 0) return [head, comment];
    return [
      head,
      comment,
      {
        ...paragraph,
        children: after,
        position: {
          start: { ...comment.position.end },
          end: { ...paragraph.position.end },
        },
      } as Node,
    ];
  }
  return undefined;
}

/** The end of the note, as a point: an unclosed comment runs here. */
export function endPoint(source: string): {
  line: number;
  column: number;
  offset: number;
} {
  const lines = source.split("\n");
  return {
    line: lines.length,
    column: (lines[lines.length - 1]?.length ?? 0) + 1,
    offset: source.length,
  };
}

/** Shrink a container onto its last remaining child, after the comment has left it. */
function pullBack(node: ParentNode): void {
  const last = node.children[node.children.length - 1];
  if (node.position && last?.position?.end) {
    node.position.end = { ...last.position.end };
  }
}

/**
 * The ancestor chain down to the node holding a column-zero `comment`, deepest first.
 *
 * Returned as a PATH rather than just the holder, because lifting the comment shortens every
 * container above it: `> > quote` / `%%` has to shrink the inner quote and the outer one, and
 * pulling back only the holder leaves the outer span still covering a line it no longer owns
 * -- which `invariants.test.ts` would report as a child outside its parent.
 *
 * Searched from the END of each child list, since the comment this pass exists for is the
 * last thing in its container. A comment at index 0 is a different shape -- `- %%`, where the
 * marker is the item's own content -- and the caller declines it.
 */
function findColumnZeroComment(node: ParentNode): ParentNode[] | undefined {
  const children = node.children;
  if (!Array.isArray(children)) return undefined;

  for (let index = children.length - 1; index >= 0; index--) {
    const child = children[index] as Node;
    if (child.type === "comment" && child.position?.start?.column === 1) {
      return index > 0 ? [node] : undefined;
    }
    const deeper = findColumnZeroComment(child as unknown as ParentNode);
    if (deeper) return [node, ...deeper];
  }
  return undefined;
}

/**
 * A column-zero `%%` does not belong to the container above it.
 *
 * `- item` / `text` / `%%` and `> quote` / `%%` report `list`/`comment` and
 * `blockquote`/`comment` as two ROOT sections in Obsidian, and the comment runs to the end of
 * the note swallowing whatever follows. Our tokenizer leaves it a direct child of the
 * `listItem` or the `blockquote` -- the line is at column 0, so it continues neither -- with
 * its extent stopping at the container's own end and the trailing block surviving beside it.
 *
 * The rule is already measured for a sibling construct: `definition-trim.ts` records that a
 * nested definition does NOT absorb a column-0 bare `%%`, ten cases against zero. A root
 * `%%` already behaves correctly here, which is the shape this reproduces -- `%%` / blank /
 * `use[^1]` is one `comment` whose swallowed content hangs off it as CHILDREN.
 *
 * Keeping the swallowed content as children rather than deleting it is what makes this safe,
 * and that is measured rather than assumed. `score.mts` scored two candidates over all 6,818
 * referee documents:
 *
 *     container-comment-swallows        better 0  worse 10   net -8
 *     container-comment-swallows-defs   better 0  worse  0    NOT ADJUDICABLE
 *
 * The first drops every fact below the swallowing `%%` and loses ten documents, in every one
 * of which the DEFINITIONS are identical -- the entire loss is references Obsidian still
 * indexes below an unclosed opener. The second drops only definitions and touches NOTHING: in
 * 6,818 documents there is not one where this rule changes which definitions exist.
 *
 * So this family is SECTION GEOMETRY ONLY, invisible to the referee's oracle by construction,
 * the same way four of the `UPSTREAM.md` defects are. It is gated on `compose.mts` improving
 * while the referee and the corpus hold STILL, and nothing here may drop a reference. Setting
 * the span and clearing `children` for `commentParseTransform` to refill -- the pattern
 * `comment-quote-extent.ts` already uses -- keeps every reference in the tree.
 */
function liftContainerComment(tree: Root, source: string): void {
  if (source === "") return;

  for (let index = tree.children.length - 1; index >= 0; index--) {
    const container = tree.children[index];
    if (!container || !CONTAINERS.has(container.type)) continue;

    // Searched to any DEPTH, not just the container's own children. `> > quote` / `%%` and
    // `- - item` / `%%` put the comment in the INNER container, so a one-level lookup -- a
    // quote's own children, or a list's last item -- finds nothing and the comment stays
    // buried. `compose.mts --nested` found five such shapes across both marker types, and
    // every ancestor on the way down has to shrink, not just the one holding it.
    const path = findColumnZeroComment(container as unknown as ParentNode);
    if (!path) continue;

    const host = path[path.length - 1]!;
    const at = host.children.findIndex(
      (child) =>
        (child as Node).type === "comment" &&
        (child as Node).position?.start?.column === 1,
    );
    if (at <= 0) continue;

    const comment = host.children[at] as unknown as Comment;
    const from = comment.position?.start?.offset;
    if (from === undefined) continue;

    // ONLY an unclosed opener, tested BEFORE any surgery. A closed `%%...%%` region is
    // already `commentRegionTransform`'s job, and lifting it first is what stops that pass
    // working: `rebuild` locates the region's host with `from < start && to > start`, so it
    // needs a root child STRICTLY CONTAINING the opener. Lifting the comment to a root
    // sibling starting exactly AT the region start, and shrinking the container off it,
    // leaves no such child and the region is never rebuilt -- which turns
    // `> q` / `%%` / `[^1]: def` / `%%` from a buried definition into a live one and loses
    // the reference Obsidian indexes at its label. That is the commented-definition rule,
    // worth +123 documents, so the ordering here is load-bearing rather than tidy.
    if (source.slice(from + MARKER.length).includes(MARKER)) continue;

    host.children.splice(at);
    // ...and every ancestor drops what follows its child on the path, which the comment now
    // swallows too: `- [^a]:a` / `%%` / `··a` held the comment in the definition and `a` in the
    // item, so `a` was both the item's paragraph and the comment's body (442 `pool` census
    // seeds, siblings overlapping).
    for (let depth = 0; depth < path.length - 1; depth++) {
      const ancestor = path[depth]!;
      const onPath = ancestor.children.indexOf(path[depth + 1] as never);
      if (onPath !== -1) ancestor.children.splice(onPath + 1);
    }
    // Deepest first, so each ancestor shrinks onto a child that has already shrunk.
    for (const ancestor of [...path].reverse()) pullBack(ancestor);
    tree.children.splice(index + 1, 0, comment as unknown as RootContent);

    comment.value = source.slice(from + MARKER.length);
    if (comment.position) comment.position.end = endPoint(source);
    delete (comment as { children?: unknown }).children;
    tree.children.splice(index + 2);
  }
}
