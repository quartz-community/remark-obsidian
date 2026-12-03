---
"@quartz-community/remark-obsidian": patch
---

Formatting keeps more labels and tags as they read. Under `bareFootnoteRefs`, the first `$` or `[` in the text after a footnote label holding an unpaired one stays bare wherever it falls (`[^$[]a$$a$`, `[^[[]a[[[[]]]]`), not only straight after the label. Under `strict`, a tag before attention opening with `~~` keeps its last letter (`#aa*~~*`). Under `legacy`, whitespace opening strong or emphasis before a tag is kept, as remark-parse 8 reads it (`a **⇥#a**`, `a _ #a_`), except for emphasis at a line start, where `* ` would make a list item.
