---
"@quartz-community/remark-obsidian": patch
---

Under `strict` with `bareFootnoteRefs`, a footnote label leaving a `$$` run open (`[^$$[[t]]$$]`) keeps the text's matching `$$` bare when formatted. It was escaped, so the label's run paired with a later `$$` and a formula after it read back as text.
