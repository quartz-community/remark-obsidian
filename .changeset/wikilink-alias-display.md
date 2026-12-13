---
"@quartz-community/remark-obsidian": patch
---

A wikilink's display text (`value`) no longer starts with the whitespace written after the `|`, under both presets, as Obsidian displays it: `[[note| shown]]` displays `shown`. The `alias` field keeps the alias as written.
