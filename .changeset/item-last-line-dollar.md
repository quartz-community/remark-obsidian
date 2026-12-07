---
"@quartz-community/remark-obsidian": patch
---

Under `strict`, a bare `$$` on a list item's last line is text even when blank quote lines follow (`>2) $$` / `>    $$` / `>    $$` / `>` renders one formula and the text `$$`), as Obsidian reads it. It had opened a second, empty formula.
