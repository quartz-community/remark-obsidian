---
"@quartz-community/remark-obsidian": patch
---

Formatting spells three more shapes right on its first try, so checked writing no longer has to
search for them: a `!` before a wikilink inside an inline footnote, a run of `=` before another
construct where a later `==` could close it, and, under `strict`, a blank line before a block that
cannot interrupt a paragraph in a tight list item.
