---
"@quartz-community/remark-obsidian": patch
---

A callout marker followed by a no-break space or another Unicode space, such as `> [!note]` and a no-break space before the title, now makes a callout under both presets, as Obsidian does. Under `strict`, a marker followed only by spaces or tabs now shows the callout's type as its title, as Obsidian does, where it used to show no title at all.
