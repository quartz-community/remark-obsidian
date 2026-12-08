---
"@quartz-community/remark-obsidian": patch
---

`strict` no longer hangs on a note where a literal email or URL follows an escape and a character
outside the Basic Multilingual Plane, such as an emoji (`👩<\+@r.e`). Placing the literal's text
searched forever.
