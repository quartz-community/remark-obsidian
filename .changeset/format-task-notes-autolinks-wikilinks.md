---
"@quartz-community/remark-obsidian": patch
---

Formatting keeps four more shapes:

- under `strict`, a task box over an empty paragraph (`- [ ]` and a no-break space);
- under `strict`, an empty inline footnote after a text ending in `[` (`[^[ ]`);
- under `legacy`, a text `<` that remark-parse 8 would read as an autolink once its neighbours are escaped (`[<*://>]`, `[<<:@a>]`);
- a wikilink whose body starts with one `]` (`- [[ ] a]]`).
