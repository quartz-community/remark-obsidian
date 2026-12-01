---
"@quartz-community/remark-obsidian": patch
---

`strict` keeps `[ ] x` as text in the paragraph after an empty list item (`-` / `[ ] x`). GFM's tokenizer marks that paragraph as the item's first content, so stock `remark-parse` with `remark-gfm` throws on it under the `development` condition and otherwise drops the box's characters, setting `checked` on the root.
