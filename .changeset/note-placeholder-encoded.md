---
"@quartz-community/remark-obsidian": patch
---

Formatting no longer writes `&#xE01A;` into an inline footnote whose emphasis ends in punctuation
straight before a wikilink (`^[*_*[[w]]]`); the wikilink is kept.
