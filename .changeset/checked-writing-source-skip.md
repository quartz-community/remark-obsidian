---
"@quartz-community/remark-obsidian": patch
---

Formatting text that is already formatted no longer pays for checked writing's re-read: when the
writer gives back the text the tree was parsed from, its reading is the tree being written. A
second format of the corpus now costs what the plain writer's does (`legacy` 6.2 s -> 3.8 s,
`strict` 16.8 s -> 9.0 s). Output is byte-identical.
