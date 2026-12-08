---
"@quartz-community/remark-obsidian": patch
---

Formatting can write a code span that spans lines on one line, with each line ending written as a space, which CommonMark renders the same. Written over lines, the continuation lost the indent the source had, so a code span closing with three backticks at the start of a quoted line opened a fenced code block instead. Only output that would otherwise read back differently changes.
