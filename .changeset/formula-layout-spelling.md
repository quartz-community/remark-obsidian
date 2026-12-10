---
"@quartz-community/remark-obsidian": patch
---

Under `legacy`, an email autolink whose text opens with `?` or `!` is now written in full
(`<mailto:...>`), since `<?` at a line's start opens an HTML block.
