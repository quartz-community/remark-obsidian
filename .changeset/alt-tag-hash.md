---
"@quartz-community/remark-obsidian": patch
---

Formatting escapes a `#` in an image's alt text that would read back as a tag. Under `strict`, an alt such as `![[#t]` came back as `![[t]`.
