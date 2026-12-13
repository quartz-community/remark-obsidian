---
"@quartz-community/remark-obsidian": patch
---

Formatting writes a bare web address in a callout title bare, as in a paragraph. Written in angle brackets after a tag, it made the writer encode the tag's last letter: `> [!note] #a/b*https://e.test/p*` came back with the tag cut to `a/`.
