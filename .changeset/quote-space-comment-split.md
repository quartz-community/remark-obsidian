---
"@quartz-community/remark-obsidian": patch
---

Under `strict`, a quote line written without the space after `>` no longer splits the quote when it opens a comment: `> x` / `>%%` / `a%%a` is one quote, and `> [!a]` / `>%%` / `a%%a` one callout holding the comment (it had left an empty quote whose span ended before it started).
