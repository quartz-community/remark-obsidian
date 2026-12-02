---
"@quartz-community/remark-obsidian": patch
---

`strict` places blocks right after a frontmatter fence when lines end in a carriage return (`---` / `\r-`), reads `---\r\n` / `-` as a thematic break and a list where it read a paragraph, closes a CRLF fence with a tail (`---[^2]: two`), and places a comment body in a quote or list item over lines ended by a bare `\r`. The repairs split lines on `\n` alone, where micromark also ends them at `\r` and `\r\n`.
