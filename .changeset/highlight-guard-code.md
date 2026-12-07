---
"@quartz-community/remark-obsidian": patch
---

Formatting leaves a code span inside a highlight as written. The guard that writes a `=` touching the highlight's closer as `&#x3D;` reached into code, where the reference is literal: ``==` ==`==`` came back holding the code ` &#x3D;=`.
