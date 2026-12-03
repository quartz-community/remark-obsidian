---
"@quartz-community/remark-obsidian": patch
---

Footnote labels are written raw whether or not inline footnotes are on, so `[^\]:` no longer doubles its backslash every format with `inlineFootnotes: false`.
