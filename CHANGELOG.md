## 2.3.1

### Patch Changes

- 2d4763e: Under `legacy`, an undefined image reference over lines inside a quote or list item, such as `> ![` / `> ]`, now reads back as text without the container's markers, as Obsidian shows it. The text had been rebuilt from the raw source, so it kept a `>` or a list indent from each later line.
- 60e8359: Formatting under `strict` keeps the spaces of a `$$` formula over lines whose whitespace includes a no-break space. The writer counted the no-break space as whitespace and left the formula unpadded, so the reader trimmed a space from each end and the formula shrank with every format.
- fe4b0d0: Formatting under `strict` keeps a tag whole before bold or italics holding a bare web address when a space and then a no-break space follow at the end of a paragraph or table cell. The writer had treated the run as trailing whitespace it would encode, put the address in angle brackets, and encoded the tag's last letter.

## 2.3.0

### Minor Changes

- aa55ec8: Callout metadata: a `|` in a callout's type starts its metadata, as Obsidian reads it. `> [!note|wide]` is a `note` callout whose new `calloutMetadata` field holds `wide`, where `calloutType` used to be `note|wide`. The metadata is written back when formatting, under both presets.
- 6cf8b76: Formatting checks its own output. The writer reads what it wrote and, where that does not read
  back as the tree it was given, respells one or two punctuation characters, or makes an edit at
  line level (a blank line, an indent, `&#x20;` opening a line), until it does. Output that already
  reads back right is unchanged, so no document that formatted correctly formats differently.

  On by default, as the new `checkedWriting` option; turn it off for the plain writer. It costs one
  extra read per format (about 1.8x the plain writer's time on the parity corpus), plus a search
  only where the plain output fails, bounded in candidates and in characters re-read, so a long note
  costs at most a few extra reads. Over the census's 11,438 minimal forms, failing pairs go from
  1,236 to 703.

### Patch Changes

- fc1d3e0: Formatting keeps a run of `=` in an image's alt text as written. The writer dropped the escape on every second `=`, so an alt such as `====m===` read back with a highlight inside it.
- bf05264: Formatting escapes a `#` in an image's alt text that would read back as a tag. Under `strict`, an alt such as `![[#t]` came back as `![[t]`.
- 7b20dfd: `strict` no longer hangs on a note where a literal email or URL follows an escape and a character
  outside the Basic Multilingual Plane, such as an emoji (`👩<\+@r.e`). Placing the literal's text
  searched forever.
- 3253c12: Formatting keeps autolinks as they read. Under `legacy`, a `<` left open before a link written in angles is escaped (`<]http://a.a` no longer becomes one link), an autolink holding an `&` that starts no reference is written in angles, and an email literal is written in angles where more text follows it. A bare email literal now needs GFM's own local part (letters, digits, `+-._`). Under `strict`, a URI autolink is written in angles as written, inside link text too (`[<aa:]>]()` kept its `]`) and with a digit in its scheme (`<a1:>`).
- 4e3bb58: Formatting keeps a literal backslash before a character the writer encodes next to emphasis (`\a*#*` under `legacy`). The backslash used to escape the encoded character's `&`, adding text and a tag. An emphasis holding only a line break is no longer written as `*\&#xA;*`.
- 4655ef2: Formatting an inline footnote whose text holds a bracket pair before a footnote label, such as `^[[^1][^d][[%%[[]]]]%%]`, now settles. The writer left a `[` bare before the label's `^`, where backslashes count as text, so each format added more of them.
- 011eb27: Under `strict`, a web address opening emphasis is written bare only where GFM's literal reads it back: its domain must open with a letter or digit. `*<http://-.a>*` came back as text.
- 30a89b6: Formatting under `legacy` keeps an HTML block after a nested list in the outer list item. Written straight after the nested item, the HTML joined its paragraph, and after a blank line at the written indent it joined the nested item. The checked writer now also tries a blank line with the following line moved back to the outer item's column. Only output that would otherwise read back differently changes.
- d688111: Formatting keeps three more bracket and label shapes without falling back to the note's own
  spelling. Inside an inline footnote, a wikilink whose target ends in a backslash keeps a space
  before its closer, so the note still closes. Where every line ending reads as a break, the checked
  writer can drop every break's backslash at once. And every `$` in an image's alt text stays
  escaped while `$` math is on.
- 044f348: Under `strict`, a callout body read from a lazy line holding a literal web address no longer gains a `>` (`>[!a] x` / `    >http://.p`), and its text is placed at its own characters.
- ad7a6b1: `strict` starts a callout's body on its own line when that line opens with emphasis or a wikilink (`> [!a] a` / `*a*` / `>=`). The body started inside the title, overlapping it.
- 448707f: Formatting writes three more shapes of callouts and comments as they read, without falling back
  to the note's own spelling. A callout opening the body of a callout whose title is empty goes
  below the title, as a quote does, instead of on the title line. With comments removed, the empty
  comment that keeps a tag off the text before it is now found anywhere in the block. And a web
  address opening emphasis keeps its angle brackets when a space and a line ending follow.
- 6b1eabf: Under `strict`, a `%%` comment the callout pass re-reads (on a title line holding a block, or in a body read from lazy lines) is now hidden when rendered, and reads as the same lines read anywhere else. The re-read ran after the comment, task-box and math passes, so `> [!note] %%a` / `body` published `a`.
- 84d5c70: Formatting keeps more callouts whose title is empty or holds HTML alone, as removing a comment
  leaves them (`keepComments: false`). A table or a `$$` block below an empty title, and a quote,
  list or HTML block written over several lines, now go below the title rather than on its line,
  where they read back as title text or ended with the line. A title holding only HTML that would
  open a block is written behind `&#x20;`.
- b4f70e9: Under `strict`, a callout marker with a construct straight after it (`>[!a]^[x]`, `>[!a]**b**`, `>[!a][[w]]`) is a plain quote, as Obsidian reads it and as `>[!a]x` already was.
- 9330c86: `strict`: a callout body that starts on a lazy line holding `>` (`>[!a]` over a line of four spaces and `> `) places that
  `>` where it is. The body's start was found by stripping the line's quote markers, which on a lazy
  line are text, so the paragraph started after it ended.
- 5ac7124: Under `strict`, a callout inside a list item or a footnote definition indented four columns (`10. a` / `    > [!a]`, `[^1]:` / `    > [!note] T`) is a callout, as Obsidian reads it: its marker column is measured from the quote's own `>`, not the line's start. Callouts over `\r` line endings also split their title from their body.
- c570a04: A callout marker followed by a no-break space or another Unicode space, such as `> [!note]` and a no-break space before the title, now makes a callout under both presets, as Obsidian does. Under `strict`, a marker followed only by spaces or tabs now shows the callout's type as its title, as Obsidian does, where it used to show no title at all.
- 5974a8f: Formatting writes a blank `>` line between a callout's title and a quote opening its body, so a list in that quote (`> > 2. x`) survives the next parse.
- cf864de: Under `strict`, a fenced code block inside a callout no longer gains a `>` line. Under `> [!a]` / `> 2. ``` ` the list item is title text until the title gets its own line, so a fence closed early, and a `> >[!a]` line further down read as a nested callout. The blank line that callout's title then received landed inside the code block once the fences paired as written. A blank line inserted inside a code block, formula, HTML block or comment is now dropped.
- 4a7313e: Formatting writes a bare web address in a callout title bare, as in a paragraph. Written in angle brackets after a tag, it made the writer encode the tag's last letter: `> [!note] #a/b*https://e.test/p*` came back with the tag cut to `a/`.
- e470caf: Under `strict`, a callout title no longer keeps a lazy line when a hard break follows it further down (`>[!a] x` / `a··` / `b`), so formatting such a callout keeps its tree and words.
- dc7f871: Under `strict`, a footnote definition straight under a one-line callout title reads its content as it does elsewhere: `> [!a]` / `> [^a]: 0.` defines a list, as Obsidian does, where it defined the text `0.`.
- b4f70e9: Under `strict`, a callout title no longer keeps a lazy line below it whose text opens with `>` (`> [!a] x` / `    >>`), or one after a construct crossing the line end, so formatting such a callout keeps its tree.
- d487496: `strict` ends a callout's title at its line when the title's formatting runs over two lazy lines
  and the last of them is `===`, as it already did elsewhere: a highlight opened in the title no
  longer reaches into the lines below.
- 2eba9ab: Under `legacy`, a callout title now starts after any whitespace character following the marker, a no-break space included, as Obsidian reads it. `> [!note]` followed by a no-break space and `[^1]: def` now defines the footnote under an empty title, as `strict` already did.
- dd8133e: Under `strict`, a callout title ends at its own line even when an escaped email or a similar literal follows on a lazy line below. The title used to keep the unprefixed lines, along with a highlight or formula opened on the title line and closed below: `> [!note] a ==x` / `y== b\@e.test` / `===` held a highlight in the title. Obsidian ends the title at its line, so `==x` stays text and the lines below are the callout's body.
- 23b57b4: Formatting writes a formula line that would open a quote, a `%%` comment or a `$$` block four columns in, so it stays part of the formula; under `strict` the closing role of a last-line `$$` is limited to the shapes Obsidian closes (not after a lazy line, nor with a line following), and a `[` before `^` after a footnote label keeps its escape.
- 126ec83: Round 10 of the census fixes, from the `pool` seed space's clusters.

  With `bareFootnoteRefs`, a text holding several bracket-label references reads all of them: `[^a[]]x[^a[]` kept its first as text under `strict`, where Obsidian and `legacy` read two references.

  Under `strict`, a `$$` on the last line of a footnote definition opening a list item opens no math block, as Obsidian reads it (`1. [^a]: $` / `       $$` holds a formula); at the root a definition's `$$` is still a block.

  Formatting under `legacy`: an ordered item whose first block holds HTML, code, a comment or math with an indented line is written four columns wide, since remark-parse 8 strips four columns there (`2) <a` / `    a>` lost a space); an empty last item before a paragraph opening with `1.` is written with a tab, which a space does not end; two quotes in a tight item are written apart.

  Formatting under `strict`: inline HTML's indented continuation lines keep their indent, which micromark strips up to three columns of; a paragraph opening with HTML after a link definition is written joined to it and four columns in, as the definition's paragraph content (`[a]:a` / `<a>` became an HTML block).

  Under `legacy`, a formula over lines holding `$` is checked against the reader, as one-line formulas already were (`$$$\$$` / `$$a$` grew a `$` every format). A line break opening a highlight is written `\` and a line ending, since `==` before a line ending opens nothing. Under `strict`, a callout's body is re-read through the same Obsidian reading as the rest of the note, so a lazy `[^]:a` under a title that reads as a heading stays text.

- e5600dc: Round 11 of the census fixes, across the four seed spaces.

  With `keepComments: false`, what a removed comment leaves is written so it reads back the same: a paragraph left opening with HTML that would start an HTML block is written behind `&#x20;` (`<a>%%%%` came back an HTML block); whitespace left opening a paragraph or heading before a tag, or closing one after something other than HTML, is dropped, and inside emphasis, strong, strikethrough or a highlight it moves outside (`%%%%` / `#a` lost its tag, `==%%%%⇥a==` its highlight); and under `strict` a callout title a removed comment empties no longer carries the comment's text as its `title`.

  Under `strict` with `customTaskChars` off, a task item over nothing is written `- [ ] &#x20;`: GFM's own box wants a character after it that is not whitespace, which a no-break space is not. Under `legacy` with `bareFootnoteRefs` off, an undefined `[^x]` before a tag whose label holds `_`, `*`, `$`, `<` or kin is written with its caret escaped (`[\^\_]#a`), where `[^\_]` read back as a call holding the backslash and grew one every format.

  With `bareFootnoteRefs`, under `strict`: a footnote label holding an unpaired `[` pairs with the first `[` after it even inside emphasis, strikethrough or a highlight, or past a wikilink, so that `[` is written bare as the source had it (`[^[[]*[]*` lost its emphasis). With `escapedLineBreaks`, a hard break after a literal URL closing emphasis is written with two trailing spaces, since GFM's literal ran on over `*\`.

  Under `legacy`, a wikilink path ending in whitespace keeps the `#` of its empty heading (`[[a #]]` links to `a `, and written `[[a ]]` it linked to `a`), and a last list item written on one line takes a tab after its marker before a paragraph opening with digits and `.` or `)`, which remark-parse 8 otherwise takes into the item.

- d62f934: Formatting keeps more documents as they were read (census round 12):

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

- 309ca38: Formatting keeps more documents as they read (round 13 of the invariant census):

  - An autolink's text is written raw, so `<#@a>` no longer comes back as text.
  - A `$` before an escaped character keeps its escape when a later text in the paragraph holds a
    `$` (`$*` / ` $*` was written as one formula).
  - `strict` with `bareFootnoteRefs`: a backtick after a label holding one is written `&#x60;`,
    which closes no code span, where no backtick follows in the paragraph.
  - `strict`: an email read from behind an escaped `@` (`a\@a.e._a`) keeps the escape.
  - `legacy`: an email after a character its address could take goes in angles (`\++@_.a`).
  - `legacy`: a container ending in a callout title or a link definition, in a tight list item,
    takes a blank line before a paragraph, which was its lazy line.
  - `legacy`: a line ending between emphasis and a tag is written raw, not `&#xA;`, also after
    emphasis ending in a space.
  - `strict`: a callout opening its body with HTML that cannot interrupt a paragraph (`<a>`) keeps
    the blank `>` line after its marker; a callout with no title, in a tight list item, takes a
    blank line before a paragraph under it.
  - `strict`: a `$$` ending a task box's line opens display math inside the item, as Obsidian and
    `legacy` read it (`- [x] $$` / `  $$` holds an empty formula), where GFM's box left it
    paragraph text.

- a27c96b: Formatting keeps more documents as written, from the first census of the `pool` seed space: an email literal with `_` in its domain (`a@a._a`, `strict`), a wikilink target ending in a backslash before its alias (`[[\\|a]]`), and a `%%` comment in a definition written on a callout's title line. Under `strict`, a paragraph an empty definition takes lazily (`[^a]: ` / `a`) is that definition's, so a label below it starts a definition of its own; a lazy line under a definition on a callout's title line stays the callout's, with text after the label or without; a frontmatter opener with trailing whitespace opens nothing under `\r\n` line endings either, and four more passes follow `\r` and `\r\n` line endings (a comment folded into a definition, a fence after indented code, a `$$` opener under a definition, a definition ended at a label). Also under `strict`: a label below a `2)` line a definition takes as text is a definition of its own, a link label ends a definition only as a CommonMark link definition (`[a]:` alone, or `[a]:a #a`, is text), and a label inside the definition's comment, or read as its paragraph's text, no longer cuts its span short, and an unclosed `%%` lifted out of a list item no longer leaves the lines it swallows in the item too. Under `legacy`, whitespace between emphasis or strong and a tag is written as whitespace (`**a` / `**⇥#a` lost its tag). An HTML block a blank line cannot end (`<!--`, `<!x`, `<script>`) takes a footnote definition's lazy line under `strict`, as in Obsidian, while it is still open (`<!-->` closes where it opens); a formula ending in a backslash or holding a tab before `$` is written so it reads back; and a line break closing emphasis is written without a backslash even with `escapedLineBreaks`. Under `legacy` with `positionedBreaks` off, a line's leading whitespace before a tag is written raw; under `strict`, an indented block after one blank line joins the definition above it with `\r\n` and `\r` line endings too. A comment below a definition whose text holds `%%` lines closes where it should under `strict`. Under `legacy` with `positionedBreaks` off, emphasis opening with a line ending before a tag (`a*` / `#a*`) is written as read. A link label that decoding changes (`[\%]: u`, `[a&amp;]`) is written as spelled under `strict`, as under `legacy`. With `escapedLineBreaks`, a line ending inside an inline footnote is written plain, which `strict` reads back as the same note. A `strict` formula over lines whose value opens with whitespace is written on lines of its own when `$` and the value would read as text.
- 49455fa: Under `strict` with `bareFootnoteRefs`, a footnote reference whose label holds a literal URL (`[^http://e.test]`) is kept when formatting: GFM's link nodes inside the label are placed through a character reference beside it, a quoted list item's indent and `\r` line endings, so the reference is rejoined, and a text is no longer placed past the node after it (`[^http://e.test]` / `[$]` / `[$` put its `]` inside the formula).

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

- 25f1045: Formatting keeps more runs of adjacent emphasis and strong. Where the written text does not read
  back as the tree, checked writing now also tries the emphasis and strong nearby with their marker
  preference turned round (`*` for `_`, `_` for `*`), one node and then two, so `**a**_]_**b**` is no
  longer written `__a__*]***b**`. As before, output that already reads back right is unchanged.
- 2db46d6: Checked writing can drop a line's indent. An HTML block keeps its indent in its value, and written after a list that indent put it inside the list's last item (`-  a` / `  <div` came back with the HTML in the item). The block is now written without it, which renders the same.
- 9a22b75: Checked writing reads its candidates with the final line ending the written document has, which under `legacy` decides whether a closing `$$` on the last line ends a formula or a math block.
- 88af6a7: Checked writing can write a quote's lines lazily, without their `>` markers. Under `strict`, a callout title whose highlight closes on a lazy `===` line (`>[!a] ==.` / `^` / `===`) holds those lines, and written with `> ` on each the title ended at its first line and the highlight broke.
- d734f26: Checked writing can write a formula between the fence it was read with, padded where it ends in a backslash. Under `strict`, `$$$\$$` / `$$a$` (a formula holding `$\$$` and a line ending) was written with a `$$$` fence, which `strict` never reads, and grew a `$` every format; under `legacy`, `$$ \\ $$$$$$` lost its second formula.
- b500034: Checked writing can add a space after a line's quote markers. `>  [!\]` / `]:a` is a quote holding a definition, which formatting wrote `> [!\]`, a callout; formulas and lists behind `>` whose content column moved were repaired the same way.
- 240f12b: Checked writing can add a blank line inside a quote, spelled with the next line's `>` markers. The writer joins a quote's blocks tight, which made a list, a definition or a comment below a callout title or a list item read as part of it (`>>[!a]` / `>>` / `>>* [^1]:0.` lost the empty list in the definition).
- 929db56: Checked writing can indent a line four columns after its quote markers. A formula's last line behind `>` (`>$ $$$` / `⇥$$`) opened a `$$` block once written at the quote's content column.
- a00285f: Checked writing can spell a strikethrough with one `~` on each side (`strict`) and a code span with a wider fence. A bare footnote label holding `~~` or backticks paired with the strikethrough or code after it once written as upstream spells them: `[^~~]~]~` came back without its reference.
- 0b3c358: Formatting text that is already formatted no longer pays for checked writing's re-read: when the
  writer gives back the text the tree was parsed from, its reading is the tree being written. A
  second format of the corpus now costs what the plain writer's does (`legacy` 6.2 s -> 3.8 s,
  `strict` 16.8 s -> 9.0 s). Output is byte-identical.
- a02db0c: Checked writing passes over a repair that is not stable and keeps searching. A repair whose reading writes back differently was found first and then rejected, and the plain output stood, though a stable repair came after it.
- 4eff5ab: Checked writing can indent a line one space more. `- ]` / blank / `⇥- 1.` / `⇥<a>` was written with its nested list two columns in, which took the HTML block below into the nested item.
- 44cb6ce: A fenced code block whose info string holds a backtick is written behind tildes, as it must have been written. Behind backticks the writer encoded it, and under `legacy` a later `&` in the info string then read as that encoded backtick.
- 9387304: Formatting can write a code span that spans lines on one line, with each line ending written as a space, which CommonMark renders the same. Written over lines, the continuation lost the indent the source had, so a code span closing with three backticks at the start of a quoted line opened a fenced code block instead. Only output that would otherwise read back differently changes.
- c1c2e06: Under `strict`, a `%%` comment closes at a closer behind indentation with text after it (`%%x` / `y` / ` %%a`), as Obsidian reads it, rather than opening a new comment there.
- 4efbb48: Under `strict`, a `%%` comment whose closing line holds only whitespace after the `%%` ends at the `%%`, as under `legacy`. Its value had kept the closer, and formatting added another.
- b14b0b0: `strict` ends a quoted paragraph where a comment opens one of its later lines, as it already did
  outside a quote (`> x` / `> %%` / `> a%%·`), and also where a literal web address ends the line
  before the comment (`http://e.test` / `%%` / `a%%·`).
- 69c3b87: Under `strict`, a `%%` comment opening a later line of a paragraph and closing mid-line ends the paragraph, as Obsidian reads it: `x` / `%%` / `a%%a` is a paragraph, a comment and a paragraph (`x` and `a` render as two paragraphs), where `strict` read one paragraph holding the comment.
- a6dad1d: Formatting keeps a comment whose body ends in a line of `%` signs inside a footnote definition,
  without falling back to the note's own spelling. Its closer can now be joined to that line, which
  is where the reader closes the comment there.
- cf738a0: Under `strict`, text after a comment's closing `%%` inside a footnote definition is shown again when more of the definition follows. `[^3]: %%` / `    %%%%%%%%` / `    x` hid the trailing `%%`, where Obsidian closes the comment at the first `%%` and shows the rest. Text after a closer inside a quote, list item or footnote definition also takes the line below it as one paragraph, as it already did at the top level.
- 9cb3440: Under `strict`, a comment split off with a definition that a container took lazily reads its closer's tail as blocks, as everywhere else: `>` / `[^a]:a` / `%%` / `%%a` ends the comment at its closer and shows `a`. A no-break space after a closer is text too, and no longer kept in the comment.
- a2d2db4: `strict`: a comment opened right after another one's closer hides what follows, as in
  Obsidian. In `%%` / `%%%%` / `secret`, the second `%%` on the closing line opens a comment that
  runs on over the lines below, through blank lines, until a closer or the end of its quote, list
  item or footnote definition. `strict` read that `%%` on its own and showed `secret`, so a Quartz
  site published text the author had hidden. A rest of line holding another `%`, or text before
  the `%%`, opens nothing, as before.
- 79e4be6: Under `strict`, a comment opened in a closer's tail is read after a quote's lazy lines settle. `>%%` / `a` / `>>>>%%` / `>>>>%%%%a` hid its last line: before `a` took its `>`, the third line's `%%` read as an opener, so the fourth line's `%%%%a` looked like a closer with an opening tail. It is a paragraph, as `legacy` reads it.
- 3785d05: Under `strict`, documents with `\r\n` line endings read like their `\n` versions in three more places: the line ending before a comment folded into a footnote definition, the line ending after a task box (`- [ ]` / ` a` opened its item with a stray line break), and a bare footnote label after a task box, which now keeps its raw spelling (`[^1\]` names `1\`) and its position.
- 304043b: Under `strict`, a footnote definition holding an empty quote is no longer cut short at a label line below it, which had left the quote outside the definition's span (`>>[^a]:a` / `[1]:a` / `>>⇥⇥>`).
- 80c0d93: `strict` carries a footnote definition over a line opening with an empty label (`[]:`, `[ ]:`, `[^]:`) as Obsidian does, where it ended the definition on the line above while its text ran on.
- 4891cad: `strict` keeps a footnote definition whole when its content is a quote indented four columns (`[^1]:` / `····> - x`, `[^1]:` / `⇥>* `). The definition ended on its first line while the quote ran on past it.
- 3734680: `strict` counts a footnote definition's quote depth as CommonMark does -- a nested `>` up to three spaces in, and quotes behind a list marker -- so a line at the definition's own depth no longer ends it on its first line (`>>  >[^a]:` / `>>>     a`).
- 4e3d5d4: Under `strict`, a formula opening with a digit straight before another formula (`$` / `2` / `$$b$`) formats to a fixed point; it was written `$2$`, which is text.
- 7c8dcdc: Under `strict` with `bareFootnoteRefs` and `inlineFootnotes`, a `[^` label whose closing `]` cuts through a wikilink keeps what follows as parsed, as `legacy` reads it: `[^[[[[|]]*em*]]` holds the emphasis rather than flattening it to text. Flattened, a bare web address there could be read as a link that grew every time the note was formatted.
- 2ec88c6: Under `strict` with `bareFootnoteRefs`, a footnote reference opener before an inline footnote (`[^[[a] | ![[_[[t]]_]]`) keeps what the inline footnote held after the label as parsed. It was rebuilt as plain text, so emphasis, wikilinks and other constructs there were lost, and formatting changed the words.
- dbb1209: Under `strict`, an email literal whose domain opens with a dot (`a@.a`) is written bare rather than in angle brackets, which read back as text around a link and grew every format.
- 0f510c2: Formatting keeps two more emphasis shapes without falling back to the note's own spelling. The
  checked writer now tries dropping two of its own escapes together before it tries writing them as
  references, so star runs split by escapes on two lines read back. And a `$` before an escaped
  character keeps its escape when a formula follows later in the paragraph, even past a line break.
- 3253c12: Formatting under `legacy` picks emphasis markers that read back as written: emphasis whose content ends in `_` stays on `*` before more attention (`*_*_a_`), emphasis around emphasis ending in `*` takes `*` outside (`*_**_*`), a strong that is emphasis's only child keeps `**` (`_**a*g***_`), emphasis inside one pinned to `*` takes `_` (`***u_a_***`), and an autolink holding `*` counts as verbatim (`_<a@*>_`). A `_` inside attention that touches a character other than an ASCII letter or digit keeps its escape (`_er\_語*_`).
- 6523825: With `keepComments: false`, formatting keeps apart what a removed comment left side by side (text against a tag, two code spans, a task box against inline HTML) by writing an empty comment, `%%%%`, between them, which reading removes again. `a%%%%#a` used to come back as `a#a`, which holds no tag.
- b72e263: The checked writer tries pairs of its own escapes nearest the first difference first. In
  document order, escapes on a line above could use up the budget before the two that a run of
  nested strong and emphasis needed dropped.
- 4f57a51: `strict` no longer splits a quote's first line from the next when it opens with an escaped or encoded callout marker (`> \[!a]`, `> &#91;!a]`) or with a marker two spaces in (`>  [!a]`). None is a callout, so there was no title to give its own line.
- 9511aa6: `strict`: an escaped `[` before an inline footnote (`\[^[x]`) is a `[` and the footnote, as `legacy` reads it. It was taken for a reference opener, which dropped the footnote, or with `bareFootnoteRefs` made a reference of `[x`. Formatting after a bare footnote label holding a backtick keeps the label's backtick unpaired: a code span after it is written with a fence of two or more, and backticks in the text after it as character references.
- ea26421: `strict` reads an escaped or encoded box opening a list item (`- \[ ] x`, `- &#91; ] x`) as text, as GFM and Obsidian do. It was made a task, so a literal `[ ]` that formatting writes as `\[ ]` turned into a box on the next parse.
- 3253c12: Formatting under `legacy` escapes an `&` after a reference the writer itself spells (an encoded character next to emphasis or strikethrough, an encoded label colon), which remark-parse 8 would decode as that reference. An empty last bullet item keeps its space before a block that opens with a bullet character (`- ` over `---`), and a list or quote ending empty, or a definition ending in a paragraph, takes a blank line before the next block in a tight item. A wikilink path ending in a backslash keeps the `#` of its empty heading (`[[\#]]`), and a link reference's label is written as spelled when nothing in it was decoded (`[][` / `=]`).
- 3cfecd9: Formatting keeps two escapes the writer dropped: a text's last `=` before a highlight (`a\===a==` came back `a===a==`, a highlight of `=a`), and a `$` followed by another escape with a closer after it (`\$_$a$` came back `$\_$a$`, a formula).
- d48d010: `strict` parses about a third faster: its passes walk the tree with the package's own walker
  instead of `unist-util-visit-parents`, whose per-node bookkeeping was most of their time. On the
  built package, the corpus and referee (10,315 documents) parse in 4.6 s instead of 7.2 s. Every
  tree and formatted output is byte-identical.
- 2f2d3be: Footnote labels are written raw whether or not inline footnotes are on, so `[^\]:` no longer doubles its backslash every format with `inlineFootnotes: false`.
- 340f8e2: Faster parsing of a paragraph holding thousands of footnote references. Each reference used to
  re-scan the text before it to find its line and column, and the line around it for a closed HTML
  comment, so 20,000 references on one line took about 9 s under `strict`; they now take about 4.6 s.
  What remains is micromark's own text resolution.
- bc72cce: Formatting an inline footnote that holds a wikilink to a target ending in a backslash (`^[[[[[]]]][[\]]]]`) keeps the backslash and balances the note's other brackets, under both presets.
- 6b1eabf: Formatting writes a definition on a callout's title line below the title when it would span lines there, and, under `strict`, writes a title held over lines with its later lines lazy, as the note had them.
- 6b1eabf: Checked writing tries more spellings before giving up: pairs of the escapes it added, a flip of emphasis markers with one respelling, a blank line removed, a whitespace line wider than the next line's indent (keeping a `legacy` list tight), and, where `positionedBreaks` is on, a hard break spelled with two spaces. Dropping a hard break's backslash is now tried only with `positionedBreaks`, where it reads as the same break.
- 858bd46: Checked writing also tries a run of one character's escapes with only its first few kept, which a bare footnote label inside link text needs (`[[^[[[[\]]]]]][[2]]]()`). Under `legacy`, an image's alt text writes a bare `&` after a character reference as `&#x26;`, which remark-parse 8 read as that reference.
- 6b1eabf: Formatting spells more formulas itself: a whitespace-only `$$` formula over lines padded with tabs, a formula line that would underline indented in the over-lines spelling, a `$$` formula opening or ending with `$` padded with spaces, and a formula inside a highlight written without its `=` encoded (`legacy`).
- 8977f96: Formatting keeps four more shapes:

  - under `strict`, a task box over an empty paragraph (`- [ ]` and a no-break space);
  - under `strict`, an empty inline footnote after a text ending in `[` (`[^[ ]`);
  - under `legacy`, a text `<` that remark-parse 8 would read as an autolink once its neighbours are escaped (`[<*://>]`, `[<<:@a>]`);
  - a wikilink whose body starts with one `]` (`- [[ ] a]]`).

- e7e5ec7: Under `strict`, formatting keeps the line endings of a formula opening with a digit after text ending in `$` (`~$` then `$` / `1` / `$`), which was written `$1$`, text under `strict`.
- e510f76: Formatting under `strict` pads a `$$` formula over lines that holds a single `$` and ends in one to three columns of whitespace, as it already did for one holding no `$`. Unpadded, its closing `$$` sat three columns in on a line of its own, which opens a math block when a line follows it.
- fe2110e: Formatting keeps a formula over lines whose reading depends on its layout, without falling back
  to the note's whole source. The parse keeps the source lines of a paragraph holding such a
  formula beside the tree, leaving the tree itself unchanged. The checked writer uses them where
  its own spelling would read back differently, as long as the paragraph is unchanged. Layout here
  means which lines were lazy, a tab's column, an ordered item's width, or a last-line `$$`. Under
  `legacy`, an email autolink whose text opens with `?` or `!` is now written in full
  (`<mailto:...>`), since `<?` at a line's start opens an HTML block.
- 2e61795: Formatting a formula over lines keeps it a formula: a line that would read as a setext underline is indented rather than joined to the line above (`$` / `=$`), a tab in a line's indent is written as four spaces (`>$` / `⇥>$`), and under `strict` a `$` formula whose value opens or closes with a space keeps the line endings it was read from.
- 4857f45: Formatting keeps more formulas, labels and items as they read. A one-line formula holding `$` is written in a spelling the preset's own reader reads back as that formula, the writer's first choice where it holds: `$$$\$$a$$` and `$\$\$$2$` under `legacy`, `$$$\$$2$$` under `strict` (whose tokenizer opens with two dollars at most, so the upstream writer's `$$$` fence was none), and an inline formula is no longer rewritten as display math. Under `bareFootnoteRefs`, a `[` after a label holding an unpaired `[` stays bare, as the source paired it (`[^[[][[[[]]]]`). Under `legacy`, a paragraph after a list or quote that ends in a paragraph, in a tight item, takes a blank line instead of becoming its lazy line.
- 8e734b2: `strict` places blocks right after a frontmatter fence when lines end in a carriage return (`---` / `\r-`), reads `---\r\n` / `-` as a thematic break and a list where it read a paragraph, closes a CRLF fence with a tail (`---[^2]: two`), and places a comment body in a quote or list item over lines ended by a bare `\r`. The repairs split lines on `\n` alone, where micromark also ends them at `\r` and `\r\n`.
- 36bc1da: Under `strict`, a first line of `---` with trailing whitespace no longer stops a quote below it from interrupting a paragraph (`--- ` / `x` / `>y` read one paragraph, a defect of `micromark-extension-frontmatter`): the whole note is read again without frontmatter.
- e3ba08b: Formatting keeps a line holding only `\` (a hard break after a line ending). It was written as an empty line, which ended the paragraph under `legacy` and dropped the hard break under `strict`.
- bdbf606: Formatting escapes every `#` of a run that opens emphasis or a link's text (`*##-*`), and a `#` straight before a tag. Escaping only the first `#` let the rest of the run become a tag when read back.
- 00b8a65: Formatting under `strict` keeps a tag whole before bold or italics holding a bare web address in two more cases: an address with no dot in its domain (`#/b*http://m*`), which GFM still reads as a link, and a one-line heading whose text only reads back as the source spelled it (`# #/b*http://e*;*`). Both had put the address in angle brackets and encoded the tag's last letter.
- 8977f96: Under `strict`, an escaped `*` or `_` inside a highlight no longer counts as emphasis that closes across it: `**==a\*==**` is strong around a highlight of `a*`, where the highlight declined.
- 58cc08f: Formatting leaves a code span inside a highlight as written. The guard that writes a `=` touching the highlight's closer as `&#x3D;` reached into code, where the reference is literal: ``==` ==`==`` came back holding the code ` &#x3D;=`.
- 3d2c5cf: Formatting keeps an HTML block's leading indent inside a list item in two more shapes, without
  falling back to the note's own spelling. When the block moves under an empty item marker, the
  spaces after the marker can now be split between the item and the block. And a nested item can
  be written wider, so a block of the outer item no longer reads as the inner item's.
- dd6aef3: Formatting under `legacy` keeps an `&` in an image reference's alt text. An `&` after a line's leading spaces in a multi-line alt, as in ` ![a` / ` &[b]][1]`, came back as a space. Inline images already had this guard; image references now do too.
- 2602f45: Under `strict`, a bare `$$` on a list item's last line is text even when blank quote lines follow (`>2) $$` / `>    $$` / `>    $$` / `>` renders one formula and the text `$$`), as Obsidian reads it. It had opened a second, empty formula.
- 13d632f: The checked writer can widen a list item over only its first few following lines. A nested
  item holding a quote, followed by an HTML block of the outer item at the same column, can now
  be written back without the HTML moving into the inner item.
- 663be2a: Under `legacy`, formatting writes an ordered item four columns wide at once when its first paragraph holds a formula with a line opening a quote, a comment or `$$`. The writer indents that line itself, and the next format then widened the item, so formatting such a note twice gave two different results.
- 6202224: With `keepComments: false`, a paragraph, emphasis, strong, strikethrough or highlight that held only comments is removed along with them, under both presets, instead of being left empty (`%%x%%` alone on a line, `*%%x%%*`, `==%%x%%==`), which formatting could not write back. Under `strict`, a comment a callout title re-reads (`>[!a] %%a`) is removed too.
- 9f5f0db: Under `strict` with `bareFootnoteRefs`, a footnote label leaving a `$$` run open (`[^$$[[t]]$$]`) keeps the text's matching `$$` bare when formatted. It was escaped, so the label's run paired with a later `$$` and a formula after it read back as text.
- dbd97b1: Under `strict`, a `$$` block opened on a footnote definition's label line keeps the indentation of its lines past the definition's own four columns (`[^3]: $$` / `      a` holds `  a`), as Obsidian reads it. The label counted as the fence's indent, and formatting lost two spaces on every pass.
- c2c9ca9: Under `legacy`, a link reference's label matches its definition with any whitespace collapsed, a no-break space included, as remark-parse 8 and Obsidian match it: `[a⍽b]` (a no-break space) now names `[a b]`.
- 8c88df0: Formatting keeps emphasis around a footnote label holding `*` under `strict` with `bareFootnoteRefs` (`_[^*]_`), and balances link text that holds an escaped backtick under `legacy` (`[[[[]]]\`]()`).
- 85f45ec: Formatting keeps more labels and tags as they read. Under `bareFootnoteRefs`, the first `$` or `[` in the text after a footnote label holding an unpaired one stays bare wherever it falls (`[^$[]a$$a$`, `[^[[]a[[[[]]]]`), not only straight after the label. Under `strict`, a tag before attention opening with `~~` keeps its last letter (`#aa*~~*`). Under `legacy`, whitespace opening strong or emphasis before a tag is kept, as remark-parse 8 reads it (`a **⇥#a**`, `a _ #a_`), except for emphasis at a line start, where `* ` would make a list item.
- f1a9089: `strict` reads a bare `$$` on its quote's, list item's or note's last line as Obsidian does: as text that closes the formula the paragraph opened, including a `$$` formula opened mid-line, which it closes as display math. `> x$$` / `> a$` / `> $$` now holds one display formula of `a$`, where it held an inline formula of `a` and an empty math block. A longer run there (`$$$`) closes the same way, and its other dollars stay text. Measured on 720 live probes (1.15.0), which `strict` now matches apart from line endings at a formula's edges.
- 90dc264: Under `strict`, a `$$` on the last line of a quote or list item, after a formula opened with `$` above it, now ends where Obsidian ends it.

  - The `$$` closes the formula with its first `$` when the next line is one that would end the quote or item: a list item, a heading, a thematic break, a fence, HTML, `%%`, `$$`, or an indented line. `>$` / `>$$` / `-` holds an empty formula. Before a line that continues it (`a`, `2. a`, a table row), the `$$` still makes a block.
  - A lazy line above no longer stops that closing unless the lazy line itself would end the quote: `>$` / `a` / `>$$` holds `a`.
  - A `$$` whose first `$` cannot close stays a block. So does one that, once read as text, would no longer end its quote. Both used to leave a formula holding `$$`, which formatting could not write back.

- 5dc2a88: Under `strict`, a bare `$$` on a quote's last line that is shallower than the line above (`>>$` / `>$$`) closes the single-dollar formula above on its first `$`, as Obsidian reads it. It was read as text, so the formula was lost, or ran on to a later `$`.
- 199cde7: The checked writer tries a list item's split and widened spellings only after its other line
  edits. Tried among them, they could crowd out the extra space after a quote marker that a
  formula over quoted lines in a list item needs.
- 4efbb48: Under `strict`, formatting keeps three more blocks apart in tight list items and callouts: a paragraph after a footnote definition (`>- [^a]:a` / `>` / `>   a`), a quote after a paragraph whose first line holds a list that cannot interrupt one (`1. a` / `   >` / `   >0.`), and such a list under a callout title (`>[!a]` / `>` / `>* 2)`).
- b67f770: Formatting under `legacy` writes an autolink whose text holds an `&` naming no reference in angles, as remark-parse 8 reads it (`<#@&a>`), where the `#` was escaped into the link's text.
- dbb1209: Under `legacy`, formatting writes a `<...>` link the way remark-parse 8 reads one, so `<mailto:@a>` and `<<://>` stay links, and escapes a text `<` that would open one (`[<:@a>]`).
- 4efbb48: Formatting keeps three more shapes:

  - under `legacy`, a text line opening `:` then `|`, which remark-parse 8 reads as a table's delimiter row (`| a` / `:|`);
  - under `legacy`, adjacent emphasis and strong (`*a*_*_`, `**#a**_a_`, `**_a_**_a_`);
  - under `strict`, nested emphasis straight after a tag (`#aa***a***`), whose last letter was encoded out of the tag.

- 1495867: Formatting under `legacy` writes a list item 4 wide when its footnote definition opens with a block other than a paragraph (`1. [^a]: > a` / `> a`), so remark-parse 8 keeps the block whole.
- f8353ac: Formatting under `legacy` writes a link definition's label as spelled, since remark-parse 8 takes the identifier from the raw label: `[[]: a` came back `[\[]: a`, which defines another label.
- 15d46c2: Under `legacy`, a `$$` formula inside a paragraph now closes at the first `$$` that follows an even number of backslashes, as Obsidian reads it: `$$\\$$$!` holds `\\` and leaves the text `$!`. It used to treat any backslash before the closer as escaping it, and ran on to a later `$$`.
- b9cdba1: Under `legacy`, whitespace opening emphasis before a tag is kept where the emphasis is the first child of other attention (`*****_* #a*_`) or is written with `_` at a line start (`**b` / `_⇥#b_**`). It was dropped there as if `* ` would start a list item, which changed the tree on formatting.
- edd8718: Formatting under `legacy` writes an ordered item that opens with a list on its marker line 4 columns wide (`2.  * a`), as it already did for an item holding a multi-block definition, so a fence or comment in the inner item keeps its closer.
- 05ca146: Formatting under `legacy` keeps the backslash ending a wikilink's or embed's target or alias inside link text, such as `![[i.png|100x200\]]` in `[...](u)`. The writer balanced the link text's brackets and took that `\]` for an escaped bracket, writing it bare. It now counts a wikilink's own brackets without rewriting them, as it already did inside an inline footnote.
- 1ba992e: Formatting pads a `$$` formula holding a `$` whose ends both hold whitespace (`a$$  $  $$`), and writes a tab before a formula line's `$` as spaces, so the formula reads back as it was instead of losing its edge spaces or opening a math block.
- 0b55774: Formatting pads an inline `$$` formula over lines where its closer would open a line (`a$$ a` / `····$$`), which read back as a math block, and where it starts and ends with whitespace, which lost a space at each end every format.
- 929cff4: Under `strict`, adjacent text nodes are merged, as `mdast-util-from-markdown` leaves none. Passes that rebuild text around a reference they splice in left runs such as `$` then `~`, and the writer escapes each text on its own, so two spellings of the same tree wrote each other and formatting found no fixed point (`[^$$[]$~` with `bareFootnoteRefs`).
- 5d0ca2c: Formatting under `strict` keeps a tag whole when bold, italics or strikethrough holding a bare web address follows it and a no-break space (or any other Unicode whitespace) or inline HTML comes after. The writer had put the address in angle brackets and encoded the tag's last letter, so `#a/b` read back as `#a/`, in table cells and setext headings too.
- 8d94832: Under `strict`, a footnote definition nested in another no longer takes the outer one's later blocks at four columns (`[^a]: [^b]: x` / blank / `    a` gives `a` to `[^a]`), as Obsidian reads it. micromark's footnote construct read the outer definition's indent as the inner one's.
- 0c913aa: Under `strict`, a footnote label continuing a definition at four spaces is no longer cut into the highlight or emphasis that follows it (`[^a]:` / `    [^b]:==a==`).
- 80a2cc7: Formatting an inline footnote nested in another keeps the inner note's escaped brackets escaped (`^[a ^[b\]] c]`); the outer note's bracket balancing had written them bare.
- 209c8bc: Formatting an inline footnote no longer rewrites the brackets inside a wikilink target or a
  `%%` comment it holds. Balancing the note's brackets turned an escaped `]` there into a bare
  one, which changed the target or the comment. A wikilink whose target opens with `]` and ends
  in a backslash, inside an inline footnote, is written without a space before its closer again.
- 4214a9e: Formatting no longer writes `&#xE01A;` into an inline footnote whose emphasis ends in punctuation
  straight before a wikilink (`^[*_*[[w]]]`); the wikilink is kept.
- 3253c12: Formatting keeps inline footnotes and their brackets: under `strict` a `[` straight before one is written `&#91;` (`[` then `^[a ]` read back as a dissolved footnote call), and brackets inside a code span are counted as each preset's reader counts them (`strict`'s inline footnote and `legacy`'s link text count them; `legacy`'s inline footnote does not), so content around code is balanced too. Under `strict` a `$` formula opening with a digit keeps its line endings (`$1$` is text), and a quote opening with a quote that opens an empty list item, under a paragraph, starts on an empty `>` line.
- fa29266: Under `strict`, a `%%` comment opened two or more quotes deep holds the blocks it swallows whole. A swallowed block could run past the comment's end (a paragraph over a lazy `=` line, an unclosed `$$`), and the comment was rebuilt only up to that end, so formatting dropped the rest of the block's text: `>>%%` / `>a` / `a` / `=` came back `> > %%` / `> > a%%`. With comments unparsed, the block ended after the comment holding it.
- 67605d5: `strict`: a `%%` comment opening on a quote line with no space after the `>` (`> x` / `>%%` /
  `>a%%`) stays in that quote, as Obsidian and `legacy` read it. The rule that ends a container at
  a comment opener on a lazy line measured the quote's width with the optional space after its
  marker, so the `>%%` line read as lazy and the quote split in two.
- 9cb3440: Under `strict`, a quote line written without the space after `>` no longer splits the quote when it opens a comment: `> x` / `>%%` / `a%%a` is one quote, and `> [!a]` / `>%%` / `a%%a` one callout holding the comment (it had left an empty quote whose span ended before it started).
- 22cc2ae: Under `strict`, a `%%` comment at a quoted task item's own indent (`> * [x] a` / `>   %%`) stays inside the item; the item's width was measured past its box, so the comment's line read as lazy and split the quote in two.
- 9a22b75: Formatting keeps a shortcut or collapsed reference in its own form where its text holds markup or escapes: `![foo *bar*]` and `[Foo*bar\]]` were written as full references, `![foo bar][foo *bar*]`, which read back as another kind of reference. An edited text is still written in full. Under `legacy`, a task item whose HTML block opens with spaces keeps them after the box, so a block written below it stays inside the item.
- 9cb3440: Under `strict`, link references stay consistent with the definitions they can see. A definition taken into a comment defines nothing, so a reference micromark had linked to it is text again (with `bareFootnoteRefs`, a `[^x]` is a footnote reference); with `bareFootnoteRefs`, a `[^x]` matching a link definition of `^x` from a comment's tail stays text, as `[foo]` does there; and a second label split by a comment on the same paragraph (`[^%%%%]` / `[^_a_]`) is a reference too. A shortcut reference whose text the writer escapes is written with its raw label, not as a full reference.
- 2e550e2: The checked writer no longer turns a repair away by reading the region around the difference
  alone where the note defines a link or footnote label outside that region. Read alone, a
  reference to such a label is text, so a correct respelling looked wrong.
- bb54aa5: Formatting a note that does not read back as written is about twice as fast in the worst cases:
  checked writing reads each candidate's changed blocks on their own first, and reads the whole note
  only for a candidate that passes.
- 6e13a45: With `keepComments: false`, formatting keeps more of what a removed comment leaves. The empty
  comment that holds two nodes apart is now also tried near the first difference when the
  region is full of backticks or brackets: a callout whose title was left `~~~~~` over code
  fences came back with a fence on its title line. And a literal backslash before a space is
  no longer escaped when more text follows, so `\ %%%%a%%%%#a` keeps its tag.
- e4d180d: Under `strict`, a bare `$$` block in a nested quote keeps a lazy line that holds some of the quote's markers (`>>$$` / `>a` / `>b` is a block holding `a` and `b`), as Obsidian reads it. Such a line was read as a quote of its own, which ended the block.
- eb5acae: Under `strict`, a setext heading directly under a link reference definition starts on its own line (`[foo]: /url` / `bar` / `===` puts the heading at `bar`), as `legacy` and Obsidian place it. It started at the definition, so the two overlapped; stock `remark-parse` does the same, so this is a deliberate position difference from it on CommonMark spec example 215.
- fb4a43f: Under `strict`, a shortcut or collapsed link reference whose label holds an escape is written with the label as spelled. `[bar\\⇥]` under `[bar\\]: a` was written in full with its decoded label, which names nothing, and came back as text.
- 91e97b3: Under `strict`, a `[^]:x` line taken off a footnote definition after an empty quote stays text, as footnote rule 3 has it everywhere else; it had become a link definition of `^`.
- 3299eec: `strict` reads `$` and `$$` as Obsidian does in more places, each asked of the live app. A `$$` on its container's last line holds no block whatever follows it on the line (`$` over `$$a` closes the formula and leaves `$a`), and still closes a single-dollar formula opened above it (`$` over `··$$` holds a line ending, two spaces and `$`). Anywhere a line follows, a lazy one included, `$$a` in a quote or list item opens a block, where it was read as text. The columns a list item's indent leaves of a tab are no part of a formula's value. Math blocks, and the reading pass's line mapping, count `\r` and `\r\n` as line endings, so a `\r` document's block no longer holds its prefixes and closing fence. Formatting keeps the `$` that pairs with a footnote label's own `$` under `bareFootnoteRefs` (`[^$[]$$a$`).
- 7939c06: `strict` reads more documents the same with `\r\n` and `\r` line endings as with `\n`: comments in quotes and list items and a comment closer's tail, nested footnote labels, lazily split definitions, `bareFootnoteRefs` labels (which no longer cross a `\r`, and keep their positions), a display formula opened mid-line in a list item, blank code lines in a definition, a `%%` line ending a quote it follows lazily, and an unclosed comment in a definition ending at a blank line. Line counting and line starts in those passes now follow micromark's line endings.
- 85f45ec: `strict` with `lineOffsets: false` no longer grows a `>` on every format of a `$$` block in a nested quote: the passes that strip container prefixes record the line table internally whatever the option says, and it is removed from the finished tree when the option is off. A footnote definition's lazy line after a block reads the same with `\r\n` and `\r` line endings as with `\n` (`[^2]:---` over `b`, as Obsidian reads it).
- cfcf549: Under `strict`, a tab before a closing `$` blocks it as a space does, as in Obsidian: `x $a⇥$ y` and `$` over `⇥$` are text, while `x $a⇥b$ y` stays math. The columns a list item's indent leaves of a tab do not block it (`+ $a` over `⇥$` is math, as in Obsidian).
- 25fb9cd: Formatting under `strict` keeps a tag before attention that opens with a literal `~` (`#aa*~*`): the tag's last letter is no longer written as a character reference, which cut the tag short, and the `~` stays bare, so the emphasis opens after the tag as it did in the source.
- 3e0ac7b: Formatting under `strict` keeps a tag written straight before bold or emphasis that opens with a web address, when `](` follows: `#t**https://e.test/p**](…` was written `#ta&#x67;…`, a different tag.
- 0af906f: Formatting under `strict` keeps a tag whole before nested emphasis that opens with a bare web address, such as `#tag****https://e.test/p****`. The tag's last letter was written as a character reference, which made it a shorter tag.
- e916451: Formatting under `strict` keeps a web address inside a link's text in angle brackets, such as `[*<https://e.test>*, l](u)`. It was written bare, which no longer reads as an address there.
- cb9ea08: Formatting keeps whitespace at the end of a table cell. It was written as plain padding, which every reader trims, so a cell such as `|a&#x20;|` came back as `a`; it is now written as a character reference. This also lets a cell ending in whitespace hold nested emphasis such as `*_**g**_ *` under `legacy`, which formatting had turned into a different nesting.
- f0e066c: Formatting keeps the escape on punctuation straight before a tag (`\^#a`, `[*a*]#a`), and under `legacy` a space opening emphasis before a tag (`a* #a*`), so the tag survives. Under `strict`, a tag chained straight after one that is text (`[#a#b`) is text too.
- 0b150e8: Formatting under `strict` keeps a tag whole before nested emphasis whose text opens with a character that is neither whitespace nor punctuation, such as a zero-width space. A note such as `#a/b***` + U+200B + `***` came back with the tag shortened to `#a/`.
- 1d35200: Formatting under `strict` keeps a tag whole before emphasis, strong text, strikethrough or a highlight whose content is an email, a `www.` address, a web address after an open `[`, or an emoji under nested markers. Such content was written in a spelling that starts with punctuation, so the tag lost its last letter (`#tag*a@e.test*` came back with the tag `ta`). The checked writer now falls back to the note's own spelling of such a paragraph or callout title, and does so whether or not math is enabled.
- 4ff0938: Formatting under `strict` keeps a tag whole before emphasis that opens with a web address holding a `*` in its path. A note such as `#a*https://e.test/p**em*` came back as the text `#a` followed by emphasis, the tag lost.
- 9512731: Formatting under `strict` keeps a tag whole before emphasis that holds a web address and is followed by strikethrough, as in `[ #tag*https://e.test/p*~~del~~`. The tag came back shortened by its last letter.
- 656e92a: Formatting keeps more text as text and tags as tags. Under `legacy`, a no-break space opening a line before `-`, `:` or `|` is encoded and `: -|` keeps its escape, so a paragraph does not become a table; trailing whitespace closing emphasis before a line break and a tag or an `&` stays raw. A tag character after a tag is written as a reference (`#a&ap;`), an empty bracket pair before a tag keeps its escape (`[\]#a`), a `#` opening an inline footnote keeps its escape, and content ending in `#` keeps emphasis off `_`. A run of `%` before a `%%` in the same text is escaped in full (`%\%%a%%`), and under `strict` emphasis at the edge of emphasis written `*` takes `_`.
- ea26421: `strict` keeps `[ ] x` as text in the paragraph after an empty list item (`-` / `[ ] x`). GFM's tokenizer marks that paragraph as the item's first content, so stock `remark-parse` with `remark-gfm` throws on it under the `development` condition and otherwise drops the box's characters, setting `checked` on the root.
- a9a48e5: Formatting keeps a task box on an ordered item written with `)`, which the writer uses for an ordered list straight after another (`1.` / `2) [a] a` lost its box).
- 90696a8: A task box GFM reads across a line ending (`- [` / `]`) records a space as its character, where the next `[x]` in the note was taken for it.
- 7f89334: Formatting a task item whose one-line text has a tag straight before bold, italics, strikethrough or a highlight now keeps the tag whole under `strict` when a sibling item follows. The source spelling the writer falls back to carried the item's own marker and box, so `- [ ]` was written over a sibling's `* ` and read back as two lists.
- dba255f: Under `strict`, formatting a tight list item that holds a quote, a list or a callout followed by a paragraph keeps the paragraph out of it, rather than writing it as the block's lazy line.
- 8d26939: Under `strict` with `parseComments: false`, a comment that takes the lines below it (an unclosed `%%` in a list item or quote) no longer keeps the blocks it took as children, which had put a list item inside a comment and a quote past its end.
- 44bffcd: Formatting keeps a block at an outer list item's column with `mdast-util-to-markdown` 2.2.1 and
  later too. Those releases write the blank line before the block themselves, and the checked
  writer now also tries moving the block alone.
- 46712aa: A wikilink's display text (`value`) no longer starts with the whitespace written after the `|`, under both presets, as Obsidian displays it: `[[note| shown]]` displays `shown`. The `alias` field keeps the alias as written.
- 13f6425: Formatting a wikilink whose target ends in `]` (`[[a] ]]`) keeps the space before its closer, so it no longer becomes a link to `a` and a stray `]`.
- 3cfecd9: Formatting a wikilink with an empty target and an alias (`[[ |a]]`, `[[#|a]]`) keeps the space before `|`: written `[[|a]]`, it read back as a link to `|a`.
- d66291f: A wikilink's heading keeps an escaped `#` as written under both presets, as Obsidian does: `[[note#a\#b]]` links to the heading `a\#b`, where it used to link to `a#b`. The display still splits at every `#`, so it shows `note > a\ > b`.
- 52f9a3f: Wikilinks follow two more of Obsidian's target rules, under both presets. A body that opens with `|` has no alias, so every `|` in it belongs to the target: `[[||b]]` links to `||b`, and `[[|a#b|c]]` links to `|a` under the heading `b|c`. A heading with no path before it keeps its leading whitespace: `[[# h]]` links to the heading ` h`, still displayed as `h`.
- d4a646d: A wikilink target resolves as Obsidian resolves it before an alias. The whitespace ending the
  part the alias follows is trimmed, so `[[a | b]]` links to `a` and `[[a#h | b]]` to the heading
  `h`; the alias is kept as written. A target of whitespace alone is not split there: `[[ |y]]`
  links to `|y`, as `[[|y]]` does. An empty target before an alias is now written `[[#|a]]`.
- 19c0e08: Formatting writes three more notes back as they read without falling back to their source: a
  formula inside a highlight next to emphasis (`==$2$*;*==`, which could gain `&#xE01F;`), a
  heading over lines under a callout title a removed comment left empty, and an autolink opening
  strong text before a paragraph's last space.
- 4b2132d: Formatting spells three more shapes right on its first try, so checked writing no longer has to
  search for them: a `!` before a wikilink inside an inline footnote, a run of `=` before another
  construct where a later `==` could close it, and, under `strict`, a blank line before a block that
  cannot interrupt a paragraph in a tight list item.

## 2.2.6

### Patch Changes

- 6b438cc: Under `strict`, a tag now also starts after Unicode whitespace such as a non-breaking space (`a #tag`), as in Obsidian and under `legacy`.

## 2.2.5

### Patch Changes

- d7b8bc6: An empty comment (`%%%%`) under the strict preset with `parseComments` on no longer holds a second, unclosed comment: its body is empty, as under legacy.
- be20367: Formatting under `legacy` keeps emphasis nested in emphasis that cannot be written with `_` (such as one opening on a line break, `**` / `_a_` / `_*e`): the inner one is now written with `_`, so reading the output back no longer closes the outer one at the inner one's opener.

## 2.2.4

### Patch Changes

- f941d04: `strict` runs its passes at parse time, as `legacy` does its reading. They re-parse the document and fragments of it (callouts, comments, footnote definitions), so as a transformer they discarded what plugins registered before this one had done to the tree: in Quartz, GitHub-flavored-markdown's SmartyPants and `replacements` were undone in any note holding a callout. `processor.parse()` now returns the finished tree under `strict`; a tree that did not come from this parser is still finished by the transformer.

## 2.2.3

### Patch Changes

- 23a6efa: `legacy`: a parsed tree no longer keeps a copy of the rest of the note for every table, list or other block the reader rewinds over. remark-parse 8 rebuilt the remaining text after each rewind, and the text nodes read afterwards held on to those copies, so memory grew with the square of the note: 2,000 small tables with a paragraph each (242 KB) kept about 240 MiB alive, and now keep about 9. The tree is unchanged.

## 2.2.2

### Patch Changes

- 25fd3aa: Types: a `callout` or a standalone `comment` inside a list item, quote or footnote definition is now allowed by the types, as both presets build them there. They were registered as root content only, so `item.children.some((c) => c.type === "callout")` did not compile. Also declared: `data.display` on `inlineMath` (`$$` math inside a paragraph, which Obsidian renders as display), and the writer's spelling hints, `data.spelledPath`, `spelledHeading` and `strippedBackslash` on `wikilink` (the new `WikilinkData` type) and `data.spelledLabel` on link and image references. The runtime code is unchanged: `dist/*.js` is byte-identical.
- 09f2ea7: Types: `math` and `inlineMath` nodes are typed without an extra import. Both presets build them, but the declarations never mentioned `mdast-util-math`, so `node.type === "inlineMath"` did not narrow unless the consumer also imported `mdast-util-math`. The package now exports `Math` and `InlineMath`, which brings that package's `mdast` augmentation along with the plugin, as `remark-math` does. The packages the declarations import (`@types/mdast`, `@types/unist`, `micromark-util-types`, `mdast-util-from-markdown`, `mdast-util-math`) are now `dependencies`, so they resolve under a strict package manager (pnpm with `hoist=false`, Yarn PnP), where they used to fail and leave the types as `any`. The runtime code is unchanged: `dist/*.js` is byte-identical.

## 2.2.1

### Patch Changes

- 6556256: A tag straight after a highlight's colour marker forms, as Obsidian reads it: `==🔴#t==` holds the tag `t`, where the marker used to stand against the `#`. Only the first marker, opening the highlight; an escaped `\#` stays text and is written back escaped. Both presets.
- d7ea738: `legacy`: a table indented one to three spaces before its first `|` reads that `|` as the end of an empty first cell, as Obsidian does (`   | a |` / `   | - |` renders one empty header cell). Obsidian reads such a table as pipeless, so every cell moves one column right. `strict` keeps GFM's reading.
- 35797a4: `strict`: a bare `$$` on the last line of a quote, list item or callout, or ending a note with no line ending, is text rather than an empty formula, as in Obsidian: `> $$` and `- $$` render `$$`, and `> a` / `> $$` continues the paragraph. A line after it inside the container still opens the block (`> $$` / `>`), as do lazy lines and a `$$` closing a span opened above.
- c356c66: `strict`: frontmatter whose closing `---` carries trailing whitespace ends at the `---`, as Obsidian's frontmatter section does, rather than past the whitespace.
- 8e7415d: A wikilink target that ends in whitespace and then a backslash before `]]` resolves to the target without either, as Obsidian does: `[[a \]]`, `[[ a \|b]]` and `![[ p.png \]]` link to `a` and embed `p.png`, where they resolved to `a ` and `p.png `. The displayed text keeps what was written, and formatting writes the target back as spelled. Both presets.

## 2.2.0

### Minor Changes

- d137f08: Add `bomOffsets`, off by default. With it on, a leading byte order mark counts in every
  position and in `data.lineOffsets`, under both presets, so an offset indexes the string that was
  parsed, on every line, with `\n`, `\r\n`, or `\r` line endings. Off, positions stay as they were:
  one short after a mark, which is what Obsidian's cache reports.
- 1f69157: A `callout` now carries its marker's place under both presets: `data.marker` spans `[!type]` and
  its fold character, and `data.lineEnd` is where that line ends. `> [!note]` has no `calloutTitle`
  and `> [!note] [^1]: def` has a zero-width one, so a consumer had to read the source to find them.
  Additive: the tree is otherwise unchanged, and rendering and formatting ignore the new fields.
- a4abfd0: Add the `inertFootnoteRefs` option, off by default. A footnote reference inside an inline footnote
  stays a `footnoteReference` with `data: { inert: true }`, where it was text: `^[x [^2] y]` holds a
  dead reference to `2`, defined or not. Obsidian reads no reference there, so the node refers to
  nothing. It is for a consumer reading the tree, a linter reserving a name, say, and is the same
  idea as `parseComments` for `%%`. `mdast-util-to-hast` renders every `footnoteReference` as a live
  call, so a chain that renders should leave it off.
- 6c4e5c5: Add the `keepUndefinedReferences` option, off by default and `legacy` only. A link or image
  reference this parse found no definition for stays a `linkReference` or `imageReference` with
  `data: { defined: false }`, where it was text: `[a] b` holds a reference to `a`. It is for a
  consumer parsing part of a note or a table cell alone, where the definition may be somewhere this
  parse never saw. A full reference nothing defines gets the same flag. A chain that renders should
  leave it off, since `mdast-util-to-hast` reads these differently from text.
- 4c575be: Add `@quartz-community/remark-obsidian/legacy`, a plain `parse(text, options)` that reads as the
  `legacy` preset does and bundles without `strict`'s micromark chain, the `toMarkdown` writers,
  or `unified`. The main entry is unchanged.
- 0aa58b7: A new `readsPastEnd` option, off by default and `legacy` only, records on `root.data.readsPastEnd`
  whether a top-level link definition would read differently with more lines after the end, for a
  caller parsing a note in parts.

### Patch Changes

- e146739: Two position and reading fixes on the default path:

  - Under `strict`, a leading byte order mark no longer changes how a note is read. The passes
    read the text the offsets index, so a callout, a definition or a comment behind a mark reads
    as it does without one.
  - Under `legacy`, a note with `\r\n` line endings no longer misplaces a block on a callout's
    empty title line (`> [!note] [^1]: def`): its start was shifted once per node sharing it.

- a680f89: A deeply nested list or callout under `legacy` no longer throws `RangeError: Maximum call stack
size exceeded` from the step that reshapes remark-parse 8's tree. That step now walks on an
  explicit stack, so the limit is the reader's own recursion. Trees are unchanged.
- 041b71b: Deeply nested trees no longer overflow this package's own tree walks. The writer's walks (over
  a comment's parsed body, for instance, which the writer never descends into) and five of
  `strict`'s passes now walk on an explicit stack, so a quote about 2,800 deep and a list about
  1,400 deep no longer throw `RangeError: Maximum call stack size exceeded` under `strict`. Output
  is unchanged. Formatting a deep list or quote is still limited by `mdast-util-to-markdown`'s own
  recursion, at about 520 list levels and 1,300 quote levels.
- b239f06: The highlight scan is now linear on a long run of `==` openers after whitespace (`==a ==a ==a `),
  under either preset. Each opener used to read to the end of the run, testing all it had read at each
  `==`. No tree changes. One limit stays under `strict`: over many lines (`==a\n`), parsing is still
  superlinear in micromark's `resolveAllText`, as `&&a\n` is with no plugin.
- d7a3f1d: `legacy` no longer takes quadratic time on a long run of `$` that close nothing, such as a line of
  prices: once a math opener finds no closer, later openers of its kind in that run skip the search.
  The readings are unchanged.
- 3b62a04: `legacy` reads a bare `&` after a character reference and a backtick as remark-parse 8 (and
  Obsidian) does: ``&#0`&/`` keeps its `` `&/ ``, where the reader's speed-ups read the `&` as
  U+FFFD.
- c97e5e9: The `legacy` strikethrough reader is now linear on a long run of `~~` openers with no closer
  (`~~a ~~a ~~a `, or one per line). Each opener used to read to the end of the run. No tree changes.
- c13aa4a: `dist/index.js` no longer holds an `eval` call. The bundled `format` package's fallback, which
  could not run there but read as `eval` to scanners, is removed at build time.
- 618bde7: `legacy` parses ordinary notes faster: a block not starting with `<` skips the HTML block reader,
  which built a regular expression on every call. No reading changes.
- caacd13: `legacy` parses ordinary notes faster: plain text holding no `&` skips the entity decoder. No
  reading changes.
- 35ba099: Under `strict`, a callout with no title (`> [!note]`, `> [!note]-`) now forms over `\r\n` line
  endings, and displays its type as it does over `\n`. It was read as a plain quote.
- 403b18e: Under `strict`, a callout inside a footnote definition keeps its title on a line of its own, so
  formatting no longer moves the lines under it into the title, and its title's positions stay
  inside the source when the definition sits in a `%%` comment.
- 17ec8d2: Under `strict`, a callout inside a footnote definition (`[^1]: > [!note] Title`) is now a
  callout, as Obsidian renders it in the footnote list and as `legacy` reads it. It was a plain
  quote.
- 15e06c0: `strict` reads a line of many highlights (`==a== ==b== …`) in linear time. Checking each highlight
  for emphasis opened before it paired every earlier emphasis run of the paragraph again; the
  pairing is now carried forward from one highlight to the next. The trees are unchanged.
- c0c1af6: Under `strict`, `$$…$$` math in a callout's title or body (and in other re-read fragments) is
  display math again, rendered as a block. Formatting such a formula when it holds a `$` no
  longer closes it early.
- f14b173: `strict` no longer takes quadratic time on a long run of `$` openers that close nothing, such as
  `$a $b $c …`, where a `$` after a space cannot close: once a `$` opener finds no closer, later `$`
  openers in the same paragraph skip the search, as `legacy` already does. The trees are unchanged.
- ad0c32d: `strict` no longer takes quadratic time in its own passes on a paragraph of many inline nodes,
  such as a long run of emphasis or footnote references. Each pass found a visited node's position
  by scanning its siblings; it is now the position the walk already holds. The trees are unchanged.
  A long run of emphasis or highlights is still superlinear in stock `remark-gfm` and `remark-breaks`,
  which scan siblings the same way.
- e65db04: Formatting under `strict` no longer renames a tag that emphasis or strong follows in two shapes:

  - **A web address opening the emphasis.** `#tag*https://e.test/p*` was written
    `#ta&#x67;*<https://e.test/p>*`, a tag named `ta`. A literal address that opens emphasis,
    strong or strikethrough and ends a word is now written bare, as GFM reads it back.
  - **Strikethrough opening the attention.** `#tag**~~del~~**` came back as `#ta&#x67;**~~del~~**`.
    micromark opens attention before a `~` whatever precedes it, so the tag is now written as it is.

- b931f11: `LICENSE-THIRD-PARTY.md` now carries a notice for every npm package bundled into `dist/index.js`.

## 2.1.1

### Patch Changes

- 9cd7ce4: Formatting keeps an empty strikethrough (`~~~~` mid-line, which Obsidian reads as one) with `mdast-util-gfm-strikethrough` 2.0.1, which writes strikethrough as attention and dropped it as empty.
- fe0311f: A `%%` comment inside a footnote definition no longer grows indentation on a whitespace-only
  line each time it is formatted.
- 484b410: Declare `mdast-util-to-markdown` `^2.2.0` as a peer dependency. The Markdown writer this package adds to `remark-stringify` relies on `mdast-util-to-markdown` 2.2's attention handling; with 2.1.x in your tree (as `remark-stringify` 11 can resolve), serialising emphasis recursed until the stack overflowed. npm now installs 2.2 alongside this package, and `remark-stringify` uses it.

## 2.1.0

### Minor Changes

- b1f3a48: Under `strict`, `%%` comments, footnote references and callout titles follow Obsidian 1.15.0
  more closely:

  - A `%%` comment spans lines only when its `%%` opens a line with no other `%` on it, as in
    Obsidian. `a %%x` / `y%% b` and `%%%` / `text` / `%%%` are now plain text, as Obsidian renders
    them, not comments.
  - A footnote reference whose definition another rule turned back into text is text too
    (`[^1]: def` / `····[^2]: two` / `use[^2]`). Unchanged with `bareFootnoteRefs`.
  - A bare URL in text rebuilt by Obsidian's footnote rules is linked, as GFM links it everywhere
    else (`[^[[https://e.test]]]`).
  - `> [!note] &#x20;` is an empty title, as Obsidian displays it, and a callout title holding a
    bare URL no longer takes the lazy line below it.

  Formatting keeps more documents as they were:

  - An empty callout title over code, a comment or a paragraph is written `> [!note] &#x20;`, so
    it stays empty instead of displaying the type.
  - Under `legacy`, a tag straight before emphasis, strong or strikethrough keeps its last
    character, which was written as a character reference (`#ta&#x67;*%%*`).
  - Nested emphasis and strong keep their nesting (`_**#a/b**_`, `*_**x**_*`, `**_*x*_**`).
  - A `_`, `-` or `/` escaped after a tag stays escaped; emphasis after a tag uses `*`.
  - A formula opening a highlight no longer gains a space; a `=` opening one at a line start is
    encoded.
  - Under `legacy`, a full reference keeps its label as written (`[x][&amp;]`).
  - An empty wikilink alias (`[[a|]]`) is kept.
  - A heading of footnote references over two lines is written as setext.
  - A block comment ending in `%` closes on its own line.
  - A footnote label inside a paragraph keeps its `:` from making a definition.

### Patch Changes

- 72435b2: More of the million-document fuzz's families, fixed.

  - **Labels holding a wikilink (`strict`):** a footnote label holding a wikilink across a quote's
    continuation line (`> [^[[a#^blk]` / `> 00]]`) no longer gains a `>` on every format. A
    footnote label holding `[[` inside link text keeps the link.
  - **Tags:**
    - A tag on a bracket pair split over lines (`[^1` / `1]#tag`) keeps its tag.
    - The text `#tag` at the start of link text stays text.
    - In `legacy`, whitespace opening bold before a tag no longer hides the tag.
  - **Formulas:** a `$$` formula holding a single backslash (`$$ \ $$`) reads back the same.
  - **Strikethrough (`legacy`):** a `~` against a strikethrough's delimiters no longer closes it
    early.
  - **`&` before a no-break space (`legacy`):** an `&` followed by a no-break space after a
    character reference keeps its meaning when formatted.

- 5efaf49: The largest families a million-document fuzz found, fixed.

  - **Emphasis around a `*` (`legacy`):** emphasis around a formula, code, a wikilink, a comment,
    a footnote label or nested emphasis holding a `*` (`_$a*b$_`, `_![[*em*]]_`, `_[*em*](u)_`)
    is written with `_`. Written with `*`, remark-parse 8 closed it early.
  - **Runs of `=`:** a run of three or more `=` (`======`, `# ========`) is written so no pair in
    it opens a highlight, under both presets.
  - **Footnote definitions (`strict`):** whitespace-only lines of a `$$` block inside a definition
    no longer grow by four spaces on every format, as was already fixed for code.
  - **Fence-like lines (`legacy`):** a line starting `~~~`, an empty strikethrough at a line start,
    and strikethrough text starting with `~` are written so they cannot open a code fence once
    the line's indent is gone.
  - **Positions (`strict`):** a callout's body over a line holding a literal URL no longer starts
    inside the title. A `%%` comment after a blank line in a footnote definition is a block of its
    own, as `legacy` reads it, instead of being folded into the definition's first paragraph.

- 0886397: Read four character rules as Obsidian does, found by sweeping one character at a time against
  the app.

  - A wikilink's or embed's resolved target is NFC-normalized, so `[[café]]` written with a
    combining accent links to the composed `café`, as in Obsidian. What the link displays keeps the
    author's spelling. Both presets.
  - U+2028 and U+2029 end a wikilink, as a line ending does: a link whose target holds one is no link. U+0085
    stays inside one. Both presets.
  - A task box holds one UTF-16 unit that is not a line terminator: a box holding U+2029 is no task
    under `strict` either (it already was not under `legacy`).
  - Under `strict`, footnote labels match and are named lowercased, not case-folded:
    `[^ßb]` no longer reaches a `[^SSB]` definition, and `[^aᾭb]` is named `aᾥb`.

- e8a2b0b: Formatting a document keeps what it says, and stops.

  Found by a new invariant fuzzer over generated documents under every preset and option set:

  - `$$a\$$b$$` grew by five characters on every format, and `$a\$ $b$` turned into display
    math: the math writer lengthened the fence past escaped `$` runs. A formula whose `$` runs
    are all escaped is written back with the fence it was read with.
  - `\%%note%%`, `\==mark==` (mid-line) and `\#tag` lost their escape when formatted, turning
    text into a hidden comment, a highlight or a tag. They are escaped where they would form one.
    `C#` and `page#section` are left alone.
  - `[[target\]]` was written back as `[[target]]`. The backslash Obsidian drops when it resolves
    the target now goes back where the author wrote it.
  - Under `strict`, an inline footnote spanning lines (`^[a` / `b]`) lost its line ending, so
    formatting joined the two words.
  - Under `strict` with `bareFootnoteRefs` on, as Quartz passes it, three shapes grew without
    bound: a footnote label reaching past a line ending (no longer a reference, since a label
    holds no whitespace), and text after a reference rebuilt from the raw source, keeping an
    escape's backslash or a list's indent.

- 5ad6de4: Formatting now reads back as the same tree in many more documents, not only the same words:

  - A wikilink target keeps a backslash before `]`, as Obsidian does: `[[a\]b]]` links to `a\]b`
    under both presets, and `strict` no longer ends the link at the escaped bracket.
  - A task box over a block other than a paragraph (a footnote definition, a heading, code) is
    written back, where it was dropped.
  - A callout whose title line holds a block (`> [!note] [^1]: def`) is written that way, so the
    block stays on the title line; code, `%%` comments and paragraphs are written below the marker
    instead.
  - A wikilink target is written as the author spelled it: a no-break space in a target and
    decomposed accents no longer come back normalized.
  - An empty task item (`- [ ] `) keeps its box.
  - A line holding only a no-break space after a line break is written `&#xA0;`, which
    remark-parse 8 does not read as a blank line.
  - Emphasis inside emphasis that ends in a tag is written `_*#tag*_`, not `**#tag**`.
  - An empty `$$$$` formula at a line start keeps its `&#x20;` prefix.
  - Under `strict`, an inline footnote that `[^` turns back into text keeps what it held:
    `[^[^<https://e.test>]]` keeps its autolink instead of flattening it to text.
  - A `%%` comment that is a block of its own stays one.
  - Under `legacy`, a footnote definition with several blocks inside a list item keeps them all.
  - A run of `#` after an escape is escaped in full, so `\######x` stays text.
  - Under `strict`, a callout's `title` follows its title nodes after the reading pass.
  - A single-line formula with content no longer gets an `&#x20;` prefix.

- 04707ab: Formatting keeps a document's words in the shapes the invariant fuzzer still found. Of 31 of
  600 generated documents whose words changed on format, one is left.

  - **Callout titles kept no escapes.** `> [!note] *em\*` came back as emphasis, and `\[[b]]` as a
    wikilink.
  - **Tags:**
    - A tag after a bracket pair (`a [x]#t`) or after leading whitespace (`[^1]:     #tag`) was
      lost.
    - `\\#t`, a tag after an escaped backslash, keeps its tag.
  - **Highlights:** a `=` just before a highlight's closer is written as `&#x3D;`. Obsidian's
    closer scan ignores escapes, so `==mark` / `=` closed one character early.
  - **Inline footnotes:** a `]` inside one (`^[a\]b]`) and wikilink brackets inside one
    (`^[[[[[target]]]]]`) no longer end it early or leave it open. A `^` before a footnote
    reference is escaped so it does not open an inline footnote.
  - **Emphasis (`legacy`):** an emphasis ending in `*` is written with `_`. remark-parse 8 cannot
    close `*\*em\**`.
  - **Block comments:** a comment straight under a paragraph is written with its closer on its own
    line, so it stays a block.
  - **Math:**
    - A formula opening on a line ending, an empty formula (`$$$$`), a formula padded with
      whitespace (`$$⇥x$$`), and `$a\$ $b$` are each written so they read back the same.
    - A literal backslash before an encoded space, and a `&` after leading whitespace (which
      remark-parse 8 drops after `&#x20;`), keep their characters.
  - **`strict` parsing:**
    - A callout title followed by lazy lines that read alone as a setext heading kept the whole
      paragraph as its title. It now ends at its line, as in Obsidian.
    - A formula opened by a title's `$$` stays title text.
    - With `bareFootnoteRefs` on, no footnote reference is made inside a literal URL
      (`https://e.test/p[^1]`), as under `legacy`.

- 00234df: Formatting keeps a document's words in five more shapes, and settles despite an upstream bug.

  - **Footnote definitions (`strict`):** a whitespace-only line of code inside a definition no
    longer grows by four spaces on every format. `micromark-extension-gfm-footnote` leaves the
    definition's indent on such a line; that indent now comes off, giving the value `legacy`
    reads.
  - **A `^` before a wikilink or link** is escaped, so `^[[…]]` does not re-read as an inline
    footnote.
  - **Formulas:**
    - A formula ending in a `$` after whitespace, which the reader stepped over, is written as
      read.
    - A `$$` formula starting a line is written so it cannot open a math block.
  - **`legacy`:** link reference text holding an embed of `]` keeps its brackets. Emphasis that
    starts with strong is written with `_`, as remark-parse 8 pairs it.

- 3a14d46: The rest of what the invariant fuzzer found in its first 5,000 seeds. Every one of them now
  formats to the same words, under every preset and option set.

  - **Comments (`strict`):**
    - A comment two quotes deep, or opened on a lazy line, read part of its own body as a quote.
    - An unclosed comment two quotes deep swallowed a lazy line and `---` that Obsidian reads as
      a heading.
    - A defined footnote reference inside a comment was left as text; Obsidian indexes it.
  - **Emphasis spellings:**
    - remark-parse 8 reads `_***x***_`, `_u_**strong**` and `_[^*em*]_` only as written. The
      `legacy` writer now writes them so.
    - A tag ending emphasis or strong no longer swallows a `_` closer, under either preset.
  - **Link text (`legacy`):** wikilink brackets inside link text (`[[[[target]]](link](u)`) keep
    the link.
  - **Line breaks and formulas:**
    - A line break that opens emphasis or strong is written with a backslash, so a tag after it
      survives.
    - A formula line that would read as a setext underline under a quote is joined to the line
      above.
  - **Literal URLs (`strict`):** a `[^https://…]` label on an indented continuation line is a
    reference, as on one line.
  - **Ampersands:** a `%%` straight after a comment, and an `&` after a character reference
    anywhere in the text, keep their meaning when formatted.

- 08fcf4a: Under `strict`, emphasis around strikethrough or a highlight is written so it reads back the
  same: `_~~*em*~~_` and `_==**strong**==_` stay emphasis. A `_` marker is no longer chosen where
  it would close early: after a tag, or where the content starts or ends with `_`.
- 9e724eb: Three more shapes the invariant fuzzer found, closing its per-push list.

  - **Inline footnotes after an unclosed one (`strict`):** an unclosed `^[` stopped every inline
    footnote after it in the whole document from forming. `^[a`, a blank line, then `^[b]` held
    none. A speed-up meant for one paragraph applied to every later offset.
  - **Footnote labels (`strict` with `bareFootnoteRefs`):** a label holding `[` is read from its
    first `[^`, as under `legacy`. `[^_[^1]\_]` is one reference named `_[^1`.
  - **Callout titles (`strict`):** a formula opened in a callout's title and closed on a lazy line
    above `===` no longer keeps the whole paragraph as the title.
  - **`&` after a character reference:** remark-parse 8 reads a bare `&` before punctuation,
    anywhere after a character reference, as that reference's character (`&#65; x &,` reads
    `A x A,`). Formatting escapes such an `&`, including after the `&#x20;` it writes for a
    line's leading spaces.

## 2.0.2

### Patch Changes

- a2037e0: Render the formula of a `$$` block opened at the end of a line inside a quote or list item under
  `strict`.

  `1. Hello $$` / `   Math` / `   $$` held `Math` in the tree but rendered an empty
  `<pre><code class="language-math math-display">`: HTML renders from the `data.hChildren` that
  `mdast-util-math` builds at parse time, and the pass that filled in the formula left that hint
  empty. Two more passes had the same omission -- `$$` / `Math$$` rendered `Math$$`, and a formula
  holding a `:` or `.` next to a footnote label could render without it -- 86 documents of the
  test corpora in all, none under `legacy`. A list item's indentation is also no longer kept in
  the formula (`   Math` is now `Math`).

- df14872: Read a tag's characters as Obsidian does, under both presets.

  A tag now runs through anything but whitespace, ASCII punctuation other than `/`, `_` and `-`,
  and the General and Supplemental Punctuation blocks (U+2000-U+206F, U+2E00-U+2E7F). So `§`,
  currency signs, arrows, maths symbols and CJK and full-width punctuation continue a tag --
  `#§section`, `#a€b` and `#a「b」` are each one tag -- while `’`, `…` and `—` end one. Tags
  had been limited to letters, marks, emoji and digits, which missed 66 of 163 characters asked
  of Obsidian. Tags that begin with an emoji outside the BMP (`#📚/status/finished`) tokenize, as
  they already did since 2.0.0.

## 2.0.1

### Patch Changes

- 7e7bedd: Shorten the package description to fit npm's 255-character limit, which cut the 2.0.0 one off
  mid-word.

## 2.0.0

### Major Changes

- bf2a689: Parse Markdown the way Obsidian does, with two presets.

  `preset: "legacy"`, the default, is what Obsidian **delivers**. It parses with remark-parse 8,
  the parser Obsidian itself forks, plus Obsidian's own readers, so its tokens and positions are
  Obsidian's rather than an approximation of them. `preset: "strict"` is what Obsidian
  **intends**: the CommonMark, GFM and LaTeX it says it supports, plus the syntax it documents
  adding. It parses with micromark, as `remark-parse` does.

  The parser is vendored and bundled; nothing new is installed. The result is still ordinary
  mdast with this package's node types (`wikilink`, `highlight`, `tag`, `comment`, `callout`,
  `calloutTitle`, `footnote`), so every remark and rehype plugin downstream keeps working.

  **Upgrading from 1.x**

  - **Add the plugin after `remark-parse`.** Under `legacy` it replaces the processor's parser,
    so other plugins' micromark syntax extensions (`remark-directive`, `remark-frontmatter`, …)
    are not consulted; their transforms still run. Use `strict` if you rely on one.
  - **New behaviour is on by default**, each with an option to turn it off:
    - `frontmatter`: a leading `---` block is a `yaml` node.
    - `callouts`: `> [!type] Title` is a `callout` holding a `calloutTitle`.
    - `inlineFootnotes`: `^[ … ]` is a `footnote` node.
    - `keepComments`: a `%%` comment stays in the tree as a `comment` node instead of being
      deleted, rendered as an empty `<obsidian-comment>` that `rehype-obsidian` removes.
      `keepComments: false` restores 1.x.
    - `parseComments`: a kept comment's body is also parsed into its `children`, so a footnote
      reference inside one is a `footnoteReference`.
    - `positionedBreaks`: a soft line ending becomes a positioned `break`, as `remark-breaks`
      would make it. Off under `strict`; turn it off for a chain without `remark-breaks`.
    - `bareFootnoteRefs`: Obsidian renders an undefined `[^x]` as `x`. The reference stays a
      `footnoteReference` in the tree, so formatting writes `[^x]` back unchanged;
      `rehype-obsidian` drops the delimiters when rendering. Off under `strict`.
    - `lineOffsets`: `root.data.lineOffsets` holds remark-parse 8's table of how many columns
      each line's containers consume.
  - **A line break is written back as a newline**, not a trailing backslash, because this
    package is built for a chain with `remark-breaks`. `escapedLineBreaks: true` writes a
    backslash.
  - **`processor.parse()` returns the finished tree** under `legacy`; nothing is left for
    `run()`.
  - New exports: `RemarkObsidianPreset`, `RemarkObsidianFlags`, `COMMENT_ELEMENT`,
    `inlineFootnoteSyntax`, `calloutTransform`, `commentTailTransform`,
    `bareFootnoteRefTransform`, `mathDisplayTransform`. Nothing was removed.

  **Closer to Obsidian.** Against Obsidian's own recorded footnote answers, definitions and
  references agree on 6,830 of 6,844 documents, against 984 for 1.1.0. Of the 14 left, 10 are
  places where Obsidian's cache misplaces a fact and our position is the true one. The other 4
  are references that only the answers' recording correction holds, inside code or an unclosed
  fence. In those 6,830
  documents every definition and reference also has Obsidian's exact start and end offsets, as
  do all 869 recorded inline footnotes. Every recorded section and heading starts and ends where
  Obsidian says. `legacy` matches Obsidian's rendered output on all 3,469 recorded cases marked
  to match.

  **What `strict` keeps.** Its tree matches `remark-parse` and `remark-gfm` on every CommonMark
  and GFM spec example except the six that hold Obsidian syntax and the two task lists, where
  it adds `data.taskChar`. Obsidian's own syntax is read as Obsidian reads it, inside quotes and
  lists too, wherever the standards say nothing about it. Tab arithmetic, lazy-line and list
  quirks, and every other departure Obsidian's parser makes from the standards are `legacy`'s
  alone. In detail:

  - **Task boxes** hold any character (`- [-]`, `- [?]`), as Obsidian documents, with the
    character kept as `data.taskChar`.
  - **Footnotes** are in neither spec, so `strict` reads them as Obsidian does where `remark-gfm`
    differs. A label directly under a paragraph is more of that paragraph, not a definition. A
    `2.` line continues a definition's text, while a table, a link reference definition or a
    setext underline ends it. A label may hold `[` and a backslash escapes nothing in it. A `[^`
    label that is not a footnote's is plain text, not a link reference definition.
  - **A `%%` comment** ends at its closing `%%`, and the text after it takes the lines below it,
    in a quote or list item too. An opener on a lazy line of a quote or list item ends that
    container. Left open in one, a comment takes the lazy lines below it, up to a blank line or a
    line that starts a block. A `%%` line directly under a footnote definition's text is more of
    that text.
  - **A callout's title line stands alone:** the line under it starts a fresh block, and text
    after the marker is read as blocks, so a definition there is found by its references.
  - **A highlight crossing emphasis** goes to whichever opened first, as in Reading view:
    `**a==b**c==` is bold, `==a**b==c**` highlighted.
  - **Inside `^[ … ]`** a footnote reference is text.
  - **A tag starts** at a line's start, after whitespace, or right after a construct. A bracket
    pair counts as a construct whether or not it is defined, so `[x]#tag` holds a tag. A tag
    never starts against literal text: `a*#tag`, `&amp;#tag`, `x]#tag` and `##tag` hold none.
  - **A footnote label after a task box** is a definition inside the task item:
    `- [ ] [^1]: note`.
  - **A frontmatter closer with text after it** still closes the frontmatter, and the text is read
    as Markdown: `---[^1]: note` defines.
  - **A `---` opener followed by spaces or a tab** opens no frontmatter.
  - **`$$`** delimits display math as in LaTeX, including `$$x^2` on one line and a closing `$$`
    at the end of a line. Inside a quote or list item, a `$$` ending a line of text opens display
    math, and the text before it keeps its formatting. Left open in a quote or list item, a bare
    `$$` takes the lazy lines below it, while `$$y` there is text. A `$$` after a callout's
    marker is the title's text.
  - **`[[` straight after a bracket pair** is no wikilink: `a [x][[w]] b` holds none. Likewise
    **`[^x]` there** is no footnote reference: `a [text][^9] b` is text.
  - **`[^x](u)`** is a link to `u` wherever an inline link forms, whether or not `[^x]` is
    defined.
  - **A footnote label holding a `|`** directly under a table written without leading pipes is
    another row of that table.
  - **An inline footnote** continues over a lazy line.

  **Tree shapes under `legacy`,** each matching what Obsidian reports:

  - A block's position starts at its line, indentation included: ` ### foo` starts at column 1.
  - A `%%` that is not at the start of its line pairs only with a `%%` on the same line.
  - `$$ … $$` inside a paragraph, quote or list item is `inlineMath` with `data.display: true`,
    rendered with `math-display`, and its value keeps its line endings.
  - A `#` after another `#` starts no tag: `##tag` holds none, and `#a##b` holds only `#a`.

  **Formatting is stable.** Parsing and writing back with `remark-stringify` reaches a fixed point
  on every recorded case. Callouts are written back as their blockquote. An aliased wikilink in a
  table cell escapes its `|`. `$$` display math is written back as display math. Task lists and
  `%%` comments no longer throw `runSync finished async` in a processor holding an asynchronous
  plugin, as Quartz's does.

  **Security.** Published remark-parse 8 contains HTML tag expressions that backtrack
  exponentially — a 205-character line took over four minutes to parse — and quadratic
  expressions in two of its helpers. The vendored copy replaces them with linear equivalents,
  proven identical on every recorded document and on millions of generated inputs. The `legacy`
  reader stays linear on every pathological input the test suite covers. `strict` is tested
  against the same inputs. A run of `]`, which made `remark-gfm`'s footnote reader quadratic
  (32,000 of them took 23 seconds), is linear there.

## 1.1.0

### Minor Changes

- cfe8d89: Add helpers for finding wikilinks and embeds in a tree.

  `collectWikilinks(tree, { embedded })` returns wikilink nodes in document order,
  optionally filtered to embeds or plain links. `collectEmbedPaths(tree)` returns
  the target of every embed, covering both `![[target]]` wikilinks and mdast's own
  `image` nodes, deduplicated and in document order. `isWikilink` and `isEmbed`
  are exported as type guards.

  Consumers previously had to hand-roll a visit and know that `embedded === true`
  is what separates an embed from a link, so that rule was duplicated in every
  dependent. It now lives in the package that defines the node.

  Because these walk the tree rather than the source text, content inside fenced
  and inline code is excluded structurally: it parses to `code` nodes and is never
  visited.

## 1.0.0

### Major Changes

- Stable 1.0 release. All `@quartz-community/*` dependencies now use `^1.0.0` ranges.

  Pre-1.0 caret ranges pinned the minor version (`^0.2.1` means `>=0.2.1 <0.3.0`), so
  published fixes to shared packages could never be resolved by dependents. Moving the
  ecosystem to 1.0 makes caret ranges behave conventionally.
