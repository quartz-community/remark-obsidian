---
"@quartz-community/remark-obsidian": patch
---

Checked writing can write a formula between the fence it was read with. Under `strict`, `$$$\$$` / `$$a$` (a formula holding `$\$$` and a line ending) was written with a `$$$` fence, which `strict` never reads, and grew a `$` every format.
