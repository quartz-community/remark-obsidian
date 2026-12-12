---
"@quartz-community/remark-obsidian": patch
---

Wikilinks follow two more of Obsidian's target rules, under both presets. A body that opens with `|` has no alias, so every `|` in it belongs to the target: `[[||b]]` links to `||b`, and `[[|a#b|c]]` links to `|a` under the heading `b|c`. A heading with no path before it keeps its leading whitespace: `[[# h]]` links to the heading ` h`, still displayed as `h`.
