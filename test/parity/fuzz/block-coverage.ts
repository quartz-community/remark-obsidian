import inspector from "node:inspector/promises";

import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import remarkStringify from "remark-stringify";
import { unified } from "unified";

import remarkObsidian from "../../../src/index.js";
import type { RemarkObsidianOptions } from "../../../src/index.js";
import { CONFIGS } from "./invariants.js";

/**
 * Which blocks of `src/` a document executes, from V8's precise block coverage.
 *
 * A seed space's character pairs (`coverage.ts`) say what it can write; this says what the
 * package does with it, which is what a coverage-guided search needs to tell a new document from
 * one more of the same. Each call runs the document through parse, transforms and the writer under
 * the four named configurations, then takes the coverage V8 counted since the last take (taking
 * resets the counters), keeping the `src/` ranges that ran.
 *
 * A key is a script, a function's start and a block range in the code as loaded, so keys compare
 * only within one process.
 */

const PROCESSORS = (
  ["legacy", "strict", "quartz-legacy", "quartz-strict"] as const
).map((name) =>
  unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkObsidian, CONFIGS[name] as RemarkObsidianOptions)
    .use(remarkStringify),
);

const SOURCE = /\/src\/(?!rp8\/vendor\/)/u;

export class BlockCoverage {
  private readonly session = new inspector.Session();

  async start(): Promise<void> {
    this.session.connect();
    await this.session.post("Profiler.enable");
    await this.session.post("Profiler.startPreciseCoverage", {
      callCount: true,
      detailed: true,
    });
  }

  /** The `src/` blocks the document runs, under every configuration. */
  async of(markdown: string): Promise<Set<string>> {
    await this.session.post("Profiler.takePreciseCoverage");
    for (const processor of PROCESSORS) {
      try {
        processor.processSync(markdown);
      } catch {
        // A throw is the invariants' business; what ran before it still counts.
      }
    }
    const { result } = await this.session.post("Profiler.takePreciseCoverage");
    const keys = new Set<string>();
    for (const script of result) {
      if (!SOURCE.test(script.url)) continue;
      for (const fn of script.functions) {
        const origin = fn.ranges[0]?.startOffset ?? 0;
        for (const range of fn.ranges) {
          if (range.count > 0) {
            keys.add(
              `${script.url}:${origin}:${range.startOffset}-${range.endOffset}`,
            );
          }
        }
      }
    }
    return keys;
  }
}
