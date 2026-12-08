---
"@quartz-community/remark-obsidian": patch
---

Formatting a note that does not read back as written is about twice as fast in the worst cases:
checked writing reads each candidate's changed blocks on their own first, and reads the whole note
only for a candidate that passes.
