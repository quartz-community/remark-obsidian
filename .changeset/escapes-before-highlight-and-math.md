---
"@quartz-community/remark-obsidian": patch
---

Formatting keeps two escapes the writer dropped: a text's last `=` before a highlight (`a\===a==` came back `a===a==`, a highlight of `=a`), and a `$` followed by another escape with a closer after it (`\$_$a$` came back `$\_$a$`, a formula).
