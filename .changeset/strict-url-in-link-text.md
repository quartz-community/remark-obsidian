---
"@quartz-community/remark-obsidian": patch
---

Formatting under `strict` keeps a web address inside a link's text in angle brackets, such as `[*<https://e.test>*, l](u)`. It was written bare, which no longer reads as an address there.
