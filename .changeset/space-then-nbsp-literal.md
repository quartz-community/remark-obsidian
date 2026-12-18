---
"@quartz-community/remark-obsidian": patch
---

Formatting under `strict` keeps a tag whole before bold or italics holding a bare web address when a space and then a no-break space follow at the end of a paragraph or table cell. The writer had treated the run as trailing whitespace it would encode, put the address in angle brackets, and encoded the tag's last letter.
