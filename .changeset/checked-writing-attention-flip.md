---
"@quartz-community/remark-obsidian": patch
---

Formatting keeps more runs of adjacent emphasis and strong. Where the written text does not read
back as the tree, checked writing now also tries the emphasis and strong nearby with their marker
preference turned round (`*` for `_`, `_` for `*`), one node and then two, so `**a**_]_**b**` is no
longer written `__a__*]***b**`. As before, output that already reads back right is unchanged.
