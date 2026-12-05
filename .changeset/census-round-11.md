---
"@quartz-community/remark-obsidian": patch
---

Round 11 of the census fixes, across the four seed spaces.

With `keepComments: false`, what a removed comment leaves is written so it reads back the same: a paragraph left opening with HTML that would start an HTML block is written behind `&#x20;` (`<a>%%%%` came back an HTML block); whitespace left opening or closing a paragraph or heading is dropped, and inside emphasis, strong, strikethrough or a highlight it moves outside (`%%%%` / `#a` lost its tag, `==%%%%⇥a==` its highlight); and under `strict` a callout title a removed comment empties no longer carries the comment's text as its `title`.
