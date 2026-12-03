---
"@quartz-community/remark-obsidian": patch
---

Under `strict`, a tab before a closing `$` blocks it as a space does, as in Obsidian: `x $a⇥$ y` and `$` over `⇥$` are text, while `x $a⇥b$ y` stays math. The columns a list item's indent leaves of a tab do not block it (`+ $a` over `⇥$` is math, as in Obsidian).
