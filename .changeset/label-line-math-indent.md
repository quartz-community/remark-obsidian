---
"@quartz-community/remark-obsidian": patch
---

Under `strict`, a `$$` block opened on a footnote definition's label line keeps the indentation of its lines past the definition's own four columns (`[^3]: $$` / `      a` holds `  a`), as Obsidian reads it. The label counted as the fence's indent, and formatting lost two spaces on every pass.
