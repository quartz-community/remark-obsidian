import { convert, type Test } from "unist-util-is";
import type { visit as stockVisit } from "unist-util-visit";
import type {
  visitParents as stockVisitParents,
  VisitorResult,
} from "unist-util-visit-parents";
import { CONTINUE, EXIT, SKIP } from "unist-util-visit-parents";
import type { Node, Parent } from "unist";

export { CONTINUE, EXIT, SKIP };

type AnyVisitor = (
  node: Node,
  index: number | undefined,
  parent: Parent | undefined,
) => VisitorResult;

type AnyParentsVisitor = (node: Node, ancestors: Parent[]) => VisitorResult;

type Result = readonly unknown[];

const EMPTY: Result = [];

function toResult(value: unknown): Result {
  if (Array.isArray(value)) return value;
  if (typeof value === "number") return [CONTINUE, value];
  return value === null || value === undefined ? EMPTY : [value];
}

/**
 * The walk both functions share, in `unist-util-visit-parents`' order and with its results:
 * a visitor may return `EXIT`, `SKIP`, `CONTINUE`, an index to go on from in the parent, or a
 * tuple of those, and children are read live, so a visitor may splice its parent.
 *
 * The stock walk spends most of its time on bookkeeping: per node it renames a closure
 * (`Object.defineProperty` with a coloured debug string), builds two closures, and copies the
 * ancestor list. With about thirty passes walking every `strict` tree, that was 5 of the 7.9 s
 * `strict` took on the corpus and referee.
 */
function walk(
  tree: Node,
  test: Test,
  reverse: boolean | null | undefined,
  enter: (
    node: Node,
    index: number | undefined,
    ancestors: Parent[],
  ) => unknown,
  keepAncestors: boolean,
): void {
  const is = convert(test);
  const step = reverse ? -1 : 1;

  const one = (
    node: Node,
    index: number | undefined,
    ancestors: Parent[],
  ): Result => {
    let result = EMPTY;
    if (!test || is(node, index, ancestors[ancestors.length - 1])) {
      result = toResult(enter(node, index, ancestors));
      if (result[0] === EXIT) return result;
    }

    const parent = node as Parent;
    if ("children" in node && parent.children && result[0] !== SKIP) {
      let offset = (reverse ? parent.children.length : -1) + step;
      // One list per parent, shared by its children, as the stock walk builds it: a visitor may
      // keep the list it was handed.
      const below = keepAncestors ? [...ancestors, parent] : [parent];
      while (offset > -1 && offset < parent.children.length) {
        const sub = one(parent.children[offset]!, offset, below);
        if (sub[0] === EXIT) return sub;
        offset = typeof sub[1] === "number" ? sub[1] : offset + step;
      }
    }
    return result;
  };

  one(tree, undefined, []);
}

/**
 * `unist-util-visit`'s `visit`, but linear in a node's siblings, and without the stock walk's
 * per-node bookkeeping (see `walk`).
 *
 * The stock function finds each visited node's index with `parent.children.indexOf(node)`, so a
 * paragraph of tens of thousands of inline nodes cost every pass that visits text a scan of the
 * paragraph per text: `"*a* ".repeat(32000)` spent about 0.5 s in each of ten passes. Here the
 * index is the one the walk reads the child at. The two agree whenever a node sits in its
 * parent's children once, which every tree this package builds holds.
 */
export const visit = function (
  tree: Node,
  testOrVisitor: Test | AnyVisitor,
  visitorOrReverse?: AnyVisitor | boolean | null,
  maybeReverse?: boolean | null,
): undefined {
  let test: Test;
  let visitor: AnyVisitor;
  let reverse: boolean | null | undefined;

  if (
    typeof testOrVisitor === "function" &&
    typeof visitorOrReverse !== "function"
  ) {
    test = undefined;
    visitor = testOrVisitor as AnyVisitor;
    reverse = visitorOrReverse;
  } else {
    test = testOrVisitor as Test;
    visitor = visitorOrReverse as AnyVisitor;
    reverse = maybeReverse;
  }

  walk(
    tree,
    test,
    reverse,
    (node, index, ancestors) =>
      visitor(node, index, ancestors[ancestors.length - 1]),
    false,
  );
} as typeof stockVisit;

/** `unist-util-visit-parents`' `visitParents`, on the same walk. */
export const visitParents = function (
  tree: Node,
  testOrVisitor: Test | AnyParentsVisitor,
  visitorOrReverse?: AnyParentsVisitor | boolean | null,
  maybeReverse?: boolean | null,
): undefined {
  let test: Test;
  let visitor: AnyParentsVisitor;
  let reverse: boolean | null | undefined;

  if (
    typeof testOrVisitor === "function" &&
    typeof visitorOrReverse !== "function"
  ) {
    test = undefined;
    visitor = testOrVisitor as AnyParentsVisitor;
    reverse = visitorOrReverse;
  } else {
    test = testOrVisitor as Test;
    visitor = visitorOrReverse as AnyParentsVisitor;
    reverse = maybeReverse;
  }

  walk(
    tree,
    test,
    reverse,
    (node, _index, ancestors) => visitor(node, ancestors),
    true,
  );
} as typeof stockVisitParents;
