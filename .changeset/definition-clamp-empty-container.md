---
"@quartz-community/remark-obsidian": patch
---

Under `strict`, a footnote definition holding an empty quote is no longer cut short at a label line below it, which had left the quote outside the definition's span (`>>[^a]:a` / `[1]:a` / `>>⇥⇥>`).
