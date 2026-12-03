---
"@quartz-community/remark-obsidian": patch
---

Formatting keeps inline footnotes and their brackets: under `strict` a `[` straight before one is written `&#91;` (`[` then `^[a ]` read back as a dissolved footnote call), and brackets inside a code span are counted as each preset's reader counts them (`strict`'s inline footnote and `legacy`'s link text count them; `legacy`'s inline footnote does not), so content around code is balanced too. Under `strict` a `$` formula opening with a digit keeps its line endings (`$1$` is text), and a quote opening with a quote that opens an empty list item, under a paragraph, starts on an empty `>` line.
