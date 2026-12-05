---
"@quartz-community/remark-obsidian": patch
---

Round 11 of the census fixes, across the four seed spaces.

With `keepComments: false`, what a removed comment leaves is written so it reads back the same: a paragraph left opening with HTML that would start an HTML block is written behind `&#x20;` (`<a>%%%%` came back an HTML block); whitespace left opening a paragraph or heading before a tag, or closing one after something other than HTML, is dropped, and inside emphasis, strong, strikethrough or a highlight it moves outside (`%%%%` / `#a` lost its tag, `==%%%%⇥a==` its highlight); and under `strict` a callout title a removed comment empties no longer carries the comment's text as its `title`.

Under `strict` with `customTaskChars` off, a task item over nothing is written `- [ ] &#x20;`: GFM's own box wants a character after it that is not whitespace, which a no-break space is not. Under `legacy` with `bareFootnoteRefs` off, an undefined `[^x]` before a tag whose label holds `_`, `*`, `$`, `<` or kin is written with its caret escaped (`[\^\_]#a`), where `[^\_]` read back as a call holding the backslash and grew one every format.

With `bareFootnoteRefs`, under `strict`: a footnote label holding an unpaired `[` pairs with the first `[` after it even inside emphasis, strikethrough or a highlight, or past a wikilink, so that `[` is written bare as the source had it (`[^[[]*[]*` lost its emphasis). With `escapedLineBreaks`, a hard break after a literal URL closing emphasis is written with two trailing spaces, since GFM's literal ran on over `*\`.

Under `legacy`, a wikilink path ending in whitespace keeps the `#` of its empty heading (`[[a #]]` links to `a `, and written `[[a ]]` it linked to `a`), and a last list item written on one line takes a tab after its marker before a paragraph opening with digits and `.` or `)`, which remark-parse 8 otherwise takes into the item.
