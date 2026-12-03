---
"@quartz-community/remark-obsidian": patch
---

Formatting keeps more text as text and tags as tags. Under `legacy`, a no-break space opening a line before `-`, `:` or `|` is encoded and `: -|` keeps its escape, so a paragraph does not become a table; trailing whitespace closing emphasis before a line break and a tag or an `&` stays raw. A tag character after a tag is written as a reference (`#a&ap;`), an empty bracket pair before a tag keeps its escape (`[\]#a`), a `#` opening an inline footnote keeps its escape, and content ending in `#` keeps emphasis off `_`. A run of `%` before a `%%` in the same text is escaped in full (`%\%%a%%`), and under `strict` emphasis at the edge of emphasis written `*` takes `_`.
