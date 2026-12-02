---
"@quartz-community/remark-obsidian": patch
---

Under `strict`, a callout marker with a construct straight after it (`>[!a]^[x]`, `>[!a]**b**`, `>[!a][[w]]`) is a plain quote, as Obsidian reads it and as `>[!a]x` already was.
