---
"@quartz-community/remark-obsidian": patch
---

Under `strict`, a footnote definition straight under a one-line callout title reads its content as it does elsewhere: `> [!a]` / `> [^a]: 0.` defines a list, as Obsidian does, where it defined the text `0.`.
