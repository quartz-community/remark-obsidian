---
"@quartz-community/remark-obsidian": patch
---

Under `strict`, a callout title no longer keeps a lazy line when a hard break follows it further down (`>[!a] x` / `a··` / `b`), so formatting such a callout keeps its tree and words.
