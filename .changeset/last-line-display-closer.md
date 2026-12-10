---
"@quartz-community/remark-obsidian": patch
---

`strict` reads a bare `$$` on its quote's, list item's or note's last line as Obsidian does: as text that closes the formula the paragraph opened, including a `$$` formula opened mid-line, which it closes as display math. `> x$$` / `> a$` / `> $$` now holds one display formula of `a$`, where it held an inline formula of `a` and an empty math block. A longer run there (`$$$`) closes the same way, and its other dollars stay text. Measured on 720 live probes (1.15.0), which `strict` now matches apart from line endings at a formula's edges.
