---
"@quartz-community/remark-obsidian": patch
---

Under `strict`, documents with `\r\n` line endings read like their `\n` versions in three more places: the line ending before a comment folded into a footnote definition, the line ending after a task box (`- [ ]` / ` a` opened its item with a stray line break), and a bare footnote label after a task box, which now keeps its raw spelling (`[^1\]` names `1\`) and its position.
