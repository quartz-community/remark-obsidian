---
"@quartz-community/remark-obsidian": patch
---

Formatting keeps more formulas, labels and items as they read. A one-line formula holding `$` is written in a spelling the preset's own reader reads back as that formula, the writer's first choice where it holds: `$$$\$$a$$` and `$\$\$$2$` under `legacy`, `$$$\$$2$$` under `strict` (whose tokenizer opens with two dollars at most, so the upstream writer's `$$$` fence was none), and an inline formula is no longer rewritten as display math. Under `bareFootnoteRefs`, a `[` after a label holding an unpaired `[` stays bare, as the source paired it (`[^[[][[[[]]]]`). Under `legacy`, a paragraph after a list or quote that ends in a paragraph, in a tight item, takes a blank line instead of becoming its lazy line.
