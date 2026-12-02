---
"@quartz-community/remark-obsidian": patch
---

Under `strict`, a footnote definition nested in another no longer takes the outer one's later blocks at four columns (`[^a]: [^b]: x` / blank / `    a` gives `a` to `[^a]`), as Obsidian reads it. micromark's footnote construct read the outer definition's indent as the inner one's.
