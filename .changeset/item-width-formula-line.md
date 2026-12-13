---
"@quartz-community/remark-obsidian": patch
---

Under `legacy`, formatting writes an ordered item four columns wide at once when its first paragraph holds a formula with a line opening a quote, a comment or `$$`. The writer indents that line itself, and the next format then widened the item, so formatting such a note twice gave two different results.
