---
"@quartz-community/remark-obsidian": patch
---

`strict` ends a callout's title at its line when the title's formatting runs over two lazy lines
and the last of them is `===`, as it already did elsewhere: a highlight opened in the title no
longer reaches into the lines below.
