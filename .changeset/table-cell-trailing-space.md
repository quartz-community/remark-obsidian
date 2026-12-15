---
"@quartz-community/remark-obsidian": patch
---

Formatting keeps whitespace at the end of a table cell. It was written as plain padding, which every reader trims, so a cell such as `|a&#x20;|` came back as `a`; it is now written as a character reference. This also lets a cell ending in whitespace hold nested emphasis such as `*_**g**_ *` under `legacy`, which formatting had turned into a different nesting.
