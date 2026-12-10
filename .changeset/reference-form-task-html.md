---
"@quartz-community/remark-obsidian": patch
---

Formatting keeps a shortcut or collapsed reference in its own form where its text holds markup or escapes: `![foo *bar*]` and `[Foo*bar\]]` were written as full references, `![foo bar][foo *bar*]`, which read back as another kind of reference. An edited text is still written in full. Under `legacy`, a task item whose HTML block opens with spaces keeps them after the box, so a block written below it stays inside the item.
