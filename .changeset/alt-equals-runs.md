---
"@quartz-community/remark-obsidian": patch
---

Formatting keeps a run of `=` in an image's alt text as written. The writer dropped the escape on every second `=`, so an alt such as `====m===` read back with a highlight inside it.
