import { defaultHandlers } from "mdast-util-to-markdown";
import type { Options } from "mdast-util-to-markdown";
import type { Code } from "mdast";

/**
 * A fenced code block whose info string holds a backtick is written with tildes.
 *
 * A backtick fence's info string cannot hold a backtick, so the writer encoded it, `&#x60;`. That
 * reads back under `strict`, but remark-parse 8 decodes a later bare `&` as the last reference it
 * read: `~~~~ a`b &c` came back with `&c` turned into `` `c ``, and `&amp;` in the info string
 * went a step further every format (`legacy`, census forms). A tilde fence may hold any backtick,
 * as the source's did, so nothing is encoded.
 */
export function codeFenceToMarkdown(): Options {
  return {
    handlers: {
      code(node: Code, parent, state, info) {
        const infoString = `${node.lang ?? ""} ${node.meta ?? ""}`;
        if (!infoString.includes("`") || (state.options.fence ?? "`") !== "`") {
          return defaultHandlers.code(node, parent, state, info);
        }
        const previous = state.options.fence;
        state.options.fence = "~";
        try {
          return defaultHandlers.code(node, parent, state, info);
        } finally {
          state.options.fence = previous;
        }
      },
    },
  };
}
