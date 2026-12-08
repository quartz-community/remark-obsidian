---
"@quartz-community/remark-obsidian": patch
---

With `keepComments: false`, formatting keeps apart what a removed comment left side by side (text against a tag, two code spans, a task box against inline HTML) by writing an empty comment, `%%%%`, between them, which reading removes again. `a%%%%#a` used to come back as `a#a`, which holds no tag.
