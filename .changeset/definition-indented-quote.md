---
"@quartz-community/remark-obsidian": patch
---

`strict` keeps a footnote definition whole when its content is a quote indented four columns (`[^1]:` / `····> - x`, `[^1]:` / `⇥>* `). The definition ended on its first line while the quote ran on past it.
