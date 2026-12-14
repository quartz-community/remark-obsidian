---
"@quartz-community/remark-obsidian": patch
---

Formatting an inline footnote whose text holds a bracket pair before a footnote label, such as `^[[^1][^d][[%%[[]]]]%%]`, now settles. The writer left a `[` bare before the label's `^`, where backslashes count as text, so each format added more of them.
