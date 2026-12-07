---
"@quartz-community/remark-obsidian": patch
---

Checked writing can spell a strikethrough with one `~` on each side (`strict`) and a code span with a wider fence. A bare footnote label holding `~~` or backticks paired with the strikethrough or code after it once written as upstream spells them: `[^~~]~]~` came back without its reference.
