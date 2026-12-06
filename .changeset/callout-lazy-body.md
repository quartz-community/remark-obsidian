---
"@quartz-community/remark-obsidian": patch
---

`strict`: a callout body that starts on a lazy line holding `>` (`>[!a]` over a line of four spaces and `> `) places that
`>` where it is. The body's start was found by stripping the line's quote markers, which on a lazy
line are text, so the paragraph started after it ended.
