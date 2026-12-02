---
"@quartz-community/remark-obsidian": patch
---

Under `strict`, a `%%` comment at a quoted task item's own indent (`> * [x] a` / `>   %%`) stays inside the item; the item's width was measured past its box, so the comment's line read as lazy and split the quote in two.
