---
"@quartz-community/remark-obsidian": patch
---

Under `strict`, a comment split off with a definition that a container took lazily reads its closer's tail as blocks, as everywhere else: `>` / `[^a]:a` / `%%` / `%%a` ends the comment at its closer and shows `a`. A no-break space after a closer is text too, and no longer kept in the comment.
