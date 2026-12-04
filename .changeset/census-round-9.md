---
"@quartz-community/remark-obsidian": patch
---

Under `strict` with `bareFootnoteRefs`, a footnote reference whose label holds a literal URL (`[^http://e.test]`) is kept when formatting: GFM's link nodes inside the label are placed through a character reference beside it, a quoted list item's indent and `\r` line endings, so the reference is rejoined, and a text is no longer placed past the node after it (`[^http://e.test]` / `[$]` / `[$` put its `]` inside the formula).

Under `legacy`, an undefined `[^x]` straight before a tag is written with its label raw, as remark-parse 8 reads it (`[^\]#a` grew a backslash every format with `bareFootnoteRefs` off), and `\[^\]#a` keeps its escapes; whitespace closing emphasis before a line ending and a tag stays whitespace with `escapedLineBreaks` or with `positionedBreaks` off. Under `strict`, an item a removed comment empties is written apart from the paragraph above it (`keepComments: false`), and an HTML block in a footnote definition that closes on a lazy line keeps the lines after it as a paragraph of the definition (`[^1]:<!--` / `-->` / `->`), as Obsidian reads it.

Under `strict`, a lazy line opening a `%%` comment under a comment two or more quotes deep ends the quote, as Obsidian (`legacy`) reads `> > %%` / `%%`, rather than closing the comment; and a `$$` a definition in a list item takes no longer cuts the list off before its later items. With `keepComments: false`, a paragraph or wrapper left holding only whitespace or line breaks once its comments are removed goes too. A link, image or definition whose destination opens with `<` keeps it escaped when formatted (`[a]:\<>` came back with an empty destination).

Under `legacy`, a lone surrogate beside an emphasis marker is written raw rather than as a character reference, which reads back as U+FFFD, and an email literal straight after a backslash (`\o@_.a>`) is written bare, as it was read, where angle brackets made the backslash an escape.

Formatting keeps a few more shapes: a run of whitespace closing emphasis before a line ending and a tag (`legacy`), a run of `=` before a line break written with a backslash (`escapedLineBreaks`), a `^` opening a link reference's text (`[\^][a]`, `legacy`), and a link label spanning lines, now written as spelled under both presets (`[` / `>]: a` lost its definition's identifier).

A `#` straight after a tag keeps its escape (`#a\#a` came back as two tags), and a footnote definition over lines under an empty callout title is written below the title, where it keeps its lines, rather than on it (`strict`).

Under `legacy`, an upper-case `HTTP://` after a character the writer escapes stays text, as remark-parse 8 read it (`<HTTP://a.a` came back a link).

A `$$` formula whose closing line is indented with tabs alone, as on a lazy line under a quote, has that indent written as spaces, so the closer stays inside the paragraph rather than opening a math block (`>a$$a` / `⇥$$`).

A quote opening with code under an empty callout title is written below the title, where a fence settles (`>[!a] >⇥a` grew a fence every format under `legacy`).

With `bareFootnoteRefs`, an escaped `[` or `<` before a footnote label stays escaped text: `\[^%%%%]` no longer reads as a reference, and `\<!--[^a]-->` keeps its reference, which a comment it never opened had hidden.

With `keepComments: false`, a comment removed after a line ending leaves no line break ending its paragraph; with `escapedLineBreaks`, a line break before inline HTML is kept, the HTML written four columns in, where upstream's writer had turned the line ending into a space after the backslash.

A table under a paragraph in a tight list item is written after a blank line, so the paragraph does not become its header row (`strict`).

A `legacy` shortcut or collapsed link reference whose text opens with `\^` keeps its form: `[\^1]` over `[\^1]: a` was written `[\^1][^1]`, which reads as a footnote call. With `keepComments: false`, a task item's only paragraph keeps what its comments leave, so the box survives (`- [ ] %%a%% %%b%%`). A `$$` closer indented with a tab keeps the tab outside a quote (`strict`).
