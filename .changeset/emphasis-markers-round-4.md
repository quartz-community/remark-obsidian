---
"@quartz-community/remark-obsidian": patch
---

Formatting under `legacy` picks emphasis markers that read back as written: emphasis whose content ends in `_` stays on `*` before more attention (`*_*_a_`), emphasis around emphasis ending in `*` takes `*` outside (`*_**_*`), a strong that is emphasis's only child keeps `**` (`_**a*g***_`), emphasis inside one pinned to `*` takes `_` (`***u_a_***`), and an autolink holding `*` counts as verbatim (`_<a@*>_`). A `_` inside attention that touches a character other than an ASCII letter or digit keeps its escape (`_er\_語*_`).
