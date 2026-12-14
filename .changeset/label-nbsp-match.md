---
"@quartz-community/remark-obsidian": patch
---

Under `legacy`, a link reference's label matches its definition with any whitespace collapsed, a no-break space included, as remark-parse 8 and Obsidian match it: `[a⍽b]` (a no-break space) now names `[a b]`.
