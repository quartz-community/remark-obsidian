---
"@quartz-community/remark-obsidian": patch
---

Checked writing can drop a line's indent. An HTML block keeps its indent in its value, and written after a list that indent put it inside the list's last item (`-  a` / `  <div` came back with the HTML in the item). The block is now written without it, which renders the same.
