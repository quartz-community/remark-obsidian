---
"@quartz-community/remark-obsidian": patch
---

Formatting under `strict` keeps a tag whole before emphasis, strong text, strikethrough or a highlight whose content is an email, a `www.` address, a web address after an open `[`, or an emoji under nested markers. Such content was written in a spelling that starts with punctuation, so the tag lost its last letter (`#tag*a@e.test*` came back with the tag `ta`). The checked writer now falls back to the note's own spelling of such a paragraph or callout title, and does so whether or not math is enabled.
