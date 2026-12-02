---
"@quartz-community/remark-obsidian": patch
---

Formatting pads an inline `$$` formula over lines where its closer would open a line (`a$$ a` / `····$$`), which read back as a math block, and where it starts and ends with whitespace, which lost a space at each end every format.
