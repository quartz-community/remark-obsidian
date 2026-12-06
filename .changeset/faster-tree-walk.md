---
"@quartz-community/remark-obsidian": patch
---

`strict` parses about a third faster: its passes walk the tree with the package's own walker
instead of `unist-util-visit-parents`, whose per-node bookkeeping was most of their time. On the
built package, the corpus and referee (10,315 documents) parse in 4.6 s instead of 7.2 s. Every
tree and formatted output is byte-identical.
