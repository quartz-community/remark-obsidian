---
"@quartz-community/remark-obsidian": patch
---

Formatting keeps an HTML block's leading indent inside a list item in two more shapes, without
falling back to the note's own spelling. When the block moves under an empty item marker, the
spaces after the marker can now be split between the item and the block. And a nested item can
be written wider, so a block of the outer item no longer reads as the inner item's.
