---
"@quartz-community/remark-obsidian": patch
---

Under `strict` with `bareFootnoteRefs`, a footnote reference opener before an inline footnote (`[^[[a] | ![[_[[t]]_]]`) keeps what the inline footnote held after the label as parsed. It was rebuilt as plain text, so emphasis, wikilinks and other constructs there were lost, and formatting changed the words.
