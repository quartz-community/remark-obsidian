---
"@quartz-community/remark-obsidian": patch
---

Under `strict`, an escaped `*` or `_` inside a highlight no longer counts as emphasis that closes across it: `**==a\*==**` is strong around a highlight of `a*`, where the highlight declined.
