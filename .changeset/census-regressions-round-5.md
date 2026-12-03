---
"@quartz-community/remark-obsidian": patch
---

Formatting writes a formula line that would open a quote, a `%%` comment or a `$$` block four columns in, so it stays part of the formula; under `strict` the closing role of a last-line `$$` is limited to the shapes Obsidian closes (not after a lazy line, nor with a line following), and a `[` before `^` after a footnote label keeps its escape.
