---
"@quartz-community/remark-obsidian": patch
---

Formatting under `legacy` keeps the backslash ending a wikilink's or embed's target or alias inside link text, such as `![[i.png|100x200\]]` in `[...](u)`. The writer balanced the link text's brackets and took that `\]` for an escaped bracket, writing it bare. It now counts a wikilink's own brackets without rewriting them, as it already did inside an inline footnote.
