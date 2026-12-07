---
"@quartz-community/remark-obsidian": patch
---

Under `strict`, a shortcut or collapsed link reference whose label holds an escape is written with the label as spelled. `[bar\\⇥]` under `[bar\\]: a` was written in full with its decoded label, which names nothing, and came back as text.
