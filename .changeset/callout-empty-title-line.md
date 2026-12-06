---
"@quartz-community/remark-obsidian": patch
---

Formatting keeps more callouts whose title is empty or holds HTML alone, as removing a comment
leaves them (`keepComments: false`). A table or a `$$` block below an empty title, and a quote,
list or HTML block written over several lines, now go below the title rather than on its line,
where they read back as title text or ended with the line. A title holding only HTML that would
open a block is written behind `&#x20;`.
