---
"@quartz-community/remark-obsidian": patch
---

Formatting a wikilink with an empty target and an alias (`[[ |a]]`, `[[#|a]]`) keeps the space before `|`: written `[[|a]]`, it read back as a link to `|a`.
