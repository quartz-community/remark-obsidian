---
"@quartz-community/remark-obsidian": patch
---

Formatting under `legacy` writes a list item 4 wide when its footnote definition opens with a block other than a paragraph (`1. [^a]: > a` / `> a`), so remark-parse 8 keeps the block whole.
