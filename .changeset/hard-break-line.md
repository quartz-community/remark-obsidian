---
"@quartz-community/remark-obsidian": patch
---

Formatting keeps a line holding only `\` (a hard break after a line ending). It was written as an empty line, which ended the paragraph under `legacy` and dropped the hard break under `strict`.
