---
"@quartz-community/remark-obsidian": patch
---

Formatting under `strict` pads a `$$` formula over lines that holds a single `$` and ends in one to three columns of whitespace, as it already did for one holding no `$`. Unpadded, its closing `$$` sat three columns in on a line of its own, which opens a math block when a line follows it.
