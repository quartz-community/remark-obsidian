---
"@quartz-community/remark-obsidian": patch
---

Formatting under `strict` keeps a tag whole before nested emphasis whose text opens with a character that is neither whitespace nor punctuation, such as a zero-width space. A note such as `#a/b***` + U+200B + `***` came back with the tag shortened to `#a/`.
