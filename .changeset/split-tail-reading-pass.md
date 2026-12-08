---
"@quartz-community/remark-obsidian": patch
---

Under `strict`, a `[^]:x` line taken off a footnote definition after an empty quote stays text, as footnote rule 3 has it everywhere else; it had become a link definition of `^`.
