import { describe, expect, it } from "vitest";
import type { Node, Parent } from "unist";
import { visit as stockVisit } from "unist-util-visit";
import {
  CONTINUE,
  EXIT,
  SKIP,
  visitParents as stockVisitParents,
} from "unist-util-visit-parents";
import { visit, visitParents } from "../src/lib/visit.js";

/**
 * `src/lib/visit.ts` walks trees itself rather than through `unist-util-visit-parents`, whose
 * per-node bookkeeping was most of `strict`'s time. The corpus cannot hold it to the stock
 * walk's results: a walk that ignored every returned index changed none of 93,225 tree and
 * format fingerprints, since the passes' indices only skip nodes they would visit harmlessly.
 * So this compares the two on generated trees, with visitors that return every kind of result
 * and splice their parent, by the sequence of calls each makes and the tree each leaves.
 */

function random(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
}

const TYPES = ["a", "b", "c"];

function tree(next: () => number, depth = 0): Node {
  const type = TYPES[Math.floor(next() * TYPES.length)]!;
  if (depth > 3 || next() < 0.3) return { type, value: String(next()) } as Node;
  const children: Node[] = [];
  const count = Math.floor(next() * 5);
  for (let index = 0; index < count; index++)
    children.push(tree(next, depth + 1));
  return { type, children } as Parent;
}

/** A visitor's decision for a node, drawn from the seed and the node's place in the walk. */
function decide(
  next: () => number,
  parent: Parent | undefined,
  index: number | undefined,
) {
  const roll = next();
  if (roll < 0.03) return EXIT;
  if (roll < 0.15) return SKIP;
  if (roll < 0.2) return CONTINUE;
  if (roll < 0.25 && parent && index !== undefined) {
    // Remove this node and go on from where the next one now sits.
    parent.children.splice(index, 1);
    return index;
  }
  if (roll < 0.3 && parent && index !== undefined) {
    // Insert a leaf after this node and step over it.
    parent.children.splice(index + 1, 0, { type: "z", value: "ins" } as Node);
    return [SKIP, index + 2] as const;
  }
  if (roll < 0.33 && parent && index !== undefined) {
    // Jump back, at most once per node, so the walk ends.
    return Math.max(0, index - 1);
  }
  return undefined;
}

function run(
  walker: "ours" | "stock",
  kind: "visit" | "parents",
  seed: number,
  test: unknown,
  reverse: boolean,
): string {
  const root = tree(random(seed));
  const next = random(seed * 7 + 1);
  const log: string[] = [];
  const jumped = new WeakSet<Node>();
  const act = (
    node: Node,
    index: number | undefined,
    parent: Parent | undefined,
  ) => {
    log.push(`${node.type}@${index}<${parent?.type ?? "-"}`);
    const decision = decide(next, parent, index);
    if (typeof decision === "number" && decision < (index ?? 0)) {
      if (jumped.has(node)) return undefined;
      jumped.add(node);
    }
    return decision as never;
  };
  if (kind === "visit") {
    const fn = walker === "ours" ? visit : stockVisit;
    (fn as (...args: unknown[]) => void)(
      root,
      ...(test === undefined ? [] : [test]),
      (node: Node, index: number | undefined, parent: Parent | undefined) =>
        act(node, index, parent),
      reverse,
    );
  } else {
    const fn = walker === "ours" ? visitParents : stockVisitParents;
    (fn as (...args: unknown[]) => void)(
      root,
      ...(test === undefined ? [] : [test]),
      (node: Node, ancestors: Parent[]) => {
        const parent = ancestors[ancestors.length - 1];
        log.push(ancestors.map((a) => a.type).join("/"));
        return act(node, parent?.children.indexOf(node), parent);
      },
      reverse,
    );
  }
  return `${log.join(" ")}\n${JSON.stringify(root)}`;
}

describe("the package's tree walk", () => {
  const tests: unknown[] = [
    undefined,
    "b",
    ["a", "c"],
    (node: Node) => node.type !== "a",
  ];
  for (const kind of ["visit", "parents"] as const) {
    it(`gives stock ${kind === "visit" ? "visit" : "visitParents"}'s calls and trees`, () => {
      let compared = 0;
      for (let seed = 1; seed <= 1500; seed++) {
        for (const test of tests) {
          for (const reverse of [false, true]) {
            expect(run("ours", kind, seed, test, reverse)).toBe(
              run("stock", kind, seed, test, reverse),
            );
            compared += 1;
          }
        }
      }
      expect(compared).toBe(12_000);
    });
  }

  it("keeps the ancestor list it hands a visitor", () => {
    const root = tree(random(42));
    const kept = (walk: typeof visitParents) => {
      const lists: string[] = [];
      const held: Parent[][] = [];
      walk(root, (_node: Node, ancestors: Parent[]) => {
        held.push(ancestors);
      });
      for (const list of held) lists.push(list.map((a) => a.type).join("/"));
      return lists.join(" ");
    };
    expect(kept(visitParents)).toBe(kept(stockVisitParents));
  });
});
