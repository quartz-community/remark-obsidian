---
"@quartz-community/remark-obsidian": patch
---

`strict`: an escaped `[` before an inline footnote (`\[^[x]`) is a `[` and the footnote, as `legacy` reads it. It was taken for a reference opener, which dropped the footnote, or with `bareFootnoteRefs` made a reference of `[x`. Formatting after a bare footnote label holding a backtick keeps the label's backtick unpaired: a code span after it is written with a fence of two or more, and backticks in the text after it as character references.
