---
"@quartz-community/remark-obsidian": patch
---

Under `strict`, a bare `$$` block in a nested quote keeps a lazy line that holds some of the quote's markers (`>>$$` / `>a` / `>b` is a block holding `a` and `b`), as Obsidian reads it. Such a line was read as a quote of its own, which ended the block.
