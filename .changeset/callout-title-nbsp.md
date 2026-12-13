---
"@quartz-community/remark-obsidian": patch
---

Under `legacy`, a callout title now starts after any whitespace character following the marker, a no-break space included, as Obsidian reads it. `> [!note]` followed by a no-break space and `[^1]: def` now defines the footnote under an empty title, as `strict` already did.
