---
"@quartz-community/remark-obsidian": patch
---

Formatting under `legacy` writes an ordered item that opens with a list on its marker line 4 columns wide (`2.  * ```), so a fence or comment in the inner item keeps its closer. Only that item is widened; items inside it keep their indent.
