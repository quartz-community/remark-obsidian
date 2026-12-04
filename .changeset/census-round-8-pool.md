---
"@quartz-community/remark-obsidian": patch
---

Formatting keeps more documents as written, from the first census of the `pool` seed space: an email literal with `_` in its domain (`a@a._a`, `strict`), a wikilink target ending in a backslash before its alias (`[[\\|a]]`), and a `%%` comment in a definition written on a callout's title line. Under `strict`, a paragraph an empty definition takes lazily (`[^a]: ` / `a`) is that definition's, so a label below it starts a definition of its own; a lazy line under a definition on a callout's title line stays the callout's; a frontmatter opener with trailing whitespace opens nothing under `\r\n` line endings either, and four more passes follow `\r` and `\r\n` line endings (a comment folded into a definition, a fence after indented code, a `$$` opener under a definition, a definition ended at a label).
