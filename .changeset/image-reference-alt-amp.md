---
"@quartz-community/remark-obsidian": patch
---

Formatting under `legacy` keeps an `&` in an image reference's alt text. An `&` after a line's leading spaces in a multi-line alt, as in ` ![a` / ` &[b]][1]`, came back as a space. Inline images already had this guard; image references now do too.
