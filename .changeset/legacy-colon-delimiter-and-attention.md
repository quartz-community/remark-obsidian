---
"@quartz-community/remark-obsidian": patch
---

Formatting keeps three more shapes:

- under `legacy`, a text line opening `:` then `|`, which remark-parse 8 reads as a table's delimiter row (`| a` / `:|`);
- under `legacy`, adjacent emphasis and strong (`*a*_*_`, `**#a**_a_`, `**_a_**_a_`);
- under `strict`, nested emphasis straight after a tag (`#aa***a***`), whose last letter was encoded out of the tag.
