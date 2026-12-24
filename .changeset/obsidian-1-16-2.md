---
"@quartz-community/remark-obsidian": minor
---

Both presets now read Markdown as Obsidian 1.16.2 does, which changed three readings from 1.15:

- **A footnote reference nothing defines is a reference.** `see [^x]` holds a `footnoteReference` under `strict` too: `bareFootnoteRefs` is now on by default under both presets (it already was under `legacy`). Obsidian 1.16 renders it as a footnote marker labelled `x` and lists it in `metadataCache.footnoteRefs`. Pass `bareFootnoteRefs: false` for GFM's reading, which keeps `[^x]` as text.
- **Frontmatter closes only on a bare `---` line**, with nothing but spaces or tabs after it, and the block takes those. A `---x`, `----` or `--- | ---` line is more frontmatter, and with no bare closer the note has none: its first `---` is a thematic break. Before, a line starting with `---` closed it and the rest of that line was read as Markdown.
- **A table header indented one to three spaces is a piped table** under `legacy`, without the empty first cell it used to gain, and a footnote label under it is a definition. A piped table continues over a row indented four columns or by a tab, and over a row whose only `|` follows its indentation; a pipeless table's indented `|` line stays code. A row of a lone `|` (`·|` / `·|-`) holds one empty cell. `strict` reads tables by GFM, as before.
