---
"@quartz-community/remark-obsidian": minor
---

Formatting checks its own output. The writer reads what it wrote and, where that does not read
back as the tree it was given, respells one or two punctuation characters, or makes an edit at
line level (a blank line, an indent, `&#x20;` opening a line), until it does. Output that already
reads back right is unchanged, so no document that formatted correctly formats differently.

On by default, as the new `checkedWriting` option; turn it off for the plain writer. It costs one
extra read per format (about 1.8x the plain writer's time on the parity corpus), plus a search
only where the plain output fails, bounded in candidates and in characters re-read, so a long note
costs at most a few extra reads. Over the census's 11,438 minimal forms, failing pairs go from
1,236 to 703.
