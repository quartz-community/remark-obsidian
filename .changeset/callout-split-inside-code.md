---
"@quartz-community/remark-obsidian": patch
---

Under `strict`, a fenced code block inside a callout no longer gains a `>` line. Under `> [!a]` / `> 2. ``` ` the list item is title text until the title gets its own line, so a fence closed early, and a `> >[!a]` line further down read as a nested callout. The blank line that callout's title then received landed inside the code block once the fences paired as written. A blank line inserted inside a code block, formula, HTML block or comment is now dropped.
