---
"@quartz-community/remark-obsidian": patch
---

Under `legacy`, an undefined image reference over lines inside a quote or list item, such as `> ![` / `> ]`, now reads back as text without the container's markers, as Obsidian shows it. The text had been rebuilt from the raw source, so it kept a `>` or a list indent from each later line.
