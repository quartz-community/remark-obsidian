---
"@quartz-community/remark-obsidian": patch
---

Under `strict`, a callout title ends at its own line even when an escaped email or a similar literal follows on a lazy line below. The title used to keep the unprefixed lines, along with a highlight or formula opened on the title line and closed below: `> [!note] a ==x` / `y== b\@e.test` / `===` held a highlight in the title. Obsidian ends the title at its line, so `==x` stays text and the lines below are the callout's body.
