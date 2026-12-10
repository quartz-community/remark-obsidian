---
"@quartz-community/remark-obsidian": patch
---

`strict`: an escaped `[` before an inline footnote (`\[^[x]`) is a `[` and the footnote, as `legacy` reads it. It was taken for a reference opener, which dropped the footnote, or with `bareFootnoteRefs` made a reference of `[x`. Formatting also writes a code span over lines with a wider fence where a bare footnote label holding a backtick comes before it.
