---
"@quartz-community/remark-obsidian": patch
---

Under `strict`, link references stay consistent with the definitions they can see. A definition taken into a comment defines nothing, so a reference micromark had linked to it is text again (with `bareFootnoteRefs`, a `[^x]` is a footnote reference); with `bareFootnoteRefs`, a `[^x]` matching a link definition of `^x` from a comment's tail stays text, as `[foo]` does there; and a second label split by a comment on the same paragraph (`[^%%%%]` / `[^_a_]`) is a reference too. A shortcut reference whose text the writer escapes is written with its raw label, not as a full reference.
