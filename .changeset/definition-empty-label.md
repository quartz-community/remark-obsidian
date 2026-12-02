---
"@quartz-community/remark-obsidian": patch
---

`strict` carries a footnote definition over a line opening with an empty label (`[]:`, `[ ]:`, `[^]:`) as Obsidian does, where it ended the definition on the line above while its text ran on.
