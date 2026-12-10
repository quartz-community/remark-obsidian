---
"@quartz-community/remark-obsidian": patch
---

With `keepComments: false`, formatting keeps more of what a removed comment leaves. The empty
comment that holds two nodes apart is now also tried near the first difference when the
region is full of backticks or brackets: a callout whose title was left `~~~~~` over code
fences came back with a fence on its title line. And a literal backslash before a space is
no longer escaped when more text follows, so `\ %%%%a%%%%#a` keeps its tag.
