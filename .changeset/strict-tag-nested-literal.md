---
"@quartz-community/remark-obsidian": patch
---

Formatting under `strict` keeps a tag whole before nested emphasis that opens with a bare web address, such as `#tag****https://e.test/p****`. The tag's last letter was written as a character reference, which made it a shorter tag.
