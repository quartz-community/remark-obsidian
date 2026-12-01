---
"@quartz-community/remark-obsidian": patch
---

`strict` reads an escaped or encoded box opening a list item (`- \[ ] x`, `- &#91; ] x`) as text, as GFM and Obsidian do. It was made a task, so a literal `[ ]` that formatting writes as `\[ ]` turned into a box on the next parse.
