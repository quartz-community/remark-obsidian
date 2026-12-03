---
"@quartz-community/remark-obsidian": patch
---

Formatting keeps the escape on punctuation straight before a tag (`\^#a`, `[*a*]#a`), and under `legacy` a space opening emphasis before a tag (`a* #a*`), so the tag survives. Under `strict`, a tag chained straight after one that is text (`[#a#b`) is text too.
