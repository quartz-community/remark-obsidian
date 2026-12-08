---
"@quartz-community/remark-obsidian": patch
---

Formatting an inline footnote nested in another keeps the inner note's escaped brackets escaped (`^[a ^[b\]] c]`); the outer note's bracket balancing had written them bare.
