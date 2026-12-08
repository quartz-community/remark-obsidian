---
"@quartz-community/remark-obsidian": patch
---

Checked writing also tries a run of one character's escapes with only its first few kept, which a bare footnote label inside link text needs (`[[^[[[[\]]]]]][[2]]]()`). Under `legacy`, an image's alt text writes a bare `&` after a character reference as `&#x26;`, which remark-parse 8 read as that reference.
