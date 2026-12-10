---
"@quartz-community/remark-obsidian": patch
---

The checked writer no longer turns a repair away by reading the region around the difference
alone where the note defines a link or footnote label outside that region. Read alone, a
reference to such a label is text, so a correct respelling looked wrong.
