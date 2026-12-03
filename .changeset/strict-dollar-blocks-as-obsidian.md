---
"@quartz-community/remark-obsidian": patch
---

`strict` reads `$` and `$$` as Obsidian does in more places, each asked of the live app. A `$$` on its container's last line holds no block whatever follows it on the line (`$` over `$$a` closes the formula and leaves `$a`), and still closes a single-dollar formula opened above it (`$` over `··$$` holds a line ending, two spaces and `$`). Anywhere a line follows, a lazy one included, `$$a` in a quote or list item opens a block, where it was read as text. The columns a list item's indent leaves of a tab are no part of a formula's value. Math blocks, and the reading pass's line mapping, count `\r` and `\r\n` as line endings, so a `\r` document's block no longer holds its prefixes and closing fence. Formatting keeps the `$` that pairs with a footnote label's own `$` under `bareFootnoteRefs` (`[^$[]$$a$`).
