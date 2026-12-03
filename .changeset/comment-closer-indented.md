---
"@quartz-community/remark-obsidian": patch
---

Under `strict`, a `%%` comment closes at a closer behind indentation with text after it (`%%x` / `y` / ` %%a`), as Obsidian reads it, rather than opening a new comment there.
