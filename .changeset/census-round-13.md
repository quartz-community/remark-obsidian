---
"@quartz-community/remark-obsidian": patch
---

Formatting keeps more documents as they read (round 13 of the invariant census):

- An autolink's text is written raw, so `<#@a>` no longer comes back as text.
- A `$` before an escaped character keeps its escape when a later text in the paragraph holds a
  `$` (`$*` / ` $*` was written as one formula).
- `strict` with `bareFootnoteRefs`: a backtick after a label holding one is written `&#x60;`,
  which closes no code span, where no backtick follows in the paragraph.
- `strict`: an email read from behind an escaped `@` (`a\@a.e._a`) keeps the escape.
- `legacy`: an email after a character its address could take goes in angles (`\++@_.a`).
- `legacy`: a container ending in a callout title or a link definition, in a tight list item,
  takes a blank line before a paragraph, which was its lazy line.
- `legacy`: a line ending between emphasis and a tag is written raw, not `&#xA;`, also after
  emphasis ending in a space.
- `strict`: a callout opening its body with HTML that cannot interrupt a paragraph (`<a>`) keeps
  the blank `>` line after its marker; a callout with no title, in a tight list item, takes a
  blank line before a paragraph under it.
- `strict`: a `$$` ending a task box's line opens display math inside the item, as Obsidian and
  `legacy` read it (`- [x] $$` / `  $$` holds an empty formula), where GFM's box left it
  paragraph text.
