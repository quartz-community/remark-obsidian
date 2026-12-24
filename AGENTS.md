# AGENTS.md

Operational brief for `@quartz-community/remark-obsidian`. Everything here is a fact that cost
measurement to establish, or a trap that has already wasted a session. Prose belongs elsewhere.

## What this package is

A remark plugin that makes a remark pipeline parse Markdown the way **Obsidian** does.
Correctness is measured, not asserted: a harness renders a generated corpus inside real Obsidian
and compares against our output, and a referee corpus of **6,844 documents** holds Obsidian's own
`metadataCache` answers.

Obsidian internally runs a fork of **`remark-parse@8`** (rp8) — the pre-micromark architecture, a
line-oriented tokenizer loop with an explicit `interruptors` list. **Since 2.0 `legacy` parses
with rp8 itself**; `strict` parses with micromark.

The 1.x effort corrected micromark towards rp8 with ~100 passes and recorded every measurement
of it here, about 2,500 lines. That record went with the code it described. It lives in git
history under the `archive/main-pre-2.0` tag, and the 2.0 development commits cited below live
under `archive/rp8-legacy-prototype`. Read the old record before re-attempting anything on
`strict`'s micromark path that sounds familiar; most of it has a refusal with numbers.

## Obsidian 1.16.2: what moved, and what follows it (2026-12-24)

1.16.2 went public on 2026-12-22. The recorder tracks `latest`, so every fuzz run turned red the
next morning with no change here; `fuzz.yml` now pins the release it records (#400), and
`parity.yml` keeps tracking `latest` to see the next one first. Both presets follow 1.16.2.
Each rule was asked live with controls, and every recorder was first run on 1.15.1, which
reproduced the committed answers (the control).

- **An undefined `[^x]` is a reference.** Rendered as a marker labelled `x` that links nowhere,
  and listed in `metadataCache.footnoteRefs`, which is NO LONGER DEFINITION-GATED: the plain
  cache equals the old augmented answer in 6,772 of 6,844 referee documents. It takes no number
  (`a[^nodef] and ^[x]` still names `[inline0`). Not in code, escaped, or `[^ a]`. `legacy`'s tree
  already held it; `strict` turns `bareFootnoteRefs` on by default. The projection renders and
  lists undefined references, the inline-note numbering still counts defined ones only.
- **Frontmatter closes only on a bare `---`**, trailing spaces or tabs allowed and taken by the
  block; `---x`, `----`, `--- | ---` are content, and with no bare closer there is no frontmatter.
  This reverses D2's "a closer with a tail" for both presets: `frontmatterTailTransform` is gone
  (the extension already reads 1.16.2's rule), `legacy`'s regex is exact. `overnight#132`, the
  P1-like tail recorded below, closed with it.
- **Tables (`legacy`):** a `|` after leading whitespace opens a piped row, so `·| a |` /
  `| --- |` is a plain table (C1's empty first cell is gone) and a label under it defines; a
  piped table continues over a row indented four columns or by a tab, and a piped row needs a `|`
  past its first character (`··| c` is a row, a flush `| c` is not). A pipeless table's indented
  `|` line is code. `strict` reads GFM, which now coincides on 11 of `parse-triage`'s 14 tables.
- **A lone `^id` as the note's first block** stays a paragraph naming nothing (projection);
  with a block straight under it, or a line of spaces, it is stripped as before.

Hidden behind the gate until now, and recorded rather than fixed: the cache's P2 column shift
also hits an undefined reference on a lazy line under a callout title (28 `compose` cells), and
its P1 offset defect one in a `%%` comment (`comment [ footref ]`).

Measured: contract 3,469 / 3,471 on 1.16.2, the same ids. Referee (`legacy`): **6,835** of
6,844 against a 1.16.2 recording of the cache (left: the 9 recorded cache misplacements), 6,767
against the vendored answers, which are upstream's 1.15 recording and stay untouched.
`strict-measure` (against the vendored answers): recorded 2,966 -> **2,981**, definitions 5,350
-> 5,341 (all 11 lost answered otherwise by 1.16.2), references 1,526 -> **6,137**; 97 lost, every
one at a structure `strict` reads by the spec where `legacy` has code, HTML, math or a
definition, so the bare reference it now reads sits in text Obsidian does not have. Against the
1.16.2 recording `strict` reads definitions in 5,355 and references in 6,176.

**Trap: a recorder that shells out to `obsidian` must run under `obsidian-live run`.**
`compose.mts` calls the `obsidian` CLI, which outside the wrapper is the user's own app.

## 2.0: `legacy` IS remark-parse 8

The micromark-era conclusion "the remaining gap is architectural" was right, and the architecture
changed. Upstream `obsidian-footnotes`' reader -- rp8 plus ~10 short Obsidian readers registered
through rp8's own tokenizer tables and interrupt lists -- asserts agreement with every answer file
vendored here except the four P1/P2 documents. Ported, and finished, it measures:

|                                      | micromark (pre-2.0) |         2.0 |
| ------------------------------------ | ------------------: | ----------: |
| referee                              |               6,307 |   **6,830** |
| contract gate, `match` cases         |       3,447 / 3,447 | 3,469/3,469 |
| positioned oracle divergences        |                  20 |       **8** |
| RAW positions vs `compute`: sections |               97.4% |    **100%** |
| RAW positions: headings / list items |        94.2 / 82.2% | 100 / 92.4% |

1.1.0, the last release before 2.0, agrees with the referee on **984** (stock `remark-parse` +
`remark-gfm`: 983) — scored through the referee's own test, artifact exclusion included.

The RAW row is the one to remember: `normalize.ts` compensates for micromark's offsets in several
places (heading and paragraph starts, empty item ends), so the positioned oracle UNDERSTATED how
far the micromark tree's own positions were from Obsidian's. rp8's are Obsidian's.

Of the 14 referee documents left:

- **10 are Obsidian cache misplacements, where our position is the character's**, so they must
  not be fixed:
  - the 4 P1/P2 documents already recorded;
  - 5 more P2 (`broad#124`, `#147`, `#189`, `#290`, `#299`);
  - one P1-like frontmatter tail (`overnight#132`).
- **4 carry references only the CORRECTED answers have** (inside code / an unclosed fence).

There were 16. The other 2 held references on lines with no text; `referee-spans.json` names
those 3 references as recording artifacts and the referee now excludes them (6,828 → 6,830).

**The referee compares full spans now, and every one agrees.** `record-referee-spans.mts`
re-asked the live cache (1.15.0) for all 6,844 documents, which takes about 15 seconds, and
kept what the vendored tuples drop: start offset, end line, end column and end offset. It keeps
them in `referee-spans.json` BESIDE the vendored files, which stay upstream's and untouched.

- **The recording reproduced the vendored answers exactly:** 5,278 of 5,278 definitions and
  18,704 of 18,709 references by name, line, column and end line.
  - 3 references are the artifacts above.
  - 2 are `fuzz#1239`, whose vendored answer is upstream's corrected list, left unplaced.
- **Over the 6,830 agreeing documents:** 5,258 definition spans and 18,628 reference spans
  agree, all of them. A known-positive control (every reference's end offset shifted by one)
  flags all 18,628.
- **Inline footnotes, a new dimension:** 869 of 869 documents agree, 971 of 971 `[inline<n>`
  spans. They opened at 807. Both causes were the projection, `computeOurs`, not the parser:
  - It skipped a `%%` comment's subtree, so an inline footnote inside one was never reported
    (48 cases). The cache indexes them, as it indexes references there.
  - It numbered an inline footnote by every reference before it, where the cache numbers each
    footnote once, at its first reference. Settled live with a control: `a[^1] b[^1] ^[x]`
    names `[inline1` and `a[^1] b[^2] ^[x]` `[inline2`.
- **Gate:** `referee-spans.test.ts` holds the file to the vendored rows, so a re-sync without a
  re-recording fails there.
- **The recorder:** `ask()` became `askFull()`, which keeps every position, plus the reduction
  to tuples; `ask()` is byte-identical over all 6,844 documents.
- **The text projection** also stopped hiding what follows a quote ending in an unclosed
  comment (moving four `probe/quote-comment-deep` cases to `match`).

**The six "column" documents were mislabelled, and all six are the cache, not us.** They had
been recorded as "BOM, two RTL names, a frontmatter closer, two off by one to three". None
holds a BOM, and the names are irrelevant.

Five put a footnote on the first line under a callout title, where the callout is nested in a
list item. Probed live (1.15.0), with controls:

| document                                                        | Obsidian      |
| --------------------------------------------------------------- | ------------- |
| `> [!note] T` / `> ab[^1]` -- not nested                        | true column 4 |
| `10.  > quote` / `> ab[^1]` -- nested, no callout               | true column 4 |
| `10.  > [!warning]- T` / `> x` / `> ab[^1]` -- second body line | true column 4 |
| `+  >`, `*····>`, `2)⇥>` callouts                               | +1            |
| `10.  >` callout                                                | +3            |
| `- [ ]····>` callout over a `⇥>` line                           | +3            |

The cache's OFFSET moves with its column. `10.  > [!warning]- T` / `> ab[^1]` reports offset 28,
which is the `]` of `[^1]`: the position points at the wrong character, so a consumer editing
by it would edit the wrong text. That is P2, "reports `[^1]` at column 9 instead of 6", with a
shift that is not simply the container's width.

The sixth is `---` / `a: 1` / `---- [ ] [^2]: two`. Obsidian puts the definition at column 6,
which is the space inside `[ ]`; the label starts at 9. A plain reference in a closer's tail
(`--- x[^2]`) is placed right, so it is the task item inside the tail that the cache measures
without the `---`.

So legacy is at every agreement the oracle can grant: it agrees on all 6,830 documents whose
answer is neither a cache defect (10) nor one only the corrected answers hold (4).
Reproducing the defects would cost a true position each, and the shift has no derivable rule.

**Markdown inside HTML is CommonMark in Obsidian too**, so both presets read it the same way.
Obsidian's developers give performance as the reason for its HTML handling, which makes it
`legacy` territory by the intends/delivers rule; it happens to coincide with CommonMark. The 14
`probe/html-markdown/*` seed cases pin it: inline vs block tags, blank lines inside and around
the block, a quote, a list item, `markdown="1"`. Reading View agreed with the detached capture
on all 14. The one case that diverged was the projection: the recorder counts every DOM `<mark>`,
`<strong>` and `<em>`, raw HTML included, so `normalize.ts` now projects a raw inline element
from the sibling run between its tags.

**Where it lives.** `src/rp8/reader.ts` (Obsidian's readers, ported with attribution, plus
highlights, tags, positioned soft breaks, and the speed-ups), `src/rp8/adapt.ts` (rp8's tree to
this package's node types), `src/rp8/list.ts` (rp8's list reader with the two B3/B8 changes),
`src/rp8/vendor/` (rp8, remark-footnotes 2, remark-math 3, parse-entities 2 -- see its README for
every change made after conversion). `remarkObsidian` installs the reader as `this.parser` under
`legacy`, so it must be `.use()`d after `remark-parse`. The 14 `legacy*` options and
`taskReparse` are GONE, along with the 41 modules only they reached: micromark's legacy
constructs and the passes that emulated rp8. No release ever carried them, which was checked
against every published tarball, so nothing was deprecated. `strict` turned all of them off, so
the deletion is byte-identical. 4,147 documents under `strict`, `strict` with each option
flipped, and `legacy` gave 70,499 tree-and-stringify fingerprints, and none moved. Standing
down `calloutTransform` moves 119 documents per configuration, which is the known-positive
control. Where an archived commit names one of those passes, it is history.

**`strict` runs 17 passes, not 76.** Each call site was stood down alone over the 676 spec
examples and the corpus, under `strict` and under `strict` + `bareFootnoteRefs`. None was needed
for a spec example. Three worked AGAINST the spec: `definitionColumn` (`link-reference-definitions/193`),
and `shortComment` with `commentRegion` (`raw-html/626`, which closed with them, emptying
strict's LEAK list). A kept pass does one of four things:

- implements documented syntax: callouts and their title line, any-character task boxes,
  `$$` display math as LaTeX delimits it, a comment ending at its closer;
- repairs an extension where CommonMark and Obsidian agree: frontmatter, remark-math's item
  extents, micromark's split indented code;
- keeps positions;
- carries out an option the caller turned on (`bareFootnoteRefs`, `positionedBreaks`,
  `parseComments`).

The other 59 imitated what Obsidian's parser delivers, and went with 57 modules and `score.mts`.
That instrument scored candidate micromark passes against the referee. The new chain equals the
old one with those 59 stood down on 66,352 document-and-configuration pairs; leaving one
(`definitionLazy`) on moves 219, which is the control. `legacy` is byte-identical. An
audit of the removed passes' own examples found four of them DELETING user text under `strict`, and two breaking its own options: one emitted undefined
`footnoteReference`s and one emitted `break`s.

**How to decide a case (user, 2026-10-27).** Where the docs are silent, `legacy` follows
Obsidian's behaviour and `strict` follows CommonMark/GFM. The exception is behaviour of an
Obsidian EXTENSION that disagrees with them, where `strict` follows Obsidian too. Where the docs
and the behaviour disagree, the behaviour wins: the docs go stale. So a CommonMark/GFM construct
(lists, quotes, tables, link definitions, tabs) is the spec's under `strict`, and Obsidian syntax
is Obsidian's even inside one.

**Footnotes under `strict` read as Obsidian reads them.** They are in neither spec: GFM froze in
2019, before GitHub shipped them. Obsidian's syntax table lists them, but it lists GFM's
strikethrough and task lists too, so it cannot decide what counts as Obsidian's own. 48 live
probes measured how close Obsidian is to `remark-gfm`: 34 identical, and every difference came
from remark-footnotes 2. Three rule differences followed, plus one that GFM causes:

1. a label directly under a paragraph is that paragraph's text;
2. a `2.` line continues a definition, while a table, a link definition or a flush setext
   underline ends it;
3. a label may hold `[`, and a backslash escapes nothing in it;
4. a `[^` label that is not a footnote's is text, never a CommonMark link definition (GFM makes
   one).

Two of Obsidian's behaviours are deliberately NOT followed: the 1,024-character ender window
(an implementation limit) and column 0 for an indented root definition (a position).

The label rules (3) live in a vendored `micromark-extension-gfm-footnote`
(`src/lib/syntax/footnote.ts`), whose constructs are renamed and replace upstream's through
`disable`. The rest cannot go in the construct: micromark does not tell a container start
whether it interrupts a paragraph on a LAZY line. So `obsidianReadingTransform` re-parses an
EDITED copy with the same line structure, using two edits:

- swap one character (the label's `:`, the marker's `.`/`)`) for a private-use placeholder,
  restored in every value afterwards;
- insert a blank line (with a `>` prefix when quoted), mapping positions back.

That leaves every other construct to micromark. A callout title is exempt from rule 1 when the
callout's body, read with the label after it, leaves the label a definition. The title is still
a paragraph at that point, since callouts are built later.

Measured: `goldens/strict-footnotes.json` pins the 107 probes Obsidian answered, and
`strict-footnotes.test.ts` asserts 103 agree and the 4 recorded exclusions still differ (the
fifth closed when `definitionEndBeforeLabel` came back). The
known-positive control: with the rules off, 44 fail. On the referee corpus `strict`'s definitions
agree in 3,936 → **4,967** documents (+1,074 / −43). All 43 losses are constructs `strict` reads
by the spec on purpose:

- 9 tables GFM forms, plus 7 where such a table then ends a definition;
- 6 with a tab after `>`;
- 6 list or setext differences;
- 1 link label;
- 14 `%%` cases. Obsidian's reader treats an indented `%%` line (`> x` / `    %%`) as a comment
  opener that ends the paragraph; the comment EXTENSION does not. The restored comment passes do
  not reach it; the syntax audit below took it up.

Traps this cost:

- **The Write tool turned `\uE000` escapes into literal private-use characters**, invisible in
  the file. Re-escape them with a script.
- **mdast's `definition.label` is DECODED** (`[^a\]b]` reports `^a]b`), so locate a label's
  `]` in the source, not by its length.
- **A container that a blank line continues ENDS on the inserted line**, which must map to the
  end of the line above, not the start of the one below.

**The removed passes, re-measured under the extension rule.** The 76 → 17 cut followed
CommonMark/GFM everywhere; the extension rule says Obsidian syntax follows Obsidian even inside a
container. So the 22 removed passes that touch Obsidian syntax were restored in an EXPERIMENT
worktree and switched on one at a time, then in cumulative sets. They were scored against four
measures: the 676 spec examples, the 3,471 recorded Reading-view cases (`compareCase` with the
profiles switched to `strict`), and the referee's definitions and references.

13 came back, measured together against the 17-pass chain:

- spec examples: unchanged;
- Reading-view cases: 2,902 → **2,928** (+25, plus 1 from the highlight fix below);
- referee definitions: 4,967 → **5,208** (+247 / −6);
- referee references: 1,465 → **1,483** (+20 / −2).

They are: `commentHoist`, `commentDefinitionExtent`, `commentInDefinition`, `quoteCommentLazy`,
`itemCommentLazy`, `definitionLazySplit`, `definitionLazy`, `doubledFootnoteOpener`,
`definitionNestedLabel`, `definitionMathAbsorb`, `definitionEndBeforeLabel`, `tagAfterCloser`
(since widened into `tagAgainstText`, below) and `inlineFootnoteInert`. The 8 losses:

- 4 definition END lines, in `%%`/definition shapes (`fuzz#174`, `#1199`) and around a callout
  inside a definition (`broad#241`, `probes#605`) -- the tail the 1.x record already carries;
- 2 more, a `$$` under a definition behind a TAB-separated list marker (`fuzz#247`, `#909`);
- 2 references, a label inside a `%%` inside a definition (`pins#115`, `#116`).

Three of them changed on the way back:

- **`definitionMathAbsorb` only takes a `$$` directly under the definition.** All 22 gains had
  no blank line between them; 5 of its 7 losses did. That condition took it from +22 / −7 to
  +22 / −2.
- **`doubledFootnoteOpener` makes a reference only to a DEFINED label** unless
  `bareFootnoteRefs` is on. Otherwise it leaves the text literal, as GFM does.
- **`commentInDefinition` builds a soft line ending as TEXT**, not a `break`. It had made every
  folded line a hard break under `strict`.

Refused, with numbers:

- **`commentRegion`**: its `<!--` half breaks `raw-html/626`. Its `%%` half alone is a coin flip
  on definitions, +11 / −10, on top of the rest.
- **`mathListExtent`**: +2 / −3.
- **`quotedTabCode`**: references −1.
- **Inert under `strict`:** `definitionAbsorbedItem` (even after `definitionLazy`),
  `commentQuoteExtent`, `commentDefinitionColumn`, `mathOutlives`, `refBeforeLabel` and
  `quoteDefinitionAbsorb`.

`definitionWindowTransform` (the 1,024-character window) and `definitionAbsorbedItemTransform`
were deleted from `definition-continuation.ts`, which had kept them as unused exports.

**A highlight crossing emphasis goes to whichever opened first** -- Reading view's rule, recorded
on 1.14.5 and asked of 1.15.0. Live Preview styles both, which the user saw first; no tree can
hold two crossing spans. micromark pairs emphasis only after the highlight construct has taken its
span, so `highlight.ts` now simulates CommonMark's pairing on the runs micromark has already
flagged. If a closer inside the body reaches an opener from before the `==`, the highlight
declines. Against the 370 recorded `==` cases `strict` now matches 362, and GFM's strikethrough
rules applied to `==` would match none that it misses.

**The syntax audit: probe each Obsidian rule area live, then gate it.** Grouping the corpus's
537 `strict` mismatches by family mostly yields CommonMark constructs `strict` reads by the spec on
purpose (`fuzz/highlight`'s 64 are setext under list items), so the corpus cannot separate the
extension cases. Instead, each rule area of the upstream rules document is probed against the
live app, and the facts are compared through `computeOurs` on lines. That is
`goldens/strict-syntax.json` plus `strict-syntax.test.ts`, 282 probes over every rule area. Two
traps cost runs:

- Obsidian's `sections` carry `element`/`text` entries for the rendered footnote list, which no
  tree holds, so `legacy` "missed" every probe until they were dropped.
- `ask.mts` must run without `npx`.

- **Comments (their F1-F6):**
  - **F4:** an opener on a LAZY line of a quote or list item ends the container. micromark either
    absorbed it into the paragraph or opened a comment inside the container.
  - **F2:** the closer's tail takes lazy lines.
  - **Whitespace:** the shape decides, not the width. Spaces alone or a leading tab make an opener
    (`\t%%` and `····%%` end a quote as root code), while one to three spaces and then a tab make
    no opener (`>·x` / `·\t%%` / `[^1]: def` is one quote that defines nothing).
  - 37 + 15 probes, all agreeing; referee definitions +18 / −0.
- **Callouts (A1-A5):**
  - **A2:** the title line stands alone. A blank quote line goes in after it, spelled with the
    NEXT line's prefix (`\t> >` and `·····> >` can name the same containers at different
    widths), unless that line is lazy.
  - **A4:** text after the marker was already re-read as blocks, but the definitions those re-reads
    build were invisible to references micromark had resolved earlier. So under `strict`
    `bareFootnoteRefTransform` runs in a defined-labels-only mode.
  - 41 probes, all agreeing; referee references +14, definitions +2 / −1 (tab arithmetic).
- **Wikilinks and embeds (D1, D7), block ids (D4), inline footnotes (E3), math (M1-M2):** 26, 11,
  10 and 13 probes, all agreeing on arrival.
- **Frontmatter (D2):**
  - A closing fence with a TAIL closes it, and the tail is Markdown (`---[^2]: two` defines).
    `frontmatterTail` was cut in the 76 → 17 cut and never re-measured with the passes above;
    frontmatter is Obsidian's syntax, so it is back.
  - All three frontmatter repairs re-parse everything below the fence, so they now run straight
    after the reading pass and re-parse THROUGH it. They used to run after the `%%` passes, whose
    work below the fence they then dropped.
  - 13 probes; one excluded, where ` ---` below `a: 1` is a setext underline under CommonMark.
- **Tags:**
  - A tag starts at a line's start, after whitespace, or where a construct has just ended, and
    a bracket pair counts as one whether or not anything defines it (`[x]#t`, `[ ]#t`, `[#t]`).
    It does not start against literal text: after a second `#` (`##tag`, `#a##b` -- `legacy`
    too), an unpaired `*`, `_` or `~`, an entity, or a `]` no pair closes (`x]#t`, `[x]]#t`).
    `tagAfterCloser` became `tagAgainstText`, and spec example `raw-html/619` now agrees with
    stock (by-design divergences 9 → 8).
  - The tokenizer cannot see which `*` pairs or which `]` closes a label, so it allows the `#`
    after any construct or `]` and the tree decides. A bracket inside another construct is that
    construct's, so the bracket scan stops at any sibling but text and emphasis-like wrappers.
  - 89 probes; one excluded: an UNDEFINED `[^…` is text under `strict`, so a wikilink inside it
    forms where Obsidian reads the reference first.
- **Task boxes (footnote rule 4, found while probing frontmatter):**
  - A footnote label after a task box is a definition inside the item, for any box character
    and a space or tab after it. GFM finds the box inside the item's first paragraph, which
    leaves the label as text. A third edit, `unbox`, removes the box before the re-parse and
    restores `checked` afterwards.
  - 27 probes; two excluded, `>⇥- [ ] [^2]: two`, where Obsidian defines nothing (tab
    arithmetic).
  - **Trap:** an edit read off the SOURCE is found again in every round. Filtering it out by
    `seen` only AFTER choosing "applied alone" left the round empty, so the loop stopped before
    rule 1 ever ran -- `broad#272` defined a label inside `%%` until the filter moved first.
- Against `c197860`: spec divergences 9 → **8**; Reading-view cases 2,928 → **2,935** (+7 / −0);
  referee definitions 5,227 → **5,261** (+35 / −1: 22 task box, 13 frontmatter); references
  1,497 → **1,500** (+3 / −0). The one loss is `broad#327`, the `>⇥` exclusion above.

**The strict triage: every recorded case `strict` misses, classified.** Under the strict preset
536 of the 3,471 recorded cases missed. Three features sorted most of them: whether strict's tree
equals stock `remark-parse` + `remark-gfm`'s with positions ignored (positions differ because
`remark-breaks` leaves stock's inline nodes unplaced), whether it holds an Obsidian node, and
which projection keys diverge. A case whose tree is stock's and whose divergence touches no
Obsidian syntax is the spec read by the spec. The rest were read one by one.

Fixed, each settled against the live app first:

- **An unclosed `%%` or bare `$$` in a quote or list item keeps the lazy lines below it** (rule
  7 in `obsidian-reading.ts`). A fourth edit, `prefix`, gives each such line its container's
  prefix. It stops at a blank line or a line that interrupts: a heading, a setext pair, indented
  or fenced code, a thematic break, HTML, a bullet or `1.` item, another `%%` or `$$`. Labels,
  `2.` items and table rows stay -- 33 + 24 probes.
- **An unclosed `$$y` inside a quote, list item or task is text**, at root it is math; a callout
  title's `$$` is title text.
- **A `%%` line directly under a definition's text is more of that text (D5), at any indent.**
  micromark opened a comment there whose closing `%%` then buried every block below.
- **`[[` straight after a bracket pair is no wikilink** (`a [x][[w]] b`), except after a
  footnote label, the second half of `[x][]`, or a pair holding another bracket.
  `brackets.ts` now holds the bracket scanning `tagAgainstText` used alone.
- **An inline footnote continues over a lazy line**, a **`%%` closer's tail is read as blocks
  inside a quote or list item too**, and **`---⇥` opens no frontmatter**.
- **The text projection stopped hiding what follows a quote that ends in an unclosed comment.**
  It was built for a micromark-era tree. Removing it moved four `probe/quote-comment-deep`
  cases from `replicate` to `match` in LEGACY too (contract 3,465 → 3,469), changing no other
  case.

The reading pass now applies its edits in four tiers, one tier per round. In order:

1. Splits and unboxes.
2. Rules 1-3.
3. Rule 7's prefixes.
4. D5.

Each was forced by a measured loss:

- A prefix applied beside rule 2 pulled a label into a definition when the `10.` list it was
  read off dissolved the same round.
- D5 applied beside rule 1 kept a definition rule 1 was about to dissolve.
- D5 beside a prefix kept one the prefix had just taken into a comment.

Edits are filtered by `seen` before a tier is chosen, since a prefix, like an unbox, is read
off the source.

Against `5dc63bb`, strict:

- spec examples: unchanged at 8;
- recorded cases: 2,935 → **2,962** (+27 / −0);
- referee definitions: 5,261 → **5,328** (+71 / −4);
- referee references: 1,500 → **1,513** (+13 / −0).

Of the four lost: three are tab-spelled quotes (`>⇥>⇥$$`, `>⇥[^ä]:`), where Obsidian's tab
arithmetic makes no block. The fourth is CommonMark continuing a definition's paragraph over an
indented line, once its `%%` is prose. All four agreed before only because strict swallowed the
rest of the note.

**The 509 left:**

| count | why                                                      |
| ----: | -------------------------------------------------------- |
|   475 | CommonMark/GFM structure read by the spec (see below)    |
|    27 | tab arithmetic, which is legacy's                        |
|     1 | micromark itself (`2.` interrupting a quote's paragraph) |
|     1 | Obsidian rendering one math span six times               |
|     5 | deferred, each a decision or a deep change               |

The 475 cover:

- setext and thematic breaks (159);
- trees identical to stock (272);
- lazy lines after a closed fence, a closed comment or a callout title;
- GFM tables (pipeless rows, interrupting a paragraph, cell counts);
- link reference definitions;
- empty list items;
- GFM autolink extent and strikethrough escapes;
- bracket precedence where following Obsidian would undo a CommonMark link;
- emphasis in callout titles.

The five deferred, then decided with the user. Three were Obsidian rules worth following, each
settled live with its boundary first:

- **`[^x](u)` is a link** wherever an inline link forms -- an angle-bracket destination, a
  title, an empty `()` -- defined label or not (rule 8 of the reading pass). `[^1](x`,
  `[^1](a b)` and `[^1] (u)` stay references.
- **`[^x]` straight after a bracket pair is no reference** (`footnoteAfterLabelTransform`):
  `[text][^9]`, `![x][^9]`, `[][^9]` and `[a [b] c][^9]` hold none. Link text may hold
  balanced brackets, which is where it differs from the wikilink rule. It still forms after
  a footnote label, after the second half of `[x][]` or `[x][y]`, and after a link. With
  `[x]: /u` defined, CommonMark still makes `[x]` a link where Obsidian does not; that half is
  the spec's.
- **A label line holding a `|` under a pipeless table is a row** (rule 9), in a quote or list
  item too. Under a table with leading pipes it defines, as GFM has it.

Together: recorded cases 2,962 → **2,965** (+3 / −0), referee definitions 5,328 → **5,333**
(+5 / −0), references 1,513 → **1,520** (+7 / −0), spec unchanged; `strict-syntax.test.ts` holds
406 probes (control: 16 fail without the change). `reference-in-link/shortcut` also needed the
text projection's `dropLabelOpeners` narrowed to labels that are malformed or unclosed. A
remark-parse 8 tree never holds a well-formed `[a][b]` as text, so legacy is untouched (3,469
either way).

Left as they are, by decision:

- an unbalanced `[[[a]]` inside a link label, which breaks the link's bracket count in
  micromark;
- a `$$` line interrupting a lazily continued definition in a list item.

**Two of legacy's nine positioned divergences, re-read under rp8, were not output gaps:**

- **Block ids per list item.** `- Item ^one` / `  - Sub ^two` lost `one` in the projection,
  which read a list as one run and kept only its last identifier, while the package rendered
  both right. Asked of 1.15.0 on ten list shapes: an item registers the identifier ending its
  first paragraph, from its marker to the end of its own content. Projected per item:
  `blocks` 3 → 2, all ten reproduced.
- **An empty item, then an indented one** (`-` / blank / `  -`). Obsidian RENDERS the second
  nested inside the first, as we do; only its cache calls it a separate root list. A cache
  defect, left.

That leaves 8: 2 P1, a garbled embed in an unclosed `%%`, two phantom block ids past the text,
one embed ordering, and those two.

**`strict` is in the pathological suite now, and two quadratics are gone.** The suite ran only
the default preset. Every shape now runs under both presets, except that strict skips
`backtick-increasing`: stock micromark takes 130 s on it at 2,000.

- **A run of `]`.** The vendored footnote reader's `tokenizePotentialGfmFootnoteCall` walked
  back over every earlier event on each `]`, looking for the `![` of a possible `![^x]`.
  Upstream's loop is the same. A label holds at most 999 characters, so the walk now stops
  that far back. 32,000 `x]` went from 23.6 s to 344 ms (stock: 22.7 s), and
  `bracket-close-run` gates it; with the old walk it takes 49 s.
- **`pointAt`.** It counted line endings from offset 0 on every call; it now binary-searches a
  line table kept per source.

Proof for both: 0 of 66,618 tree and raw-parse fingerprints changed (strict, strict with the
Quartz profile, legacy; corpus, spec, referee and generated `![^x]` shapes from 1 to 1,500
characters). Each fingerprint check needed its own known-positive control, and two kinds of
check proved blind:

- **The final tree hides the footnote walk.** A 10-character bound changed no final tree,
  because the defined-label reference pass restores the call. Only the raw parse saw it (40
  changed).
- **The final tree also hides `pointAt`.** A column off by one changed no tree at all, because
  `normalizePointsTransform` rebuilds every line and column from offsets. It was checked by a
  direct differential instead: 200,472 (source, offset) pairs, alternating sources to exercise
  the cache.

**Its gates**, beyond the suite above:

- `test/rp8-vendored.test.ts` -- vendored == published rp8, byte-identical trees on every corpus
  document; the linear tag matcher == the published regexes at every `<` and on 300,000 shapes.
- `test/rp8-speedups.test.ts` -- with == without the speed-ups, every corpus document, every
  Obsidian reader on and off, 60,000 generated documents.

Both have known-positive controls. Re-run them after ANY change under `src/rp8`.

**A `legacy` tree keeps memory linear in its source** (#48). rp8's `eat` rewinds through `reset`
and `test` with `value = subvalue + value`, a new string each time, and the text nodes read
afterwards are V8 slices of it, so a tree kept one rebuilt remainder per rewind: 2,000 blocks of a
small table and a paragraph (242 KB) retained 63 / 240 MiB at 1,000 / 2,000, against 4.9 / 9.2
after. The tokenizer now restores the string it was handed when `value` is still what `eat` left
(then the two are equal by content, `validateEat` having checked the prefix), and concatenates
otherwise. Over 10,967 documents under two `legacy` configurations the restore ran 20,510 times and
the fallback never. Tree hashes equal at every size; `rp8-vendored.test.ts` passes, and fails on
an unrestored `value = remaining` (the control). Not #22's deep-list cost: that shape's time,
peak RSS and retention are unchanged, since its memory is transient, not kept. Gate:
`retention.test.ts`, which measures in a fresh process with `--expose-gc` and fails the old
tokenizer at 240 MiB.

**Strikethrough runs are linear under `legacy`.** Stock rp8's `deletion` reader scanned to the
end of the run from every `~~`, so `"~~a ".repeat(n)` took 238 / 711 / 2,397 ms at 2,000 / 4,000
/ 8,000. A `precheck` now declines an opener with no closer ahead, from a table: past the opener's
fourth character a closer is `~~` with no whitespace two back, which reads only its own three
characters (`~~~~` is the one closer that depends on the opener, handed to the stock reader).
11 / 15 / 29 ms after. 0 of 169,955 full trees moved against `main` (33,991 documents: corpus,
recorded cases, spec, 3,000 generated, 20,000 random over `~~`, `&`, backticks and kin; five
`legacy` configurations); handing `~~~~` to the table instead moves 183, the control. Gated by
`strike-space-run` / `strike-newline-run` (both time out on the old reader).

**The code locator's skip no longer joins text across an `&`.** With the speed-ups, ``&#0`&/``
read its second `&` as U+FFFD (``&#xa`&]`` as a line feed), where the stock reader keeps
`` `&/ ``. The skip past backticks no span can open at joined text stretches the stock reader
ends at every backtick, and parse-entities 2 reuses a stale `reference` for a bare `&`: after a
reference in the same stretch, and for an `&` straight before a backtick, where one that ends
a stretch is text (``&#0#&` ``). The skip now stops at the last backtick before the first `&`
from `at - 1` on. Against the previous commit: 0 corpus, recorded, spec or generated documents
moved; 155 of 20,000 random ones did, every one an `&` before a backtick, and each now equals the
plain reader's tree. Stopping at the first backtick instead holds the reading but made runs of
growing backtick width each followed by `&` 60x slower (5.8 s at 2 MB); stopping at the last
keeps them at 85 ms. `rp8-speedups.test.ts`'s reference alphabet now holds backticks (5 differ
on the old skip).

**Traps this cost, each once:**

- **Published rp8 has an EXPONENTIAL ReDoS** in `util/html.js` (`recheck`'s 205-character string:
  134 s in one `.test`) and quadratic expressions in `trim@0.0.1` and `trim-trailing-lines`.
  Obsidian presumably inherits them. The lint only sees regex LITERALS: rp8 builds its tag
  expressions with `new RegExp(string)`, so they were invisible to it until fed to `recheck`.
- **`setOptions` drops unknown keys**, so a flag on rp8's `options` silently never arrives -- put
  it on the prototype (`anyTaskChar`).
- **remark-footnotes names its inline-note reader `inlineNote`**, not `footnote`; a wrapper on a
  name nothing registers is an inert speed-up, which is why `precheck` now THROWS on one.
- **A `%%` comment's `value` must be the body as the reader saw it**, container prefixes
  stripped. Sliced from the source it carried `> ` and the writer re-added it every format -- 40
  of 57 never-settling round-trips were that one line.
- **`mdast-util-math` writes every `inlineMath` with `$`**, and rp8 does not read a padded
  `$ \nx\n $` as math: display math became TEXT on the first format until display nodes were
  written with `$$`.
- **A projection compensation for micromark can BREAK an rp8 tree that is already right.**
  Before "fixing" a position, compare the RAW node position with `compute`.
- **The Write tool turns a `\uFEFF` escape into a literal BOM**, and prettier reformats `src/rp8`
  between edits -- re-read before anchoring a scripted edit.

**Small inputs, measured on 930 parts of about 24 lines** (a generated 22,386-line note cut at
blank lines, and 930 parts of package READMEs). The HTML block reader's `RegExp` was 18.8% of self
time; the precheck alone gives 0.81 and 0.83 of base. Plain text without the decoder alone gives
0.92 and 0.86. Together: 0.73 and 0.87, against the same build's 0.96 and 0.995. Re-measured in
review (7 fresh processes, best of 6 passes, medians, a loaded machine): 0.85 on the corpus's
6,844 documents and 0.89 on 4,094 README parts. 0.73 is the best case, a note with no `&` or
`<`. Both prechecks return early only where the stock code gives the same answer: 0 of 111,964
tree digests moved (four `legacy` configurations, corpus, spec, generated, deep and
HTML/entity-heavy shapes); removing the `&` test moves 23,011, the control.

- **Refused: leaving out the tokenizer's per-eat check (`validateEat`).** 2% of self time, and no
  gain beyond the control on top of the other two, on the parts or on one parse of the whole note.
  The vendored tokenizer stays stock.
- **What is left:** position bookkeeping in the tokenizer (`update`, `Position`, the loop itself,
  about a quarter), garbage collection (10%), `mathDisplayTransform`'s tree walk (12%, inclusive),
  and `tokenizeInline`'s per-run tables (5%).
- **Trap:** on a busy machine, single processes of 12 rounds put a build against ITSELF at 0.73 and
  at 1.29. Compare in one process, in random order, each part's minimum, and take the median
  across many fresh processes.

**`/legacy`: the entry for a consumer that only reads.** `src/legacy.ts` exports a plain
`parse(text, options)` over `parseLegacy8`, for `obsidian-footnotes` and its kin. Measured on that
plugin's minified `main.js`, median of three builds, `gzip -9`:

|                                      |     raw |    gzip |
| ------------------------------------ | ------: | ------: |
| published 2.1.0                      | 519,667 | 172,254 |
| `fe0311f` built                      | 519,788 | 172,301 |
| + `sideEffects: false`               | 519,788 | 172,301 |
| every module split, with or without  | 519,824 | 171,987 |
| `/legacy`, still behind `unified`    | 381,235 | 130,332 |
| `/legacy`, adapter without `unified` | 367,710 | 125,569 |

**`sideEffects: false` and module splits are refused: 0 and +36 bytes.** `remarkObsidian` refers
to both presets and every writer from one function, so no bundler can prove any of it unused. A
synchronous main entry cannot do better, so only a second entry could.

- **What is left** of the package in that bundle is 148 KB: 88 KB `src/rp8/vendor`, 36 KB
  `character-entities`, 21 KB `src/rp8`. `character-entities` is there only for `decodeString` on
  a label in `adapt.ts`. Not attempted: the vendored v1 tables differ from it (97 prefixes, 4
  values), so swapping is a reading change to settle first.
- **Trap:** `moduleResolution: "node"`, which Obsidian's sample plugin still uses, ignores
  `exports`, so `typesVersions` is what gives that consumer the subpath's types (TS2307 without).
- **Gate:** `legacy-entry.test.ts`. The tree against the main entry's on the whole corpus, each
  flag on a stride (each flag's control: it must move a document), and the exact list of packages
  the entry bundles.

**`readsPastEnd`: a part's end, `legacy` only, and two traps in it.** A false signal is a silent
misread of a long note, so it is held to one property: a part with its next line attached, ending
where that line starts a top-level block, reads as that part of the whole note. 40,000 generated
documents through the caller's own decision give 43,588 cuts, 0 misread, 419 saved; the corpus gives
14,865, 0 misread, 6 saved.

- **The next line is part of the property.** Read without it, `> q` / `2) b` is one quote with a
  lazy line and the signal is `false`, while `> q` / `2) b` / `---` is a quote, a list, and a break:
  the underline decides the lazy line, and the top level then reads it as a list. `[^1]: d` over the
  same lines, and `2. b` / `===`, do the same. Without the next line and without this shape, 10,315
  corpus documents and 150,000 generated from definition fragments give 15,024 and 150,672 cuts, 0
  misread, but that generator has no such fragment.

- **"Declined, and more text would complete one" is not enough.** `[foo]: /url` / blank / `'tit` /
  blank holds a paragraph, and the part above `'tit` alone a definition, where the reader never
  declined. All 20 differing whole-note cuts in the generated run are that shape. The corpus has 0.
- **A tree scan cannot see every decline.** A footnote definition asks the reader at each line
  (`[^1]: d` / `[`), silently, with no paragraph or table to find: 8 misreads in 40,000 with the
  scan, 0 with the reader wrapped.
- **Refused: a constant `false` under `strict`.** A CommonMark definition stops at a blank line
  (no definition node moved), but 320 of 8,948 comparable cuts read differently anyway, such as a
  fence outliving its list item. `false` would promise what it cannot, so the field is absent.
- **Not covered, by decision:** frontmatter also reads past the end (197 corpus cuts misread if the
  caller does not find the closer first). The caller can, cheaply, and a `---` first line with no
  closer would otherwise make the whole note one part.

## Two presets, two audiences

|                                                                                                                          | `legacy` (default)                                         | `strict`                    |
| ------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------- | --------------------------- |
| Obsidian's DOCUMENTED syntax (wikilinks, embeds, callouts, tags, `%%`, `==`, `$`, frontmatter, any-character task boxes) | on                                                         | **on**                      |
| What Obsidian DELIVERS beyond its standards (emphasis, lists, entities, autolinks, code spans, html blocks, link labels) | on                                                         | **off**                     |
| parser                                                                                                                   | vendored remark-parse 8 + Obsidian's readers               | micromark                   |
| consumer                                                                                                                 | Obsidian plugins (`obsidian-linter`, `obsidian-footnotes`) | **Quartz**                  |
| requires                                                                                                                 | exact tokens **and exact positions**                       | CommonMark/GFM + Obsidian's |

**The definition (the user's, 2026-10-27): `strict` is what Obsidian INTENDS, `legacy` what it
DELIVERS.** Obsidian's help says it "supports CommonMark, GitHub Flavored Markdown, and LaTeX" and
documents its additions (Obsidian Flavored Markdown, the syntax page: "You can use any character
inside the brackets to mark it as complete"). So `strict` = those standards + documented syntax,
and anything Obsidian does that neither describes belongs to `legacy` only. How to decide a
single case is in § 2.0 above.

Positions are a hard constraint for `legacy` — plugin consumers index by them, so a correct token
at a wrong offset is a failure.

**`strict` has a closed oracle.** The referee corpus measures `legacy`. `strict.test.ts` gates
`strict` differentially against stock `remark-parse` + `remark-gfm` over **676 examples**: the
652 CommonMark spec examples (`commonmark.ts`) plus the 24 tagged GFM extension examples
(`gfm.ts`). It stands at **9**: 8 by design, where six hold Obsidian syntax and the two GFM task
lists gain `data.taskChar`, and one position (`link-reference-definitions/215`, below). Its `LEAK` list is empty and must stay so. The live-probe gates
`strict-syntax.test.ts` (406 probes) and `strict-footnotes.test.ts` (107) cover what the specs
do not.

**Two specs are needed, not one.** GFM is "a strict superset of CommonMark" (spec §1.1), so
tables, task lists, strikethrough, extended autolinks and disallowed raw HTML appear in **no**
CommonMark example: a pass that "owns no spec example" against CommonMark alone means the spec
has no coverage there, not that it agrees. Footnotes are in **neither** spec: GFM froze at
`0.29-gfm` in 2019 and GitHub shipped footnotes in 2021 without specifying them.

**`keepUndefinedReferences`: `legacy` only, and not for a chain that renders.** remark-parse 8 reads
a reference whatever defines it and `convert` reverts it, so keeping one keeps the reader's own
answer. Over 10,054 corpus documents, 396 of the 401 kept nodes hold at the same span in the note
with that label defined; the other 5 are `[][`, whose empty label nothing can define.

- **Refused: reading them back under `strict`.** micromark reads none, so a last pass read them
  from its text. Of the 334 nodes it kept, 35 are references the note with that label defined does
  not hold (`x ^[^[note] y`, `a [x][[w]] b`). Flattening them gave the default tree on every
  document, so that gate cannot see this: it proves nothing moved, not that what was kept is one.
- **Rendering moves.** 38 of the 344 documents holding a kept node render differently through
  `remark-rehype`. It resolves by `identifier`, which trims where Obsidian does not (`[ a ]` over
  `[a]: /url` becomes a link), and loses a `[` the reader took into a reference (`[a][ b` renders
  `[a] b`). So `label` is what to look up, and the option's docs say to leave it off to render.

**Deep trees: what overflows, and where.** Measured in fresh processes (Node 24's default stack,
`tsx` and the built `dist` agree), binary search per shape, preset and stage:

| shape (depth n)             | parse                             | `runSync` before -> after    | format                       |
| --------------------------- | --------------------------------- | ---------------------------- | ---------------------------- |
| `"- ".repeat(n)` legacy     | 1,390 (rp8)                       | 1,390 (rp8)                  | 500 -> **521** (to-markdown) |
| `"- ".repeat(n)` strict     | 3,000 (visit)                     | 1,390 (ours) -> **2,843**    | 500 -> **521** (to-markdown) |
| `"> ".repeat(n)` legacy     | 1,687 (rp8)                       | 1,687 (rp8)                  | 1,296 (to-markdown)          |
| `"> ".repeat(n)` strict     | 6,000 (visit)                     | 2,781 (ours) -> **5,687**    | 1,296 (to-markdown)          |
| `"> [!note] ".repeat(n)`    | legacy 1,015 (rp8); strict >8,000 | strict: time, ~3,500 in 90 s | strict 1,171 (to-markdown)   |
| nested `*` emphasis, strict | >8,000                            | 5,812 (ours) -> **>8,000**   | time-bound (~4,700 in 90 s)  |

"visit" is `unist-util-visit-parents`, recursive, called by the parse's own transforms and by
most passes; "to-markdown" is `mdast-util-to-markdown`, four frames a level in
`containerFlow`/`containerPhrasing` -> handler -> `one`. Stock `remark-stringify` alone formats
the same list to about 545, so the writer's ceiling is upstream's, not ours: nothing reasonable
on our side raises it (a worker with a bigger stack would be a hack). `"^[".repeat(n)` is text
and nests nothing (>8,000 everywhere); the indented shape is time-bound before any stack limit.

Made iterative, in a recursive walk's order: the writer's `recordParents`, `markAdjacent`
(`attention-to-markdown.ts`) and `markEmptyDeletes` (`empty-delete-to-markdown.ts`), through
`src/lib/walk.ts`; `strict`'s `obsidianReadingTransform` walk, `itemCommentLazy`'s `absorb`,
`definitionNestedLabel`'s `find` and `firstContentOffset`, `quoteCommentLazy`'s `commentPath`,
`commentParse`'s depth walk and `shiftByMap`. `taskCharToMarkdown` writes in its own frame (no
`writeItem` helper), the 500 -> 521. The writer's walks over the WHOLE tree were the limit where
the writer does not descend: a comment's parsed body overflowed them at about 3,000 levels
(legacy) and 10,000 (strict); 100,000 now take 70 ms. `holdsStar`, `rawHolds` and
`holdsAttentionOrHighlight` stay recursive: they look only below attention being written, so
to-markdown always overflows first (legacy emphasis formats to the parse's own 7,375).

Proof: 13,991 documents (corpus, recorded cases, 676 spec examples, 3,000 generated) under
`legacy`, `strict`, both Quartz profiles and both with `strict`: trees (with positions) and
written strings byte-identical to `main`'s. Controls: truncating `obsidianReadingTransform`'s
walk moves 868 written strings under `strict`; truncating `eachBelow` at depth 3 moves 2 under
`legacy` and the Quartz profile (generated seeds 1520 and 2368, parents and empty strikethrough). Reversing sibling order in the converted passes moved NOTHING, so the gate
cannot tell order from order there: those passes collect edits order-independently. Gate:
`test/deep-writers.test.ts` (fails on `main`: all three).

## Gates — what "done" means

```bash
npm test          # 978 tests / 39 files. Contains the contract gate.
npm run typecheck # both tsconfig projects; the only type gate over test/
npm run lint      # src/**/*.ts ONLY -- does not cover test/
npm run format
npm run build
node scripts/check-dist-types.mjs     # after build: every .d.ts import is declared
node scripts/check-consumer-types.mjs # after build, needs network: see below
```

**The published types are gated as a consumer sees them.** `check-consumer-types.mjs` packs the
build, installs it with pnpm and `hoist=false` (an undeclared import fails to resolve), and
type-checks a consumer with `skipLibCheck: false` on TypeScript 4.7 (Obsidian's sample plugin),
5.0, 5.8, 5.9 and 7.0, under `node10`, `node16` ESM, `bundler` and `nodenext` CommonJS, where
each version has the setting: 16 compiles. Control: pass it a published spec;
`@quartz-community/remark-obsidian@2.2.1` fails all 16 (undeclared imports, callouts in a list
item, math). It targets ES2021 as the sample plugin does: the declarations use `ReadonlySet`, so a
consumer on ES5's library fails, which no Node consumer is. `node16` CommonJS is left out: every
ESM-only package fails there, `remark-math` included. `@arethetypeswrong/cli` crashed on every
package locally (`remark-math` too), so it is not used.

Inside `npm test`, the gates that matter most:

- **`parity.test.ts` is the contract** — "matches Obsidian 1.15.0 on every case marked match",
  3,469 of 3,469. If this regresses, nothing else justifies the change.
- **`compute.test.ts`** records the positioned oracle's ceilings inline, exact counts with ids.
  `legacy` stands at 7, every one Obsidian's cache (open items below).
- **`referee-spans.test.ts`** holds `referee-spans.json` to the vendored answers, so a re-sync
  without a re-recording fails.
- **`probe-ledger.mts` / `goldens/probes.json`** — 1,697 entries asserting **drift**, not
  agreement. There is no refresh subcommand on purpose; update `ours` only with a script that
  refuses to write when anything moved _away_.
- **`rp8-vendored.test.ts` and `rp8-speedups.test.ts`** — re-run after ANY change under
  `src/rp8`.
- **`pathological.test.ts`** — every shape under both presets, within a time budget. Four shapes
  are upstream's (`nested-blockquotes`, `callout-nest`, `delimiter-run`, `list-dash-sandwich`):
  remark-parse 8 recurses past the stack on them and throws a `RangeError` within a second, which
  the suite asserts rather than a parse. `strict` also skips `backtick-increasing`, which stock
  micromark takes 130 s on.

The referee is **a measurement, not a gate**. A referee gain with a contract-gate regression does
not ship — that has been tried (+4 referee, contract 3438 → 3434) and rejected.

## Instruments

All read `test/parity/referee-answers/` — **vendored**, resolved from the module rather than the
CWD — and need `--conditions=development`. `PARITY_REFEREE_DIR` overrides it, for pointing an
instrument at an upstream clone.

| instrument                 | answers                                                                                | trap                                                                                                                                                                                      |
| -------------------------- | -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `classify.ts`              | shared primitives: loading, position identity, populations, lift, sampling             | **use this instead of re-reading the corpus**; `--self-test` must be green; it does NOT carry `refsTrustworthy` or `code`                                                                 |
| `referee.mts`              | how many of 6,844 documents agree, on facts and on full spans                          | diff `--ids` identities, **never totals**                                                                                                                                                 |
| `record-referee-spans.mts` | re-records `referee-spans.json` from the live cache (~15 s)                            | keeps a span only where the fresh recording reproduces the vendored fact exactly                                                                                                          |
| `referee-shrink.mts`       | minimise a diverging document                                                          | `--live` hits Obsidian                                                                                                                                                                    |
| `strict-measure.mts`       | `strict`'s spec divergences, recorded cases, referee definitions and references, by id | proves `PARITY_PRESET` reached the chain first (legacy must give the contract's count); `strict-measure.test.ts` holds `goldens/strict-measure.json`, `--update` after an intended change |
| `regressions.mts`          | which documents WE break that stock already gets right                                 | organised by BLAME, not by rule; `--self-test` validates its restated agreement test against the referee's own count                                                                      |
| `ask.mts`, `ask-dom.mts`   | the live Obsidian oracle: cache, and DOM projections                                   | see below                                                                                                                                                                                 |

**Restating the referee's test is how 1.1.0 was scored** (984 of 6,844, against 6,830): `named()`
drops empty-named rows, the compare is an ORDERED `JSON.stringify`, a `Def` is a FOUR-tuple, and
the referee also drops the 3 artifact references `referee-spans.json` names. Without that last
step a restatement reads 6,828; with it, 6,830 — the control.

**Upstream is ACTIVE, so re-sync rather than assume.** `Comprehensive-Jason/obsidian-footnotes`
is where the referee answers come from.

**A NAIVE RE-SYNC DEGRADES THE ORACLE, so compare row-by-row and take the MORE COMPLETE list.**
`metadataCache` only reports a reference whose name is DEFINED, so a raw recording is
definition-gated and systematically short. This corpus is the CORRECTED one — documents augmented
with synthesised definitions so the full list comes back — and rows carry `refsTrustworthy: true`.
At the last sync, 46 rows had upstream's refs a strict SUBSET of ours, 1 a superset, 0 a genuine
disagreement; overwriting the 46 would have replaced corrected answers with incomplete ones while
looking exactly like an update. The gating only ever REMOVES references, which is what makes
"take the longer list" the right merge rule. Re-run `record-referee-spans.mts` after any re-sync.

### Fuzzing: five sweeps, each blind where another sees

| sweep                          | oracle             | where                                     | finds                                                                                                                |
| ------------------------------ | ------------------ | ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `fuzz/sweep.ts` (differential) | Obsidian, recorded | nightly, 500 seeds                        | n-way construct interactions, `legacy` only, tree facts                                                              |
| `fuzz/invariant-sweep.ts`      | none -- properties | per push (`fuzz-invariants.test.ts`, 600) | HTML, formatting, `strict`, every option set                                                                         |
|                                |                    | + nightly, 5,000 fresh seeds              |                                                                                                                      |
| `fuzz/charclass-sweep.ts`      | Obsidian, recorded | per push (`charclass.test.ts`, golden)    | character rules the fixed grammar alphabet cannot reach                                                              |
|                                |                    | + nightly, a fresh category sample        |                                                                                                                      |
| `fuzz/census.ts`               | none -- properties | weekly (`census.yml`), held to a baseline | how many fail, in which families; regressions by seed; `--generator mutant` for adjacencies the grammar never writes |
| `fuzz/live-diff.ts`            | Obsidian, live     | by hand (`obsidian-live`)                 | positions and facts on any seed space, through the cache only; thousands of documents a minute                       |

**Until these fixes (after 2.0.2), the nightly job reported nothing, whatever it found.** It saved `status=$?` after
`| tee`, which is tee's status, so the last nights' 43-56 failing seeds read as success; and it
recorded without a window manager (DISPLAY written only to `$GITHUB_ENV`). Both are fixed, and
reports go to one rolling issue labelled `fuzz`.

**The differential sweep on 2.0, two rounds triaged against recordings of their minimal forms:**
round 1 (seeds 50647153+500): 481 agree (457 before 2.0), 19 causes; round 2 (71234567+500, self-
embeds skipped): 428 of 448 agree, 20 causes. The 39 fall into five groups:

| group                                            |  r1 |  r2 | state                                  |
| ------------------------------------------------ | --: | --: | -------------------------------------- |
| self-embed (`![[ ]]`, `![[#tag]]`)               |   6 |   - | out of scope; the sweep now skips them |
| line ending after `$$…$$` inside a paragraph     |   7 |   6 | closed: projection + `rehype-obsidian` |
| footnote bodies in the projection                |   4 |  10 | closed: projection, but one (below)    |
| block id ending an emphasis span or a table cell |   2 |   2 | closed: projection + `rehype-obsidian` |
| a `[` after a stray `]` (`(u)]][[`, `*]][`)      |   - |   2 | closed: harness projection             |

- **Self-embeds:** Obsidian embeds the note into itself and renders its tags, math and tasks six
  times. Vault resolution, `out-of-scope` like `fuzz/embed/64`.
- **`$$…$$` then a line ending:** Obsidian's renderer swallows it (`</span>http`, no `<br>`)
  unless the NEXT line starts with whitespace: probed live, `a $$y^2$$` over `b`,
  `1. $$y^2$$` and `> > $$y^2$$` all drop it, `$$x$$` over `·b` keeps it, and `··$$x$$` over `b`
  drops it. The first rule, "indentation before the `$$`", held only because its cases were
  indented on both lines; four documents of a later nightly run separated the two. The tree keeps the line ending, since formatting
  would otherwise write `$$y^2$$http`, so the projection drops it (it did, for column 1 only)
  and `rehype-obsidian`'s `displayMathBreaks` drops the `<br>`.
- **Footnote bodies:** the renderer puts them after the text, inline notes first
  (`section.footnotes`), then definitions (`div.footnotes`) in reference order (superseded:
  in the order of their numbers, see "a later night" below). The projection
  does that for links, math, tags, headings and tasks. `metadataCache` keeps a definition where
  it is written, so `meta.links` does not move. The inline notes inside an unreferenced
  definition render their tags and math too. Left: `[^1]: - [ ] [` / `^[[^1]]]`, where the
  renderer reads `[^1]` inside the inline note as a reference and so renders the definition,
  while the cache, like our parse, reads no reference.
- **Block ids:** recorded live over 29 shapes. Obsidian strips `^id` from the end of every text
  inside a wrapper or a table cell, not only the block's last, and the last one names the block
  (a cell's names the table). An id is `^` and letters, digits or `-`, at the text's start or
  after whitespace. `stripBlockIds` gained that pass (keeping the space before the `^`, which
  Obsidian keeps), and so did `rehype-obsidian`'s `block-references.ts`, whose old pattern also
  stripped `e^x`.
- **Wikilink targets keep a backslash before `]`** (a later nightly run): `[[a\]b]]` links to
  `a\]b` in Obsidian, and both presets unescaped it. Only `\#` is unescaped now, and `strict`'s
  wikilink construct reads `\]` as target text rather than a closer.
- **Gate:** `projection-triage.test.ts` holds 79 recordings (the triage's minimal forms and the
  probes), 46 of which diverged before. Recorded cases unchanged by identity (3,469).
- **Stray `]`:** `dropLabelOpeners` dropped the `[` after any unmatched `]`; Obsidian drops it only
  after a `]` that closed a label (`[x][[w]]`). Fixed, contract unchanged.

**What the new sweeps found and closed**, every one confirmed against the recorded answers:
math rendering other than its value (strict); formatting growing without bound (`$$a\$$b$$`, a
label sliced across a container prefix, raw source slices keeping escapes and indents);
formatting changing words (`\%%`, `\==`, `\#tag`, `[[target\]]`, an inline footnote's line
ending); tag characters; task boxes as one UTF-16 unit; NFC on link targets; U+2028/U+2029 ending a
wikilink; footnote labels lowercased rather than case-folded (strict). Plus harness defects in
`computeOurs` (task character, link display under NFC) and UPSTREAM.md item 9.

**Formatting's words, closed after 2.0.2** (31 of 600 per-push seeds to 1; 64 to 2 of seeds
600-2,000, no new kind). Each cause, with its fix:

- **Callout titles:** the handler called `containerPhrasing` without entering `phrasing`, so every
  `inConstruct: "phrasing"` escape was skipped there.
- **Escapes the writer drops or adds** (`text-to-markdown.ts`, registered for every option set):
  - `mdast-util-to-markdown` drops an escape conditioned on a character it escapes itself, so `#`
    after an escape or a character reference is checked in the written text, scanned left to
    right so `\\` is one unit.
  - Its attention encoder (2.2) turns an edge space into `&#x20;` without looking at a backslash
    before it.
  - remark-parse 8 itself (published, too) reads `&#x20;&,` as two spaces.
- **Obsidian scans raw characters** where CommonMark honours escapes:
  - a highlight's closer, so a `=` touching it is `&#x3D;`;
  - an inline footnote's bracket balance, rebalanced after writing.
- **remark-parse 8 cannot close `*\*em\**`**, so `legacy` writes an emphasis ending in `*` with
  `_`, through the writer's own `attention` hook (marker order only), which keeps its pairing
  check.
- **`strict` parse defects the format exposed:**
  - a callout title whose body re-read alone is no paragraph kept the whole paragraph;
  - `bareFootnoteRefs` split a reference out of a literal URL, which no writer can spell as an
    autolink.
- **The instrument:** `wordsOf` read a `break` as nothing, so `s` + break + `[l` was one word, and
  read a comment's words twice (value and children) with no boundary.

The last three closed after, with the 600 gate's list emptied:

- **Seed 373:** a title formula over a lazy `===`. When the body read alone is no paragraph, the
  straddling node's rest is read inline and joins the body. Obsidian ends the quote there, but
  it does so for a plain quote too, which makes it CommonMark laziness that `strict` reads by
  the spec. Recorded live: `> a` / `b` / `===` gives a heading outside the quote.
- **`[^_[^1]\_]` (quartz-strict):** `bracketLabelReferences` took only the text's LAST `[^`.
- **`[^[[a|b]]]` after an unclosed `^[` (strict):** the inline-footnote scan's "no `]` remains"
  memo was recorded at a paragraph's end but applied document-wide. So any unclosed `^[` killed
  every later inline footnote: `^[a` / blank / `^[b]` held none.
- **`&` after a character reference:** remark-parse 8 decodes a bare `&` before punctuation,
  anywhere after a reference, as that reference (`&#65; x &,` reads `A x A,`).
  `guardAmpersands` escapes it.

Unchanged by identity: referee 6,830, spec divergences 8, strict recorded cases 2,965, strict
referee definitions 5,333 and references 1,520. `roundtrip.test.ts`'s unsettled set went from 6
to 3.

**Seeds 2,000-5,000 closed after that** (15 failing seeds, 14 shapes; 0-5,000 now clean):

- **`mapLines` stripped one quote level** from every continuation line, at any depth. A comment
  two quotes deep read a quote into its body.
  - It now strips the first line's own depth, or the caller's. `comment-parse` passes the
    count of ancestor quotes, since a comment opened on a LAZY line has no prefix to count.
  - The words were the same either way, so the gate asks the tree directly.
- **`quoteCommentLazy`** swallowed a lazy line over a setext underline. Obsidian (and legacy)
  read that pair as a heading at root.
- **Defined references inside comment bodies (strict)** were text: the body is parsed after
  the reference passes. Recorded live, Obsidian indexes `%%` / `abc` / `[^2]: x` / `%%` once `2` is
  defined. Each comment is now run through `bareFootnoteRefTransform`, against definitions
  outside comments. Strict referee references 1,520 -> 1,523 (+7 / -4):
  - three losses (`reproducers.json#603`, `#604`, `#613`) define no `2`, so it is text under
    strict by design, and agreed only through the phantom quote above;
  - one (`fuzz-20261003.json#1391`) is CommonMark laziness that legacy reads as indented code.
- **`attentionToMarkdown`** (replaces `legacyEmphasisToMarkdown`) orders emphasis and strong
  markers. A tag at the end takes `*` only, since a tag eats `_`. Under legacy:
  - a strong whose only child is emphasis is pinned to `***x***`;
  - attention straight before more attention, emphasis ending in `*`, and a footnote label
    holding `*` take `_` first.
- **Legacy link text** is written with its raw brackets balanced (`balanceBrackets`, shared with
  inline footnotes). That also settled round-trip case `fuzz/embed/13`.
- **A break opening emphasis or strong** is written `\` + newline. The edge `&#xA;` the
  writer used otherwise blocks a following tag.
- **A formula line that is a setext underline or thematic break** is joined to the line above.
  The first regex for this was polynomial; the lint caught it.
- **`restoreInlinePositions`** matches a text across continuation prefixes and escapes. Escapes
  only for `text` nodes: allowing them in an autolink literal's decoded text placed
  `<foo\+@bar.example.com>`, which stock leaves unplaced (spec `autolinks/606`).
- **`guardAmpersands`** generalises the `&` rule (any reference, or a line's leading
  whitespace, arms it). A `%%` straight after a comment is escaped: the writer drops that escape
  itself, the comment's closer matching the same pattern.
- **`wordsOf` separates blocks**, so a fence's text and the next paragraph's are not one word.

**Seeds 5,000-10,000** (6 failing seeds: 5 shapes, plus UPSTREAM.md item 9), all closed:

- A `^` before a wikilink, link or link reference is escaped, not only before a reference.
- A formula's trailing `$` after whitespace is one the reader stepped over, under both
  presets, so `$` + value + `$` is written as read.
- **`balanceBrackets`:** a raw `]` that would close early first pairs with an escaped `[`
  before it. `[[![[]]]]` holds text `[` and an embed of `]`, and escaping the embed's `]` broke
  it. Legacy link references are balanced too.
- A `$$` formula after a line ending is written behind `&#x20;`. At a line start it opens a
  block, and the source kept it inline only by indentation the writer drops.
- Legacy emphasis that STARTS with attention takes `_` first (`_**[^1]**…_`).
- **UPSTREAM.md item 9, worked around** (`footnote-code-blank-lines.ts`, strict): whitespace-only
  code lines in a definition lose the definition's four columns, which gives legacy's value.

Unchanged by identity: referee 6,830, spec 8, strict recorded cases 2,965, definitions 5,333,
references 1,523.

**The million-seed census** (seeds 0-1,000,000, 16 shards, 42 minutes; shrink and grouping a few
minutes more). 1,668 seeds failed (0.17%): 3,719 seed-and-configuration pairs, 1,722 minimal forms,
146 clusters keyed by violation kind, preset and the node types formatting loses or gains. The
instrument is `fuzz/census.ts`: shard, shrink each (seed, kind) once, group by the node delta,
not by the form (1,631 of 1,722 forms were unique). Re-run it with `--baseline` after fixing.

Fixed, each family with a pin:

- **A, about 280 seeds (legacy):** emphasis holding a bare `*` -- in a formula, code, a wikilink,
  a comment, a label, or nested emphasis anywhere (link text, highlights) -- takes `_` first
  (`holdsStar` in `attention-to-markdown.ts`).
- **B, 132 (both):** runs of `=`. The writer drops the escape on every second `=`, so
  `\===\===` paired. `guardEqualsRuns` escapes each `=` followed by `=` and a non-space.
- **D, 91 (strict):** UPSTREAM item 9 for `$$` blocks too: `footnote-code-blank-lines.ts`
  covers math, writing through `setMathValue`.
- **C, about 155 (legacy):** a line starting `~~~`. A text line gets `\~`, strikethrough text
  starting with `~` gets its first `~` escaped, and an EMPTY strikethrough (`~~~~`, as
  remark-parse 8 reads it) after a break gets `&#x20;`. GFM writes strikethrough through
  attention, so wrapping its handler is inert; the break writer adds the space.
- **E, 28 (strict), positions:**
  - a callout body whose first child came from GFM's literal-URL transform had no span to
    move to, so the body started at the quote marker, inside the title; it now starts at its
    own line;
  - `commentInDefinition` folded a comment into the definition's FIRST paragraph, across blank
    lines and other paragraphs. It now takes only the paragraph straight above, one line
    ending away.

**A second census caught this round's regressions, and that is the reason to rerun one.**
806 seeds were fixed, but 691 that passed before now failed, invisible to every other gate:

- about 678: `guardEqualsRuns` escaped `=` inside an autolink literal's text, putting a
  backslash into the address (`https://e.test/p====m`). It now skips a link's text that is its
  own address;
- 12: `holdsStar` read a comment's parsed children, though the comment is written verbatim,
  and chose `_` over a `_` inside (`*%%_under_%%*`). Verbatim nodes count by their raw text only;
- 3: `_` was also chosen where the content ends in `_`, or where something verbatim inside
  holds one -- the mirror of `*\*em\**`.

All 637 of the regressions' minimal forms pass now, and so do 753 of the first census's 1,631
forms. A third census over the same million: 1,668 -> **861** failing seeds (807 fixed, **0**
new), 3,719 -> 1,593 pairs; overlapping spans 56 -> 0, no fixed point 162 -> 88.

Side effect, measured: `roundtrip.test.ts`'s unsettled list is empty. Its last two
(`commonmark/emphasis-and-strong-emphasis/417`, `emphasis/nest-underscore-outer`) settle under
A. Unchanged by identity: referee 6,830, spec 8, strict recorded cases 2,965, definitions 5,333,
references 1,523.

**A second round on what was left** (897 seeds of the first census's forms still failing, 116
clusters). Fixed:

- **The `[^[[` family, ~250 seeds (strict):**
  - **Text rebuilt from a raw source slice kept continuation prefixes** (`> 00]` after the
    reference, growing a `>` per format). `paragraphSlice` (`line-map.ts`) strips them in
    `doubledFootnoteOpener` and in `tailAfter`'s fallback.
  - **Link-text balancing applies under `strict` too, but only to text made of text and
    footnote references**, as in `[[^[[]]]](u)`. There an undefined footnote call is brackets
    to micromark's link scan. A formula, a comment, a wikilink or a link inside is one construct
    to micromark, whose brackets do not count. Two attempts counted them:
    - unconditionally, which broke fuzz seed 46 in the per-push gate;
    - with wikilinks masked out, which a fourth census showed broke 104 seeds (`[$$[^1\]$$](u)`,
      `[%%[link\](u)%%](u)`, nested links).
      Restricting the case, rather than masking every construct, is what holds.
  - **A `#` opening a link's text** lost its escape to the link's `[`. The text writer now
    escapes a `#` at its start after punctuation in `info.before`.
  - **A bracket pair split over lines before a tag** (`[^1` / `1]#tag`): `pairClosesBeforeTag`
    leaves the opening `[` bare.
- **Tag after strong, ~50 (legacy):** whitespace opening emphasis or strong before a tag is
  dropped, only where the emphasis starts its parent or follows whitespace (`parentOf`, recorded
  by the attention root). Otherwise the tab is a word boundary, so `g**⇥#tag **` stays open.
- **The mixed bucket, sub-grouped by word diff (215 seeds):**
  - **~60, strikethrough closers:** a `~` touching a strikethrough's delimiters becomes
    `&#x7E;`, since remark-parse 8 scans the closer on raw characters, as for highlights.
  - **~60, a formula of a backslash** (`$$ \ $$`): it was written `$$\$$` and escaped its own
    closer. Written padded now.
  - **A wider `&` rule was built and reverted as inert:** every `&` form already passed at HEAD.

A fifth census over the same million, against the third: **861 -> 499** failing seeds (0.05%),
362 fixed, **0 new**; no fixed point 88 -> 37. The census tool's exit status is the gate.

Left by decision, recorded rather than special-cased: nested emphasis stacks (`**_*em*_**`, 54
seeds), callout titles over lazy setext lines (CommonMark laziness), and the small tail.

**A suspected parse-history dependence that was not one.** ` &amp;` failed in a census worker
and passed alone, which read as state shared between documents -- a real risk, since Quartz
parses a vault in one process. Bisecting the worker's exact history showed a fixed result
instead. The form held U+00A0 after `&amp;`, which the report printed as a space, and the "it
passes alone" checks were run on a typed ASCII space. Two other false leads came from the census
itself: it sorted a cluster's examples without its seed list, so seeds and forms misaligned. A
re-check also read the wrong list element. `census.ts` now keeps each example's seed and escapes
every character outside printable ASCII in the report. The real bug: `guardAmpersands` exempted
any `\s`, and to remark-parse 8 a no-break space is not whitespace, so `&` before one is escaped
now. No evidence of state between documents was found.

**Strict emphasis around strikethrough and highlights** (about 125 seeds). Emphasis holding
emphasis, strong or a highlight at any depth now prefers `_` outside under `strict`:
`*~~*em*~~*` and `*==\*\*strong==*` paired otherwise once strikethrough and highlights were
read. A census against the sixth fixed 50 seeds and found 4 new ones, all `_` choices that
could not hold. They led to one check, `underscoreUnsafe`, for both presets. `_` is unsafe
there:

- when something verbatim inside holds a `_`;
- when the content ends in `_` at any depth (inside a highlight too);
- after a tag, whose characters include `_`;
- under `strict` only, when the content starts with `_` at any depth (remark-parse 8 reads
  that one as written).

Census against the sixth: 491 -> **442** failing seeds (0.04%), 49 fixed, 0 new; that run wrote
the baseline.

**The census is a standing gate now.** `goldens/census-baseline.json` holds every failing (seed,
configuration) of seeds 0-999,999. `census.yml` runs the million weekly as eight 125,000-seed jobs,
each compared to the baseline over its own range, and fails on any new seed.
`--update-baseline` refuses to write while any seed is new, so the file only records progress.
A seed is new when it fails a violation the baseline does not record for it, so a seed held for
the tree check below still fails the gate if it starts changing the words.

**A second seed space, `mutant`, reaches what the grammar cannot write** (2026-12-01).
`generate` composes fixed fragments, so its reach is fixed by its source: 62 characters, and a
backslash only ever before a space or one of `` !$%*=[]^_`~``. Three families the bounded
enumeration found -- a line holding only `\`, a backslash before a letter the writer encodes,
`##` after an emphasis marker -- were out of the census's reach at any seed count. `mutate.ts`
edits each grammar document one to three times (insert, delete, replace, double, swap) from a
pool of every ASCII punctuation character, `\`, line endings, a tab, letters and four non-ASCII
characters. `coverage.ts` measures what a seed space writes. Over a million seeds each:

|                                                             | grammar |     mutant |
| ----------------------------------------------------------- | ------: | ---------: |
| characters                                                  |      62 |         70 |
| reference pairs written (of 10,404)                         |   1,332 |      4,291 |
| characters a backslash precedes                             |      12 |         70 |
| enumeration minimal forms whose pairs it writes (of 13,951) |   1,562 | **13,951** |
| failing seeds                                               |     374 |      3,149 |
| clusters                                                    |      76 |        179 |

Of the clusters, 67 are found by both, 112 only by `mutant` and 9 only by the grammar. 42 of the
112 are violation kinds the grammar census never produced: spans ending past their parent or the
source (`strict`, a definition over a quote: `[^1]:` / `····>··>`), and a `strict` parse that
THROWS on `-` / `[ ] x`. The census takes `--generator mutant`; its baseline is
`goldens/census-mutant-baseline.json`, and `census.yml` runs both spaces weekly, each against its
own. A seed means a different document in each space, so never compare a run with the other's
baseline. `generate` and `mutant` are pinned by a digest of their first 10,000 documents
(`fuzz-generators.test.ts`): a change to either renames every recorded seed, so new coverage
goes in a third generator.

**The throw is upstream's, worked around** (`task-check-outside-item.ts`). `micromark-util-subtokenize`
2.1.0 (`dev/index.js:51`) marks the text after an EMPTY item's line ending as the item's first
content, so GFM's task check fires in the root paragraph: stock `remark-parse` + `remark-gfm` throw
under `development` and otherwise put `checked` on the root and drop `[ ]`. Upstream has it open
as micromark-extension-gfm-task-list-item issue 5, filed against the wrong package; turnover there
is months to years. A from-markdown extension, re-registered last before every parse (a chain may
`.use()` `remark-gfm` after this plugin), keeps the box as text outside an item. Once it no longer
threw, the census showed the writer's `\[ ]` read back as a box: `customTaskCharTransform` now
takes a box only where the source spells it. Census: 0 new; grammar 376 -> **374** seeds, mutant
3,149 -> **3,079**.

**Clusters were inflated by the shrinker, about twofold** (2026-12-01). Shrinking deleted blocks,
lines and line halves, never characters inside a line, so a form kept whatever shared a line with
the cause, and the cluster key (the node types formatting loses or gains) kept those too. Every
example of the million-seed censuses re-shrunk inside lines and re-keyed:

|                                |   grammar |     mutant |
| ------------------------------ | --------: | ---------: |
| clusters                       |  76 -> 43 | 177 -> 122 |
| one-seed clusters              |  45 -> 11 |   94 -> 50 |
| Chao1 estimate of all clusters | 279 -> 52 | 472 -> 226 |

The median one-seed form went from 41 characters to 10, and 75 of the 139 one-seed clusters
fell into a cluster holding more seeds. Read by hand, the 48 left
are about 20 causes, half of them known families under other node types (one, `---` / `\r`,
names seven keys). `census.ts` now runs `finerCandidates` after the coarse pass; it changes
grouping only, never which seeds fail, so no baseline moved.

**A cluster is one family, its causes are its generalized forms** (2026-12-02). Two fixes made
ground truth for the shrinker: a form belongs to a fixed cause when it fails before the fix and
passes after.

- **The task-box throw (70 mutant seeds):** every fixed seed's form was fixed, and no form of a
  seed still failing was -- no slippage, no hidden second cause.
- **The `\r` repair (3 mutant seeds):** 11 forms in 11 clusters, because a span kind names its
  node types and one seed broke seven of them. Keyed by family (`familyOf`), 3 clusters; their
  forms generalized (`generalize`, every character that can be `a` made `a`) to 2 strings.

Keying by the generalized form alone is pure (the 11 forms, nothing else) but splits the mutant
census into 483 clusters, so it is the second level: clusters merge where their generalized forms
coincide (mutant 122 -> 92 by family -> 81 merged), and each lists its forms by seed count. Node
types in the form were tried as the second level and refused: the `\r` cause needs some block
after the `\r`, so they spread it over 9 clusters. On 2,000 `structure` seeds the 162-seed span
cluster lists `[^a]:` / `····>[^]:` 39, `[^a]: ` / `[]:` 32, `[^a]:` / `····>  >` 24, list markers
behind `>` 21, definitions in nested quotes 14: two or three causes, read off the report.

**A new seed's minimal form often names an OLD cause; `regress.ts` shrinks it against the
baseline** (2026-12-02). A structure census on a round of fixes reported 1,387 seeds fixed and 6
new. Shrunk by family, 4 of the 6 landed on forms that fail on `main` too: the shrinker keeps any
failure of the family, and a regression's seed usually holds an older failure beside the new one.
`fuzz/regress.ts --against <ref>` checks the ref out in a temporary worktree, asks a child process
running that checkout's invariants, and keeps a candidate only while it fails the kind here and
not there. On the three seeds one commit broke (the callout title gate, against its parent), the
census forms were `a$$ a` / `····$$` and kin, all failing on the parent; the differential forms
were `>>>>>[!a]http://.a` / `>>>>>  a` and `>  [!a]` / `[^a]:$$ a` / `>     $$` -- the gate's two
actual changes. About 45 seconds a seed, so it is for a census's new seeds, not its findings.

**A third seed space, `structure`, reaches what neither can nest.** The grammar puts one prefix
on every line of a block and wraps it in at most one shape; `mutant` inherits that. `structure.ts`
builds container trees (quotes, every list marker, task items, callouts with bodies, definitions)
up to six deep, one child continuing the stack and its siblings mostly leaves, with blank lines
inside containers written with or without the prefix, lazy and tab-indented continuations, and
fences, `$$`, `%%`, tables, headings and breaks inside them. Leaves are the grammar's own lines.
A first version recursing in every child averaged 1,832 characters; this one 439 (grammar: 144).
`coverage.ts --structure` counts the container paths the parsed trees hold, over 20,000 seeds:

|           | paths, legacy | paths, strict | deepest |
| --------- | ------------: | ------------: | ------: |
| grammar   |            87 |            85 |       3 |
| mutant    |           128 |           116 |       4 |
| structure |    **11,457** |     **7,843** |       9 |

The grammar reaches no path `structure` misses; `mutant` one or two. 11% of `structure` seeds fail
(grammar: 0.04%), so its census covers seeds 0-19,999, against
`goldens/census-structure-baseline.json` (2,212 seeds, 4,667 pairs, 141 clusters, Good-Turing
coverage 99.2%; about 25 minutes on 14 workers, most of it shrinking). 3,833 of the failing seeds
are `strict` spans ending past their parent, nearly all inside a footnote definition
(`[^3]:` / `⇥>* `, `[^2]:>` / `····>  >`, `[^2]: ` / `[]:`). Widen the range as those close.
They did: the census now covers seeds 0-99,999 (eight weekly jobs of 12,500; see "The structure
census at 100,000 seeds" below).

**The largest of them was one pass** (`definition-end-before-label.ts`). It ends a definition at
a quoted line that opens a block, and its prefix strip took any leading whitespace, so a quote
INSIDE the definition (`[^a]:` / `····>  >`, `[^3]:` / `⇥>* `) read as a quoted opener at the
definition's level and cut the definition to its first line. A line indented four columns past
the definition's own quote markers is now its content. Against `main`: 383 of 93,225 fingerprints
moved (31,075 documents with 3,000 `structure` ones), all `strict`: 373 `structure`, 4 mutant, 3
referee; none `legacy`, corpus or spec. Of the moved, 373 failed an invariant before, 18 after,
none new. `probes.json#605`, one of the recorded definition end-line losses, now agrees (`9` ends
on line 2); the other two referee documents define after a tab-separated quote, where Obsidian
defines nothing. The same pass ended a definition at `[]:`, `[ ]:` and `[^]:`, which label nothing and which
Obsidian carries a definition over as text (`[^a]: x` / `[]:` clamped a text holding `x\n[]:` to
`x`; 32 of the 162 span seeds of 2,000): a label now holds something other than whitespace.

**A callout title is found in the source, not the decoded text** (`titleStandsAlone`). The
reading pass splits a callout's title from the line under it before callouts exist, and found
the title by its paragraph's text, so `> \[!a]`, `> &#91;!a]` and `>  [!a]` (a plain quote) split
too; formatting a quote `[!a]` / `a` made two paragraphs. The marker must be spelled `[!` at the
callout column, or follow a tab after the `>` -- Obsidian's indented code, which ends at its line.
Without that case strict probe A1 (`>⇥[!note]` / `> [^1]: def`) and `probes.json#582` were lost.
Strict referee definitions 5,341 -> **5,342** (+1, `probes.json#605`), nothing lost.

**A callout's marker column is measured from its own `>`** (`markerLine`, `callout.ts`). Read
from the line's start, a quote in a list item or a definition sits past their indentation, and
four columns of it failed `atMarkerColumn`'s 0-3: `10. a` / `····> [!a]` and `[^1]:` /
`····> [!note] T` were plain quotes under `strict`, where `legacy` builds callouts. The `⇥>[!a]`
spelling passed, its tab one character, so formatting it lost the callout (25 `structure`
seeds). `>  [!a]` is still a plain quote. That exposed a second defect: `calloutTransform`
split a title from its body at `\n` only, while the old line check, reading a `\r` document's
"line" from offset 0, had hidden nearly every callout there. Its line ends are micromark's now.
Against `main`, 1,718 of 93,225 fingerprints moved, all `strict`; their invariant failures 248 -> 19. Three `structure` seeds newly fail, a title keeping a lazy line, which `main` fails too in
spellings it accepted (`>[!a]^[]` / `····>`).

**Then the callout title's own families, all on `main` too:**

- **A marker against a construct is no marker** (`leadMarker`). `MARKER`'s lookahead matched the
  end of the lead TEXT, where a construct glued to the marker begins: `>[!a]^[x]`, `>[!a]**b**`,
  `>[!a][[w]]` and `>[!a]$x$` made callouts where `legacy` keeps a quote, as for `>[!a]x`.
- **A lazy line's `>` is text.** `LINE_PREFIX` strips every `>` and its whitespace, so a title
  over `····>` stripped the whole line, its body was empty, and the title kept the line. The
  body starts where micromark's text for that line starts: the text's end position less its
  length, or for an unplaced text (GFM's literal autolinks splice those) where its value ends the
  source line. The reading pass's blank line (A2) counted markers the same way, and went in
  spelled `····>`, which doubled the line's text.
- **A node crossing the title's line end, read alone, can be a block** (`····]` is code, `>]` a
  quote): its rest is read inline, unindented, behind a character removed afterwards.
- **A title with no positions** is split at the first line ending in a top-level text
  (`splitByValue`).

Against the column commit, 94 fingerprints moved, 0 failing that `main` passed; strict-measure
unchanged.

**The 200-seed tree cluster was three causes:**

- **A nested footnote definition took the outer one's later blocks** (`footnote.ts`'s
  `tokenizeIndent`, a fix to the vendored upstream construct). Upstream checks the LAST event for
  a 4-column indent token, and when the inner definition's attempt consumed nothing, that token
  was the OUTER one's: `[^a]: [^b]: x` / blank / `····a` gave `a` to `[^b]`, at four columns as at
  eight. Stock `remark-gfm` does the same. Obsidian and `legacy` give it to `[^a]`, and no
  spelling could write the outer's block, so `[^a]:[^a]:` / `a` failed the tree check under
  `strict` every format. The indent must now be this attempt's own token.
- **A task box on an `N)` item** was dropped by the writer, which injected it after `N.` only;
  `mdast-util-to-markdown` alternates to `)` for an ordered list straight after another.
- **A `legacy` definition's label** is written as spelled (`data.spelledLabel`, as on full
  references): remark-parse 8 takes the identifier from the raw label, so `[[]:a` written
  `[\[]: a` defined `\[`.

Against main: failures among the 1,957 moved fingerprints 287 -> 13, none new; strict-measure and
the contract unchanged.

**Smaller families the census showed next:**

- **A quoted task item's width** (`containerPrefix` in `obsidian-reading.ts`) was measured to its
  paragraph, past the box, so a `%%` line at the item's own indent read as a lazy opener (F4)
  and split the quote: `> * [x] a` / `>   %%` / `>   %%` (32 seeds).
- **A `legacy` item whose definition opens with a block other than a paragraph** is written 4 wide
  (`definitionNeedsWidth`): written 3, `1. [^a]: > a` / `       > a` read its second line as a
  quote of its own. A paragraph's lazy lines read the same at either width.
- **A `$$` formula holding a `$`** is padded where both ends hold whitespace, as one without;
  the default handler's `a$$ $ $$` read back `$`.
- **A tab before a formula line's `$`** is written as four spaces: on a lazy line it was five
  columns, but after `> ` a tab reaches only the next tab stop, and `$$` opened a math block.

Left, each a seed or two: a `legacy` `N.` item whose comment line opens with whitespace (the
widened item strips it; widening every `N.` item would change all `legacy` formatting); a
whitespace-only formula that only a tab spells (`+ $` / `⇥$`).

A title also ended at the paragraph's first `break` even when that break came after a lazy line
held in a text (`>[!a] [^1]` / `a··` / `a`); it ends there only when the break is on the title's
line. Censuses over the round, against the baselines before it: structure 393 -> **115** failing
seeds, mutant 2,857 -> **2,730**, grammar 372 -> **360**, 0 new in mutant and grammar.
Structure's 4 new seeds (1649, 4613, 9111, 10094) fail on `main` in other spellings, which the
column fix made reachable, so that baseline was written from the run directly.

**The structure census at 100,000 seeds** (main `ce19e04`): 538 failing seeds (0.54%, the same rate
as at 20,000), 58 clusters, 17 minutes on 16 workers. Fixed from it and from the mutant census's
largest clusters:

- **`legacy` autolinks are written as remark-parse 8 reads them.** `mdast-util-to-markdown` offers
  `<...>` by CommonMark's rules: `<mailto:@a>` (text `@a`) came back `<@a>`, text, and `<<://>`
  came back `[<://](<://)` (about 1,040 mutant seeds). The writer simulates rp8's `autoLink`
  reader and writes `<text>`, else `<url>`. A text `<` opening what that reader takes, or before
  `[` (a `<` ending a text sees only the next node's first character), is escaped.
- **GFM's email literal allows a leading dot** in the domain (`a@.a`; micromark's `emailDomain`),
  which `<a@.a>` is not, so it is written bare (`strict`).
- **Every ASCII punctuation character before a tag holds it off** (all 32, both presets), so a
  text ending in one before a tag was escaped in the source: `\^#a` and `[*a*]#a` keep their
  escape. Under `legacy`, `a* #a*`'s edge space is written raw: attention runs are written by the
  parent's `containerPhrasing`, never the emphasis handler (a wrapper there is inert), so the text
  writer emits a stand-in (U+2E7E / U+2E7D) that the root writer restores, as `TAG_END` does.
  Under `strict`, a tag chained straight after one `tagAgainstText` made text goes with it.
- **A wikilink body ending in `]`** keeps a space before its closer (`[[a] ]]`); a lone `]` needs
  none.
- **Footnote labels are written raw whatever the options**: registered only with inline notes,
  `[^\]:` doubled its backslash every format with them off.
- **A tight item's quote, list or callout before a paragraph** (`* >a` / `  >` / `  a`):
  `joinDefaults` joins tight children with no blank line, which made the paragraph lazy. A quote
  ends on an empty `>` line; a list or callout takes a blank line (mdast counts it as the inner
  list's). Only where the block ends in a paragraph or a callout title -- a first version without
  that condition moved 21 referee documents' formatting for nothing, a list ending in a fence.
- **Formulas over lines:** a line that would underline is indented four columns, not joined
  (`$` / `=$` came back `$ =$`); a tab anywhere in a line's indent becomes four spaces; under
  `strict`, a `$` formula whose value opens or closes with a space keeps the line endings strict
  strips. Not for a whitespace-only formula, still left by decision: converting its tabs broke
  structure seed 2211's fixed point.
- **`strict` parse:** a footnote definition interrupting a one-line callout title gets the title's
  blank line (`> [!a]` / `> [^a]: 0.` defined the text `0.`; `legacy` holds a list); a flow `%%`
  comment closes at a closer behind indentation with a tail (` %%a`), as `legacy` does; a
  continued label (`definitionNestedLabel`) ends at its content's outermost start, not inside a
  highlight's `==`.
- **The tree check sets aside a table cell's edge whitespace** (`|\ |` under `legacy`, about 270
  mutant seeds), as it does a paragraph's.

Against main, 111 of 93,225 fingerprints moved, their invariant failures 19 -> 0; strict-measure
and the contract unchanged. Censuses against the baselines before the round: structure (0-99,999,
against main's run) 538 -> **356** failing seeds, mutant 2,730 -> **749**, grammar 360 -> **284**,
0 new in mutant and grammar. The first run on the round found 102 new seeds, every one this
round's own rules applied too widely: the leading-dot email under `legacy` (79), the `$\n…\n$`
spelling moving a first line to a line start or blanking a whitespace-only last line, a closer's
tab indent converted (`strict` closes `$a` / `⇥$` after a tab, not after spaces), and a `]`
closing an earlier text's `[` escaped before a tag. Structure's one new seed, 99870
(`>>>>[^a]:%%` / `>>>>······%%%%`), fails on `main` too; main's run did not record it, cause not
found, so that baseline was written from the run directly. Two traps: a background `pkill -f` / `pgrep -f` on a pattern its own
command line holds kills the shell running it (use `[f]uzz/census.ts`), and a census restarted
after such a kill ran on the worktree's OLD checkout -- confirm the commit it printed.

**Round 3, from those three censuses' clusters** (2026-12-03). Fixed, each with a pin that fails
on the previous commit:

- **Escapes `mdast-util-to-markdown` drops.** `safe()` skips an escape conditioned on the next
  character when that character is escaped unconditionally, so a `$` before an escaped
  character (only where math's `$` rule exists and a closer follows) and a single `=` straight
  before a highlight lost theirs. Unsafe patterns compile `after` as consumed, so overlapping
  matches are missed: the `<` pattern is a lookahead now.
- **Wikilinks:** an empty target before an alias is written `[[ |a]]` (`[[|a]]` links to `|a`);
  a body opening with a single `]` keeps a space before it (`- [[ ] a]]` is a task box of `[`
  to `legacy`). A first version for any `]` broke `![[]]~~]]`, 87 seeds.
- **Lazy joins:** a footnote definition ending in a paragraph joins like a quote; a quote opening
  a list that cannot interrupt a paragraph (an ordered start other than 1, an empty first item)
  under a tight paragraph gets `>` / blank. Under `strict` a callout body opening with such a list
  takes a blank line after the title (under `legacy` too it moved 20 fingerprints for nothing).
- **`strict` comment closer:** whitespace after a closer is its own token, so the tail parse no
  longer absorbs it (a `devlop` assertion fired while it was consumed inside a check without a
  token).
- **`legacy`:** a `:` before `|` at a line start is escaped (a delimiter row); an autolink opener
  `<` is escaped where rp8's reader would take the span; attention after attention whose first
  marker was `*` takes `_`, except where it is pinned to `*` (a tag at the end, strong around
  emphasis alone -- 5 `structure` seeds caught that first version).
- **Highlights:** the body scan skips escapes, so `==\*a==` pairs no run.
- **Task items:** an empty paragraph as the only child is written with the box and a no-break
  space.
- **Inline footnotes:** `balanceBrackets` returns early only on an unescaped backtick; an empty
  note after a text ending in `[` is written `^[ ]` (`strict` only, it changed `legacy`'s tree).
- **Tags:** `opensWithStrike` sees nested attention whose leaf text opens with a letter or digit.

Against main `fc4f6f9`: 15 of 93,225 fingerprints moved, their invariant failures 7 -> 0, none
new. Censuses against the round-2 baselines: structure (0-99,999) 356 -> **280** failing seeds,
mutant 749 -> **509**, grammar 284 -> **227**, **0 new** in all three; the baselines are those runs.
Left: the `%%` / `$` / `>$%%a` family (by decision), callout titles over lazy setext lines,
`#aa*~*`, `[^~~]~]~` (quartz-strict), `$` formulas holding `$$`, structure seed 99870 (fails on
`main` too).

**Round 4, from round 3's clusters** (2026-12-03). 43 writer pins, each failing on `main`, and 10 for the
tab rule below (3 fail on `main`; the rest are its controls). Writer fixes:

- **Autolinks.**
  - `legacy`:
    - a `<` left open before a link written in angles is escaped (remark-parse 8 scans past `<`
      to the first `>`);
    - an `&` that starts no reference may stay in an autolink;
    - an email literal goes in angles before more text;
    - GFM's email local part is letters, digits and `+-._`, narrower than `atext`.
  - `strict`: URI autolinks go in angles as written. The default handler percent-encoded
    `[`/`]` inside link text, and its scheme pattern takes no digit.
- **`legacy` emphasis markers.** Six nestings where `*` or `_` read back differently. And a `_`
  the stock writer leaves bare inside attention (`_er_語\*_`, where remark-parse 8 closes on a
  `_` before a non-ASCII-word character).
- **`&` after a reference the writer spells itself** (`legacy`): the encoder's edge characters
  next to attention or strikethrough, a label colon, a tag character after a tag (`#a&ap;`).
- **Empty items and quotes** (`legacy`).
  - remark-parse 8 carries a line opening with a bullet character into an empty last item, but
    only when its marker line is bare. `- ` over `---` and `-` / blank / `_a_` are written
    `* `, only before such a block.
  - A list or quote ending empty, or a definition ending in a paragraph, takes a blank line
    before the next block in a tight item.
- **Inline footnotes and link text.** Brackets inside a code span are counted as each reader
  counts them: `strict`'s inline footnote and remark-parse 8's link text count them,
  remark-parse 8's inline footnote does not. `balanceBrackets` balanced nothing around code
  before. Under `strict` a `[` before an inline note is `&#91;`: a pass reads `\[^[a]` as a
  dissolving footnote call.
- **Smaller ones:**
  - `[[\#]]`;
  - labels with nothing decoded written as spelled;
  - a no-break space before `-|`, and `: -|` (delimiter rows);
  - content ending in `#` before a closing `_`;
  - an empty pair before a tag;
  - `^[\#a]` (the hash rule read `info.before` as one character, and an inline note passes
    `^[`);
  - `%` runs before a second `%%`;
  - `strict` emphasis at the edge of `*` emphasis;
  - a quote opening with a quote over an empty item;
  - a `strict` `$` formula opening with a digit (`$1$` is text there).

**A tab before a closing `$` blocks it under `strict`**, asked live through `obsidian-live`:
`x $a⇥$ y` and `$` / `⇥$` are text, `x $a⇥b$ y` is math, and `+ $a` / `⇥$` is math, the item
taking the whole tab as indent. micromark spells a tab as the tab plus virtual spaces, so those
carry the flag (set after a tab, clear at a line start). strict-measure, spec and contract
unchanged.

**Open, settled live but not built** (built in round 5, below):

- Obsidian's formula value drops the virtual spaces (`+ $` / `⇥$` holds `\n`, ours `\n··`, which
  the writer cannot spell: the largest `structure` cluster).
- A neutralized last-line `$$` closes a formula opened above it (`$` / `··$$` holds `\n··$`
  live; `strict` reads text).
- These two go together. Dropping the spaces alone made 7 `structure` seeds new: their values
  lost the columns that kept a `··$$` line past any block. The CI census caught it.

Against main `75889f8`: 111 of 93,225 fingerprints moved, invariant failures among them 4 -> 0,
none new. Censuses (CI, `census.yml`, 19 shards, 35 minutes), against round 3's baselines:
structure 280 -> **244**, mutant 509 -> **300**, grammar 227 -> **167**, **0 new**; the
baselines are that run's.

**Round 5: `$` and `$$` as Obsidian reads them** (2026-12-03), every rule asked live through
`obsidian-live` (1.15.0) with controls first.

- **A last-line `$$` holds no block but closes a single-dollar formula above it.** `$` / `··$$`
  holds `\n··$`, `+ $` / `··$$` holds `\n`. `lastLineMathOpener` neutralizes it to
  `CLOSING_DOLLAR` (U+E006), which `math-text.ts` takes as a closer for a single-dollar formula
  only, never as an opener. The plain neutralization stays in four cases:
  - a `$$` span opened midline (`>2) ]$$` / `$` / `>     $$`, display math in Obsidian);
  - a block above holding an unpaired `$$`;
  - a lazy line anywhere above, up to a blank line (`>$$` / `⇥$^` / `>··$$` and
    `>>[` / `[^3]:$$` / `>>[` / `>>··$$` are text);
  - a line following (`>$` / `>··$$` / `⇥>` is a block).
    The laziness is read off the source. The reading pass decides an edit in one round and keeps
    it, and in that round a label under a paragraph is still its own block, so a tree walk missed
    the lazy line (the CI census caught it, seed 28021).
- **`$$` with text after it on the last line is no block either** (`$` / `$$a` leaves `$a`;
  `$$a`, `> $$a`, `- $$y` alone are text).
- **`$$a` in a quote or list item with any line after it, lazy included, is a block.**
  `containedMathOpener`, which made every such `$$y` text, is gone: its live probes were all
  last-line shapes. Rule 7 keeps lazy lines for `$$a`.
- **A single-dollar formula's value drops micromark's virtual spaces** (`linePrefix` in the
  tokenizer). A `$$` formula keeps them: `2) ]$$` / `b` / `⇥   $$`'s Obsidian value matches
  neither, and the writer spells only the old one.
- **`\r`:** `math-fence.ts` split a block's source on `\n` only, so `$$` / `2` / `$$` in `\r`
  read `\r2\r$$` (main too). The reading pass also counted lines on `\n` only when mapping edits
  back, which cut a `\r` lazy line's text. Its line table always split on `\r`; two counters did
  not.

Writer fixes:

- **A one-line formula holding `$` is checked against the preset's reader.** The writer's own
  spelling is tried first, then `$v$`, `$$v$$` and the padded ones, with the neighbouring
  characters (a `$` there tested as `\$`). remark-parse 8 pairs `$` runs in ways no rule followed
  (`$$$\$$a$$`), and `strict`'s tokenizer opens with two dollars at most, so the upstream `$$$`
  fence was none. `legacy` also stopped rewriting `\$$x^2\$$`'s inline formula as display math.
- **A label's unpaired `$` or `[` pairs with the text after it** under `bareFootnoteRefs`
  (`[^$[]$$a$`, `[^[[][[[[]]]]`). It stays bare, but not a `[` before `^`.
- **Formula lines opening a quote, a comment or a `$$` block within three columns** are written
  four columns in, as setext-like lines already were.
- **Smaller ones:**
  - `legacy` items whose quote or list ends in a paragraph;
  - a tag before `*~*` (`strict`: `~` is an attention marker, so `*` opens before it);
  - `legacy` autolinks holding an `&` naming nothing, asked of remark-parse 8 itself.

Two census runs caught this round's own over-reach: 16 new seeds, then 1. Each was fixed and
pinned. Against main `2d897fc`: 1,076 of 93,225 fingerprints moved (720 the `cr`/`crmix`
variants, whose positions now land on the right lines), invariant failures among them 8 -> 0,
none new. strict-measure, the strict spec examples and the contract unchanged by identity.
Censuses (CI, on `6c8e1c8`) against round 4's baselines: structure 244 -> **186**, mutant 300 ->
**246**, grammar 167 -> **135**, **0 new**; the baselines are that run's.

**Round 6** (2026-12-03), round 5's census families in order of cost, and two bugs a survey of
fuzzing strategies found:

- **A label's unpaired `$` or `[` pairs with the first one anywhere in the text after it**
  (`[^$[]a$$a$`, `[^[[]a[[[[]]]]`, `bareFootnoteRefs`). Round 5 took only the character straight
  after the label. `unescapeFirst` in `text-to-markdown.ts`.
- **`#aa*~~*`** (`strict`): `opensWithStrike` takes any text opening with `~`.
- **`legacy` whitespace opening strong or emphasis before a tag is written raw** through the edge
  stand-ins wherever remark-parse 8 opens it (`a **⇥#a**`, `**⇥#a**`, `a _ #a_`). It is dropped
  only for emphasis opening a line, where `* ` makes a list item. `a` / `_ #a_` is unwritable
  both ways (`#a_` is the tag `a_`), and fails on `main` too.
- **With a line after it, a last-line `$$` closes a formula with its first `$` only.** Live:
  `>$` / `>$$` / `····a$` holds `\n` and leaves `$ a$`. Round 5's `>$` / `>··$$` / `⇥>` is a
  block in Obsidian, because a `$` after spaces cannot close.
- **Left open:** Obsidian closes a `$$` span on a last-line `$$` across a lazy line in
  `>$` / `·$$a$$` / `>$$` (`legacy` agrees), but not in `>$$` / `⇥$^` / `>··$$` or
  `>>[` / `[^3]:$$` / `>>[` / `>>··$$`. Letting the stand-in close `$$` spans broke
  `$` / `··$$`. No rule found yet; about 60 `structure` seeds.
- **`strict` with `lineOffsets: false` grew a `>` every format** (`> $$` / `> > a`; 66 of 300
  `structure` seeds, 0 with default options). `mathFenceTransform` reads the line table, which
  only the option recorded. It is now always recorded, and removed from the finished tree
  (with an emptied `data`) when off. Found by drawing random option sets per seed: the census
  runs 5 fixed configurations and `all-off` turns math off too.
- **`definition-continuation.ts` required a one-`\n` gap** and counted lines on `\n`, so
  `[^2]:---` / `b` lost `b` from the definition with `\r\n` or `\r` (Obsidian and `legacy` keep
  it, live). Found by converting whole documents' line endings, which `mutate.ts` never does.
  Over 300 `structure` seeds, `strict` trees that differ from the `\n` reading went from 8 to
  2 (`\r\n`) and 30 to 25 (lone `\r`); `legacy` shows 0 and 0. About a dozen `strict` passes
  still split on `\n` alone (comment, lazy-line and definition passes).
- **The census caught three over-wide rules on the way** (96, then 1, then 1 new seeds), all
  fixed and pinned:
  - the label pairing taken after a `^` or another bracket (`[^[]\^[]`), now only after plain
    text;
  - the first-`$` closing taken before lazy text or a `$$` line (`>$` / `>$$[` / `>m` and
    `>$` / `>$$[` / `$$` are blocks in Obsidian), now only before a line indented four columns;
  - a quote line holding only `>` read as blank at another depth.

Censuses (CI, on `d9d2dc9`) against round 5's baselines: structure 186 -> **184**, mutant 246 ->
**235**, grammar 135 -> **126**, **0 new**; the baselines are that run's.

**Round 7: the census widened, three ways** (2026-12-04).

- **A drawn option set per seed.** The census ran five fixed configurations, and `all-off` turns
  math off with everything else, so `strict` with `lineOffsets: false` alone was never run (round
  6's `>` growing every format). A sixth configuration, `drawn` (`drawnOptions(seed)` in
  `invariants.ts`), picks either preset and sets each of 18 options at random or leaves it at its
  default. `keepUndefinedReferences` is left out: it is `legacy` only and documented as wrong for a
  chain that renders. Same seed, same options, so a finding reproduces; cluster examples carry
  the options. It found one family: with `keepComments: false`, removing a comment left the
  paragraph, emphasis or strikethrough it emptied (`a %%x%%` written back read differently).
  `stripComments` now removes such wrappers upward, under both presets.
- **A line-ending invariant.** A document with `\n` endings is read again with `\r\n` and with
  `\r` throughout, and the trees must match (strings normalized). `legacy` never fails it.
  `strict` failed it in about a dozen passes that split, counted or searched lines on `\n` alone;
  `line-map.ts` gained `lineEndAt`, `lineStartOf` and `lineNumberAt`, and each pass uses them.
  The largest family, 713 grammar and 2,437 structure seeds, was the reading pass's inserted
  blank line: written `\n` after a lone `\r`, the two made one `\r\n` and no blank line, so a
  lazy `%%` stayed in its quote (`>a` / ` %%`). The invariant's own `shapeOf` also split a
  comment's lines on `\n` alone. Left, about 0.8% of `structure` seeds, all `strict`, all lone
  `\r`: comment passes beside indented code, a callout title over a lazy line, a literal URL on
  a lazy line, the multi-line `$$` span family.
- **A small census on every pull request** touching `src/`, the fuzz harness, a census baseline or
  the workflow: grammar and mutant 0-19,999 and structure 0-4,999, one job each, about five
  minutes, held to the committed baselines over their own range (no candidate baseline: a partial
  range's would drop every entry outside it). On failure, up to five new seeds per space go
  through `regress.ts --against origin/main` into the job summary (`census.ts` writes them to
  `fresh.json`). The full census still runs weekly and by hand.

The new invariant and configuration needed a baseline reset (CI, on `18916bf`): grammar 126 ->
**916** failing seeds, mutant 235 -> **1,326**, structure 184 -> **837**. Every seed new against
round 6's baselines was a `drawn` configuration or the line-ending kind; none was new on an old
kind under a fixed configuration. Before the reading pass's `\r` fix the same run read 1,352,
1,873 and 2,719.

**The live differential: generated documents against Obsidian's cache** (2026-12-04).
`fuzz/live-diff.ts <from> <count> --generator <g>` asks the live `metadataCache` (through
`obsidian-live`) for each document and compares with `computeOurs` under both legacy profiles, as
`compute.test.ts` does for the recorded cases. It uses the probe plugin's FILE channel
(`probe-channel.ts`: a request file in, a response file out), so there is no `obsidian eval`
argument and no size ceiling: 2,000 documents take about four seconds, and shrinking pools every
failing document's candidates into one exchange a round. Over seeds 0-2,999 it found structure
610 and mutant 291 diverging. Every cause was the projection, not the parse; each was settled with
probes first:

- **Block ids are read off the tree**, not the raw line: a text node that ends its parent and ends
  in `^id`, the caret starting the node, after whitespace, or after an escape (read off the
  source, since the tree joins text across it). So a construct ending at the caret frees it
  (`[x](u)^a`, `$x$^a`, `#t^a`), and so do a quote's prefix (`>^a`), a cell's start (`|^a|`) and
  a comment's body (`%%^a%%`), while `~^a`, `[]^a`, `[^a](` with no link and `[1]: ^a` register
  nothing, and `^blk$x^2$` neither (the text must end its parent). A `]` run after `\[^1` still
  needs a bracket left open. The raw-line scan this replaced carried eight special cases for
  closers; the tree rule covers them and changed no recorded case.
- **A link's display** is its label as written, untrimmed (`[\na](u)` displays `\na`), a formula's
  or code's content (`[$x$](u)` displays `x`), an image's url, an embed's target without its alias,
  a wikilink's own display, and nothing for a footnote reference, a comment or HTML; a trailing
  line ending goes, and a `[^` label displays nothing.
- **A box followed by whitespace is a task**, with nothing after it (`- [ ] `); `- [ ]` alone is not.
- **A list inside a footnote definition is indexed as a root list**, at its own column, `parent`
  the negative of its line. The collector skipped every such list, for a micromark-era pass.
- **An unclosed `$$` block whose last line ends in `$$`** (`$$` / `$2$$`) runs to the end of the note.
- **An inline footnote's links, embeds and tags are indexed after the rest of the note.** That was
  `fuzz/embed/75`, recorded as an ordering outlier "that must not be chased": the positioned
  oracle's recorded divergences 8 -> **7**.

After: structure **271** diverge, mutant **103**. Left, not chased yet: wikilink displays with
empty or doubled parts (`[[a##]]`, `[[#\]]`, `[[| ]]`), a continuation indent inside a link
label (`[a` / `··b](u)` keeps it; the tree does not), list items under an empty item
(`-` / `--` / ` `), and two cache defects: `^[^a]` registers `a` at a zero-length span past the
text, and `+` / ` 2)` puts the nested item in a root list of its own (recorded above).

A second pass, every rule asked live first: a link label's line break displays as written, with
the indent after it (`[a` / `··b](u)` displays `a\n··b`, `[` / `·](u)` `\n·`); only a real
footnote label displays nothing (`[^](u)` displays `^`); a task's box is found after the item's
indent (`1. [x]`). `live-diff.ts` now sets the two cache defects aside: a zero-length block id
past the text takes our block of that name, and an item under an empty item takes our nesting
where the spans agree. Seeds 0-2,999: structure 271 -> **135**, mutant 103 -> **59**, pool 96 ->
**94**. Left: wikilink displays with empty or doubled parts (`[[a##]]`, `[[#\]]`, `[[| ]]`,
`[[^⇥\]]`), a whitespace-only link label inside a definition (`[^1]:[` / `·](u)` displays
nothing there, `\n·` at root), and a long tail of one- and two-seed forms.

**A fourth seed space, `pool`: corpus-seeded and coverage-guided** (2026-12-04). The other three
generate from fixed fragments, so their reach is fixed by their source. `fuzz/evolve.ts` builds
`fuzz/pool.json` with V8's precise block coverage of `src/` (`block-coverage.ts`: parse,
transforms and the writer under four configurations, about 15 ms a document):

1. **Corpus seeding.** The recorded cases, the referee's documents and the spec examples,
   shortest first, each kept when it runs a block none before it ran: 1,046 of 10,032, 4,488
   blocks.
2. **Guided mutation.** A kept document mutated one to four times (`mutate.ts`'s character
   edits, plus deleting, doubling or splicing in a line from another document), kept when it
   runs a new block: 850 of 60,000, 4,488 -> 5,849 blocks, still climbing slowly at the end.

`pool(seed)` is entry `seed % 1,896` with zero to three of the same mutations. The pool is
frozen and pinned by digest: regenerating it renames every seed, so a better pool is a new
generator. Over 3,000 seeds each, the blocks of `src/` reached:

|           | blocks | census cost, whole range | failing seeds |
| --------- | -----: | -----------------------: | ------------: |
| grammar   |  3,756 |                   20,100 |         0.09% |
| mutant    |  3,860 |                   18,600 |         0.13% |
| structure |  4,602 |             7,000 (1/10) |         0.84% |
| pool      |  5,542 |                   31,500 |     **2.84%** |

(cost in runner-seconds, from the CI runs). `pool` reaches 885 blocks none of the other three
reach; they reach 341 it does not. Its first census (seeds 0-999,999): 28,442 failing seeds,
69,766 pairs, 80 clusters, now `goldens/census-pool-baseline.json`. Its largest clusters, all
`strict`: the lone-`\r` family under a definition (`·[^a]:a` / `%%`, 14,254 seeds); spans
ending past their parent around repeated definitions (`[^a]:·` / `a` / `[^a]:`, 3,503); an
email literal with `_` before its domain's last dot (`a@a._a`, words and no fixed point, 5,078);
`---·` / `---` under `\r\n` (3,019); a wikilink target of backslashes (`[[\\|a]]`, 2,656). The
census runs it weekly and on pull requests (20,000 seeds), about 68 minutes for all four spaces
on 19 jobs.

**Round 8: the pool census's families** (2026-12-04). Its first run held 28,442 failing seeds in
80 clusters. Fixed, each with a pin that fails on the commit before:

- **Line endings in four more `strict` passes** (the largest family, 14,254 seeds, a lone `\r`):
  `commentInDefinition`, `adjacentIndentedCode`, `definitionMathAbsorb`,
  `definitionEndBeforeLabel`, `mapLines`, the reading pass's callout check and `paragraphSlice`
  found line starts or ends on `\n` alone; an indented block after one blank line joined a
  definition only after exactly `\n\n`.
- **`a@a._a` (`strict`, 5,078):** `mdast-util-gfm-autolink-literal`'s email pattern admits `_`
  after a dot, so `strict` reads a link micromark's tokenizer declined; written bare now, but only
  where the tokenizer declines (`+@a.a._a` written bare is the tokenizer's `+@a.a`).
- **`[[\\|a]]` (both, 2,607):** a backslash before `|` is the pipe's escape, so a target ending in
  one keeps it behind another; not in a table cell.
- **Definitions taking lazy lines (`strict`):** a paragraph an empty definition takes lazily is
  that definition's, so a label below it defines (`[^a]: ` / `a` / `[^a]:`, rule 1 skips it,
  `lazilyContinues` shared with `definitionLazy`); a definition on a callout's title line takes
  none, with text after its label or without (`>[!a] [^a]: ` / `a` / `[`), as `legacy` reads it.
- **An HTML block a blank line cannot end takes a definition's lazy line** (`[^a]:<!a` / `a`,
  types 1-5, as Obsidian reads it), while it is still open: `<!-->` closes where it opens, and a
  block closing before the paragraph's last line keeps the paragraph. A block a blank line ends
  keeps it too (absorbing it lost `pins.json#44`'s reference).
- **Rules 1 and 2 decided off one tree:** a label below a `2)` list rule 2 dissolves into a
  definition's text is a definition of its own (`[^a]:a` / `2)⇥a` / `[^a]:`, 833 seeds).
- **`definitionEndBeforeLabel`** ends a definition at a link label only where CommonMark reads a
  link definition there (`[a]:` and `[a]:a⇥#a` are text; asked of `mdast-util-from-markdown`),
  never at a line inside the definition's own comment, code or math, and not where a leaf would
  start past the clamped end (the label line read as the paragraph's text). Its line-ending fix
  had exposed in `\r` spellings what `\n` already failed.
- **One D5 edit a round:** each `%%` under a definition's text that turns into text re-pairs every
  `%%` below it, so an edit decided on the same round's tree closed nothing (739 seeds).
- **Writer:** a title-line comment ends with its line (written unclosed); a frontmatter opener
  with trailing whitespace under `\r\n` opens nothing; `legacy` whitespace between attention and a
  tag, a line's leading whitespace before one, and a line ending opening attention before one
  (U+2E7C, a third edge stand-in) go out raw; a break closing emphasis takes no backslash, and
  none inside an inline note, whatever `escapedLineBreaks` says; a formula ending in `\`, holding
  `⇥$`, or over lines opening with whitespace is asked of the reader; a lifted `%%` takes what
  follows it out of every container; a `strict` label that decoding changes (`[\%]`) is written as
  spelled, kept beside the tree (`spelledLabels`, a `WeakMap`: as `data` it moved three spec
  examples).

strict-measure: recorded 2,965 -> **2,966** (`hunt/definition-block-owns-region-opener/3`),
definitions 5,343 -> **5,344** (`fuzz-20261003.json#473`), references 1,526, spec 8. Censuses
(CI, on `133cadf`) against round 7's baselines: grammar 916 -> **633**, mutant 1,326 -> **699**,
structure 837 -> **291**, pool 28,442 -> **2,695**. The first run on the round found 63 new `pool`
seeds, all this round's own rules applied too widely (the HTML absorption, the email branch, the
`\r` spellings above); the one left, `legacy` `**a` / `⇥*⇥#a⇥*⇥#a**`, failed the words on `main`
and now fails only the tree (emphasis opening a line with whitespace, unwritable, round 6), so
that baseline was written from the run.

Left: the bare-reference URL family (`[^http://.a]` / `a·` / `b`, `quartz-strict`, about 1,000
seeds): a literal autolink forms or not depending on text later in the paragraph; `>$$` /
`⇥$$` / `⇥$$` (321), round 6's open `$$`-across-lazy-lines family; `[^\]#a` under `legacy` with
`bareFootnoteRefs` off (the writer escapes a raw label's backslash); `a@a.a` emails and `\a@_.a>`
autolinks in rarer shapes.

**Round 9: what round 8 left in `pool`** (2026-12-04). Its clusters re-run at round 8's head,
largest first. Each fix has a pin that fails on the commit before it:

- **A literal URL in a bare reference's label** (`[^http://.a]` / `a·` / `b`, `quartz-strict`,
  about 1,000 seeds; round 8 had no cause). GFM's literal transform splices nodes with no
  position, and `restoreInlinePositions` gives them back so `rejoinSplitReferences` can rebuild
  the reference. Its tolerant match took escapes only. It now also takes:
  - a character reference (`&#x20;`, how the writer spells an edge space), checked by decoding
    each line's own capture;
  - an item's indent and whitespace between quote markers (`>·····>`);
  - `\r` line endings.

  It also never places a node past the next placed sibling: `[^http://.p]` / `\[$]` / `[$` had
  put `]` inside the formula. The first census on it found 2 new `structure` seeds, both the
  quote-marker spacing (shrunk against `main` with `regress.ts`).

- **The `[^\]#a` cluster (459) was several causes**, which re-running each example per
  configuration and grouping the forms separated:
  - `legacy`, `bareFootnoteRefs` off: an undefined `[^x]` goes back to text as written, its label
    raw (remark-footnotes 2's `footnoteCall`). The writer leaves the `[` bare before a tag, so the
    label is written raw too. `[^]` keeps its escapes.
  - `*a *` / `#a` with `escapedLineBreaks`, with `positionedBreaks` off, and with a whitespace run.
  - An item a removed comment empties (`keepComments: false`), joined with a blank line.
  - An HTML block (types 1-5) closing on a lazy line of a definition. It takes the lines up to its
    closer, and the rest stay a paragraph of the definition, as `legacy` reads
    `[^1]:<!--` / `-->` / `->`.
- **`$$` across lazy lines (clusters of 316 + 51 + 51 + 9) was the writer, not the parse.** The
  formula writer keeps a whitespace-only last line's tabs, for the `$` fence (`strict` closes
  `$a` / `⇥$` after a tab only). Behind `> `, a tab before a `$$` closer reaches three columns,
  and `$$` opens a block there. A `$$` closer indented with tabs alone is now written as spaces,
  which takes the family from 427 to 14. Only tabs alone: converting spaces with a tab took a
  column off structure seed 2211 every format, round 4's reason for leaving these by decision.
  Round 6's open parse question is untouched.
- **`strict` parse:**
  - A lazy `%%` line under a comment two quotes deep ends the quote (`> > %%` / `%%`), as
    `legacy` reads it. `quoteCommentLazy` had closed the comment there. The bound takes the syntax
    audit's opener shape: spaces alone or a leading tab.
  - `definitionMathAbsorb` clamps only a list whose last item it absorbed into.
  - With `bareFootnoteRefs`, an escaped `[` or `<` opens nothing: `\[^%%%%]` held a reference,
    and `\<!--[^a]-->` hid one.
- **Writer:**
  - A destination opening with `<` keeps it escaped (`[a]:\<>` came back with an empty url, both
    presets).
  - A lone surrogate beside a marker is written raw under `legacy`. A reference to one decodes to
    U+FFFD.
  - An email literal after a bare backslash stays bare (`\o@_.a>`, `legacy`).
  - A `^` opens a link reference's text escaped (`legacy`; an inline link wins over the call, so
    it needs none, and escaping it there moved 70 fingerprints).
  - A link label over lines is written as spelled (both presets match labels raw).
  - A `#` after a tag is escaped, except before whitespace.
  - A multi-line definition or a quote opening with code goes below an empty callout title.
  - `=` runs see the `\` of an escaped break after them, and only that.
  - An upper-case `HTTP://` after an escape gets its first letter as a reference (`legacy`:
    remark-parse 8 locates URLs in lower case and reads them in any case).
  - A break before inline HTML keeps its line ending, which `mdast-util-to-markdown` otherwise
    turns into a space.
  - A table under a paragraph in a tight item takes a blank line.
  - `keepComments: false` removes a wrapper left holding only whitespace, and a break or line
    ending a removed comment leaves at a paragraph's end.
- **Build:** round 8's `definitionEndBeforeLabel` imported `fromMarkdown` as a value, which
  bundled micromark into `dist` a second time and failed the third-party notices check on #83. It
  reads label lines with the processor's parser now.

strict-measure unchanged (spec 8, recorded 2,966, definitions 5,344, references 1,526). Of the
fingerprint set against `main` (round 8 merged in), 48 moved: round 8's 21, plus
`fuzz-20261003.json#14`, `#1502` (the nested comment) and `#1648` (the list end) under `strict`
and `quartz-strict`, and formatting moves. Their invariant failures went from 16 to 0, none new.
A census on the round's head found 33 new seeds, three of this round's rules reaching too far,
each fixed and pinned: the `^` escape made upstream write a shortcut `[\^1]` in full,
`[\^1][^1]`, a footnote call (29 `pool` seeds, which had failed the words on `main`); the
whitespace-is-empty rule took a task box's paragraph, so `- [ ] %%%%` lost its box (kept only
as the item's only child: a second census found that keeping every paragraph under a box left
an emptied later one written as nothing, 9 seeds); and the `$$` closer's tab, converted outside
a quote too, lost `a$$` / `a` / `⇥$$`'s opening line ending. Censuses (CI, on `f161465`) against
round 8's baselines: grammar 633 -> **285**, mutant 699 -> **359**, structure 291 -> **208**,
pool 2,695 -> **456**, **0 new**; the baselines are that run's.

Left: `[a]:a` / `a` / `-` (40). Stock micromark starts a setext heading under a definition at
the definition's offset, and moving it would make `strict` differ from stock on spec example
`link-reference-definitions/215`. Also left:

- the nested emphasis stacks (`*_**_ *`, `legacy`, about 100), as before;
- whitespace-only `$$` formulas whose closer indent mixes spaces and a tab;
- `>$` / `>I` / `>⇥$$` (36), a formula whose edge line endings `strict` strips once written;
- empty nested lists that write as a thematic break (`-` / `* *⇥*`, `legacy`);
- inline HTML opening a callout's body paragraph (`>[!a]` / `····<a>`);
- `>>%%` / `>a` / `a` / `=` with `parseComments: false` (16, drawn options): `quoteCommentLazy`
  swallows a paragraph that runs past its bound. **Refused:** stopping the swallow there left the
  quote's end over a root code block it no longer held, and 8 `structure` fingerprints newly
  failed (siblings overlapping). The bound has to move with it.

**Round 10: the `pool` clusters after round 9** (2026-12-04). Round 9's census on its own head
left 456 `pool` seeds in 62 clusters. Fixed, each with a pin that fails on the commit before:

- **Several bracket-label references in one text** (`quartz-strict`, cluster 1's largest form,
  47 seeds). `bracketLabelReferences` claimed the last `[^` of a text first and then stepped
  past the text before it, so `[^a[]]x[^a[]` kept its first reference as text, where Obsidian
  and `legacy` read two. A `#` after the `]` had split the text and hidden the defect until the
  writer escaped the `#`. The text before a claimed reference is read again.
- **A last-line `$$` in a definition inside a list item** (`strict`, 11 seeds). `legacy` reads
  `1. [^a]: $` / `·······$$` as a formula; at the root a definition's `$$` is a block under both
  presets. `lastLineMathOpener` skipped every definition; it now takes one with a list item
  above it, and counts the ITEM's last line, not the definition's (`1. [^a]: $` / `·······$$` /
  blank / `···b` is a block, `b` being the item's). Only a definition opening its item: under
  a paragraph (`- a$$` / `··[^a]:$$`) rule 1 makes the label text in the same round, and the
  census found the `$$` closing the paragraph's span with one dollar (1 seed). Strict referee definitions 5,344 ->
  **5,350** (+6 / -0: `fuzz-20261003.json#886`, `#1283`, `#1631`, `#2391`,
  `reproducers.json#528`, `#601`). With a next item following, both readings differ from
  `legacy` (`1. $` / `···$$` / `2. b` puts `2. b` in a math block under `strict`, on `main`
  too); left.
- **`legacy` item widths** (32 of 35 seeds of one cluster). remark-parse 8 strips four columns
  from a continuation line of a one-digit `N. ` item's first block, one more than the item's
  width (`- ` strips two, `2) ` three, `10. ` four). So an ordered item whose first block holds
  a verbatim value (HTML, code, a comment, math) with an indented line is written four wide:
  `2) <a` / `····a>` (HTML `<a\n·a>`) lost its space as `2. <a` / `····a>`. Only there:
  widening every `N.` item would change all `legacy` formatting.
  - An empty last item before a paragraph opening with digits and `.` or `)` (`*` / blank /
    `1.a`) takes that paragraph unless a TAB follows the marker; a space does not end it.
  - Two quotes in a tight item take a blank line between them.
- **`strict` HTML.**
  - micromark strips up to three columns from a paragraph's continuation line, so `<a` /
    `····a>` holds `<a\n·a>`; inline HTML's continuation lines are written three columns in.
    `legacy` keeps the indent in the value.
  - A paragraph opening with HTML straight after a link definition was the definition's
    paragraph content (`[a]:a` / `<a>`), where a type-7 tag cannot interrupt. Written after a
    blank line it was an HTML block. It is joined to the definition and written four columns
    in, where no HTML type opens a block (`[1]:a` / `····<!-->`, type 2, interrupts at a line
    start).
- **Writer:**
  - A formula over lines holding `$` goes through `mathSpelling` under `legacy`, as one-line
    ones did (`$$$\$$` / `$$a$` grew a `$` every format). Not under `strict`: its reading there
    depends on the text after the formula beyond the one character the check sees (`$$a$`
    stays inline, `$$a` opens a block), and the candidates skip the default writer's tab
    conversion. Taken under both presets, it made 20 `strict` seeds new (`>$` / `⇥$$` / `$`).
  - A break opening a highlight is written `\` + line ending, as one opening emphasis is.
- **`strict` callouts re-read through the reading pass**, as the frontmatter repairs do: a lazy
  `[^]:a` under a title that re-reads as a heading (`>[!a] #`) was a link definition, which
  footnote rule 4 keeps text. It also makes a callout body read as a plain quote's does, which
  made one `pool` seed reachable: `>[!a] $` / `a$$` / `[^a]:` / `⇥$$` fails as `>a$$` /
  `[^a]:` / `⇥$$` fails on `main`, a formula whose leading line ending `strict` strips once
  written.

Side effect: the `legacy` nested-emphasis cluster (left by decision) went from 98 failing
examples to 70. Of the fingerprint set against `main` (`c513b83`), 46 moved: 26 `strict` and
`quartz-strict` trees, each now `legacy`'s reading of a last-line `$$`, and the rest formatting.
None failed an invariant before or after. strict-measure: spec 8, recorded 2,966, definitions
**5,350**, references 1,526. Censuses (CI, on `ea1db8e`) against round 9's baselines: grammar 285
-> **281**, mutant 359 -> **349**, structure 208 -> **201**, pool 456 -> **309**. Two runs on the
way caught this round's own rules reaching too far (1 seed, then 20), both fixed and pinned
above. The one new seed left is `pool` 382820, the callout form that fails on `main` as a plain
quote, so that baseline was written from the run.

Left: `[a]:a` / `a` / `-` (40, spec example 215, as before); `>[!a]` / `····<a>`, inline HTML
opening a callout body, which the title's blank line (A2) turns into a block, unprobed live;
`>$` / `a` / `>⇥$a` and `>$` / `>I` / `>⇥$$`, round 9's edge line endings; `[^`[]` / `` ` ``
with `escapedLineBreaks` and `bareFootnoteRefs`; `^[[^a][%%]%%]` (`quartz-strict`).

**Round 11: what round 10 left, across the four spaces, and the live differential** (2026-12-05).
Every cluster example of round 10's census re-run at its merge: 1,181 still failed, in families
that cross spaces. Fixed, each with a pin that fails on the commit before:

- **`keepComments: false`, what a removed comment leaves** (about 330 examples).
  - A paragraph left opening with HTML that would open a block is written behind `&#x20;`
    (`<a>%%%%`, 155): start conditions 1-6, or a lone tag with nothing after it on its line.
    Not after a task box, which is written first on the line (`* [ ] <br>`; the task writer
    marks the item it is writing, since it clears `checked` while it does).
  - Whitespace left opening or closing a paragraph or heading goes; inside emphasis, strong,
    strikethrough or a highlight it moves outside (`%%%%` / `#a` lost its tag, `==%%%%⇥a==` its
    highlight). Under `legacy` in `adapt.ts`, where the comment is dropped, with an empty span at
    the wrapper's edge for the moved run: `legacy` positions every node.
  - `strict` callout titles are re-synced after the last strip: a title of a comment named the
    callout by the comment's text (`>[!a] %%a%%` / `=`, about 80).
  - With `customTaskChars` off too (`strict`), a task over nothing is written `- [ ] &#x20;`:
    GFM's own box wants a character after it that is not whitespace, which a no-break space is
    not to it (32).
- **An undefined `[^x]` before a tag** (`legacy`, `bareFootnoteRefs` off, about 130 across three
  spaces). Round 9 wrote the label raw, but not where a raw character could pair with something
  outside it (`` `*_~=$< ``); there `[^\_]#a` read back as a call holding the backslash. The caret
  is escaped instead: `[\^\_]` is no call, and its pair still holds the tag off.
- **A label's unpaired `[`** (`quartz-strict`): the first `[` after it is found through
  emphasis, strikethrough and highlights, and past wikilinks, code and formulas, which pair
  their own (`[^[[]*[]*`, `[^[[]a[[a]][]`). Round 5 looked at the next sibling only.
- **A hard break after a literal closing attention** (`strict`, `escapedLineBreaks`) is written
  with two spaces: GFM's literal ran on over `*\` (`*http://e.a*\` / `b`).

Fingerprints against `main` (`c2db445`): 1 moved (`quartz-strict`, a structure seed), invariant
failures 0 -> 0. A first version of the HTML guard moved 274: it took a whitespace text before
another node on the same line for the line's end (`<br>⇥![[d.pdf]]`), then fired after task
boxes. strict-measure unchanged. Cluster examples still failing: 1,181 -> **806**.

**The live differential, re-run** (seeds 0-2,999, `legacy`): structure 135, mutant 59, pool 94
on arrival, the same as before rounds 8-10, so those rounds moved no cache fact. Two projection
families, each asked of 1.15.0 with controls:

- **A list item's end over whitespace lines.** remark-parse 8 already ends an item past a
  whitespace line as wide as its content column (`- a` / `··` is `0:0-1:2`; `- a` / `·`, narrower,
  `0:0-0:3`), and past the blank line before a sibling when the item holds one paragraph, fence
  or quote (`- a` / `··b` / blank / `- c` is `0:0-2:0`), as the cache does. `itemEnd` cut every
  item back to its content. Not a table (`0. [ ] ||` / `|-|` / blank / `0.` ends at its row), two
  blocks (`- a` / blank / `··b` / blank / `- c` ends at the `b`, `probe/item-end/loose-then-sibling`),
  or an item ending in a nested list.
- **Wikilinks around backslashes and empty headings.** Backslashes ending a path or heading leave
  it displayed as written, whitespace before them included (`[[a ·\]]` displays `a ·\`); a
  heading of whitespace, backslashes or both resolves empty and keeps its `#` in the link
  (`[[#\]]` links to `#`, displays `\`); a `#` run opening a heading leaves the display
  (`[[a##]]` displays `a`); a path before an empty `#` displays trimmed (`[[h #]]` displays `h`).

- **A tab opening a quote line** does not place the item inside it: the tab rule (an item
  indented by a tab begins past its run) fired for `-` / `⇥>- a`, putting the quoted item at
  `1:1` where the tree and the cache have `1:2`. Only where the marker follows the run.

- **A link label's continuation indent** is the source's less its containers' columns, as their
  reader strips them: `[^1]:[a` / `·····b](u)` displays `a\n·b`, `- [a` / `·····b](u)`
  `a\n···b`, `1. [a` / `······b](u)` `a\n··b` (four for a one-digit `N.`), and a tab the strip
  reaches into goes whole. At the root it stays (`[` / `·](u)` displays `\n·`).

- **Smaller display rules:** a quoted label's continuation keeps the indent past its `>` and one
  space (`> [a` / `>···b](u)` displays `a\n··b`); `[^x](u)` displays nothing only where `x` is
  ASCII letters, digits and `-`, the block-id class (`[^*](u)` displays `^*`); a wikilink whose
  trimmed body opens with `|` links to and displays it (`[[·|]]` as `[[|]]`); a block id ending
  a list item's paragraph through the wrappers closing it names the item (`- *^a*` / `-`), not
  the list.

And `live-diff.ts` sets aside a third recorded cache defect, as it does the other two: after an
unclosed `%%` on its line, the cache places a reference, link or tag two characters early, the
opener's length (`%%ab [[a]]` gives `b [[a@0:3-0:8`, `%% [^1]` gives `1@0:1`).

After: structure 135 -> **101**, mutant 59 -> **25**, pool 94 -> **58**, 0 new. Held out, seeds
3,000-5,999, against `main`'s projection: structure 124 -> **90**, mutant 40 -> **24**, pool 101 -> **50**,
0 new, so the rules were not fitted to the seeds they came from; `compute.test.ts`,
`projection-triage` and the contract unchanged. Left: structure's long tail of one- and two-seed
forms, and items under an empty item where the cache's own
nesting defect also moves the span (`1. ` / `····+`).

Censuses (CI, on `af7f732`) against round 10's baselines: grammar 281 -> **121**, mutant 349 ->
**197**, structure 201 -> **181**, pool 309 -> **300**, **0 new**; the baselines are that run's.
The first run on the round found 10 new seeds, every one the edge-whitespace rule's first
version (above), fixed and pinned. The commits after `af7f732` touch only the parity harness,
which the census does not read.

**Round 12: what round 11 left** (2026-12-05). Every cluster example of round 11's census
(run 47472894895) re-run at its merge, `5ef0a14`, per (configuration, form): 1,157 failing pairs.
Each fix has a pin that fails on the commit before it; after nine batches, **731** fail.

- **Display math after a task box** (`strict`, 83 pairs, the largest family not left by
  decision). micromark pairs `$` with `$\n$` inside `1. [ ] $$` / `···$` / `···$$`, so no text
  holds the span's opening `$$`, `closesSpanAbove` missed it, and the last-line `$$` was
  neutralized: a paragraph, where `legacy` reads a formula of `$`. The fences are counted in
  the paragraph's source too. And the writer gives math under a box `$$` fences: the flow
  writer's `$$$` for a value holding `$$` opens no mid-line span. Still left: `····$` holds
  `$` under `strict` and ` $` under `legacy`.
- **Lazy joins, both presets.** A paragraph opening with `1.` after a list is written `1\.`
  (`legacy`: remark-parse 8 takes it into the last item over the blank line unless a tab
  follows the item's marker; this replaces needing the tab rules for multi-line items). A
  paragraph opening with `|` after a table in a tight item has it escaped (`legacy`), or takes
  a blank line (`strict`, where GFM continues a table over any line). A callout or definition
  ending in an empty quote, and a comment, link definition or table after a block ending in a
  paragraph, take the blank line a paragraph already took. An empty last item before a block
  opening with whitespace (a no-break space included) keeps `* `.
- **Label pairing** (`quartz-strict`): a label's unpaired `[` or `$` pairs past line breaks,
  tags, comments and autolinks, behind a tab, `!` or `,`, and `$` behind any character.
- **`$` escapes:** a `$` before an escaped character keeps its escape before a formula past a
  break or after one; a formula line that reads as a delimiter row, or a last line of `$`
  alone (which the closer joins into `$$`), goes four columns in; under `strict` a multi-line
  formula the writer would fence `$$$` is asked of the reader.
- **Smaller ones:** three nested lists after a list were written `- - -` (upstream compares a
  nested list's bullet against the `bulletLastUsed` an earlier list set); a `<` before a wrapper
  opening with an autolink is escaped (`legacy`); comment tails split inside footnote
  definitions (`strict`, as `legacy` reads `[^1]:%%` / `····%%%%`); a callout title's block is
  placed when its lead text is unplaced; an email read from behind an escape keeps it; callout
  types keep their escapes (`strict`); `legacy` destinations holding non-ASCII whitespace go in
  angles (spec example 507 stays bare under `strict`); line endings in a `legacy` setext
  heading's text are encoded; a `%` before a comment and a `=` run before a highlight are
  escaped; a colon after a line-opening link reference is encoded when the label is defined
  too (`legacy`: `[foo]: ` under `[foo]: /` was a second definition); a text `[^x]` before a
  tag always takes `[\^x]`, under both presets (with `bareFootnoteRefs` on, round 9's raw label
  was a reference, and the writer cannot see the option).

Two first versions moved fingerprints for nothing and were narrowed: the table join took any
paragraph holding a `|`, making 15 `legacy` referee items loose; the angle rule moved spec
example 507 under `strict`, where a no-break space is no whitespace.

The first census on the round (run 47535605771) found 240 new seeds, every one this round's
own rules reaching too far, each fixed and pinned:

- 225, the callout-type escape: `> [!\[]` placed its title by the decoded marker's length, one
  character early, and grew an empty `calloutTitle` (`main` too, in that spelling). The marker
  is measured as spelled now (`spelledLength`, `callout.ts`).
- The `[\^x]` caret before a tag, under `strict` with `bareFootnoteRefs`, whose reference pass
  reads `[\^1]` as a reference to `^1`. The text writer is told the option now.
- The delimiter-row indent under `legacy`, where remark-parse 8 still reads a row four columns
  in (`$|` / `|-` / `$`). It is `strict`'s only.
- The comment tail in a definition, which split before a second comment, and D5 then took the
  lines below into the tail's paragraph. It splits only a comment ending the definition.
- A label's `$` pairing without `bareFootnoteRefs`, where the reference is micromark's construct.
- A label's `[` pairing with an empty pair (`[]`), which closes itself: the next `[` goes bare
  too.

One spelling stays: `[^[[]` / `[][[a[[]]]]` (seed 783736 of grammar and mutant), the open
`[^[[]a[[a]]\]` family, which fails on `main` without the line break.

Against `main`, 91 of 93,225 fingerprints moved; their invariant failures 5 -> 0 (structure
seeds failing on `main`), none new. strict-measure unchanged by identity (8 / 2,966 / 5,350 /
1,526).

Censuses (CI, on `800fcfc`) against round 11's baselines: grammar 121 -> **95**, mutant 197 ->
**150**, structure 181 -> **119**, pool 300 -> **238**. The one new seed is 783736 above, so the
grammar and mutant baselines were written from the run (`--reset-baseline` over its shards).

Left, beyond the families left by decision (nested emphasis stacks, callout titles over lazy
setext, spec example 215, `>>%%` lazy comments, about 220 pairs together): `>` / `[^1]:a` /
`[^]:x` (`strict` makes a link definition of `[^]:x` only after an empty quote, in the reading
pass), `[^[[]a[[a]]\]` (whether a bare `]` pairs with the label's `[` depends on what follows),
`===[[~]]` / `==(` (a `=` run before a construct with a closer later in the paragraph), and
the edge line endings of round 9 (`>$` / `>I` / `>⇥$$`).

**Round 13: what round 12 left** (2026-12-05). Every cluster example of round 12's census re-run
at its merge, `5c1ab05`, per (configuration, form): 825 failing pairs. Each fix has a pin that
fails on the commit before it; after four batches, **692** fail.

- **Display math after a task box** (`strict`, the largest family round 12 left open). `- [x] $$`
  over lines is display math inside the item, as Obsidian and `legacy` read it; GFM's box made
  it paragraph text. The reading pass's `unbox` edit applies before a bare `$$` too
  (`BOX_BEFORE_LABEL`), and the strict task-math writer closes at the first line as wide as its
  opener's run (a `$$$` closer search broke structure seed 96 on the way).
- **Backticks after a footnote label holding one** (`strict`, `bareFootnoteRefs`): an escaped
  backtick there closed the label's code span (``` [^`]`` ``` came back holding the code `]\`),
  so it is written `&#x60;` -- but only where nothing after it in the paragraph holds a
  backtick or is code. Otherwise the escaped one is what closes the span the reference pass rebuilds, and
  `&#x60;` let the label's backtick pair with the next (``[^`[]`[^`[]``; the first census on
  the round, 405 `pool` seeds).
- **`legacy` lazy joins:** a list, quote, callout or definition ending in a callout title or a
  link definition, or an empty callout, takes a blank line before a paragraph in a tight item
  (`takesLazyLine`).
- **A `legacy` line ending between emphasis and a tag** is written raw through a third edge
  stand-in before a real `\n` (written alone, the stand-in dropped the list indent); the restore
  takes an edge space the encoder spelled as a reference before such a closer
  (`__*a*b&#x2E7E;__`, 3 `pool` seeds of the first census).
- **Emails and autolinks:** an autolink's text is written raw (`<#@a>`); `strict` reads an email
  from behind an escaped `@` whatever its local part; `legacy` angles an email after a character
  its address could take.
- **`$` before an escaped character** keeps its escape where any later sibling holds a `$`.
- **`strict` callouts:** a titleless callout whose body opens with HTML that cannot interrupt a
  paragraph keeps its blank `>` line; an empty callout takes a lazy line in `endsInParagraph`.
  A first version took titled callouts too and moved four referee documents' formatting for
  nothing; one still moves (`broad-20261004.json#184`, a blank line after `[!note]+` over
  `<br>`, which reads the same).

Against `main`, 35 of 93,225 fingerprints moved, their invariant failures 2 -> 0, none new.
strict-measure unchanged by identity (8 / 2,966 / 5,350 / 1,526).

Censuses (CI, on `4be37d8`) against round 12's baselines: grammar 95 -> **92**, mutant 150 ->
**138**, structure 119 -> **84**, pool 238 -> **219**, **0 new**; the baselines are that run's.
The first run on the round (on `9b64060`) found 423 new seeds, every one the backtick and
edge-space rules above reaching too far, both fixed and pinned.

Left, beyond the families left by decision (nested emphasis stacks, callout titles over lazy
setext, spec example 215, `>>%%` lazy comments): the `[^[[]` label pairing (`quartz-strict`,
about 70 pairs), where whether a bare bracket pairs depends on what follows and no writer rule
holds; `keepComments: false` singletons; `[^1]:%%` / `····%%%%` (round 12's narrowed comment
tail); round 9's edge line endings (`~$$` / `1` / `$`); task math over lazy lines
(`>2) >+ [?] $$`); and a backtick label before code or emphasis (`` [^`]*``* ``), which fails on
`main` too.

**Census tooling after round 13: forms, a local census, decided families, blame** (2026-12-06).
Round 13 cut round 12's leftovers from 825 failing pairs to 692 and broke 423 passing seeds on
the way, every family a writer rule for one more spelling. Four instruments, each with a control:

- **`fuzz/forms.ts`, the forms corpus.** Every minimal form of 160 census outputs (39,449
  configuration-and-form pairs, capped at two drawn seeds a document): 11,438 documents, 25,567
  pairs, in `goldens/census-forms.json` (append-only; `census-forms.test.ts` pins its first
  lines), with the failing pairs in `goldens/census-forms-baseline.json`. 20 seconds on 16
  threads; 1,236 fail at `8cab93e`. Run at each round 13 commit it reproduces the round: 1,394 ->
  1,316 -> 1,296 -> 1,254 -> 1,236. It replaces re-running every census example by hand.
  - **It does not find over-reach, measured.** Forms harvested before round 13, at `9b64060`
    (batch 1's backtick rule) against `5c1ab05`: 116 fixed, 0 new. With 8 one- and two-edit
    neighbours a form, a doubled slice among the edits (116,798 pairs, 69 s): 0 new. A minimal
    form is a failure; an over-wide rule breaks documents that passed, and only 25 forms held
    a label with a backtick, none near ``[^`[]`[^`[]``. Neighbours were removed.
- **`npm run census:quick` (`fuzz/quick.ts`)**: the pull request's census ranges (grammar, mutant
  and pool 0-19,999, structure 0-4,999) against the committed baselines, then the forms check, in
  about seven minutes. At `9b64060` the pool range alone finds 7 of the 405 seeds in 100 seconds,
  so run it before pushing each batch; batch 1 was pushed without a pull request, which is why
  only the full census saw it.
- **`fuzz/decided.ts`**: a predicate per family left by decision, with its reason. The census
  report marks a cluster most of whose examples match one (a `decided` column and a count line),
  and `forms.ts --families` splits the failing pairs. Of the 1,236 failing forms, 285 are decided:
  callout titles over lazy setext 190, spec example 215 58, `legacy` nested emphasis stacks 31,
  `>>%%` with comments unparsed 6. Of run 47568408086's 533 failing seeds, 117. A new spelling of a
  decided family shows as open until it is added on purpose. Every match was read by hand, and
  the test holds a control per family one step away that stays open.
- **`fuzz/blame.ts`, grouping by cause.** For each open failing pair: every one-character edit
  (deleted, or replaced by `a`, a space or a line ending) is checked under the same options. Up
  to eight edits that stop failing the pair's kind are its passing neighbours, and up to eight
  that still fail are its failing variants. V8 block coverage of `src/`, mapped to TypeScript lines
  through the loaded source maps, gives the BLAME: the lines every failing variant runs and no
  passing neighbour does. Pairs group by Jaccard similarity of at least one half. 951 open pairs
  take 104 seconds: 234 groups, 19 of ten pairs or more.
  - **Control:** round 13's fixed pairs, blamed at `5c1ab05` and labelled by the batch that fixed
    each (159 pairs; batch 4's 19 were batch 1's own regressions). 36 groups, every multi-member
    one fixed by a single batch: purity 1.000, against 0.655 for random groups of the same sizes.
    Batch 3's one fix is a group of 32 and two small ones; batch 2's a group of 10; batch 1, about
    seven rules, many small groups. Over-split a little, never mixed.
  - **What it shows:** the largest group, 167 pairs of 164 forms (`quartz-strict` and drawn
    `bareFootnoteRefs`), is a bare footnote label holding a character that opens something --
    `[`, `$`, a backtick, `~`, `==` -- written raw before more text: the `[^[[]` family, round 12's
    "about 70 pairs", and round 13's backtick rule are one mechanism. Rounds 5, 6, 11, 12 and 13
    each added a rule to `unescapeFirst` or beside it for one character of it.

**Checked writing: the writer holds its output to the tree** (2026-12-06, `checked-writing.ts`,
option `checkedWriting`, on by default). The census rounds fixed formatting one spelling at a time,
and the blame tool showed why the tail never ended: most of it was one question -- does this
character, written here, open something when read back -- asked per character and per context.
The reader answers it exactly, so the root writer now asks it. It re-reads its output through the
processor (`self.runSync(self.parse(text))`, the consumer's own chain) and compares words and
shape with the tree, using the census's own checks, moved to `src/lib/mdast/shape.ts`
(`invariants.ts` re-exports them). Where they differ it searches a bounded set of candidates:

1. one ASCII punctuation character respelled (escaped, a character reference, or its escape
   dropped), within the top-level blocks around the first that differs, nearest the first differing
   node first, at most 32. On the forms, 94% of single repairs rank within 32 this way, 89% in
   source order;
2. pairs: a first among the 12 nearest, a second of the same character or its bracket partner, at
   most 64. 82 of 83 two-step repairs were `]`+`]`, `]`+`[`, `$`+`$`, `[`+`[` or `*`+`*`;
3. line-level edits, at most 48: a blank line, a four-column indent, `&#x20;` opening a line or
   following its quote markers, any other character as a reference.

**A repair is kept only if it is stable**: writing its own reading (plainly, then checked) gives
it back. Otherwise the plain output. So output that already reads back right is byte-identical,
and output that does not is either repaired for good or left exactly as before. A rule can no
longer reach too far: the check changes only what already fails.

- **Feasibility first, outside the plugin:** of 918 open format pairs, a respelling of one or two
  punctuation characters repaired 459 (the `[^[[]` label group: 146 of 163). Emulated end to end
  with four format passes, all 459 settled, none oscillated, none gained a failure.
- **Forms corpus:** 1,236 -> **703** failing pairs, 0 new against `main`; open 951 -> **439**.
  The decided families barely move (285 -> 264), as expected.
- **Fingerprints against `main`:** 1 of 93,225 moved, a `legacy` GFM spec example that failed and
  now passes; 0 new failures.
- **Cost:** on the parity corpus and referee (10,315 documents) format time is 1.8x the plain
  writer's under both presets: one extra read. No output differs. The slowest document went from
  642 ms to 69 ms once the traps below were fixed. Inside the invariant check, 1.0-1.1x: a small
  cache of readings by text makes formatting the last output again (pass 2, a linter on save)
  free.
- **Census (CI, run 47605422445 on `0971180`):** against round 13's baselines: grammar 92 -> **55**, mutant 138 -> **82**, structure 84 -> **65**, pool 219 -> **184**, **0 new**; the baselines are that run's. Its slowest shard took 96 minutes. The two commits after it (the shrinker's focus and the quote fix) passed `census:quick` with 0 new.

Three traps, each found by a measurement that did not add up:

- **The stability check compared text with and without the final line ending.** The root handler's
  text has none; `stringify`'s does. Every repair was rejected: 0 fixed.
- **The callout writer writes its body through a root of its own**, and the task writer clears
  `checked` on the item it is writing. A check run on that inner root saw a tree with `checked`
  missing. Only the outermost root write is checked now (a depth counter).
- **The task writer restores `checked` at the END of its node**, so the tree being written spells
  its keys in another order than a fresh reading. The key compared `JSON.stringify` output, so
  every task item searched: 25 reads a document, 4-6x the cost, and 18 searches on 100 generated
  documents that all format right. The key sorts object keys now.

Then three refinements, each measured:

- **Children are compared with adjacent texts merged**, as `shapeOf` reads them. Compared by index,
  a tree holding the texts `]`, `]` and its reading holding `]]` disagreed from there on, so a
  repair's own reading started its search elsewhere, found another repair, and the stability
  check rejected it. Forms 707 -> 703 (6 fixed; 2 the old ordering repaired, both failing on
  `main`, are no longer found).
- **A budget in characters re-read**: 400,000, at least four whole re-reads, candidates and the
  stability check together. A long note paid for every candidate in full: 264 KB of referee
  documents under `legacy` formatted in 19 s against 0.3 s plain, when one did not read back.
  0.87 s now; the forms are short and unchanged.
- **Refused: capping each first respelling at its six nearest seconds**, so one bracket-rich line
  cannot spend the pair budget: 19 fixed, 22 lost.

Two experiments that did not pay:

- **A bounded search without the stability gate** made 6 forms new: labels are written as spelled,
  so a repaired text's reading writes differently and the next format found another repair.
- **The first unbounded search** (up to 400 singles and every pair) took the forms check from 20
  seconds to 420 and some corpus documents to seconds each.

**What is left, blamed** (`blame.ts`, with the check's own code excluded from coverage: a failing
run executes the search and a passing one does not, which otherwise dominates every group): 446
open pairs in 152 groups, and they are now mostly `strict` PARSE questions, not spellings -- a
callout title over an indented lazy `>` line (41 pairs, span errors; round 3's "title keeps a lazy
line"), comments in definitions (25), the doubled footnote opener over lines (15), `$$$` fences
(12 + 12). A punctuation respelling combined with a line edit, or three respellings, would
repair 21 of the 417 open format pairs, and three respellings none: the writer search is near its ceiling, and the rest is the parse.

One of those closed on the way: **a callout body on a lazy `>` line** (`strict`). The title split
found the body's start by stripping the next line's quote markers, which on a lazy line are text,
so `>[!a]` / `····> ` placed the body's `>` at 12-11. Where what the strip ate starts the body text
itself, the body starts there. Three referee documents' spans move with it (`broad-20261004.json`
`#152`, `#184`, `#387`), each a tab-indented `> ` line micromark reads lazily, whose text `> …`
started two characters after its own `>` and now starts at it; strict-measure unchanged. The rest
of that blame group (41 pairs) is many small causes: comments in callout titles under drawn
options, definitions around callouts, indented code under a title. Also open:
`> x` / `>%%` / `>a%% ` under `strict` splits the quote in two (`> [!a]` there leaves an empty
blockquote spanning 7-6), where `legacy` keeps one quote holding the comment. Two causes. The
reading pass's rule 5 measured a quote's width with the optional space after its marker, so
`>%%` read as a lazy opener: fixed (`containerPrefix`; `broad-20261004.json#144` moved with it,
toward `legacy`). The other is in micromark's own parse, before any pass: with ANY whitespace
after the closer the flow comment construct no longer continues the quote at the opener's line.
Ending the construct before that whitespace does not change it, so it is not the whitespace token;
not found.

**The census's own cost.** Shard by shard against round 13's run, about +15-25%: a failing
candidate runs the repair search, every format one extra read (the readings cache makes the
second pass free). Round 13's run already had shards at 80-87 minutes against the 90-minute
limit (runners differ about 1.7x), and the first full run on checked writing lost three mutant
shards to it, so the limit is 150 now. The shrinker also passes the family it asks about to
`invariantViolations` (`focus`, skipping other families' line-ending, render and format checks)
and keeps each candidate's answer: same minimal forms, a few percent faster.

**Then the first optimizations** (2026-12-06). Where checked writing's time went, over the corpus
and referee: under `legacy` two-thirds the re-read and a third the two keys, under `strict` nearly
all re-read.

- **A note's own text is not re-read.** Each tree's source is recorded where it is parsed. When the
  writer gives it back, its reading is the tree being written. A second format in a fresh processor
  went from 6.2 s to 3.8 s (`legacy`) and 16.8 s to 9.0 s (`strict`), what the plain writer costs.
- **Keys serialize with sorted keys directly**, the same string as `JSON.stringify` with a sorting
  replacer; about 0.1 s of 2.1. A search reads each candidate text once.
- **Refused: a reading cache across searches.** Only about 2% of reads repeat within one
  processor. In a census, the check is about 7% of the run with no failing seed and 13% with some,
  nearly all of it the search on shrink candidates that still fail (about 144 reads each).

A profile of `strict` itself then found **most of its time in the tree walk**: `unist-util-visit-parents`
renames a closure per node (`Object.defineProperty` with a coloured debug string), builds two
closures and copies the ancestor list, under about thirty passes. `src/lib/visit.ts` walks trees
itself, in the stock order and with its results, and gains `visitParents`. On the built package the
corpus parses in 4.6 s against 7.2 s (`strict`), and formats with the check in 10.9 s against 15.7
(`strict`) and 4.1 against 4.7 (`legacy`). 0 of 93,225 fingerprints moved; skipping each parent's
last child moves 37,170. Ignoring the indices visitors return moved NONE, so the corpus cannot gate
them: `test/visit.test.ts` compares both functions with stock on generated trees whose visitors
return every result kind and splice their parent (ignoring indices fails it).

- **Trap: profile the build, not `tsx`.** esbuild's `keepNames` wraps every closure in `__name`, an
  `Object.defineProperty` that profiles show as `set TextDecoder`, which inflates closure-heavy
  code. `dist` holds none.
- **Left:** micromark re-combines its extensions on every parse (the passes re-parse fragments
  often), `obsidianReadingTransform`'s re-parses, and upstream's `findAndReplace`, which walks with
  the stock walker (GFM literal autolinks, run twice under `strict`).

**Owners: which pass makes each failing form** (2026-12-06, `fuzz/owners.ts`). After checked
writing the open pairs are mostly `strict` parse questions, which `blame.ts`'s coverage groups
poorly: a failing run and its passing neighbours run the same passes. So each of the 49 pass call
sites in `src/index.ts` is switched off alone, in a copy beside it that a child process loads
through a resolve hook (the source is never edited), and a site owns a pair that then stops failing
its kind (cleanly, when nothing new fails). The unmodified file is the control: it reproduced
439 of 439. About 5 minutes on 16 threads. At `447aecb`: `strict` 320 pairs, about 190 owned
(`bareFootnoteRefTransform` 54, `calloutTransform` 38, `obsidianReadingTransform` 30, then groups
of 2-8), 128 no pass (the writer or a micromark construct); `legacy` 119, all no pass. A pass that
owns a pair may only be making a tree the writer cannot spell, so read each group before fixing
the pass.

Two groups worked through:

- **The callout group was the empty title's line**, a title a removed comment left empty or
  holding HTML alone. Asked of both presets which blocks read the same on the title line as below
  `&#x20;`: lists, headings, breaks, quotes, HTML and definitions do; tables, `$$` and fences do
  not. Tables and `$$` now go below (fences already did); a quote, list or HTML block goes on the
  line only if it renders on one line (`strict` reads the title line alone, A2), measured by
  rendering it with the list writer's `bulletLastUsed` restored (unrestored, `- item` came back
  `* item`); a title of HTML that would open a block is written behind `&#x20;`, as a paragraph's
  was. 38 -> 19.
- **The words check read a formula's edge line endings.** `>$` / `>I` / `>⇥$$` holds `\nI\n` and
  then `$`; `strict` strips the edges once written, so `I$` was one word, while the tree check
  collapses a formula's whitespace. A formula is a word of its own now. No output moved (it is
  also checked writing's key). The reading pass's group 30 -> 24; what is left there is round 6's
  `$`-across-lazy-lines family, where the source keeps a formula inline only through a last-line
  `$$` and no spelling at the root can.

Forms 703 -> **661** failing pairs (0 new), open 439 -> 397; 0 of 93,225 fingerprints moved.

**A comment opened in a closer's tail hides what follows** (2026-12-06, `strict`). Found by
`blame.ts` on the pairs no pass owns: its largest `strict` group was comments in definitions, and
the tree, not the writer, was wrong. Asked of 1.15.0 first (11 probes, Reading view): after a
closer, a rest of line that opens a comment -- after any whitespace `%%` and no other `%`, F1 for a
line -- runs on over the lines below, through blank lines (`# h` included), until a closer or the
end of its quote, list item or definition. `a %%` and `%%%%%`'s `%%%` open nothing. `legacy`
agreed on all 11; `strict` on 5, and on `%%` / `h` / `%%%%` / `secret` / `%%` / `shown` it showed
`secret` and hid `shown`, since `commentTailTransform` read the tail alone, as a one-line comment.
For Quartz that published hidden text.

The reading pass now inserts a line break straight after such a closer, carrying the closing
line's container prefix, so micromark's own comment construct opens at the tail's `%%`
(`tailOpener`). That needed a fourth kind of edit, `break`, a line break INSIDE a line: what
follows it is one line up in the source and continues that line's columns there, a point inside the
insertion goes to where it went in, and `lineOffsets` drops the edited line, as for an inserted
blank line. The line break is the source line's own (`\r\n`, `\r`).

Forms 703 -> 694 (0 new); strict-measure unchanged; 8 of 93,225 fingerprints moved, four
`structure` seeds under both strict profiles, none failing before or after, each read toward
`legacy` (seed 254 stopped showing what `legacy` hides). Gate: "a comment opened in a closer's
tail" (7 of 11 fail before; the controls pass either way).

**Checked writing turns attention markers round** (2026-12-06). `blame.ts` on the `legacy` pairs
no pass owns put the largest group in `attention-to-markdown.ts`: runs of adjacent emphasis and
strong. Each marker there depends on its neighbours' -- `**a**_]_**b**` needs `**` first so the
emphasis can take `_` (upstream's encoder refuses `_` against `__`), so the last strong can stay
`**` -- and the writer's per-node rules wrote `__a__*]***b**`. A chain is no rule's to fix, and a
marker is two or four characters, out of reach of single respellings. So the check's last
candidates are the tree written again with the attention in the blocks around the first
difference turned round (`flippedAttention`: `*` first for `_`, `_` for `*`), each of the first 12
alone, then 32 pairs. The stability check needs the same hook, given the tree it writes: the
first version searched the repair's reading without it, found nothing, and rejected every flip.
Forms 703 -> **641** (0 new); the decided family "`legacy` nested emphasis stacks" 31 -> **5**;
0 of 93,225 fingerprints moved; a census slice with failing seeds took 109 s against 107.

**Round 14: more of the checked writer's candidates** (2026-12-07). The full census on main
after #92-#95 (run 47718506430) fixed 103 seeds and found 1 new, a #94 regression (#97). Then
`owners.ts` on main: 334 open pairs, 172 no pass's, which `blame.ts` split into 57 groups of 12
pairs or fewer. Read one by one, most were a spelling no candidate tried, so the cheapest lever
was the candidate set, each kind measured alone on the forms:

| candidate                                              | pairs fixed |
| ------------------------------------------------------ | ----------: |
| a blank line spelled with the next line's `>` markers  |          34 |
| a formula between the fence it was read with           |          17 |
| a line indented four columns after its quote markers   |          12 |
| one more space after a line's quote markers            |          11 |
| a strikethrough with one `~`, a code span fenced wider |           5 |
| a line's indent dropped                                |           3 |
| a line indented one space more                         |           3 |
| ...that formula padded where it ends in a backslash    |          11 |
| refused: one space less                                |           0 |
| refused: `&#x20;` after a list marker                  |           2 |
| refused: the line-edit cap 48 -> 96                    |           2 |
| refused: the flip caps 12 / 32 -> 24 / 64              |           0 |

The quoted blank line is the one to remember: a bare blank line ends the quote, so the old
candidate could never end a paragraph or list INSIDE one, and micromark's interrupt flag carries
into nested containers (`> [!a]` / `> * [^1]: 0.` reads `0.` as text; with a blank `>` line
between, an empty list). The `&#x20;` after a list marker needed a pattern the ReDoS lint would
flag, for 2 pairs. Strikethrough and code go through the flip set (`respelled-to-markdown.ts`):
its handlers must stay upstream's when not flipped, and the first version replaced GFM table's
`inlineCodeWithTable` with the default handler, losing a cell's `\|`; GFM spec example
table/200 moved, the control.

Three writer fixes beside them: a bare web address opens with a letter or digit (GFM's
`afterProtocol` takes no punctuation after `//`, so `*http://-.a*` is text); a `strict` shortcut
reference keeps its label as spelled (`[bar\\⇥]` was written in full with its decoded label,
naming nothing), only where `strict` recorded it, since `legacy`'s fallback moved spec examples
194 and 550; a highlight's closer guard leaves code alone (``==` ==`==``).

More candidates exposed a flaw in the stability check: it ran after the search had stopped, so
a candidate that reads right but is unstable hid a stable one after it. `census:quick` caught it
as structure seed 4425 (`>>>0. a` / `>>>    >a` / `>>>    >` / `>>>    [^a]:`): the quoted
blank line loosens the list, whose reading writes back with more blank lines, and main's repair
`[^&#x61;]:` came after it. Stability is now part of accepting a candidate. The check's own
search must pass over unstable candidates too (one level down), and checking a candidate there
can come back to the one being checked, which is taken as stable while its check runs: without
that, `&#x61;`'s check searched the same text again and stopped at the same blank line. 8 more
pairs.

The formula flip answers `blame.ts`'s largest group after the rest (`$$$\$$` / `$$a$`,
`strict`): the math writer asks the reader about a spelling with one character of context on
each side, and `$$a` there is a last-line `$$` that the text after it decides, so its own
candidates never read back.

Forms 590 -> **476** (0 new), open 334 -> 220, and **472** with #98's merged texts; 0 of 93,225
fingerprints moved. Census (CI, run 47773107659 on `36ef0c4`, after #96-#98) against round 13's
baselines: grammar 55 -> **51**, mutant 82 -> **69**, structure 65 -> **38**, pool 184 -> **93**,
**0 new**; the baselines are that run's. What is left by
owner (`owners.ts`): `bareFootnoteRefTransform` 43 (the label family, mostly `$`), the reading
pass 19 (round 6's `$`-across-lazy-lines) and 8 more with the math passes, `calloutTransform`
12 (lazy `····>` lines under a title), and 85 no pass's in groups of one to five.

**The "callout title over lazy setext" family was mostly the writer, not laziness.** 87 of its 88
forms held a `==` in the title closed by the lazy `===` line (`>[!a] ==.` / `^` / `===`): `strict`
reads a title whose highlight spans both lazy lines, and the writer puts `> ` on each, after which
the title is its first line alone. The controls (`b==` for `===`, no highlight, a plain quote) all
passed. A line edit now writes the quote's lines from a point on lazily (`lazyFrom`), with a variant
that decodes a reference opening such a line: the writer's `&#x3D;` (so `===` cannot underline,
which a lazy line cannot) blocks the highlight's closer. Forms 472 -> **289** (183 fixed, 0 new);
the family 187 -> 5, the five a `$` formula over lazy lines and a two-callout form; 0 of 93,225
fingerprints moved.

**The other decided families, verified** (2026-12-07). Each family's failing forms were re-read
against both presets' trees and spellings; only one is still a decision.

- **Setext under a link definition (spec 215), 58 pairs: holds.** `strict`'s tree equals stock
  `remark-parse` + `remark-gfm`'s, positions included (`[1]:a` / `a` / `-` puts the heading at 0-9
  in both): stock micromark starts the heading at the definition's offset. Moving it would add
  spec example 215 to `strict.test.ts`'s position-only list, for a span nothing renders.
  (Reversed later: see "Spec example 215, decided again".)
- **`>>%%` with comments unparsed, 6 pairs: fixed, and it was hiding data loss.**
  `quoteCommentLazy` swallows blocks that start before its bound, but micromark's block can end
  past it (a paragraph over a lazy `=`, an unclosed `$$`). With comments unparsed the child ended
  after the comment; parsed, the comment was rebuilt only to the bound, so formatting DROPPED the
  rest of the block, under the default `strict` options: `>>%%` / `>a` / `a` / `=` came back
  `> > %%` / `> > a%%`, and structure seed 1909 lost two lines. No invariant could see it: the words
  check compares two parses that had both lost the text. The comment and its quotes now end where
  the swallowed block does. Round 9's refusal stopped the swallow at the bound instead; extending
  the bound is the direction that holds. 8 fingerprints moved (structure seeds 21, 1480, 1909 and
  2383 under both strict profiles), none failing before or after; 1909's output keeps its text,
  the other three only end their comment and quotes later. Where `legacy` reads those lines as
  visible blocks after a shorter comment (1909's math and code), `strict` still hides them in the
  comment: open, a reading question.
- **`legacy` nested emphasis stacks, 5 pairs: fixed, a writer rule.** Whitespace opening emphasis
  before a tag was dropped where the emphasis "opened a line", and the test counted a first child
  of other attention (`_* #a*_`) as a line start. And at a real line start (after a break) only
  `*` makes a list item, so emphasis the checked writer flips to `_` keeps it: `**b` / `_⇥#b_**`.
  Round 6's `a` / `_ #a_`, recorded as unwritable both ways, now formats to a fixed point. 0
  fingerprints moved.
- **Callout title over lazy setext, the 5 left: open.** Both forms are #100's mechanism with
  another construct crossing the title's lazy lines (an inline formula whose value ends in a tab,
  a highlight followed by more lazy lines), so they are writer gaps, not laziness.

`decided.ts` holds the spec 215 family alone. Forms 289 -> **278** (11 fixed, 0 new; 220 open,
58 decided).

**The bare-label group, first cause: the doubled opener's tail** (`quartz-strict`). `owners.ts`
on `396932f` still put 38 open pairs on `bareFootnoteRefTransform`, but the tree was already flat
when it ran: `doubledFootnoteOpenerTransform` (`[^` before an inline footnote's `^[` is a
reference) rebuilt what the note held past the label's `]` as one decoded source slice, so
`[^[[a] | ![[_[[t]]_]]` kept `*[[t]]*` as text and its escaped spelling read back flat. It now
keeps the note's children past the closer as parsed (a text crossing it keeps its rest, the
note's `]` becomes text), and falls back to the slice where a non-text node crosses it. The
first version counted an empty note's `]`, which is the reference's own closer, twice: 37 new
forms and 557 moved fingerprints, all gone with that case. Forms 278 -> **255** (23 fixed, 0
new); 0 of 93,225 fingerprints moved. The owners tool names the pass whose stand-down hides a
failure, not the pass that makes it: read the tree before the named pass first.

**Second cause: a label's open `$` run pairs by length.** Round 6's rule kept the text's first `$`
bare after a label holding an odd number of them. micromark pairs math runs by length: a run opens
and only a later run as long closes it, so `[^$$[[t]]$$]` / `$$y$$` holds the label `$$[[t`, whose
`$$` pairs with the text's. The writer escaped that `$$` (an even count), the label's run then
paired with the next line's and `$$y$$` read back as text. `openDollarRun` pairs the label's runs
by length; an open run of one keeps the old rule, a longer one leaves the text's first escaped run
of that length bare (`unescapeRun`). Forms 255 -> **246** (9 fixed, 0 new); 2 fingerprints moved
(`quartz-strict` structure seeds 371 and 1824, which now write the closing `$$` as spelled), none
failing before or after.

**Round 6's open `$`-across-lazy-lines family, probed live: mostly CommonMark laziness, one
rule.** Seven reading-pass forms asked of 1.15.0 (Reading view, `obsidian-live`): `legacy` agrees
on all seven, `strict` on one. Five differ by container laziness, which `strict` reads by the
spec: CommonMark continues a quote's paragraph over `⇥$$` or `····$$`, where Obsidian ends the
quote and the line is code. At the root `strict` already pairs dollars as Obsidian does (`$a$$b$`,
`x $a$$ b`, `$a` / `$$` / `b$`, seven probes). The one rule: a bare `$$` on a quote's last line
that is SHALLOWER than the line above (the inner quote's lazy line) closes a single-dollar formula
on its first `$`: `>>$` / `>$$`, `>>>$` / `>$$`, `>>$` / `> $$` and `>>a $x` / `>$$` hold `\n` (or
`x\n`) and `$`, also before an indented line, while `>>$` / `>$$` / `x` is a block. The
reading pass took any other depth above for a lazy line (`lazyAbove`), which holds only for a
line with FEWER markers (`>$$` / `⇥$^` / `>··$$`). Forms 246 -> **244** (2 fixed, 0 new, after #103); 0 of
93,225 fingerprints moved; strict-measure unchanged. Still open there: `>>$` / `>>$$` / `>$`,
where Obsidian opens a display block holding `$` and `strict` read one formula (closed below).

**Rule 7 and a line keeping some of its quote markers** (`strict`, live). `>>$$` / `>a` / `>b`
is one display block holding `a\nb` in 1.15.0, and so are `> > $$` / `> x` / `> > $$`,
`>>>$$` / `>a` / `>>b` / `>>>$$` and `>>$` / `>>$$` / `>$` (the formula holding `$`); `legacy`
agrees on all. Rule 7 decided whether such a line interrupts by reading it whole, where `>a`
parses as a quote, so the scan stopped; and its prefix edit put the whole container prefix in
front, `>>>a`, a nested quote that ended the block. Under a `$$` block, a line whose prefix and the
opener's are quote markers alone (each within three spaces of the last, so no list item's indent
between) is now judged past its own markers and given only the markers it lacks. Not under a
comment: unprobed, and there it emptied the comment in two `structure` seeds. Not across a list
item's indent: inserting `>` dropped it (seed 2416). Forms 244 -> **243** (1 fixed, 0 new, after #103 and #104); 84
fingerprints moved, all `strict` (41 `structure` seeds and `broad-20261004.json#218` under both
profiles), none failing before or after; strict-measure unchanged. Of the 41 seeds, 29 came
closer to `legacy` by node counts and 8 went further, each of those read: the block they hold
now matches `legacy`, the distance is CommonMark structure elsewhere in the seed.

Census (CI, run 47871939352 on `6b03e31`, after #100-#105) against the baselines of run
47773107659: grammar 51 -> **16**, mutant 69 -> **29**, structure 38 -> **29**, pool 93 -> **74**,
**0 new**; the baselines are that run's.

**What that census left in `pool`, one batch** (all `strict`). Of the 74 seeds, 40 are spec
example 215. The other 34 were 20 clusters, mostly one seed each; three groups were worked:

- **A quote's optional space after `>` in rule 5.** `lazyCommentOpener` measured the
  paragraph's prefix with the space and `lazyCommentNode` passed the paragraph, not the quote,
  to `containerPrefix`, so `>%%` under `> x` read as a lazy opener and split the quote; under
  `> [!a]` that left an empty quote spanning 7-6 (the census's one start-after-end span). The
  space is dropped from any prefix ending in `>` now. `> x` / `>%%` / `a%%a` is one quote; its
  comment is inline there, as at the root (`x` / `%%` / `a%%a`), where `legacy` reads a block
  and a paragraph: the flow construct declines a mid-line closer by design (`comment.ts`).
  Probed and closed below ("A comment opening a later line").
- **Comment tails.** `definitionLazySplit` re-parses the lines a container took lazily, and a
  comment there kept its closer's tail (`>` / `[^a]:a` / `%%` / `%%a`), since the tail pass ran
  before the split existed: the split's fragments now go through it. Guarding the split on a
  container that ends in a paragraph instead was refused: an empty `>` takes the next line
  lazily in Obsidian, and 6 referee definitions were lost (`reproducers.json#348`-`#350` among
  them, `>` / `[^Note]: def` / `·····Some words`). And the tail pass's `trim` dropped a no-break
  space, which CommonMark reads as text: `>%%` / `>%%` and U+00A0 keeps a paragraph after the
  closer, as `legacy` does.
- **References and the definitions they can see.** A definition a comment pass takes into a
  comment defines nothing, so a link reference micromark had resolved to it is text again
  (`uncommentedLinkReferencesTransform`; under `bareFootnoteRefs` a `[^x]` becomes the footnote
  reference that option reads, as `legacy` has it). Under `bareFootnoteRefs`, a `[^x]` matching
  a link definition of `^x` that micromark never saw (a comment's tail) stays text, as `[foo]`
  does there. `rejoinSplitReferences` read past the text after a label it rejoined, so the next
  split label (`[^%%%%]` / `[^_a_]`) became emphasis. And a `strict` shortcut reference whose text
  the writer escapes (`[^a$]`) is written with its raw label: upstream wrote the full form, and
  CommonMark matches labels raw, so the escaped text named another label (spec example
  `links/564` stopped failing the tree check with it).

Left: `-` / `<!a` / `%%` (CommonMark keeps an unclosed type-4 HTML block open, so no spelling
ends it before the comment), the label pairings `[]a[][[^_]][^_]` and nested emphasis runs
(`**{****{*`), and the single-seed tail. Forms 243 -> **229** (14 fixed, 0 new); against `main`,
4 of 93,225 fingerprints moved, `links/564` under both strict profiles, failing before and not
after; strict-measure unchanged.

**Spec example 215, decided again: the heading starts on its own line** (`setext-start.ts`).
The round 9 reason for leaving it ("moving it diverges from spec example 215") was a session's
own call, never the user's, and it weighed the wrong thing. `strict` has no position contract
(`strict.test.ts` says so, and keeps `POSITION_ONLY` for exactly this), while the stock tree is
malformed: `[foo]: /url` / `bar` / `===` starts the heading at 0, over the definition at 0-11,
two siblings overlapping. micromark builds a setext heading from the paragraph that held the
definitions, and `mdast-util-from-markdown` starts it where that paragraph started. remark-parse
8, so `legacy` and Obsidian, start it at `bar`. A heading under a sibling that ends past its
start now starts at its first child. `strict.test.ts` lists 215 under `POSITION_ONLY`, and
`strict-measure.json`'s spec list holds it (spec 8 -> 9, that example alone); `decided.ts` holds
no family now. Forms 229 -> **171** (58 fixed, 0 new, nothing left by decision); against `main`,
16 of 93,225 fingerprints moved, all `strict` (215, five `hunt/setext-paragraph-count-*` cases,
`recorded-facts.json#188` and `#190`, under both profiles), every one failing the span check
before and none after; recorded cases, definitions and references unchanged.

Census (CI, run 47918013414 on `5a5c9d1`, after #107 and #108) against run 47871939352's
baselines: grammar 16, mutant 29 and structure 29 unchanged, pool 74 -> **25**, **0 new**; the
pool baseline is that run's.

**A comment opening a later line of a paragraph ends it** (`comment-hoist.ts`, `strict`). Asked
of 1.15.0's cache, eight probes: `x` / `%%` / `a%%a` is a paragraph, a comment and a paragraph
(sections 0-1, 2-8, 8-9), and so are `x` / `%%` / `hid` / `b%%c`, `x` / `%%` / `a%% c` and
`x` / `%%` / `a%%a` / `d` (the tail takes lazy lines); `legacy` agrees on all eight. `strict` read
one paragraph holding an inline comment: the flow construct declines a closer with text after
it, and the hoist lifted such a comment only when it opened its paragraph. It now also splits a
paragraph at a multi-line comment straight after a line ending (a text ending in one, or a
`break`). The controls (`%%` / `a%%a`, `x` / `%%` / `a%%`) were already right. Forms 171 ->
**165** (6 fixed, 0 new); against `main`, 10 of 93,225 fingerprints moved (`structure` seeds
1131, 1363, 1581, 2623 and 2824 under both strict profiles), none failing before or after, each
closer to `legacy` by node sequence; strict-measure unchanged.

**Expanding the failing forms, and the one family it showed** (2026-12-07). After #108, 171
forms pairs failed in groups of six at most. Each was expanded into neighbours (context wraps:
a quote, a list item, a definition, a callout, a paragraph either side; doubled lines; 80 one-
or two-character edits), and every neighbour still failing its kind was shrunk and generalized
(`.scratch/expand.mts`, 14 shards, about two minutes): 13,635 variants, 4,819 still failing, 1,976
shrunk. Linking originals whose variants generalize alike, wrappers stripped, the 90 distinct
forms made 74 components, the largest three: each cause is robust (a third of its neighbours
fail) but local. One component was a rule, settled live:

- **A bare `$$` on a list item's last line is text even with blank quote lines after it.**
  `>2) $$` / `>    $$` / `>    $$` / `>` renders one formula and the text `$$` in 1.15.0, as do
  `> - $$` and `> - [x] $$` spellings and `2) [x] $$` / `    $$` / `    $$` / blank; `legacy`
  agrees on all. A sibling item after the blank line keeps it a block (`- $$` / `··$$` / `··$$` /
  blank / `- b`), and so does a plain quote's own blank `>` line (`> $$` / `>`). `strict` read
  two formulas: `lastLineMathOpener` skipped any node spanning more than its line, and the block
  micromark opens runs on over the blank lines; and it took a list item's end from micromark,
  past them. Over blank lines it now takes only an opener: a `$$` after an unpaired one above
  closes that span (`fuzz-20261003.json#1568`, its first `$$` neutralized a round earlier, so
  counted in its placeholders), and the first version without that guard lost the formula there.
  Forms 171 -> **163** (8 fixed, 0 new); against `main`, 55 of 93,225 fingerprints moved (27
  referee documents under both strict profiles, one `structure` seed), none failing before or
  after: 12 closer to `legacy` by node sequence, none further, 15 the same, each an empty
  formula `legacy` reads as text (`fuzz-20261003.json#162`, `#583`, `#734`, `#1017` read).
  strict-measure unchanged.

The rest stay single shapes: single-dollar formulas holding `$$` (no escape exists inside a
formula), the inline-footnote bracket balancer meeting a wikilink whose target ends in `\`
(`^[[[[[]]]][[\]]]]`, both presets), and remark-parse 8 quirks such as an HTML block's column
in a list item. CommonMark laziness also stays: `>2) $$` / `····$$` / `>····$$` / `>` is one
quote's paragraph under `strict`, where Obsidian ends the quote.

**The night batch: every one of the 157 forms pairs, one by one** (2026-12-08). After #109-#111,
157 pairs of the forms corpus failed. Each was traced; the fixes, in order:

- **Parse spans (20 structural pairs, all fixed).** `definitionEndBeforeLabel` clamped a
  definition's end while an empty container it held started past it: an empty container counts
  as an orphan now (10). With `parseComments: false` the lazy-absorb passes left the blocks they
  took as a comment's children: an unparsed comment has none (2). `mathFenceTransform` took a
  fence's column as its indent, and on a footnote label line that column is the label's: it
  strips four columns per enclosing definition there (5; a first version with a fixed four made
  10 `structure` seeds never settle, nested labels on one line). `\r\n` read differently in
  three places: `commentInDefinition` took the one character before a comment as its line ending,
  GFM's task box removes one character after `[ ]` (the `\n` of `\r\n` stayed; upstream's own
  defect), and the bare-reference alignment had no mode for a span starting at indentation (3).
- **What a removed comment leaves (8).** With `keepComments: false`, the checked writer's last
  candidate is an empty comment, `%%%%`, which reading removes again: it keeps a tag off text
  (`a%%%%#a`), two code spans, a task box and inline HTML apart.
- **Formula spellings (7).** A digit formula after text ending in `$` declined its line-ending
  spelling, `info.before` holding one character (`\~\$` is escaped, so the previous sibling
  decides); the formula flip spells a `strict` digit formula over lines; flips combine with a
  lazy line (24 at most), which a formula over quoted lines needs; the lazy candidate is offered
  at each quote-marker boundary (`> ⇥>` holds the text `⇥>`).
- **Writer defects.** A code info string holding a backtick goes behind tildes (encoded, a later
  `&` read as it under `legacy`). A wikilink's brackets inside an inline footnote are balanced as
  the reader counts them, through placeholders: counted, never rewritten, and a closer right after
  the target's backslash counts for nothing (the reader steps over `\]`). A nested note's escaped
  brackets are its own. A task box GFM reads across a line ending records a space (the next `[x]`
  was taken). A backslash break may be written as a bare line ending (`escapedLineBreaks`; trailing
  spaces were refused: a whitespace text the key passes over pre-empted the right candidate). A
  list item's first content may move under its marker, its later lines with it (an HTML block
  keeps a column only that way, both presets). `definitionLazySplit` reads its fragments through
  the reading pass (`[^]:x` was a link definition there, against footnote rule 3).
- **Checked writing reads its candidates with the final line ending** the written document has:
  under `legacy` a last-line `$$` ends an inline formula without one and a math block with one, so
  the check passed text whose document read otherwise.
- **The source's own spelling as the last candidate** (`sourceFallback`, on by default). Where no
  respelling reads back and the tree is the note as read (its recorded source reads to the same
  key), the top-level blocks that differ are written as the source spelled them, the agreeing
  blocks around kept as written; failing that, the whole source. Stability is checked as for any
  candidate; a tree a consumer changed reads differently and is refused. Every pair left was the
  writer lacking a spelling the source has, so this closes the rest: forms 122 -> **0**, and 31
  fingerprint pairs that failed before pass (spec `images/573`, `576`, `585`, `589`,
  `link-reference-definitions/194` among them), 0 new.

**It changes what the census measures.** On an unchanged note the writer's gaps no longer reach
the output, so the census and forms tools see none. `sourceFallback: false` measures the writer
alone: 79 of the 157 still fail that way, 43 forms, recorded in the night-batch PR with a reason
each. In families:

- formulas over quoted or indented lines whose reading rests on layout the tree does not keep
  (which lines were lazy, a tab's column, the block straight after), needing several lines
  respelled together (9 forms);
- callout titles continued over lazy lines, or holding a definition, a task or a nested callout on
  the title line, which the writer prefixes as body lines (14);
- bare footnote labels and link text whose bracket pairing depends on neighbours, needing three or
  more respellings in different nodes (10);
- emphasis three deep in five-marker runs (2): the flips turn at most two nodes;
- singles (8): an unclosed `<!--` that ends before a comment only as an empty item's lazy line; a
  display formula holding `\$$` (upstream's `$$$` fence, which `strict` never reads); a code span
  closing on a quoted line, where the closer would open a fence; a comment whose body line is a run
  of `%%`, closed early at the writer's columns; under `legacy`, a paragraph at an item's own
  column after a definition (the writer's widened item puts it in the definition) and an HTML
  block after a whitespace-only line the tree does not record (the lists are tight); and two
  not traced to the end, `--- ` / `---<!--` / `>-->` and a table cell holding a callout marker.

Forms with the defaults 157 -> **0**; with `sourceFallback: false` 157 -> 79. Fingerprints: 56
moved, 31 configuration pairs failing before and not after, 0 new; strict-measure unchanged;
`census:quick` 0 new.

**The writer's gaps behind the source fallback** (2026-12-08). The 79 pairs that still fail with
`sourceFallback: false`, worked one by one: **79 -> 31** (13 forms). Measured with the fallback
off through `.scratch/chk157.mts` (`NOFB=1`); with the defaults all 157 still pass.

Three were `strict` parse defects, each found because the writer's failure did not add up:

- **The callout pass re-read bodies after the comment, task-box and math passes had run**, so a
  title line holding a block, or a body read from lazy lines, skipped them: `> [!note] %%a` /
  `body` PUBLISHED `a`. 51 fingerprint documents now hide a comment there; the passes run on
  each re-read (`commentsTasksMath` in `src/index.ts`).
- **A body over a lazy line before a literal autolink gained a `>`**: the A2 blank line found line
  two's text in the first text node only, which the literal ends mid-line. Fixing it exposed two
  position defects, `restoreInlinePositions` placing a text at the first match from the cursor
  (now: followed by the next sibling's written form) and the callout pass's body start.
- **`--- ` as a first line breaks quote interruption below it** in stock
  `micromark-extension-frontmatter` (`--- ` / `x` / `>y` is one paragraph); the repair only fired
  when a `yaml` node was built. It now re-reads the whole note.

**Trap, twice in this round: a body-start rule that reads the decoded text over the source.** The
first versions took the body's start from a text's own end: a node crossing the title's line end
(`![[==$x^2` / `x^2$==]]`) lost `x^2$==` from the body, and `\==mark==` lost its escape and became
a highlight. Neither moved a gate, neither the forms nor the invariants: both parses lost the same
text. Rendering every moved fingerprint document on `main` and the branch, and reading each HTML
difference that is not a hidden comment, caught both (`.scratch/movedhtml.mts`).

Writer: the formula flip pads a whitespace-only `$$` formula over lines with tabs and a `$$`
formula opening or ending with `$` with spaces; a highlight's `=` guard skips formulas (the math
writer brackets them with U+E01E / U+E01F); a definition that would span lines goes below a
callout's title; a `strict` title over lines is written with its later lines lazy; a `legacy` alt
text's `&` after a reference is `&#x26;` (remark-parse 8 decodes an alt raw, `\&` included).
Checked writing's new candidates: pairs of the writer's own escapes, a run of escapes with its
first few kept, a flip with one respelling, a blank line removed, a whitespace line wider than the
next line's indent (remark-parse 8 does not count it toward a loose item), and, only under
`positionedBreaks`, a hard break as two spaces. Dropping a break's backslash is now offered only
there too: the key passes over a break against a line ending, so elsewhere it could accept a hard
break turned soft.

Left, each with its reason:

- **A `$` formula whose value holds `$$` (6 forms, 14 pairs).** `strict` closes a `$` formula at
  any `$`, as Obsidian does, and a `$$` formula at any `$$`: over 13 x 13 paddings, both fences,
  escaped or not, no inline spelling reads back. The tree only arises from a last-line `$$` that
  the layout neutralized (lazy lines, a container's end), which the tree does not record.
- **A callout title split that depended on positions (2 forms): closed after.** Asked of 1.15.0
  first (Reading view, 12 probes): a lazy line never continues a title. `> [!note] a ==mark` /
  `mark== b` holds no highlight, while the same lines in a plain quote do (the control), and a
  title's `$` pairs with no `$` below. `strict` already split there, except where `splitAtLineEnd`
  met an unplaced node (GFM's literal autolinks re-run over rebuilt text: an escaped email after a
  construct crossing the line end) and gave up, keeping the lazy lines and the crossing highlight
  or formula in the title. An unplaced node after the body has begun is now the body's.
  Writer-alone 31 -> 27 pairs; forms 0; 0 of 93,225 fingerprints moved (no recorded document
  has the shape, so the gate is the unit pins, 3 of which fail before); strict-measure unchanged.
- **Two line edits together (3 forms):** a code span closing on a quoted line (a line ending after
  the opener and one more column); a comment closed on a body line of `%` (the closer joined and a
  blank line removed); a `legacy` HTML block after a whitespace line (the item's content moved
  under its marker and the whitespace line).
- **A nested fence in a list item in a callout (1 form): closed after, a `strict` parse defect.**
  The reading pass applies a round's splits together, decided off one tree. Under `> [!a]` /
  `> 2. ``` ` the item is title text until the title stands alone (`2.` cannot interrupt a
  paragraph), so the indented fence below closed early, `> >[!a]` read as a nested callout, and
  its A2 blank line went into the code block once the outer split re-paired the fences: the
  written form read `>[!a]\n>\n>*`. A round's split whose inserted line lands inside a code,
  math, HTML or comment node is dropped and the round re-parsed (only then, so no extra parse
  otherwise). `legacy` agrees. Writer-alone 27 -> 25; 2 of 93,225 fingerprints moved (`strict`
  and `quartz-strict` structure seed 113, whose output now keeps the source's `> %%` line where
  a stray split had made the formula writer add a blank line), none failing before or after.

**The writer-alone round** (2026-12-08). The 25 writer-alone pairs left after #115, worked in
the order they were cheapest to settle, every Obsidian rule asked of 1.15.0 first:

- **A code span over lines can be written on one line** (#116): CommonMark renders a code span's
  line endings as spaces (6.1), so the code-span flip writes the value on one line where it holds
  one. Written over lines, the next line lost the indent the source kept and its closing fence
  opened a code block (`>>>:```` / `~`a``` / `>>>·····````).
- **A blank line and a block back at the outer item's column** (#117): one line edit, two moves.
  `legacy` reads an HTML block after a tight item's nested list as the inner paragraph's lazy line,
  and after a blank line at the written five columns as the inner item's.
- **A comment's closing tail inside a definition or a quote** (#118): the tail pass split a closer's
  tail only for a comment ending the definition, and a tail never took the line below inside a
  container. Fingerprints moved 4 (`structure` seeds 898 and 2251), each closer to `legacy`.
- **A last-line `$$` as Obsidian reads it** (#119), settled live: it makes a block taking the lines
  below unless the next line ends a lazy run (heading, setext pair, code, thematic break, HTML, a
  bullet or `1.` item, `%%`, `$$`), when its first `$` closes a formula above; in a list item a `$$`
  on the next line closes the block; a lazy line above blocks the closing only where it would end
  the quote. A neutralized `$$` whose dollars both land inside a formula's value is undone.

**Making checked writing fast** (2026-12-08/09). Census runs on #119 hit the 150-minute limit,
which had two causes:

- **`pool 4` hung, on `main` too** (#121): `restoreInlinePositions`' tolerant search set
  `lastIndex = match.index + 1`, and under the `u` flag a `lastIndex` inside a surrogate pair
  matches from the pair's start again, so an empty text before `👩` never moved on (`👩<\+@r.e`,
  pool seeds 617249, 619120, 623212). `044f348` (#113) let that loop continue past a match; before,
  it returned at the first. It steps a whole code point now. Pinned in a child with a budget, so a
  regression fails instead of hanging the suite.
- **`structure 0` with the fallback off shrank for hours** (#123): seed 44660's checks each ran the
  search to its budget (about 6 s; 13 characters off a round). Each shrink is capped at
  `CENSUS_SHRINK_SECONDS` (600), keeping the smallest form found, marked `capped`.

**There is no ReDoS; the search reads.** One format of seed 44660 (`strict`, 1,280 characters,
fallback off) took 2.3 s: 88% of it 284 whole re-reads, 405,660 characters, the budget; the search's
own work, regex loops included, 3%. A `strict` read costs 6-8 µs a character on dense fuzz
documents (`legacy` 1.3) and 0.76 on 894 package READMEs (stock remark-parse + GFM + math 0.53,
`legacy` 0.29). Parsing is unchanged by checked writing (13 ms either way); only formatting pays,
one extra read for a note that reads back, the search for one that does not (0.14% of `structure`
formats). Against `8cab93e` (before checked writing) one such check went from 0.35-0.8 s to 7-9 s.

Three levers, in order:

1. **The writer spells what the search repaired** (#122, #126). The 666 repairs (forms corpus and
   `structure` seeds 2,000-29,999) grouped by their edit: single respellings 365 (240 one added
   escape over 15 characters), line edits 140, flips 106, 104 edit shapes in all. Rule-shaped:
   - `^[x \![[img.png]]]`: inside an inline footnote a wikilink writes placeholders, so upstream's
     `!`-before-`[` escape never fired; the handler has a `peek` now (about 60 repairs);
   - `===[[~]]` / `==(`: a `=` run before a construct, escaped where a later `==` or highlight in
     the block could close it (narrowed to that: 213 fingerprints moved unnarrowed, 18 after);
   - `strict`, a tight item: a definition, type-7 HTML or a list from another number than 1 or
     opening empty, straight under a paragraph, takes a blank line. Not `legacy` (remark-parse 8
     lets an empty item interrupt: 66 referee documents moved for nothing) and not after a footnote
     definition;
   - `^[*_*[[^]]]` came back `^[*\_*&#xE01A;[^]]]`: the attention encoder spelled the placeholder
     after a closing marker as a reference, the bracket it stands for being punctuation. Read back
     as itself (#126).

   Searches with the fallback off: forms 750 -> 528, `structure` 2,000-29,999 105 -> 26.

2. **A candidate's region is read before the whole text** (#124). Every candidate changes only the
   top-level blocks around the first difference; that slice, read alone, must hold a run of the
   tree's blocks (bar its last, which the cut can truncate), or the candidate is not read whole.
   0 repairs lost, 2 gained over 210,000 pairs; `structure` searches 73.4 s -> 44.8 s; seed 44660
   2.6 s -> 1.2 s, 400,346 -> 224,264 characters. A narrower variant (the differing block alone)
   lost 2 repairs: refused.
3. **Cheaper `strict` reads: measured, not built.** Passes are 54% of a dense read and 27% of a
   README's. The reading pass re-parses the whole edited source each round (3,113 of 7,144 corpus
   documents, 0.63x their characters again); about 30 passes walk the tree (18%); micromark
   re-combines its extensions per parse (4.8% self). Gating the reading pass by source characters
   was not attempted: `detect` reads too many interacting rules to list its triggers safely.

**The source fallback, measured against the forms corpus.** With it off, 96 of 25,567 pairs failed,
all one shape: a callout title holding `==` over two lazy lines, the last `===`. The title split
reads a crossing node's rest inline, and `^` / `===` alone is a setext heading (with a character
ahead too), so it gave up and the title kept the highlight across both lazy lines, against #114's
rule. The rest is read as the lazy lines it is, behind a quote line (#125): 96 -> 0.

Over `structure` seeds 2,000-29,999 eight seeds still needed it (with #122-#125). Six closed:
17956 (#126); 27727 (#127, a comment opening a quoted paragraph's later line); 29347 and 27412
(#127, the hoist revisits the paragraph before a split); 6837 (#122, a comment after a quote or
list ending in a paragraph takes a blank line); 26740 (#125, the lazy body's start compared its
trimmed text to its untrimmed end). Two stay open:

- 15425, a backtick in a bare label before code: a one-line, wider code fence repairs it but
  broke four of #116's pins, its fence pairing with the value's backticks;
- 21972, a comment body line of `%`: inside a definition `strict` does not split a closer's tail
  before a second comment, which round 12 narrowed on purpose (D5 took the lines below).

**The census with the fallback off** (main + #122-#125, runs 48191132480 off and 48191149094 on,
the control): the control 0 new seeds, off 44 seeds and 72 seed-and-configuration pairs. Every
shard finished within 75 minutes (limit 150). Re-checked on all of #122-#127, 29 pairs still
failed; shrunk, four causes and one known family (#128, #127's third commit):

- a formula in a highlight beside emphasis (`==$2$*;*==`, both presets, five seeds): the math
  writer brackets the formula with U+E01E / U+E01F for the `=` guard, upstream's attention
  encoder spelled the closing one as `&#xE01F;`, and the highlight kept it. Decoded first, as
  #126 does for inline notes;
- a literal web address ending the line before a comment (`http://.p` / `%%` / `a%%·`, two
  seeds): GFM splits the text after the link off without a position, so the hoist never split;
  that text ends where the comment starts;
- an empty callout title above a setext heading (comments removed): its first line on the title
  line was the title. A heading is measured as quotes and lists are;
- a web address opening strong before a paragraph's last space: that space is written `&#x20;`,
  which ends no literal, so it keeps its angles there;
- 85297, a `$` formula over quoted lines resting on a last-line `$$`: the layout family left
  before.

72 -> 1 pairs.

**The census after #122-#128** (main `61cbd26`, runs 48242555253 and 48242559700 with the fallback
off). With the defaults, **no seed fails** in any of the four spaces: grammar 16, mutant 29,
structure 29 and pool 25 baseline seeds fixed, 0 new, and the baselines are empty now, so any
failing seed fails the gate. With `sourceFallback: false`, 20 seeds (27 pairs) fail. 17 of them
were already baseline seeds, which the new-seed count above did not show, so "72 -> 1" understated
what the writer alone leaves. Six families:

- a formula whose reading rests on layout the tree does not keep (85297, 92504, 77200, 76891,
  773805);
- bare labels and brackets paired by their neighbours (872128, 34013, 45116; 15425's family);
- emphasis runs around highlights (193341, 889173, 738170): the flips turn two nodes at most;
- callouts and comments inside each other (385182, 57524, 36134, 60621);
- a comment body line of `%` in a quoted definition (21972, 45200; round 12's narrowing);
- `legacy`, an HTML block's column in a list item (69173, 308409).

**The source fallback is gone** (2026-12-10). #130-#143 closed those six families and the
regressions the fallback-off census found along the way:

- one PR per family (#130-#135);
- escape pairs nearest the difference (#136-#140);
- an item widened over its first lines only (#141, 69173);
- two `strict` parse defects:
  - a last-line `$$` closes a `$$` span opened mid-line as display math, as Obsidian and
    `legacy` read it, settled on 720 live probes, `strict` 578 -> 720 agreeing (#142);
  - a blank quote line above an inner quote bounds that scan (census seed 83044, #142);
- the writer padding a `$$` formula holding a `$` (#143).

With all of it, the full census with the fallback off (run 48488323988) failed **0 seeds** in all
four spaces, so the writer alone formats every census seed and every forms pair. No release
carried the option (2.2.6 has neither it nor checked writing), so it was removed outright, with
its code: checked writing's last candidate, `sourceBlocks` and the unbudgeted reader. A writer gap
now leaves the plain output, which the census sees. The tests that passed `sourceFallback: false`
pass with the defaults.

**The census was not enough; the fingerprints caught what it misses.** Removed outright, 31
fingerprint pairs newly failed "format: changes the tree", all of them the night batch's pairs
that only the fallback had fixed. They were five spec examples under three configurations and one
referee document, none of them reachable by a census generator. Two writer gaps:

- **A shortcut or collapsed reference whose text holds markup or escapes** (`images/573`, `576`,
  `585`, `589`, `link-reference-definitions/194`, both presets). Upstream writes it in full once
  its written text differs from its label (`![foo bar][foo *bar*]`), another `referenceType`.
  Each such reference's raw label is now recorded at parse time with its text's content
  (`referenceForms` in `spelled-label.ts`, a `WeakMap`). Where upstream gave up the form and
  label and content are unchanged, it is written as spelled; an edited text keeps the full form.
- **A `legacy` task over an HTML block opening with spaces** (`broad-20261004.json#297`):
  `- [ ]··<!--` holds ` <!--`, and the box went after both spaces (`*··[ ] <!--`), moving the
  content column so that a code block written below fell out of the item.

After them, against main: 1 fingerprint moved (#297's output, now the writer's own spelling), 0
failing; strict-measure unchanged; forms 0; `census:quick` 0 new. **Check fingerprints, not only
the census, before removing a safety net:** the census generators never write a CommonMark spec
example.

**Refused: removing #131's source-lines candidate** (`formula-spelling.ts`, 2026-12-11). With the
fallback gone it looked unused: the forms corpus and #131's own seeds passed without it, and 0
fingerprints moved. The full census on the removal (#145, run 48663709346) found 6 new `pool`
seeds under `strict` (106799, 167471, 182639, 396887, 459455, 853823): a `$$` formula over lazy
lines under a quoted footnote definition (`>[^1]:a` / `1` / `a$$` / `>$$`). The stage writes those
lines back as the source spelled them; without it the writer re-indents them under the
definition and the formula reads differently. **Run the full census, not only the forms, before
removing a candidate.**

**Quote depth in that pass, as CommonMark counts it.** `quoteDepth` and the opener strip allowed
one space after a `>` and none before the next, where CommonMark allows three, so `>>  >[^a]:`
counted two quotes and `>    >$a$` stripped to a quoted opener; and the line's count stops at a
list marker, so `>2) >[^a]:a` counted one. A line at the definition's own depth then read as
deeper and ended it. Both now skip up to three spaces before a nested marker, and the depth is at
least the definition's quote ancestors -- but only where its line counts a quote of its own:
taking the ancestors for a line opening with a list marker or a label (`0. >[^a]:a`) switched on
the "deeper" rule its `ownDepth > 0` guard keeps off there, and ended four `structure` seeds'
definitions (caught by the census, shrunk against `main` with `regress.ts`). strict-measure
unchanged. And a LAZY line indented four columns (`>[^a]:a` / `····>>`) is paragraph text, which opens no
quote however many `>` follow; it was read as two quotes deep and ended the definition (90
`structure` seeds). Strict referee definitions 5,342 -> **5,343** (+1, `broad-20261004.json#241`).

**Lines end at `\r` too, in every re-parse map** (`splitLines`, `line-map.ts`). The frontmatter
repairs and `mapLines` split on `\n` alone, while micromark ends a line at `\r` and `\r\n` (CommonMark
2.1), so a re-parse was a line off its map: `---` / `\r-` put the list at 7-8 in a 7-character
source (the census's `---` / `\r` family, seven cluster keys), `---\r\n` failed the fence test and
kept the extension's paragraph for `-`, and a comment body in a quote over `\r` lines ended inside
its own text. Against `main`, 114 of 84,225 tree-and-format fingerprints moved (28,075 documents:
corpus, spec, referee, 3,000 generated in `\n`, `\r\n`, `\r` and a CR after line one, 5,000 mutant,
84 fence shapes; `strict`, `quartz-strict`, `legacy`), every one `strict` with a CR, none `legacy`.
Of the moved, 67 failed an invariant before and 9 after, all 9 among the 67 (callouts written with
`\r` endings, left). `mapLines` alone moves 28 of them.

**A `$$` formula over lines is padded where it must be** (`displayAwareMathToMarkdown`). Both
presets drop one space at each end of a formula whose ends both hold whitespace, unless it is all
whitespace -- the code span rule. Written unpadded, `a$$ a` / `····$$` (value `a\n···`) put the
closer at a line start, which opens a math block, and `a$$···` / `a····$$` lost two spaces a format.
Padding a whitespace-only formula is wrong the other way: `a$$` / `$$a$` grew. So is padding one
that ends in a bare line ending, whose closing pad lands at a line start as indentation: legacy's
`1. a$$a` / `$$` (no block there, inside a list item) grew `$$ a` every format, 5 mutant and grammar
seeds the census caught. The closer's line needs one to three columns. Against `main`, 90 of
93,225 fingerprints moved; their invariant failures 42 -> 2, none new.

**Formatting keeps the tree, not only the words** (before 2.1). A new invariant,
`format: changes the tree`, compares `shapeOf` of the parse before and after one format, where
the words already agree. `shapeOf` sets aside what renders the same:

- positions, `data`, list and item looseness;
- an HTML block's trailing blank lines, a comment's parsed body and edge whitespace;
- empty cells padding a short row, and a table's alignment;
- a break against a line ending, whitespace runs in text, inline code and formulas;
- whitespace at a paragraph's or heading's edges, through any emphasis there.

Two of these are upstream's writer, not ours: `mdast-util-to-markdown` widens a table's header
to its longest row, which RENDERS cells a short header hid, and writes `align` back as it likes.
A first normalization truncated rows to the header and counted the revealed cells as a loss.

Changing the invariant set needs a baseline RESET, the one case where a new seed is no
regression: `census.ts --reset-baseline <file>` writes regardless. Read the run's new seeds by
kind first. The first run of the new check found 3,405 new seeds, 81 of them on the OLD kinds,
which were real regressions of this round (an empty `$$$$` lost its `&#x20;`, a paragraph written
on a callout's empty title line). The second found 486 more on the old kinds, all from two
fixes made in between; both were narrowed. The census is the gate for exactly this.

Fixed, measured on the corpus first, then the census:

- a task box over any block, or over nothing (`- [ ] `, about 780 seeds);
- a wikilink target written as spelled: resolving maps a no-break space to a space and applies
  NFC, and the writer built from the resolved parts (`[[*⍽*]]`, about 970 seeds). The spelling
  rides in `data.spelledPath` / `spelledHeading` (`wikilink-target.ts`) and is written while it
  still resolves to the part, so an edited target wins;
- `legacy`: a line holding only a no-break space after a break is written `&#xA0;`, since
  remark-parse 8 trims lines with JavaScript's `\s` and reads it as blank (about 460 seeds).
  Not under `strict`, where the encoding broke a bare reference before it;
- `strict`: an inline footnote that a `[^` dissolves keeps its children, unless they hold
  another note or cross its brackets (`[^[^<https://e.test>]]` kept its autolink as text, about
  260 seeds);
- a flow comment stays a block; a `#` run escaped in full; a callout's empty title kept, and a
  definition or HTML on it written there, code, comments and paragraphs below it; emphasis over
  emphasis ending in a tag written `_*#tag*_`; a definition with several blocks in a list item
  written at four columns (`legacy`); `strict` callout titles re-synced after the last pass.

Measured: the referee corpus fails the tree check in 17 documents under each preset (first
measured at 441 legacy and 545 strict, with a narrower normalization). The million seeds: old
kinds 442 -> **438** failing seeds (5 fixed, 1 new: `561649`, whose minimal form fails at HEAD
too), plus 2,543 seeds failing only the tree check, now the baseline (2,981 seeds, 8,579 pairs).
Unchanged by identity: referee 6,830 (spans 6,830), contract 3,469, strict spec 8, recorded
cases 2,965, definitions 5,333, references 1,523.

**The tree check's families, closed with Obsidian 1.15.0 live** (the next day). Asked first:

- `> [!note] ~~~` and `> [!note] &#x20;` display no title; `> [!note] ` over a block displays
  the type. So an empty title over code, a comment or a paragraph is written `&#x20;`, and
  `strict` reads that as an empty title, where it read none.
- A code span keeps the spaces around a line ending (`x` / `··y` renders `x···y`): the check
  now maps each line ending to one space instead of collapsing the run.
- **An inline `%%` comment spans lines only when it opens a line with no other `%` on that
  line**, remark-parse 8's own split between its block and inline readers. `a %%x` / `y%% b`,
  `a` / `····%%note` / `note%%` and `%%%` / `[^1]: def` / `%%%` all render as text. `strict`
  read comments across the line endings; `comment.ts`'s text construct now ends them there.
- `[^1]: def` / `····[^2]: two`: Obsidian indexes no `[^2]`. A `strict` reference to a label no
  definition holds (a pass dissolved it) is text again, unless `bareFootnoteRefs`.

Fixed in the writer, each with a pin (21 fail at HEAD; the other 4 were the check's own
normalization, HTML edges and code-span spaces):

- a tag before attention whose content opens with punctuation, under `legacy`: upstream encodes
  the tag's last letter (CommonMark flanking). The tag writer ends with U+2E7F, which no tag
  holds, for the encoder to spend itself on, and the root writer removes it. Not under `strict`:
  there the encoding is what lets `#tag*<https://e.test>*` open at all (4 census seeds said so);
- emphasis nesting: `_**#a/b**_`, `*_**x**_*`, `**_*x*_**`, `*em*_**x**_`; emphasis after a tag
  takes `*`; an escaped `_`, `-` or `/` after a tag stays escaped;
- a highlight's content is written between its own `==`, so a formula there takes no `&#x20;`;
  its first `=` is encoded only at a line start, where `===` is a setext underline;
- `legacy` full references keep their label as written (`data.spelledLabel`); an empty wikilink
  alias keeps its `|`; a heading of references over two lines is written setext, which
  upstream skips when `toString` is empty;
- a label colon after a line-opening reference is encoded, so a paragraph's `[^x]: y` line
  stays text; a block comment ending in `%` closes on its own line.

And in `strict`'s parse: GFM's literal autolinks run again over text the passes rebuilt (found
by name among the processor's extensions, so only with GFM), folding a rebuilt `<url>`'s
brackets into the link; positions are restored before the callout pass, whose title split gave
up on GFM's unplaced nodes and kept a lazy `===` in the title; and `quoteCommentLazy`'s value
is the body with prefixes stripped, ending at its closer.

The words check reads a comment's VALUE, not its parsed children, which the tree check already
sets aside (`- p` / `····%%` / `[^1]: def` read the same body as a definition, then as code).

Measured: census 2,981 -> **419** failing seeds, 0 new (old kinds 442 -> 365, tree-only 2,543
-> 54); referee corpus `strict` words 70 -> **0**, `legacy` 2 -> 0. Unchanged by identity:
referee 6,830 (spans 6,830), contract 3,469, strict spec 8, recorded cases 2,965, definitions
5,333, references 1,523. Two census runs in between caught regressions first: 547 seeds from
an inline-comment indent written before the comment rule changed, and 4 from the tag marker
under `strict`; both reverted.

Left: nested emphasis and tags in rarer shapes, `$$` lines in list items, callout titles over
lazy setext lines (CommonMark laziness), `[x` starting a `legacy` link definition, and the
strict span findings on 9 corpus documents.

**The rolling `fuzz` issue (#9), three nights on 2.1.0** (2026-10-29 to -31; every run on
`02a46f7`). The differential forms were re-recorded in one batch and compared with `main`:
5 of 13 already matched (the issue body's four, from before the tree-check round, and one
more). Settled by recording probes beside them (1.15.0), all in the projection or
`rehype-obsidian`:

- an escaped `]` opens no label (`a ^[i\][b` keeps its `[`): `dropLabelOpeners` aligns the
  decoded value with its source slice to see the escape;
- an undefined image reference renders as written (`![a][b]`), as a link reference already did;
- a block id is stripped only from text that ENDS its wrapper or cell: `| ^blk[[w]] |`,
  `| x ^blk *y* |` and `==a ^blk [[w]]==` keep it, `==a ^blk== b` does not. Also in
  `rehype-obsidian`'s `block-references.ts`;
- display math ending a highlight, strikethrough or emphasis keeps the line ending after the
  wrapper (`==$$x$$==` over `b` reads `⟨math⟩ b`).

`projection-triage.test.ts` holds 23 more recordings (102). Left, as Obsidian's rendering
rather than its syntax: a wikilink inside a link's emphasis, whose nested anchors the browser
splits into an empty `em`; a surplus table cell's math (`KNOWN_PROXY_DIVERGENCES` territory);
and an inline footnote inside a hidden `%%` comment, which Obsidian still lists among the
rendered footnotes.

The invariant reports: `[^1]: 1.` / `····~~~~. <ma` was already fixed; a whitespace-only line in
a comment inside a definition grew four spaces per format, so the comment writer writes such a
line empty (the tree check reads it so too). Interior lines only: the census caught the first
version emptying `e%%⇥%%h`'s whole one-line body into `%%%%` (240 seeds), and a last line's
indent keeps `%%note` / `····%%no` one paragraph. Census after: 0 new, 2 fixed (419 -> 417). The charclass report: `strict` turns U+0000 into
U+FFFD, as CommonMark section 2.3 requires before any construct runs, where Obsidian keeps it.
`strict` is the spec there by design, and the sweep no longer reports it.

**The rolling `fuzz` issue, a later night** (2026-11-07, 14 `legacy` forms). Recorded with 57
probes in one batch (1.15.0); every cause was the projection, none the parse or
`rehype-obsidian`:

- **Footnotes render in the order of their numbers**, in one `section.footnotes`. A definition is
  numbered at its first reference and an inline note where it is written, in source order over
  the whole note, definitions' bodies included: `a[^1] b ^[[[x]]]` / `[^1]: [[y]]` gives `y x`,
  `a[^1] b[^2]` / `[^1]: [[p]] ^[[[q]]]` / `[^2]: [[r]]` gives `p r q`, and an unreferenced
  definition's note takes its place too (`[^1]: ^[[[y]]]` over `^[[[x]]]` gives `y x`). This
  replaces "inline notes first, then definitions", which held only where every note came
  first. What a note holds belongs to the innermost note (a nested note's embed was counted
  twice).
- **A surplus table cell's footnotes render**: `| b | c[^1] |` under a one-column header renders
  the definition, `| b | ^[#t] |` the tag, header row too. `alignTableCells` hands the cells it
  drops to `projectMdast`.
- **An undefined reference renders its text**, not its source: `[*a*][nope]` shows an `em`,
  `[a\!b][nope]` reads `a!b`, `[[[[a#h]]]][^1]` a link. Only the brackets and the label are the
  source's (`[a][b\!]` keeps its escape).
- **`[^]` and a pair holding a bracket open no label** for `dropLabelOpeners`: `[^][a`, `[[]][a`
  and `[[]][[a|b` render as written, `[x][a` as `[x]a`.
- **Display math swallows a highlight's line ending**, the next line's indent standing in
  (`==a $$x$$` / `·b==` reads `a ⟨math⟩ b`).
- **`metadataCache` indexes an empty `^[]` inside `%%`** (`""`), in order with the references there.

Left: `[_[[a|b]]_](u)` (the browser's nested-anchor split, as before), and a `[^1]` inside an
inline note, which the renderer reads as a reference and renders the definition for while our
parse and the cache read text (`a ^[[[x]] [^1]]`, the known `^[[^1]]]` family). The 68 matching
recordings joined `projection-triage.test.ts` (170); the 3,573 recorded cases match exactly as
before, by identity. (Both closed since; see below.)

**Every nightly report, re-checked** (2026-12-11). 28 failing nightly runs (2026-10-28 to
2026-12-10, from their logs and the rolling issue) held 40 invariant forms and 59 differential
forms. On `main` after #145 all 40 invariant forms and their seeds held, and 26 of the 59 agreed;
the 33 left, each asked of 1.15.0 with controls first (about 230 probes), were all projection
rules but one:

- **Parse (both presets): a wikilink target before its alias is trimmed.** `[[a | b]]` links to
  `a`, `[[a#h | b]]` to `h`, `![[i.png | 100]]` embeds `i.png`, JavaScript's whitespace (U+3000, a
  no-break space). A target of whitespace alone takes the whole body: `[[ |y]]` links to `|y`, as
  `[[|y]]` does, so the writer spells an empty target before an alias `[[#|a]]`.
- **Display math's line ending** survives on whitespace past what the containers strip: a quote
  its `>` and one space, an item its content width, a one-digit `N.` item four columns.
- **A continuation line drops its leading whitespace**, a no-break space included, in formulas
  and highlights (remark-parse 8 drops only spaces and tabs).
- **Block ids:** an id ending a bracket pair remark-parse 8 reads as a reference is stripped and
  registers, defined or not (`[x ^blk] y`, `[[x ^blk]([^1]`; not `![x ^blk]`), which the package's
  reverting of undefined references hid. An escaped `\[^id]` registers only where no `]` closes an
  opener before it, a construct's own brackets aside.
- **The renderer, beyond the cache:** a `[^x]` in an inline note's text renders the definition,
  after the text's notes, and twice if the text references it too; an inline note inside `%%`
  still renders its body; an anchor (a wikilink or a tag) inside a link splits the `<em>` and
  `<strong>` around it, as HTML's adoption agency does, and cuts a `<mark>` short.
- **Smaller:** a code span's line ending is a space in a highlight; a defined reference there is a
  marker; a raw tag inside emphasis adds no space; a comment between display math and a line
  ending keeps it.

All 59 then agree, minimal forms and full seeds. The 327 recordings joined
`projection-triage.test.ts` (497), which now compares TeX; 196 fail on the projection before.

**Traps:** `fmt`-style probes that look a configuration up by name silently run `legacy` for a
JSON one; a "words" metric must not count node boundaries, and cannot see a loss the PARSE made
(the inline-footnote line ending needed its own assertion); the Write tool turned `\u` escapes
into literal (and invisible) characters three times in this work.

**The sharded nightly loops** (2026-12-16 to -17). The nightly differential and invariant jobs, run
back to back as 12-shard workflow runs for seven hours at a time, about 13,200 recorded documents a
run over the grammar, `wide`, `structure` and `pool` spaces. Six loops, 287 runs, 33 of them
failing. Every failing form was shrunk against the live app (`lshrink`, one deletion round per
batch through the probe store) and settled with controls before anything was changed.

Three were the package, each with a pin failing before, a changeset, and a full census at 0 newly
failing in all four spaces:

- **#356, #357 (`strict`, formatting):** a tag before attention holding a bare web address, with a
  no-break space or inline HTML after the closer, came back `#a/&#x62;*<https://e.test/p>*`, the
  tag read as `a/`. GFM's literal ends at any Unicode whitespace and at `<`, which
  `opensAttentionBare` did not know, so it put the address in angles and the encoder spent the
  tag's last letter. #356 made the source-spelling fallback record a one-line paragraph from its
  first child: from the line's start it carried a task item's `- [ ]` beside a sibling written `* `
  (two lists), and under `strict` a task paragraph starts at its box. #357 is the root fix, and
  covers table cells and setext headings, which the paragraph fallback does not reach.
- **#374 (`legacy`, formatting):** a wikilink or embed whose target or alias ends in `\` lost it
  inside link text (`[[[[]]](![[\]]]]()`). `balanceBrackets` took its `\]` for an escaped bracket.
  Link text now writes a wikilink's own brackets as the placeholders inline footnotes already used
  (`balancedLabel`), restored after balancing unless an enclosing note restores them.

The rest were the harness (projection and `compare.ts`), #345-#373: `projection-triage.test.ts`
went from 3,066 to 3,471 recordings. By family:

- **Inline notes and comments:** nested notes and note-referenced definitions render in one pass
  (#345); an undefined `[^n]` in a note re-renders the n-th nested note after it anywhere in the
  document (#347); a note opener emphasis, a highlight, strikethrough or a formula takes, at any
  depth, is no note (#349, #358); so is one a code span holds (#358); a construct's backticks pair
  nothing outside it (#365); backtick runs close on a whole run of equal length, a shorter closer
  ending the span at its own end (#352, #358); a `[[` inside a construct closing before the `]]`
  opens no wikilink (#369).
- **Addresses in a comment:** an address a closed construct holds takes no label (#346); an angle
  span holding `@` with something before it, closed and without whitespace, hides one (#350); a
  web address takes a backtick glued to it (#351), unless it is a link destination its `)` closed
  (#353).
- **Block ids:** a pair holding an escaped `]` frees one (#355); a heading's is stripped with
  whitespace after it (#360); bracket groups pair from the left, so a dropped label opener counts
  the chain's parity (#361); a formula's `[` breaks a label as a code span's does (#367); a lone
  id over a line of spaces keeps its paragraph (#371); a pair whose `[` a link, code or formula
  holds frees none (#373); `[^]` opens no label (#349).
- **Text:** a link opening a coloured highlight keeps its label's whitespace (#362); an element
  opening a highlight's continuation line loses its own first text's leading whitespace, one level
  deep, while plain text keeps it (#364); a `>` past a label's container markers is the label's
  text, counted from rp8's `label` (#363); a run of unplaced texts a reference split is read off
  its stretch of source (#370); an empty image alt's `null` is set aside in emphasis text (#348).
- **Set aside as Obsidian's:** a heading name the cache shifts past its line's end (#359), and any
  heading opening a callout in a footnote definition, whose shift grows with the label (#372); a
  raw anchor after an open one, which the browser splits (#354); an item's HTML block whose
  decoded references open a tag (#366, with #368 for out-of-range references).

**Traps this cost:**

- **A report prints U+00A0 as a space.** Two invariant findings passed when retyped and failed
  only with the bytes from the log (`od -c`). Read the log's bytes before deciding a form passes.
- **One shrink finds one cause.** Run 12's document needed four rounds, each fix exposing the next;
  re-shrink after every fix until the original agrees.
- **A first rule is usually too wide, and the recorded goldens say so.** Trimming every highlight
  continuation line broke 20 recordings, exact-length backtick pairing inside a construct broke
  one, and an after-pair guard read the pattern's first group instead of the last. Run the suite
  before probing further.
- **`vitest` occasionally fails dozens of tests with `default is not a function`** right after
  source files are swapped (checking a pin against `main`). A clean re-run passes; never read it as
  a result.
- **`git checkout -B <branch> origin/main` resets a pushed PR branch locally.** Harmless once
  pushed, but never push from it afterwards.
- **A PR-triggered census holds the runners after its PR merges.** Cancel it, or the fuzz loop
  stalls behind it; and cancel a branch's census before pushing a new commit, or its waiter merges
  on the old result (it did not, `n=0`, but only because the cancelled run reported nothing).

**Another parser's oracle corpus, triaged** (2026-11-09). `mnaoumov/obsidian-markdown-parser`
records about 5,000 documents against the live app. Its licence is `UNLICENSED` (all rights
reserved), so none of its documents are vendored: the 4,183 our goldens and referee lack were
recorded through `recordBatch` and scored (legacy missed 378, strict 978), and the families
were reduced to our own minimal probes, recorded beside controls (1.15.0). Its 11 `seed-*`
files record CodeMirror's editor tree, which no consumer of this package parses. Fixed:

- **Wikilink targets (both):** the backslash before `]]` goes, and then trailing whitespace:
  `[[a \]]`, `[[ a \|b]]`, `[[a#b \]]` and `![[ p.png \]]` resolve without it, about 40
  corpus documents. The spelling rides in `spelledPath` / `spelledHeading` for the writer.
- **Indented tables (legacy):** a table whose rows open with 1-3 spaces and a `|` is pipeless to
  Obsidian's C1 reader, and that `|` ends an empty first cell (`leadingIndentCells` in
  `reader.ts`). Stock rp8 eats it as the row's preamble. `strict` keeps GFM's reading.
- **A tag after a highlight's colour (both):** `==🔴#t==` holds `t`. Obsidian consumes the
  marker first. `colour-marker.ts` holds the same twelve markers as `rehype-obsidian`.
- **A bare `$$` on its container's last line (strict):** remark-math 3 wants a line feed after
  the opener in the container's own content, so `> $$`, `- $$` and a final `$$` with no line
  ending are text, while `> $$` / `>` is math. The reading pass neutralizes it, except where rule
  7 keeps lazy lines below or the `$$` closes a span opened above. A first version without those
  exceptions lost 7 recorded cases and a referee reference (`recorded-facts.json#72`, a span
  opened in a definition). In a list item micromark ends the block and the item at the next
  line's start, so ends at column 1 count as the line above, clamped by the next item.
  Exactly two dollars: the first census also took `> $$$$`, which read as text joins an inline
  formula above it (`> $x^2` / `> $$$$`) that the writer cannot keep, 2 new seeds.
- **Frontmatter's end (strict):** a closer with trailing whitespace ends at the `---`.

Measured: `parse-triage.test.ts` holds the 74 probes (legacy all, strict all but 15 GFM
tables), which fail on the previous commit. strict referee definitions 5,335 -> **5,341**
(+6 / -0, every one a `$$` ending a quote); referee 6,830, contract 3,469, strict spec 8,
recorded 2,965 and references 1,526 unchanged by identity. Census 0-999,999: 376 failing
seeds, 699 pairs, 0 new, 0 fixed (the baseline is unchanged).

Handed to Quartz, as rendering and link classification rather than parsing: a markdown link
whose path fails percent-decoding is external (`%zz`, `a%E2.md`), `../x:y` is internal while
`x:y` is external, link paths are NFC-normalized, a block id in link text is stripped, and an
unresolved embed shows its decoded path. Obsidian's own defects, left: frontmatter holding
`hasOwnProperty`, `!!omap` or `k: "[t]()"` empties the whole cache.

### `ask.mts` specifically

- Needs **Obsidian running with a vault open**. `obsidian-live start` (in `nix develop`) gives an
  agent one without touching the user's: the cached installer of the goldens' release on its own
  Xvfb display, its own user data (that release's asar only, updates off), a scratch copy of
  `test-vault` with the probe plugin enabled, and its own CLI socket. `obsidian-cli` finds the app
  through `$XDG_RUNTIME_DIR/.obsidian-cli.sock`, so a private runtime directory isolates it, and
  `obsidian-live run <cmd>` puts an `obsidian` that talks to it first on `PATH`. Control
  (2026-12-03): `record-referee-spans.mts` through it reproduced all 6,844 documents' spans, only
  `recordedAt` moving. Three traps it cost:
  - **A process started from a shell dies with the shell**, `setsid` or not, so it runs as a
    transient systemd user unit.
  - **A Wayland session in the environment makes Electron open on the real desktop** instead of
    Xvfb; the unit unsets `WAYLAND_DISPLAY` and forces `--ozone-platform=x11`.
  - **A fresh user data directory opens the vault in restricted mode**: the probe plugin is
    listed but never loads, and `record-referee-spans.mts` waits forever. Start enables it.
- **Run it as `node --import tsx --conditions=development test/parity/ask.mts`, not through
  `npx tsx`.** Under `npx` it reports `Obsidian is not answering (got "")` while the same
  `obsidian eval` answers from a shell and from plain Node (2026-10-27, cause not isolated).
- **Never `2>/dev/null`.** It writes two load-bearing warnings to stderr: that `footnoteRefs` is
  definition-gated, and that the live app's release differs from the one the goldens pin, when it
  does -- so do not settle a rule against the goldens with a different release.
- **Never `--synth` when reading references.** Synthetic answers omit the footnote keys entirely,
  so any probe reading refs through it measures nothing and looks like it worked.
- **`ask-dom.mts` uses the DETACHED renderer**, so on the known proxy divergences
  (`KNOWN_PROXY_DIVERGENCES` in `oracle.e2e.ts`) it gives the answer Reading View does not.

### Re-recording the goldens

**Callout shapes settled against 1.15.0** (2026-11-08, recorded through the harness's own app,
twelve probes with controls). `[^1]: > [!note] T` is a callout in the footnote list: `legacy`
built it, `strict` left a quote, since `atMarkerColumn` stripped quote and list markers but not
a footnote label; it strips the label now. `- [ ] > [!note] T` renders a callout inside the task
item, but under GFM a task box is followed by inline text, so `strict` holds `> [!note] T` as the
item's paragraph -- the quote is CommonMark/GFM's question, read by the spec. `>⇥[!note] T` and
`> ⇥[!note] T` are indented code in Obsidian (as in `legacy`) and a paragraph under `strict`
(tab arithmetic), and `>··[!note] T` is a plain quote everywhere. The census after it found 63 new seeds, every one
a callout inside a definition, now reachable: the reading pass gave a title its own line only
outside definitions (A2), and a new `calloutTitle` shared its children's points, which a comment
body's re-parse then moved twice. Both fixed; 53 of the 64 forms pass, and the other 11 are the
math-writing families whose root forms already fail (`> [!note] $$y^2$$` / `), $$y^2` /
`$y^2$$`).

**The goldens are 1.15.0's now** (2026-11-08, the public build). 1.15.0 renders all 3,471 cases
as 1.14.5 did: the recording changed nothing but its stamps and the surplus-table-cell family
below. Two traps that run met:

- **The Reading View pass wrote surplus-cell text INTO the goldens.** Those cells are display,
  and Reading View shows or hides them by session history -- in both directions, the same day --
  so three `match` cases failed the contract on text the previous recording had the other way
  round, and `probe/table-pipes/short-delimiter-closed` and `body-row-unclosed` failed the
  weekly job on 1.14.5 and 1.15.0. The pass now corrects only captures whose PARSE the
  renderers disagree on, and both probes joined `SURPLUS_TABLE_CELLS`. The three cases keep
  their stable, GFM value (surplus cells dropped), which is what both presets produce.
- **A login shell exporting `LD_LIBRARY_PATH`** (here a system `glib` built for glibc 2.43)
  overrides the flake's `NIX_LD_LIBRARY_PATH`, and chromedriver dies with `GLIBC_2.43' not
found` before a session starts ("Unable to connect"). The flake's shell
  hook now unsets it (`49e2a69`).

`referee-spans.json` and the two strict probe goldens carry a 1.15.0 stamp from 2026-10-27, the
early-access build; the stamp cannot tell the builds apart. **Checked against the live app the same
day**, which had updated itself to 1.15.1 (insider): `record-referee-spans.mts` reproduced
all 6,844 documents' spans exactly, and all 513 strict probes (406 + 107, `ask.mts --file`,
projected as `oracle.e2e.ts`'s `computeOf` does and reduced to lines) answered as recorded.
Control: the same comparison with every line shifted by one flags 406 of 406. The files keep
their 1.15.0 stamp and date, since nothing in them changed.

`nix develop -c parity-record`; bare `npm run parity:record` fails with `ECONNREFUSED` because the
downloaded Obsidian needs the `nix-ld` the flake wires up. It takes about ten minutes, and its
log timestamps are UTC.

**Do not read `goldens/obsidian.json` until the run EXITS.** Phase 1 writes the file; phase 2
re-measures the known proxy divergences through a real Reading View and corrects them in place.
Read between the two, `commonmark/html-blocks/171` and `hunt/blockquote-region-outlives-quote/1`
hold the detached renderer's answers and the contract gate fails, which looks exactly like
Obsidian having changed. "no leaf for …" errors in phase 2 are one unopenable case, skipped.

Check a new case's markdown against `corpus.ts`, `commonmark.ts` AND `gfm.ts` before adding it —
the corpus deduplicates by markdown, so a collision displaces a triaged case silently — and read
the golden diff for displaced ids afterwards.

## Workflow

1. **Measure before choosing.** `referee.mts --ids` for identities; classify by position through
   `classify.ts`. Name-matching has produced a 12% contaminated classification and sent work
   after a mechanism that did not exist.
2. **Settle a rule live before building it**, with a known-positive control. For a family that
   resists feature analysis, ask the oracle rather than the corpus: 47 one-variable probes settled
   what observational measurement over dense documents could not.
3. **Find the construct in source** — `src/rp8/vendor/` for `legacy`, micromark's
   `node_modules/micromark/dev/lib/` for `strict`. Cite file:line in the commit.
4. **Exclude narrowly. Do not flip a global flag.** Measured on micromark: setting
   `self.interrupt` across the flow map cost 41 documents at zero gained; restricting it to three
   constructs cost 292; excluding one construct from the unflagged probe gained 32.
5. **Gate all of it**, then commit **separately** — never chain the gate run and the commit.
6. **A refusal with numbers is a result.** Record it here so it is not re-attempted.

**Finding which pass owns a `strict` divergence: derive it, do not reason about it.** Patch one
call site in `src/index.ts` to `if (false) …`, run the gate, read what moved. Restore, repeat;
then probe PAIRS for whatever is left, since a divergence can be owned jointly. Call sites sit at
several indentation depths: assert the matcher's count before believing a "no owner" result.

## Open items

Nothing here blocks a release; each is recorded with what is known.

**Closed during the release: `mathMidlineTransform` flattened the paragraph before its `$$`.**
Moving the split point of a `$$` that ends a line inside a container, it rebuilt the paragraph
as one `text` node sliced from the source, so every construct before the `$$` came back as raw
characters: under `* p ⟨code span⟩ end.` / `···2) $$` / `⇥$$`, stock `remark-math` keeps the code
span and `strict` lost it, and emphasis, wikilinks and tags went the same way. It now cuts the
existing children at the `$$`. The pass fires on 7 of 10,967 corpus, spec and referee documents
and moves no measured figure (fingerprints of 4,147 documents under 17 configurations
byte-identical; recorded cases, referee and spec unchanged), because the one firing document
holding a construct before the `$$` (`fuzz#2570`) keeps the same footnote facts either way. So
the gate is a unit test in `remark-obsidian.test.ts`, which fails on the old pass.

**Closed after 2.0.1: three `strict` passes wrote `math.value` without its render hint.**
`mdast-util-math` builds `data.hChildren` at parse time and HTML renders from it, never from
`value`, so `mathMidlineTransform`, `mathFenceTransform` and the reading pass's placeholder restore
left trees that looked right and HTML that did not (`1. Hello $$` / `   Math` / `   $$` rendered
an empty block): 86 strict documents of 10,991, none under `legacy`. Write a formula through
`setMathValue` (`math-value.ts`), never by assigning `value`. `invariants.test.ts` asserts hint ==
value under BOTH presets; every other gate there runs the legacy profiles, which is why the
parity corpus never saw it.

**Closed after 2.0.1: tag characters follow Obsidian's own rule** (issue #1's closing note,
`#§section`). Both presets used a class of letters, marks, emoji and digits; Obsidian ends a tag
only at whitespace, ASCII punctuation other than `/ _ -`, and U+2000-U+206F / U+2E00-U+2E7F.
Swept live (1.15.0) over 163 characters, every block boundary included: the old class agreed on
97 (legacy) and 85 (strict), the new one on all 163. `src/lib/tag-char.ts` is the one predicate
both presets call. No recorded document exercises it -- old and new tag output are identical
over all 10,991 corpus, spec and referee documents under both presets -- so the gate is the
unit test "reads a tag's characters as Obsidian does", which fails on the old class.

1. **Two `strict` cases left by decision:** an unbalanced `[[[a]]` inside a link label, which
   breaks the link's bracket count in micromark; and a `$$` line interrupting a lazily continued
   definition in a list item.
2. **micromark itself departs from CommonMark** on `> a` / `2. x`: it starts a list where the
   spec (and Obsidian) continue the quote's paragraph, since `2.` cannot interrupt one. A
   question about stock `remark-parse`, not this package; `strict.test.ts` cannot see it.
3. **The referee's 14** — nothing fixable left in `legacy`. 10 are Obsidian cache misplacements
   where our position is the true one (must not fix); 4 carry references only the corrected
   answers have, inside code or an unclosed fence (`reproducers.json#852` is the one 1.x got
   right).
4. **The positioned oracle's 7** — all Obsidian's cache: 2 P1, a garbled embed inside an
   unclosed `%%`, two phantom block ids past the text, and an empty item whose own rendering
   nests the next one as we do. (The embed ordering was the inline-note rule; see "The live
   differential".)
5. **`normalize.ts`** carries compensations for micromark's offsets. Only rp8 trees reach it now
   (every gate runs the `legacy` profiles), and two compensations already had to be generalised
   because they broke rp8 positions that were right. Simplifying it is safe but unmeasured.
6. **The invariant fuzz holds over seeds 0-10,000** under every configuration (see "Fuzzing"),
   bar the tree check's recorded families; the census baseline holds the rest of the million.
7. **The fuzz triage's leftovers:** self-embeds (out of scope). The `^[[^1]]]` family, where
   Obsidian's renderer and its cache disagree, is projected as the renderer reads it now.
8. **Micromark-era instruments.** `mechanism.mts`, `ablate*.mts`, `legacy-oracle.mts`,
   `pass-owner*.mts`, `pass-order*.mts` and their kin attribute behaviour to micromark passes
   `legacy` no longer runs. Port to `strict` or delete; do not trust their `legacy` output.

## Rules that each cost a session

- **`self.containerState` must be saved and restored** around any container-interrupt probe in a
  micromark construct. Container constructs write into it. Without this: 0 gained / **1,172
  lost**.
- **Verify third-party internals against source before relying on them.** A claim that
  `constructs.flow` holds `content` and `codeIndented` was carried for days, used to justify a
  refusal, and is **false** — stock `flow` holds only `headingAtx`, `thematicBreak`,
  `setextUnderline`, `htmlFlow`, `codeFenced`; `codeIndented` is in `flowInitial`; paragraph is
  the fallback in `initialize/flow.js`.
- **Price predicates on the corpus, not on probes.** Eight oracle-verified probe rows coexisted
  with 84 corpus regressions.
- **Sample on a stride.** Six separate families were misdescribed by inspecting the shortest or
  first members. `strideSample` in `classify.ts` is the only sampler.
- **Zero and 100% are equally suspicious.** `0 diverging documents` came from an id-scheme
  mismatch; `652 of 652 differ` came from one additive root field (`data.lineOffsets`);
  `0 of 57 passes own anything` came from a matcher requiring double-quoted ids and reading only
  stdout, while vitest prints the assertion summary single-quoted. Assert the count you expect
  before using what you extracted.
- **An inert probe looks exactly like a working one.** Verify by identity (`--ids`), not by total.
- **Only a KNOWN-POSITIVE control proves a probe is live.** A negative control passes happily and
  proves nothing. Scripts scraping tool output must capture **both streams** and must not assume
  a quote style.
- **A clean exit can still lose data, so verify an instrument's output by COUNT.**
  `console.log` then `process.exit(0)` discards whatever a pipe has buffered, and one large
  `fs.writeSync` to a pipe comes back partial. Queue through `process.stdout.write` and do not
  exit.
- **Never reimplement an oracle's agreement test without its control.** A restatement without
  `named()` manufactured a plausible, well-shaped family that did not exist.
- **A probe must go through `parseOurs`, not a hand-built processor.** The harness applies
  `applyTextTransform` and the `quartz-default` profile; a locally assembled chain measures a
  pipeline nobody uses.
- **Use the Edit tool, not scripted `python3`/`sed`, on prettier-formatted source.** Silent
  regex misses have cost four edits; nested parens defeat naive patterns.
- **`disable` matches on construct NAME.** A vendored replacement must take a new name or a user
  disabling the stock name silently disables ours too.

## Conventions

- Conventional commit subjects. Bodies carry the **measurement** and a parity delta line.
- Every behaviour change gets a changeset. A provably inert `src/` change gets reverted, not
  shipped as dead code.
- Fix forward; do not rewrite history. The one exception was deliberate: 2.0 replaced the
  micromark-era history on `main` with a single commit on `v1.1.0`, with the old history kept
  under the `archive/*` tags.
- `test/parity/README.md` is the harness's operating manual: how to record, what is compared,
  how to triage. Keep it operational; measurements and refusals belong here. Its 1.x version, a
  12,300-line lab notebook, is under `archive/main-pre-2.0`.
