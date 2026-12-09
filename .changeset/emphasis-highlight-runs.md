---
"@quartz-community/remark-obsidian": patch
---

Formatting keeps two more emphasis shapes without falling back to the note's own spelling. The
checked writer now tries dropping two of its own escapes together before it tries writing them as
references, so star runs split by escapes on two lines read back. And a `$` before an escaped
character keeps its escape when a formula follows later in the paragraph, even past a line break.
