---
"@quartz-community/remark-obsidian": patch
---

`strict` no longer splits a quote's first line from the next when it opens with an escaped or encoded callout marker (`> \[!a]`, `> &#91;!a]`) or with a marker two spaces in (`>  [!a]`). None is a callout, so there was no title to give its own line.
