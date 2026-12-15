---
"@quartz-community/remark-obsidian": patch
---

Formatting under `strict` keeps a tag whole before emphasis that holds a web address and is followed by strikethrough, as in `[ #tag*https://e.test/p*~~del~~`. The tag came back shortened by its last letter.
