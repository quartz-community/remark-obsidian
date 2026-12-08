---
"@quartz-community/remark-obsidian": patch
---

A fenced code block whose info string holds a backtick is written behind tildes, as it must have been written. Behind backticks the writer encoded it, and under `legacy` a later `&` in the info string then read as that encoded backtick.
