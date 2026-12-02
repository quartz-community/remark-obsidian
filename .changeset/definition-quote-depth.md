---
"@quartz-community/remark-obsidian": patch
---

`strict` counts a footnote definition's quote depth as CommonMark does -- a nested `>` up to three spaces in, and quotes behind a list marker -- so a line at the definition's own depth no longer ends it on its first line (`>>  >[^a]:` / `>>>     a`).
