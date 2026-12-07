---
"@quartz-community/remark-obsidian": patch
---

Checked writing can add a blank line inside a quote, spelled with the next line's `>` markers. The writer joins a quote's blocks tight, which made a list, a definition or a comment below a callout title or a list item read as part of it (`>>[!a]` / `>>` / `>>* [^1]:0.` lost the empty list in the definition).
