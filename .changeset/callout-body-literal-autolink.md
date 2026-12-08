---
"@quartz-community/remark-obsidian": patch
---

Under `strict`, a callout body read from a lazy line holding a literal web address no longer gains a `>` (`>[!a] x` / `    >http://.p`), and its text is placed at its own characters.
