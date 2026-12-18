---
"@quartz-community/remark-obsidian": patch
---

Formatting under `strict` keeps the spaces of a `$$` formula over lines whose whitespace includes a no-break space. The writer counted the no-break space as whitespace and left the formula unpadded, so the reader trimmed a space from each end and the formula shrank with every format.
