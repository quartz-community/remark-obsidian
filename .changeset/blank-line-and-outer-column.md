---
"@quartz-community/remark-obsidian": patch
---

Formatting under `legacy` keeps an HTML block after a nested list in the outer list item. Written straight after the nested item, the HTML joined its paragraph, and after a blank line at the written indent it joined the nested item. The checked writer now also tries a blank line with the following line moved back to the outer item's column. Only output that would otherwise read back differently changes.
