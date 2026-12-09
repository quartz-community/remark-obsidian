---
"@quartz-community/remark-obsidian": patch
---

Formatting keeps a formula over lines whose reading depends on its layout, without falling back
to the note's whole source. The parse keeps the source lines of a paragraph holding such a
formula beside the tree, leaving the tree itself unchanged. The checked writer uses them where
its own spelling would read back differently, as long as the paragraph is unchanged. Layout here
means which lines were lazy, a tab's column, an ordered item's width, or a last-line `$$`. Under
`legacy`, an email autolink whose text opens with `?` or `!` is now written in full
(`<mailto:...>`), since `<?` at a line's start opens an HTML block.
