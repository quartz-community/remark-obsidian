---
"@quartz-community/remark-obsidian": patch
---

Under `strict`, adjacent text nodes are merged, as `mdast-util-from-markdown` leaves none. Passes that rebuild text around a reference they splice in left runs such as `$` then `~`, and the writer escapes each text on its own, so two spellings of the same tree wrote each other and formatting found no fixed point (`[^$$[]$~` with `bareFootnoteRefs`).
