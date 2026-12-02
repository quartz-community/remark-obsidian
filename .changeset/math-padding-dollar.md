---
"@quartz-community/remark-obsidian": patch
---

Formatting pads a `$$` formula holding a `$` whose ends both hold whitespace (`a$$  $  $$`), and writes a tab before a formula line's `$` as spaces, so the formula reads back as it was instead of losing its edge spaces or opening a math block.
