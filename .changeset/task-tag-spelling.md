---
"@quartz-community/remark-obsidian": patch
---

Formatting a task item whose one-line text has a tag straight before bold, italics, strikethrough or a highlight now keeps the tag whole under `strict` when a sibling item follows. The source spelling the writer falls back to carried the item's own marker and box, so `- [ ]` was written over a sibling's `* ` and read back as two lists.
