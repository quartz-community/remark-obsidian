---
"@quartz-community/remark-obsidian": patch
---

`strict`: a comment opened right after another one's closer hides what follows, as in
Obsidian. In `%%` / `%%%%` / `secret`, the second `%%` on the closing line opens a comment that
runs on over the lines below, through blank lines, until a closer or the end of its quote, list
item or footnote definition. `strict` read that `%%` on its own and showed `secret`, so a Quartz
site published text the author had hidden. A rest of line holding another `%`, or text before
the `%%`, opens nothing, as before.
