---
"@quartz-community/remark-obsidian": patch
---

`strict` reads more documents the same with `\r\n` and `\r` line endings as with `\n`: comments in quotes and list items and a comment closer's tail, nested footnote labels, lazily split definitions, `bareFootnoteRefs` labels (which no longer cross a `\r`, and keep their positions), a display formula opened mid-line in a list item, blank code lines in a definition, a `%%` line ending a quote it follows lazily, and an unclosed comment in a definition ending at a blank line. Line counting and line starts in those passes now follow micromark's line endings.
