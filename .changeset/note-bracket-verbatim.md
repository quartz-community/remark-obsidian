---
"@quartz-community/remark-obsidian": patch
---

Formatting an inline footnote no longer rewrites the brackets inside a wikilink target or a
`%%` comment it holds. Balancing the note's brackets turned an escaped `]` there into a bare
one, which changed the target or the comment. A wikilink whose target opens with `]` and ends
in a backslash, inside an inline footnote, is written without a space before its closer again.
