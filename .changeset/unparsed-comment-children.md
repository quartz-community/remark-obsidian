---
"@quartz-community/remark-obsidian": patch
---

Under `strict` with `parseComments: false`, a comment that takes the lines below it (an unclosed `%%` in a list item or quote) no longer keeps the blocks it took as children, which had put a list item inside a comment and a quote past its end.
