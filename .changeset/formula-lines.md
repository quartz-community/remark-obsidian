---
"@quartz-community/remark-obsidian": patch
---

Formatting a formula over lines keeps it a formula: a line that would read as a setext underline is indented rather than joined to the line above (`$` / `=$`), a tab in a line's indent is written as four spaces (`>$` / `⇥>$`), and under `strict` a `$` formula whose value opens or closes with a space keeps the line endings it was read from.
