---
"@quartz-community/remark-obsidian": patch
---

Under `strict`, a web address opening emphasis is written bare only where GFM's literal reads it back: its domain must open with a letter or digit. `*<http://-.a>*` came back as text.
