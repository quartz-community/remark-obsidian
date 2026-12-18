import { defaultHandlers } from "mdast-util-to-markdown";
import {
  balanceBrackets,
  WIKILINK_CLOSE,
  WIKILINK_OPEN,
} from "./inline-footnote-to-markdown.js";
import { legacyDefaults, parseLegacy8 } from "../../rp8/adapt.js";
import { parentOf } from "./attention-to-markdown.js";
import { withEscapedAngle } from "./opening-angle.js";
import type { Handle, Options, State } from "mdast-util-to-markdown";
import type { Link, LinkReference, Node, Parents, Text } from "mdast";

const MAILTO = "mailto:";

/** `atext` from RFC 5322, which CommonMark adopts for an email autolink's local part. */
const LOCAL = new Set(
  "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.!#$%&'*+/=?^_`{|}~-",
);

const isAlphanumeric = (character: string): boolean =>
  (character >= "a" && character <= "z") ||
  (character >= "A" && character <= "Z") ||
  (character >= "0" && character <= "9");

/**
 * Whether CommonMark's own email-autolink grammar accepts this address.
 *
 * Written as a scan rather than a pattern because the grammar is three nested
 * repetitions -- labels within a domain, characters within a label -- and that shape
 * is a nested quantifier the ReDoS lint rejects outright.
 *
 * The asymmetry this exists to detect: the local part admits `_`, and a domain label
 * does not. GFM's literal-email state machine accepts `_` in the domain too, so
 * `a@b_c.com` is a link to GFM and not an address CommonMark would ever autolink.
 */
function isCommonMarkEmail(value: string): boolean {
  const at = value.lastIndexOf("@");
  if (at < 1 || at === value.length - 1) return false;

  for (const character of value.slice(0, at)) {
    if (!LOCAL.has(character)) return false;
  }

  for (const label of value.slice(at + 1).split(".")) {
    if (label.length === 0 || label.length > 63) return false;
    if (!isAlphanumeric(label[0] ?? "")) return false;
    if (!isAlphanumeric(label[label.length - 1] ?? "")) return false;
    for (const character of label) {
      if (!isAlphanumeric(character) && character !== "-") return false;
    }
  }

  return true;
}

/**
 * Whether GFM's literal-email state machine would match this address.
 *
 * Deliberately a separate test from CommonMark's rather than a tweak of it, because
 * the two grammars differ in both directions and only the overlap is safe to write
 * bare. GFM's domain admits `_` and `-` anywhere, needs a dot, and stops at trailing
 * punctuation -- so `a@b_c.com` and `a@b-.com` are links to GFM and addresses
 * CommonMark would never autolink.
 */
/**
 * Whether micromark's email tokenizer takes a domain prefix: it reads up to the first dot not
 * followed by a letter or digit, and keeps what it read when that holds a dot and ends in a
 * letter.
 */
function tokenizerTakesPrefix(domain: string): boolean {
  const prefix = tokenizerPrefix(domain);
  return prefix.includes(".") && /[a-z]$/iu.test(prefix);
}

/** What of `domain` micromark's email tokenizer reads: up to its first dot not followed by a letter or digit. */
function tokenizerPrefix(domain: string): string {
  for (let index = 0; index < domain.length; index++) {
    if (domain[index] === "." && !isAlphanumeric(domain[index + 1] ?? "")) {
      return domain.slice(0, index);
    }
  }
  return domain;
}

function isGfmLiteralEmail(value: string, strict = false): boolean {
  const at = value.lastIndexOf("@");
  if (at < 1 || at === value.length - 1) return false;

  // Its local part is letters, digits and `+-._` (`emailAtext`), narrower than `atext`: bare,
  // `$@a.a_a` was no link (mutant census seeds).
  for (const character of value.slice(0, at)) {
    if (!isAlphanumeric(character) && !"+-._".includes(character)) {
      return false;
    }
  }

  // micromark's `emailDomain` (`micromark-extension-gfm-autolink-literal`, `syntax.js`): letters,
  // digits, `-` and `_`, and dots each followed by a letter or digit -- a leading one too, so
  // `a@.a` is a link, which written `<a@.a>` was not (CommonMark's labels are never empty) and
  // grew a pair of angles every format (47 mutant census seeds). It needs a dot and ends in a
  // LETTER. `strict` only: remark-parse 8 reads `<a@.a>` as a link, and bare, a closing `*`
  // before it encodes the address's first letter (`*]*&#x61;@.a`, 79 mutant census seeds).
  const domain = value.slice(at + 1);
  // Under `strict` a second reader finds emails too: `mdast-util-gfm-autolink-literal`'s
  // `findEmail` runs a pattern over every text, whose domain admits `_` after a dot. So
  // `a@a._a` is a link there that micromark's tokenizer declined, and written `<a@a._a>` it
  // was text inside angles, a pair more every format (5,078 `pool` census seeds).
  if (
    strict &&
    /^[-.\w+]+$/u.test(value.slice(0, at)) &&
    /^[-\w]+(?:\.[-\w]+)+$/u.test(domain) &&
    !/[-\d_]$/u.test(domain) &&
    // ...where the tokenizer declines it, since it runs first and the pattern never sees its
    // links: `+@a.a._a` written bare is the tokenizer's `+@a.a` and a text `._a`.
    !tokenizerTakesPrefix(domain)
  ) {
    return true;
  }
  if (!domain.includes(".")) return false;
  if (!strict && domain.startsWith(".")) return false;
  if (
    !(strict ? /[a-z]/iu : /[a-z\d]/iu).test(domain[domain.length - 1] ?? "")
  ) {
    return false;
  }

  for (let index = 0; index < domain.length; index++) {
    const character = domain[index]!;
    if (character === ".") {
      if (!isAlphanumeric(domain[index + 1] ?? "")) return false;
    } else if (
      !isAlphanumeric(character) &&
      character !== "-" &&
      character !== "_"
    ) {
      return false;
    }
  }

  return true;
}

/**
 * A web address GFM's literal reads back whole, written bare: `https://` or `http://`, a domain
 * of letters, digits and `-`, with or without a dot (GFM's protocol literal takes `http://m`; in
 * angles, after a tag, `# #/b*http://m*` lost the tag's last letter, the nightly sharded sweep,
 * seed 9039699), opening with a letter or digit (GFM's literal
 * takes no punctuation straight after `//`, so `http://-.a` is text), then a path of characters
 * no Obsidian or CommonMark construct starts at, ending in a letter, a digit or `/`, so GFM trims
 * nothing off it. Conservative on purpose: anything else keeps `<...>`.
 * A `*` inside the path too, which the literal takes before attention can pair it: after a tag,
 * `#a*https://e.test/p**em*` came back `#&#x61;*<https://e.test/p**em>*`, a tag lost (the
 * nightly invariants, seed 50543108).
 */
const BARE_URL =
  /^https?:\/\/[a-z\d][a-z\d-]*(?:\.[a-z\d-]+)*(?:\/[\w\-./?#+:@=*]*)?$/iu;

const isAttention = (node: Node | undefined): boolean =>
  node?.type === "emphasis" ||
  node?.type === "strong" ||
  node?.type === "delete";

const siblingsOf = (node: Node): Node[] =>
  (parentOf.get(node) as { children?: Node[] } | undefined)?.children ?? [];

/** Whether `node` is the last phrasing of its block, through the wrappers closing round it. */
function endsBlock(node: Node): boolean {
  let at = node;
  for (;;) {
    const siblings = siblingsOf(at);
    if (siblings[siblings.length - 1] !== at) return false;
    const parent = parentOf.get(at);
    if (
      !isAttention(parent) &&
      parent?.type !== "highlight" &&
      parent?.type !== "link"
    ) {
      return true;
    }
    at = parent!;
  }
}

/**
 * Whether `link`, a literal web address, opens attention and ends a line or a word, so that
 * written bare it re-parses to itself (`strict` only). `mdast-util-to-markdown` writes it
 * `<https://...>`, and attention whose content opens with that `<` needs a punctuation or a
 * space before its marker (CommonMark's flanking rule), so the writer encodes the character
 * before it. After a tag that character is the tag's own: `#tag*https://e.test/p*` came back
 * `#ta&#x67;*<https://e.test/p>*`, a tag named `ta`. Bare, the content opens with `h`.
 *
 * GFM's literal starts after a `*`, `_` or `~` and trims those off its end, so the closers
 * round it are safe; what follows them must be a line's end or whitespace, after any of the
 * punctuation GFM trims off a literal's end.
 */
function opensAttentionBare(link: Link, text: string): boolean {
  if (link.url !== text || !BARE_URL.test(text) || text.includes("==")) {
    return false;
  }
  const end = text.at(-1)!;
  if (!/[a-z\d/]/iu.test(end)) return false;
  // Never inside a link's text, where GFM forms no literal: `[*<https://e.test>*, l](u)` came back
  // `[*https://e.test*, l](u)`, emphasis of text (the nightly invariants, seed 11489260).
  for (let up = parentOf.get(link); up; up = parentOf.get(up)) {
    if (up.type === "link" || up.type === "linkReference") return false;
  }
  // Opens attention: the first child at every level up to the outermost.
  let node: Node = link;
  let opens = false;
  for (;;) {
    const parent = parentOf.get(node);
    if (!isAttention(parent) || siblingsOf(node)[0] !== node) break;
    opens = true;
    node = parent!;
  }
  if (!opens) return false;
  // Whether a tag ends straight before the attention: only there does the encoded flanking
  // character become the tag's own, which the `](` case below exists for.
  const outer = siblingsOf(node);
  const afterTag = outer[outer.indexOf(node) - 1]?.type === "tag";
  // Then ends a word: closers only, up to whitespace or the end of the block.
  node = link;
  for (;;) {
    const siblings = siblingsOf(node);
    const next = siblings[siblings.indexOf(node) + 1];
    if (next) {
      if (next.type === "break") return true;
      // Strikethrough straight after, after a tag: the tree holds the address ending before the
      // closer only where the line opened a `[` before it, which stops GFM's literal there, so
      // the bare spelling is the one the note was read from. In angles the encoder spent the
      // tag's last letter (`[ #tag*https://e.test/p*~~del~~`; the nightly invariants, seed
      // 27623286).
      if (next.type === "delete") return afterTag;
      // Inline HTML straight after: its `<` ends GFM's literal (`*https://e.test/p*<br>` holds the
      // link alone), so the address stays bare. In angles a setext heading's `#tag` lost its last
      // letter (`#tag*https://e.test/p*<br>` / `---`; the nightly sharded sweep, seed 81533453).
      if (next.type === "html") return true;
      if (next.type !== "text") return false;
      // Punctuation GFM trims off a literal's end, then a word's end. Adjacent texts are one
      // run to the writer: a removed comment leaves `·` and `⏎>` side by side.
      let last: Node = next;
      let run = (next as Text).value;
      for (
        let after = siblings[siblings.indexOf(next) + 1];
        after?.type === "text";
        after = siblings[siblings.indexOf(after) + 1]
      ) {
        run += (after as Text).value;
        last = after;
      }
      const rest = run.replace(/^[.,:;!?]+/u, "");
      // `](` ends a literal too, which `]` or `(` alone do not: `**https://e.test/p**](x` holds the
      // link `https://e.test/p` (strict). The writer escapes that `(`, which joins the literal, and
      // checked writing drops the escape again; in angles, after a tag, the encoded flanking
      // character was the tag's own (`#t**<https://e.test/p>**` lost its tag; the nightly
      // invariants, seed 11495568).
      if (rest.startsWith("](")) return afterTag;
      // Whitespace ending the block or its line is written as a reference, which ends no
      // literal: a paragraph's last space is `&#x20;` (`**<http://e.a>**.·` came back
      // `**http://e.a**.&#x20;`, one literal through `&#x20`), and so is a space before a line
      // ending (`*<http://e.a>*·` / `>` with comments removed, structure seed 60621).
      if (rest !== "") {
        // Any Unicode whitespace ends GFM's literal (micromark's `unicodeWhitespace`), and one
        // other than a space or tab is written as itself, never as a reference: before a no-break
        // space, `#a/b*https://e.test/p*` came back `#a/&#x62;*<https://e.test/p>*` (the nightly
        // sharded sweep, seeds 53498782 and 87418063).
        if (/^[^\S \t\r\n]/u.test(rest)) return true;
        if (!/^[ \t\n]/u.test(rest)) return false;
        if (/^[ \t]+[\r\n]/u.test(rest)) return false;
        // Only spaces, tabs and line endings are encoded at a block's end: anything else after the
        // first space keeps it raw, a no-break space included (`#a/b*https://e.test/p*` + space,
        // U+00A0, space at a table cell's end; the nightly sharded sweep, seed 23476866).
        return /[^ \t\r\n]/u.test(rest) || !endsBlock(last);
      }
      node = next;
      continue;
    }
    const parent = parentOf.get(node);
    if (isAttention(parent)) {
      node = parent!;
      continue;
    }
    // A callout's title line too: written in angles, `> [!note] #a*https://e.test/p*` came back
    // `#&#x61;*<https://e.test/p>*`, the encoder spending the tag's last letter (the nightly
    // invariant sweep, 2026-12-13).
    return (
      parent?.type === "paragraph" ||
      parent?.type === "heading" ||
      parent?.type === "tableCell" ||
      (parent?.type as string | undefined) === "calloutTitle"
    );
  }
}

/**
 * The link remark-parse 8's `autoLink` reader (`src/rp8/vendor/remark-parse/tokenize/auto-link.ts`)
 * makes of `written`, when it reads all of it as one: `<`, a run up to `@` or `:` with a `/` two
 * on, then a run up to `>`. An address with `@` that does not open with `mailto:` gains it in the
 * URL; one that does loses it from the text. An `&` is decoded in both, so it is refused here.
 */
export function rp8AutoLink(
  written: string,
): { url: string; text: string } | undefined {
  if (!written.startsWith("<") || !written.endsWith(">")) return undefined;
  const inner = written.slice(1, -1);
  // An `&` that could start a reference is decoded, in the text and sometimes the URL
  // (`<a@&amp;>`); one before anything else stays raw (`<#@&>`, mutant census seeds).
  if (/&[#\da-z]/iu.test(inner) || /[\s>]/u.test(inner)) return undefined;
  let index = 0;
  while (
    index < inner.length &&
    inner[index] !== "@" &&
    !(inner[index] === ":" && inner[index + 1] === "/")
  ) {
    index++;
  }
  if (index === 0 || index === inner.length) return undefined;
  const at = inner[index] === "@";
  // The reader steps past `:` and requires a `/` one further on, then takes it.
  if (!at && inner[index + 2] !== "/") return undefined;
  const restFrom = at ? index + 1 : index + 2;
  if (restFrom >= inner.length) return undefined;
  if (!at) {
    return { url: inner, text: inner };
  }
  return inner.slice(0, MAILTO.length).toLowerCase() === MAILTO
    ? { url: inner, text: inner.slice(MAILTO.length) }
    : { url: MAILTO + inner, text: inner };
}

/**
 * How `legacy` writes a link as `<...>`, or `undefined` to leave it to the default handler.
 * `mdast-util-to-markdown` offers the shorthand by CommonMark's rules, which are not
 * remark-parse 8's: `<mailto:@a>` (text `@a`) came back `<@a>`, which reads as text, and
 * `<<://>` came back `[<://](<://)`, an unclosed angle destination (about 1,040 mutant census
 * seeds). So the text in angles is written where the reader makes this link of it, and
 * otherwise the destination, which the reader turns into the same text by stripping `mailto:`.
 */
function rp8AutoLinkSpelling(node: Link, text: string): string | undefined {
  const same = (read: { url: string; text: string } | undefined) =>
    read !== undefined && read.url === node.url && read.text === text;
  const short = `<${text}>`;
  const long = `<${node.url}>`;
  // `<?` and `<!` open an HTML block at a line's start, which interrupts a paragraph there
  // (`[^1]:1. $$$$^$$` / `<mailto:?@.>` came back with `<?@.>` an HTML block, mutant seed
  // 773805): the destination first, where it reads as this link too.
  if (/^<[?!]/u.test(short) && same(rp8AutoLink(long))) return long;
  if (same(rp8AutoLink(short))) return short;
  if (same(rp8AutoLink(long))) return long;
  // An `&` the simulation declines, since it may start a reference: the reader itself decides
  // (`<#@&a>` holds `#@&a`, `&a` naming nothing; mutant census seeds).
  if (text.includes("&") || node.url.includes("&")) {
    for (const candidate of [short, long]) {
      const paragraph = parseLegacy8(candidate, legacyDefaults).children[0];
      const only =
        paragraph?.type === "paragraph" && paragraph.children.length === 1
          ? paragraph.children[0]
          : undefined;
      if (
        only?.type === "link" &&
        only.url === node.url &&
        only.children.length === 1 &&
        only.children[0]?.type === "text" &&
        only.children[0].value === text
      ) {
        return candidate;
      }
    }
  }
  return undefined;
}

/** The single text child of a link, when that is all it has. */
function soleText(node: Link): string | undefined {
  if (node.children.length !== 1) return undefined;
  const only = node.children[0];
  return only?.type === "text" ? only.value : undefined;
}

/**
 * A GFM autolink literal is written back as it was written, not wrapped in angles.
 *
 * `mdast-util-to-markdown` offers `<...>` shorthand whenever a link's text equals its
 * destination, checking the scheme but never whether CommonMark would actually
 * autolink that address (`format-link-as-autolink.js`). For an email whose domain
 * holds an underscore it will not: CommonMark's domain labels exclude `_` while GFM's
 * literal accepts it. So `write a@b_c.com now` is written `write <a@b_c.com> now`, and
 * re-parsing that is *not* an autolink -- the CommonMark attempt fails, GFM's literal
 * matches the address inside the angles, and the angles are left as text. Serialise
 * again and they are written around the link a second time:
 *
 *     write a@b_c.com now        source
 *     write <a@b_c.com> now      once
 *     write <<a@b_c.com>> now    twice
 *
 * Two characters per pass, without bound. Confirmed upstream behaviour at
 * `mdast-util-to-markdown@2.2.0`, which is current; it is unreported, and the fix
 * belongs in `formatLinkAsAutolink` validating a `mailto:` target against the
 * email-autolink grammar before offering the shorthand.
 *
 * Writing the address bare is the lossless repair rather than merely a converging one.
 * An address CommonMark rejects cannot have reached the tree through `<...>` in the
 * first place -- that would not have parsed as a link at all -- so the source held a
 * bare literal, and a bare literal is what re-parses to the identical node. The
 * alternative the ecosystem suggests, `[a@b_c.com](mailto:a@b_c.com)`, converges too
 * and rewrites the author's line into a resource link it never contained.
 *
 * Returned as a literal string deliberately. A handler's return value is appended
 * without passing through `state.safe`, which is the ecosystem's supported way to emit
 * content that must not be escaped -- `mdast-util-frontmatter`,
 * `mdast-util-math` and `mdast-util-mdx-expression` all do exactly this. `unsafe`
 * cannot express it: `configure` only ever appends entries, so an existing escape can
 * never be relaxed, and `state.safe` applies a backslash pass that no pattern governs.
 *
 * The bare form is only safe while the address cannot need escaping, so the local part
 * is checked against `atext` and the domain against its label rules; anything else
 * delegates to the default handler untouched.
 */
export function autolinkLiteralToMarkdown(
  options: { readonly strict?: boolean } = {},
): Options {
  return {
    handlers: {
      link(node: Link, parent: Parents | undefined, state: State, info) {
        const text = soleText(node);
        // `strict`: an address whose local part opens with punctuation was read from behind an
        // escape, which kept micromark's tokenizer off it and left it to the pattern over the
        // decoded text (`findEmail`). Bare, the tokenizer takes it first: `\+@a.a._a` came back
        // `+@a.a` and a text `._a`, and `\+@a.e_a#a` a link and a tag, a link's end being where
        // a tag may start (about 15 census examples). Escaped where either would happen.
        if (
          options.strict &&
          text !== undefined &&
          !node.title &&
          node.url === MAILTO + text
        ) {
          const at = text.lastIndexOf("@");
          const domain = text.slice(at + 1);
          const siblings = parent?.children ?? [];
          const next = siblings[siblings.indexOf(node as never) + 1];
          if (
            /^[-.\w+]+$/u.test(text.slice(0, at)) &&
            /^[-\w]+(?:\.[-\w]+)+$/u.test(domain) &&
            !/[-\d_]$/u.test(domain) &&
            tokenizerTakesPrefix(domain) &&
            (domain !== tokenizerPrefix(domain) ||
              (next?.type === "text" && next.value.startsWith("#")))
          ) {
            // A local part opening with a letter or digit was read from behind an escaped
            // `@` (`a\@a.e._a`), and keeps it: in angles or bare the tokenizer took `a@a.e`
            // (census examples).
            return /^[+\-._]/u.test(text)
              ? `\\${text}`
              : `${text.slice(0, at)}\\@${domain}`;
          }
        }
        // Matched by GFM and rejected by CommonMark is the exact condition. It means
        // the source held a bare literal, since `<...>` would not have parsed as a
        // link, so the bare form re-parses to this very node. Anything outside that
        // overlap is left to the default handler.
        if (
          text !== undefined &&
          !node.title &&
          node.url === MAILTO + text &&
          !isCommonMarkEmail(text) &&
          isGfmLiteralEmail(text, options.strict)
        ) {
          // `legacy` reads it in angles too, where what follows cannot join it: bare, `a@_.a`
          // before `-` was no literal at all (mutant census seeds).
          const angled = options.strict
            ? undefined
            : rp8AutoLinkSpelling(node, text);
          // Not after a backslash the text before left bare, which would escape the `<`: the
          // peek, given no `after`, saw the bare spelling (`\o@_.a>` came back `\<o@_.a>>`,
          // `pool` census seeds). Bare is how the source had it.
          let escapes = 0;
          while (info.before[info.before.length - 1 - escapes] === "\\") {
            escapes += 1;
          }
          // Nor where the text before ends in a character the address could take: bare,
          // `\++@_.a` came back `++@_.a`, one address (`legacy` census examples).
          return angled !== undefined &&
            (/^[^\s]/u.test(info.after) || /[\w+.-]$/u.test(info.before)) &&
            escapes % 2 === 0
            ? angled
            : text;
        }
        if (
          options.strict &&
          text !== undefined &&
          !node.title &&
          opensAttentionBare(node, text)
        ) {
          return text;
        }
        // A URI autolink, written as micromark reads one. The default handler percent-encodes
        // what the surrounding construct makes unsafe, so inside link text `<aa:]>` came back
        // `<aa:%5D>`, and its scheme pattern takes no digit, so `<a1:>` came back `[a1:](a1:)`,
        // a link nested in link text (mutant census seeds). Inside angles nothing needs escaping.
        if (
          options.strict &&
          text !== undefined &&
          !node.title &&
          node.url === text &&
          /^[a-z][\d+.a-z-]{1,31}:[^\0- <>]*$/iu.test(text)
        ) {
          return `<${text}>`;
        }
        if (!options.strict && text !== undefined && !node.title) {
          const spelled = rp8AutoLinkSpelling(node, text);
          if (spelled !== undefined) return spelled;
        }
        const written = withEscapedAngle(
          node,
          (own) => (defaultHandlers.link as Handle)(own, parent, state, info),
          !options.strict,
        );
        return balanceLabel(node, state, written, options.strict);
      },
    },
  };
}

/**
 * The link text with its raw brackets balanced. remark-parse 8 finds the text's end by counting
 * raw brackets and stepping over escaped ones, and CommonMark requires raw brackets in link text
 * to balance, so under both presets a text the writer unbalanced lost its link. The writer
 * escapes brackets in text but not the ones a wikilink or a footnote label writes:
 * `[[[[target]]](link](u)` came back as `[[[[target]]\](link](u)` (legacy) and `[[^[[]]]](u)` as
 * `[[^[[]\]\]](u)` (strict with bare references), whose text never closes (found by
 * `fuzz/invariant-sweep.ts` and the million-seed census). A reference's text is the same
 * (`[[![[]]]][^x]`). The text is written again on its own, as the default handler writes it, to
 * find it in the output.
 */
export function balanceLabel(
  node: Link | LinkReference,
  state: State,
  written: string,
  strict = false,
): string {
  if (!written.startsWith("[")) return written;
  // Under `strict`, only text made of text and footnote references, as in `[[^[[]]]](u)`, where
  // an undefined call is brackets to micromark's link scan. A formula, a comment, a wikilink or
  // a link inside is one construct to it, whose brackets do not count: balanced as raw text,
  // `[^1 … [[[a#^blk]]](u)` and `[$$[^1\]$$](u)` lost their link (fuzz seed 46 and 104 seeds of
  // a fourth census).
  if (
    strict &&
    node.children.some(
      (child) => child.type !== "text" && child.type !== "footnoteReference",
    )
  ) {
    return written;
  }
  const exitLink = state.enter(node.type);
  const exitLabel = state.enter("label");
  // A wikilink's own brackets go out as placeholders here, counted by the balancing but never
  // rewritten, as inside an inline footnote (`wikilink-to-markdown.ts`).
  const exitBalanced = state.enter("balancedLabel" as never);
  const label = state.containerPhrasing(node, {
    before: "[",
    after: "]",
    now: { line: 1, column: 1 },
    lineShift: 0,
  });
  exitBalanced();
  exitLabel();
  exitLink();
  const plain = label
    .replaceAll(WIKILINK_OPEN, "[")
    .replaceAll(WIKILINK_CLOSE, "]");
  if (!written.startsWith(`[${plain}]`)) return written;
  // remark-parse 8 counts the brackets inside a code span too: `[`]`](u)` is no link, and
  // `[`[[]`]]()` holds the code and `]` (mutant census seeds). Under `strict` code never gets here.
  const balanced = balanceBrackets(label, !strict);
  // Inside an inline footnote the note puts the placeholders back, after its own balancing.
  const restored = state.stack.includes("inlineFootnote" as never)
    ? balanced
    : balanced.replaceAll(WIKILINK_OPEN, "[").replaceAll(WIKILINK_CLOSE, "]");
  return `[${restored}${written.slice(plain.length + 1)}`;
}
