---
"@quartz-community/remark-obsidian": patch
---

`strict` ends a quoted paragraph where a comment opens one of its later lines, as it already did
outside a quote (`> x` / `> %%` / `> a%%·`), and also where a literal web address ends the line
before the comment (`http://e.test` / `%%` / `a%%·`).
