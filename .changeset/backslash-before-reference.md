---
"@quartz-community/remark-obsidian": patch
---

Formatting keeps a literal backslash before a character the writer encodes next to emphasis (`\a*#*` under `legacy`). The backslash used to escape the encoded character's `&`, adding text and a tag. An emphasis holding only a line break is no longer written as `*\&#xA;*`.
