---
"@quartz-community/remark-obsidian": patch
---

Round 10 of the census fixes, from the `pool` seed space's clusters.

With `bareFootnoteRefs`, a text holding several bracket-label references reads all of them: `[^a[]]x[^a[]` kept its first as text under `strict`, where Obsidian and `legacy` read two references.

Under `strict`, a `$$` on the last line of a footnote definition inside a list item opens no math block, as Obsidian reads it (`1. [^a]: $` / `       $$` holds a formula); at the root a definition's `$$` is still a block.

Formatting under `legacy`: an ordered item whose first block holds HTML, code, a comment or math with an indented line is written four columns wide, since remark-parse 8 strips four columns there (`2) <a` / `    a>` lost a space); an empty last item before a paragraph opening with `1.` is written with a tab, which a space does not end; two quotes in a tight item are written apart.

Formatting under `strict`: inline HTML's indented continuation lines keep their indent, which micromark strips up to three columns of; a paragraph opening with HTML after a link definition is written joined to it and four columns in, as the definition's paragraph content (`[a]:a` / `<a>` became an HTML block).
