---
"@quartz-community/remark-obsidian": patch
---

Formatting under `legacy` writes an autolink whose text holds an `&` naming no reference in angles, as remark-parse 8 reads it (`<#@&a>`), where the `#` was escaped into the link's text.
