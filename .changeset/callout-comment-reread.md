---
"@quartz-community/remark-obsidian": patch
---

Under `strict`, a `%%` comment the callout pass re-reads (on a title line holding a block, or in a body read from lazy lines) is now hidden when rendered, and reads as the same lines read anywhere else. The re-read ran after the comment, task-box and math passes, so `> [!note] %%a` / `body` published `a`.
