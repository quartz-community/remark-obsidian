---
"@quartz-community/remark-obsidian": patch
---

Under `strict`, formatting keeps three more blocks apart in tight list items and callouts: a paragraph after a footnote definition (`>- [^a]:a` / `>` / `>   a`), a quote after a paragraph whose first line holds a list that cannot interrupt one (`1. a` / `   >` / `   >0.`), and such a list under a callout title (`>[!a]` / `>` / `>* 2)`).
