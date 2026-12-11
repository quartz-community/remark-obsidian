---
"@quartz-community/remark-obsidian": patch
---

A wikilink target resolves as Obsidian resolves it before an alias. The whitespace ending the
part the alias follows is trimmed, so `[[a | b]]` links to `a` and `[[a#h | b]]` to the heading
`h`; the alias is kept as written. A target of whitespace alone is not split there: `[[ |y]]`
links to `|y`, as `[[|y]]` does. An empty target before an alias is now written `[[#|a]]`.
