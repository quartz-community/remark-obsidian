---
"@quartz-community/remark-obsidian": patch
---

A wikilink's heading keeps an escaped `#` as written under both presets, as Obsidian does: `[[note#a\#b]]` links to the heading `a\#b`, where it used to link to `a#b`. The display still splits at every `#`, so it shows `note > a\ > b`.
