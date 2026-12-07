---
"@quartz-community/remark-obsidian": patch
---

Under `legacy`, whitespace opening emphasis before a tag is kept where the emphasis is the first child of other attention (`*****_* #a*_`) or is written with `_` at a line start (`**b` / `_⇥#b_**`). It was dropped there as if `* ` would start a list item, which changed the tree on formatting.
