---
"@quartz-community/remark-obsidian": patch
---

Under `strict`, a tab before a closing `$` blocks it as a space does, as in Obsidian: `x $a⇥$ y` and `$` over `⇥$` are text. The columns a list item's indent leaves of a tab stay out of the formula, so `+ $a` over `⇥$` holds `a` and a line ending, as Obsidian reads it, rather than two extra spaces that formatting could not keep.
