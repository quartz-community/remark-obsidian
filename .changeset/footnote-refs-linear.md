---
"@quartz-community/remark-obsidian": patch
---

Faster parsing of a paragraph holding thousands of footnote references. Each reference used to
re-scan the text before it to find its line and column, and the line around it for a closed HTML
comment, so 20,000 references on one line took about 9 s under `strict`; they now take about 4.6 s.
What remains is micromark's own text resolution.
