---
"@quartz-community/remark-obsidian": patch
---

Under `strict`, a bare `$$` on a quote's last line that is shallower than the line above (`>>$` / `>$$`) closes the single-dollar formula above on its first `$`, as Obsidian reads it. It was read as text, so the formula was lost, or ran on to a later `$`.
