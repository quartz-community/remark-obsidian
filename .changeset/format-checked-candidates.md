---
"@quartz-community/remark-obsidian": patch
---

Checked writing tries more spellings before giving up: pairs of the escapes it added, a flip of emphasis markers with one respelling, a blank line removed, a whitespace line wider than the next line's indent (keeping a `legacy` list tight), and, where `positionedBreaks` is on, a hard break spelled with two spaces. Dropping a hard break's backslash is now tried only with `positionedBreaks`, where it reads as the same break.
