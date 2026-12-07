---
"@quartz-community/remark-obsidian": patch
---

Under `strict`, a setext heading directly under a link reference definition starts on its own line (`[foo]: /url` / `bar` / `===` puts the heading at `bar`), as `legacy` and Obsidian place it. It started at the definition, so the two overlapped; stock `remark-parse` does the same, so this is a deliberate position difference from it on CommonMark spec example 215.
