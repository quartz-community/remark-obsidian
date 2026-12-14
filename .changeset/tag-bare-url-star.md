---
"@quartz-community/remark-obsidian": patch
---

Formatting under `strict` keeps a tag whole before emphasis that opens with a web address holding a `*` in its path. A note such as `#a*https://e.test/p**em*` came back as the text `#a` followed by emphasis, the tag lost.
