---
"@quartz-community/remark-obsidian": patch
---

Under `strict`, a callout title no longer keeps a lazy line below it whose text opens with `>` (`> [!a] x` / `    >>`), or one after a construct crossing the line end, so formatting such a callout keeps its tree.
