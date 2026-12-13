---
"@quartz-community/remark-obsidian": patch
---

Under `strict` with `bareFootnoteRefs` and `inlineFootnotes`, a `[^` label whose closing `]` cuts through a wikilink keeps what follows as parsed, as `legacy` reads it: `[^[[[[|]]*em*]]` holds the emphasis rather than flattening it to text. Flattened, a bare web address there could be read as a link that grew every time the note was formatted.
