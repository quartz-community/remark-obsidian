---
"@quartz-community/remark-obsidian": patch
---

Under `legacy`, a `$$` formula inside a paragraph now closes at the first `$$` that follows an even number of backslashes, as Obsidian reads it: `$$\\$$$!` holds `\\` and leaves the text `$!`. It used to treat any backslash before the closer as escaping it, and ran on to a later `$$`.
