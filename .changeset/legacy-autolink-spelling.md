---
"@quartz-community/remark-obsidian": patch
---

Under `legacy`, formatting writes a `<...>` link the way remark-parse 8 reads one, so `<mailto:@a>` and `<<://>` stay links, and escapes a text `<` that would open one (`[<:@a>]`).
