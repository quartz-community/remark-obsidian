---
"@quartz-community/remark-obsidian": patch
---

Formatting under `strict` keeps a tag whole before bold or italics holding a bare web address in two more cases: an address with no dot in its domain (`#/b*http://m*`), which GFM still reads as a link, and a one-line heading whose text only reads back as the source spelled it (`# #/b*http://e*;*`). Both had put the address in angle brackets and encoded the tag's last letter.
