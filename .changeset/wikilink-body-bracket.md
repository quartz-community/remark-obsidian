---
"@quartz-community/remark-obsidian": patch
---

Formatting a wikilink whose target ends in `]` (`[[a] ]]`) keeps the space before its closer, so it no longer becomes a link to `a` and a stray `]`.
