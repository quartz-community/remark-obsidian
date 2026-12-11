---
"@quartz-community/remark-obsidian": patch
---

Formatting under `strict` keeps a tag written straight before bold or emphasis that opens with a web address, when `](` follows: `#t**https://e.test/p**](…` was written `#ta&#x67;…`, a different tag.
