---
"@quartz-community/remark-obsidian": patch
---

Under `strict`, text after a comment's closing `%%` inside a footnote definition is shown again when more of the definition follows. `[^3]: %%` / `    %%%%%%%%` / `    x` hid the trailing `%%`, where Obsidian closes the comment at the first `%%` and shows the rest. Text after a closer inside a quote, list item or footnote definition also takes the line below it as one paragraph, as it already did at the top level.
