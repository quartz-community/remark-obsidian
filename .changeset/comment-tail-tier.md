---
"@quartz-community/remark-obsidian": patch
---

Under `strict`, a comment opened in a closer's tail is read after a quote's lazy lines settle. `>%%` / `a` / `>>>>%%` / `>>>>%%%%a` hid its last line: before `a` took its `>`, the third line's `%%` read as an opener, so the fourth line's `%%%%a` looked like a closer with an opening tail. It is a paragraph, as `legacy` reads it.
