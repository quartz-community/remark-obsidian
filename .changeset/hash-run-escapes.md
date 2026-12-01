---
"@quartz-community/remark-obsidian": patch
---

Formatting escapes every `#` of a run that opens emphasis or a link's text (`*##-*`), and a `#` straight before a tag. Escaping only the first `#` let the rest of the run become a tag when read back.
