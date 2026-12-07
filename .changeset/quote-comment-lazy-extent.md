---
"@quartz-community/remark-obsidian": patch
---

Under `strict`, a `%%` comment opened two or more quotes deep holds the blocks it swallows whole. A swallowed block could run past the comment's end (a paragraph over a lazy `=` line, an unclosed `$$`), and the comment was rebuilt only up to that end, so formatting dropped the rest of the block's text: `>>%%` / `>a` / `a` / `=` came back `> > %%` / `> > a%%`. With comments unparsed, the block ended after the comment holding it.
