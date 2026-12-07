---
"@quartz-community/remark-obsidian": patch
---

Checked writing can write a quote's lines lazily, without their `>` markers. Under `strict`, a callout title whose highlight closes on a lazy `===` line (`>[!a] ==.` / `^` / `===`) holds those lines, and written with `> ` on each the title ended at its first line and the highlight broke.
