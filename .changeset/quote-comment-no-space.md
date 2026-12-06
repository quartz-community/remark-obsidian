---
"@quartz-community/remark-obsidian": patch
---

`strict`: a `%%` comment opening on a quote line with no space after the `>` (`> x` / `>%%` /
`>a%%`) stays in that quote, as Obsidian and `legacy` read it. The rule that ends a container at
a comment opener on a lazy line measured the quote's width with the optional space after its
marker, so the `>%%` line read as lazy and the quote split in two.
