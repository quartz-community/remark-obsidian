---
"@quartz-community/remark-obsidian": patch
---

Formatting under `strict` keeps a tag before attention that opens with a literal `~` (`#aa*~*`): the tag's last letter is no longer written as a character reference, which cut the tag short, and the `~` stays bare, so the emphasis opens after the tag as it did in the source.
