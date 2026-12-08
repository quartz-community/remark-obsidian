---
"@quartz-community/remark-obsidian": patch
---

Formatting keeps a block at an outer list item's column with `mdast-util-to-markdown` 2.2.1 and
later too. Those releases write the blank line before the block themselves, and the checked
writer now also tries moving the block alone.
