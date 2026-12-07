---
"@quartz-community/remark-obsidian": patch
---

Under `strict`, a `%%` comment opening a later line of a paragraph and closing mid-line ends the paragraph, as Obsidian reads it: `x` / `%%` / `a%%a` is a paragraph, a comment and a paragraph (`x` and `a` render as two paragraphs), where `strict` read one paragraph holding the comment.
