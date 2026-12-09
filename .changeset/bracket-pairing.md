---
"@quartz-community/remark-obsidian": patch
---

Formatting keeps three more bracket and label shapes without falling back to the note's own
spelling. Inside an inline footnote, a wikilink whose target ends in a backslash keeps a space
before its closer, so the note still closes. Where every line ending reads as a break, the checked
writer can drop every break's backslash at once. And every `$` in an image's alt text stays
escaped while `$` math is on.
