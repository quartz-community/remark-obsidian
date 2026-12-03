---
"@quartz-community/remark-obsidian": patch
---

`strict` with `lineOffsets: false` no longer grows a `>` on every format of a `$$` block in a nested quote: the passes that strip container prefixes record the line table internally whatever the option says, and it is removed from the finished tree when the option is off. A footnote definition's lazy line after a block reads the same with `\r\n` and `\r` line endings as with `\n` (`[^2]:---` over `b`, as Obsidian reads it).
