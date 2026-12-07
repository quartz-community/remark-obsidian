---
"@quartz-community/remark-obsidian": patch
---

Checked writing can write a formula between the fence it was read with, padded where it ends in a backslash. Under `strict`, `$$$\$$` / `$$a$` (a formula holding `$\$$` and a line ending) was written with a `$$$` fence, which `strict` never reads, and grew a `$` every format; under `legacy`, `$$ \\ $$$$$$` lost its second formula.
