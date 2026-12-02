---
"@quartz-community/remark-obsidian": patch
---

Formatting under `legacy` writes a link definition's label as spelled, since remark-parse 8 takes the identifier from the raw label: `[[]: a` came back `[\[]: a`, which defines another label.
