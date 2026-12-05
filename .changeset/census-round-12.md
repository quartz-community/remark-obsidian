---
"@quartz-community/remark-obsidian": patch
---

Formatting keeps more documents as they were read (census round 12):

- `legacy`: a paragraph opening with `1.` or `1)` straight after a list is written with that
  `.` or `)` escaped, since remark-parse 8 takes it into the list's last item over the blank
  line between them.
- `legacy`: a `<` before emphasis, strikethrough, a highlight or an inline note that opens
  with an autolink is escaped.
- A list nested three deep straight after another list is no longer written as a thematic
  break (`- - -`).
- `legacy`: an empty last item before a block opening with whitespace keeps the space after
  its marker. A callout or footnote definition ending in an empty quote takes a blank line
  before the next paragraph in a tight item.
- `strict`: a comment's tail after its closer inside a footnote definition is read as blocks,
  as in a quote or list item. A comment after a definition ending in a paragraph takes a
  blank line in a tight item.
- `strict`: a block read off a callout's title line is placed in the source even when the
  title's text has no position of its own (GFM's literal autolinks).
- `strict` with `bareFootnoteRefs`: a label's unpaired `[` or `$` pairs past line breaks, and
  `$` behind any character. A formula over lines holding `$` that the writer would fence with
  `$$$` is written with a fence `strict` reads.
- A formula line that reads as a table's delimiter row is written four columns in, as one
  that would underline already was.
- `strict`: an email read from behind an escape (`\+@a.a._a`) keeps the escape, where bare
  micromark's tokenizer reads a shorter address or lets a tag start after it.
- With `keepComments: false`, a break a removed comment leaves ending a setext heading goes.
- `legacy`: a destination holding a no-break space or other non-ASCII whitespace is written in
  angles; a line ending in a setext heading's text is written as a character reference; a
  paragraph opening with `|` after a table in a tight item has that `|` escaped.
- A `%` ending a text straight before a comment is escaped.
- `strict` with `bareFootnoteRefs`: a label's unpaired `[` also pairs past tags, comments and
  autolinks, and behind a tab, `!` or `,`.
- A formula whose last line is `$` alone writes that line four columns in, where the closing
  `$` would otherwise make it a `$$` that opens a block.
- `strict`: a callout type is written with the escapes it was read with (`[!\_a_]`).
- A `$` before an escaped character keeps its escape where a formula follows past a line
  break, or where the `$` opens a text straight after a formula.
- `legacy`: a text `[^x]` before a tag keeps its caret escaped whatever the label holds, since
  with `bareFootnoteRefs` on the raw spelling is a reference.
- `strict`: a link definition or a table after a quote, list or callout ending in a paragraph,
  in a tight item, is no longer written as that paragraph's lazy text.
- `strict`: a text `[^x]` before a tag keeps its caret escaped too, where a definition of `x`
  would otherwise make it a reference (`bareFootnoteRefs` off).
- A text ending in a run of `=` straight before a highlight escapes the run, not only a single
  `=`.
- `strict`: display math after a task box (`1. [ ] $$` / `····$` / `···$$`) reads as one
  formula when its value holds `$`, as `legacy` reads it, where it was a paragraph; and it is
  written with `$$` fences when its value holds `$$`.
- `legacy`: a colon after a link reference opening a line is encoded when the label is defined
  too, so `[foo]: ` under `[foo]: /` stays text rather than becoming a second definition.
- `strict`: a callout whose type is spelled with an escape or a character reference
  (`> [!\[]`) places its title past the marker as spelled, so it no longer grows an empty title.
