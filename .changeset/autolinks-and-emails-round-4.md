---
"@quartz-community/remark-obsidian": patch
---

Formatting keeps autolinks as they read. Under `legacy`, a `<` left open before a link written in angles is escaped (`<]http://a.a` no longer becomes one link), an autolink holding an `&` that starts no reference is written in angles, and an email literal is written in angles where more text follows it. A bare email literal now needs GFM's own local part (letters, digits, `+-._`). Under `strict`, a URI autolink is written in angles as written, inside link text too (`[<aa:]>]()` kept its `]`) and with a digit in its scheme (`<a1:>`).
