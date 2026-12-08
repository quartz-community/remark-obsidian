---
"@quartz-community/remark-obsidian": patch
---

Under `strict`, a `$$` on the last line of a quote or list item, after a formula opened with `$` above it, now ends where Obsidian ends it.

- The `$$` closes the formula with its first `$` when the next line is one that would end the quote or item: a list item, a heading, a thematic break, a fence, HTML, `%%`, `$$`, or an indented line. `>$` / `>$$` / `-` holds an empty formula. Before a line that continues it (`a`, `2. a`, a table row), the `$$` still makes a block.
- A lazy line above no longer stops that closing unless the lazy line itself would end the quote: `>$` / `a` / `>$$` holds `a`.
- A `$$` whose first `$` cannot close stays a block. So does one that, once read as text, would no longer end its quote. Both used to leave a formula holding `$$`, which formatting could not write back.
