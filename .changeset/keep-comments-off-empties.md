---
"@quartz-community/remark-obsidian": patch
---

With `keepComments: false`, a paragraph, emphasis, strong, strikethrough or highlight that held only comments is removed along with them, under both presets, instead of being left empty (`%%x%%` alone on a line, `*%%x%%*`, `==%%x%%==`), which formatting could not write back. Under `strict`, a comment a callout title re-reads (`>[!a] %%a`) is removed too.
