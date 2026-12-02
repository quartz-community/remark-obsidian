---
"@quartz-community/remark-obsidian": patch
---

Under `strict`, a callout inside a list item or a footnote definition indented four columns (`10. a` / `    > [!a]`, `[^1]:` / `    > [!note] T`) is a callout, as Obsidian reads it: its marker column is measured from the quote's own `>`, not the line's start. Callouts over `\r` line endings also split their title from their body.
