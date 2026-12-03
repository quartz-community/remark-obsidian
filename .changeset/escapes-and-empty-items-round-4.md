---
"@quartz-community/remark-obsidian": patch
---

Formatting under `legacy` escapes an `&` after a reference the writer itself spells (an encoded character next to emphasis or strikethrough, an encoded label colon), which remark-parse 8 would decode as that reference. An empty last bullet item keeps its space before a block that opens with a bullet character (`- ` over `---`), and a list or quote ending empty, or a definition ending in a paragraph, takes a blank line before the next block in a tight item. A wikilink path ending in a backslash keeps the `#` of its empty heading (`[[\#]]`), and a link reference's label is written as spelled when nothing in it was decoded (`[][` / `=]`).
