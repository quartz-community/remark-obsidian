---
"@quartz-community/remark-obsidian": patch
---

Under `strict` with `bareFootnoteRefs`, a footnote reference whose label holds a literal URL (`[^http://e.test]`) is kept when formatting: GFM's link nodes inside the label are placed through a character reference beside it, a quoted list item's indent and `\r` line endings, so the reference is rejoined, and a text is no longer placed past the node after it (`[^http://e.test]` / `[$]` / `[$` put its `]` inside the formula).

Under `legacy`, an undefined `[^x]` straight before a tag is written with its label raw, as remark-parse 8 reads it (`[^\]#a` grew a backslash every format with `bareFootnoteRefs` off), and `\[^\]#a` keeps its escapes; whitespace closing emphasis before a line ending and a tag stays whitespace with `escapedLineBreaks` or with `positionedBreaks` off. Under `strict`, an item a removed comment empties is written apart from the paragraph above it (`keepComments: false`), and an HTML block in a footnote definition that closes on a lazy line keeps the lines after it as a paragraph of the definition (`[^1]:<!--` / `-->` / `->`), as Obsidian reads it.
