---
"@quartz-community/remark-obsidian": patch
---

Formatting under `strict` keeps a tag whole when bold, italics or strikethrough holding a bare web address follows it and a no-break space (or any other Unicode whitespace) or inline HTML comes after. The writer had put the address in angle brackets and encoded the tag's last letter, so `#a/b` read back as `#a/`, in table cells and setext headings too.
