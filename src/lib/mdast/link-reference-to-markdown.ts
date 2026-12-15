import { defaultHandlers } from "mdast-util-to-markdown";
import { balanceLabel } from "./autolink-literal-to-markdown.js";
import type { Options, State, Info } from "mdast-util-to-markdown";
import type {
  Definition,
  Image,
  ImageReference,
  LinkReference,
  Parents,
} from "mdast";
import { withEscapedAngle } from "./opening-angle.js";
import { decodeString } from "micromark-util-decode-string";
import {
  referenceContent,
  referenceForms,
  spelledLabels,
} from "../spelled-label.js";
import { guardAmpersands, guardEqualsRuns } from "./text-to-markdown.js";

/** A label that is whitespace and nothing else. */
const BLANK = /^[ \t\n]+$/u;

/**
 * Write a whitespace-only shortcut reference as its own label, and delegate the rest.
 *
 * `mdast-util-to-markdown` collapses `[text][reference]` to `[text]` only when the two
 * spell the same thing. `text` arrives through `state.safe` and `reference` through
 * `associationId`, so a label the escaper touches makes them differ and the label gets
 * written twice: `[⏎ ]` over `[⏎ ]: /uri` came out as `[⏎&#x20;][⏎ ]`, a formatter
 * adding text nobody wrote.
 *
 * A whitespace-only label has no escaped spelling that survives a re-parse -- safe()
 * turns the space into `&#x20;` and a leading bracket into `\[`, and either way the
 * reference is gone on the next pass -- so writing it raw is the only faithful option.
 * It is safe precisely because the label holds nothing but whitespace: there is no `]`
 * or `\` in it to lose.
 *
 * Everything else delegates to `defaultHandlers.linkReference`, and that is the point.
 * Three attempts at reproducing upstream's branch inline each cost different cases:
 * collapsing every shortcut broke `link-reference-definitions/194` and `links/550`;
 * writing every label raw broke the same two differently; copying the branch with its
 * `tracker.move` calls broke three. `state.safe`, the tracker and the enter/exit stack
 * are order-sensitive, so the only reliable way to leave upstream's behaviour untouched
 * is to call upstream.
 */
/** Stands in for a spelled label while upstream writes the rest of the reference. */
const LABEL = "\uE00F";

/**
 * A full reference written with its label as the author spelled it, under `legacy`, where
 * remark-parse 8's adapter keeps that spelling (`data.spelledLabel`). The label is decoded, as
 * `mdast-util-from-markdown` reports it, but the identifier comes from the raw text, so writing
 * the decoded label changed the identifier: `[x][&amp;]` came back `[x][&]`, and `[x][^*em\*]`
 * `[x][^*em*]` (about 120 seeds of the million-seed census, under "formatting keeps the
 * tree"). The raw spelling cannot go through `state.safe`, which escaped it again on every pass
 * (`[ref\[]`), so upstream writes a placeholder and the spelling replaces it.
 */
function withSpelledLabel<T extends LinkReference | ImageReference>(
  node: T,
  write: (node: T) => string,
  legacy: boolean,
): string {
  const written = withSpelledLabelOnly(node, write, legacy);
  return node.referenceType === "full" ? written : asSpelled(node, written);
}

/**
 * A shortcut or collapsed reference that upstream wrote in full, written in its own form with the
 * label as the source spelled it (`referenceForms`), where its label and text are what that
 * spelling read as. An edited text or label keeps upstream's full form.
 */
function asSpelled(
  node: LinkReference | ImageReference,
  written: string,
): string {
  const form = referenceForms.get(node);
  if (
    form === undefined ||
    form.label !== node.label ||
    form.content !== referenceContent(node)
  ) {
    return written;
  }
  const opening = node.type === "imageReference" ? "![" : "[";
  const own = `${opening}${form.raw}]${node.referenceType === "collapsed" ? "[]" : ""}`;
  // Only where upstream gave up the form for the full one: a reference it kept is left as it
  // wrote it. Its label there is one of the spellings recorded for it (it may hold `\]`).
  const labels = [
    form.raw,
    node.label,
    spelledLabels.get(node),
    node.data?.spelledLabel,
  ];
  const full = labels.some(
    (label) => typeof label === "string" && written.endsWith(`][${label}]`),
  );
  const kept = !full || written === own;
  return kept ? written : own;
}

function withSpelledLabelOnly<T extends LinkReference | ImageReference>(
  node: T,
  write: (node: T) => string,
  legacy: boolean,
): string {
  // A label with nothing decoded carries no spelling: it is its own. Through upstream its escapes
  // changed the identifier too: `[][` / `=]` came back `[][` / `\=]` (mutant census seeds).
  const spelled =
    node.data?.spelledLabel ??
    spelledLabels.get(node) ??
    (legacy ? (node.label ?? undefined) : undefined);
  if (
    spelled === undefined ||
    decodeString(spelled) !== node.label ||
    // A shortcut or collapsed reference only where `strict` recorded its spelling.
    (node.referenceType !== "full" && !spelledLabels.has(node))
  ) {
    return write(node);
  }
  const written = write({ ...node, label: LABEL });
  if (!written.endsWith(`][${LABEL}]`)) return write(node);
  // Upstream writes a shortcut or collapsed reference in full when its text, written, differs
  // from its label, and then with the decoded label. Where upstream keeps the form, so does
  // this; where the text is written as the label is spelled, it keeps the form too.
  if (node.referenceType !== "full") {
    const plain = write(node);
    const text = written.slice(0, -`][${LABEL}]`.length);
    if (plain === `${text}]` || plain === `${text}][]`) return plain;
    const opening = text.startsWith("![") ? "![" : "[";
    if (text.slice(opening.length) === spelled) {
      return node.referenceType === "collapsed" ? `${text}][]` : `${text}]`;
    }
  }
  return written.replace(LABEL, () => spelled);
}

/**
 * A kept undefined reference (`keepUndefinedReferences`) written as it read, which holds its
 * label as written: through upstream the text is escaped and the label is not, so `[a\`]` came
 * back `[a\`][a`]`, a full reference to another label. A reference nothing defines has only the
 * label's spelling to go by, so the writer must not move it.
 *
 * A label like `!note` opening a quote's first line would make a callout of it (`>` /
 * `> [!note]`, whose blank line goes), where as text it was written `\[!note]`.
 */
function keptReference(
  node: LinkReference | ImageReference,
  parent: Parents | undefined,
  state: State,
): string | undefined {
  const data = node.data;
  if (data?.defined !== false || node.referenceType === "full")
    return undefined;
  const label = data.spelledLabel ?? node.label;
  if (label === undefined || label === null) return undefined;
  const next = parent?.type === "paragraph" ? parent.children[1] : undefined;
  const callout =
    parent?.type === "paragraph" &&
    parent.children[0] === node &&
    state.stack.includes("blockquote") &&
    state.indexStack[state.indexStack.length - 2] === 0 &&
    /^![^\]\n]+$/u.test(label) &&
    (next === undefined ||
      next.type === "break" ||
      (next.type === "text" && /^[+-]?(?:[ \t\n]|$)/u.test(next.value)));
  return (
    (node.type === "imageReference" ? "![" : "[") +
    (callout ? `\\${label}` : label) +
    "]" +
    (node.referenceType === "collapsed" ? "[]" : "")
  );
}

/**
 * A `legacy` shortcut or collapsed reference whose text opens with an escaped `^` keeps its own
 * form. The text writer escapes that `^` (remark-parse 8 reads `[^` as a footnote call), so
 * upstream's text no longer equals its reference and it writes the full form: `[\^1]` over
 * `[\^1]: a` came back `[\^1][^1]`, a footnote call after the text (`pool` census seeds). The
 * reader's identifier is the raw label, `\^1`, which the escaped text spells.
 */
function ownForm(node: LinkReference, written: string): string {
  if (node.referenceType === "full" || !written.startsWith("[\\^")) {
    return written;
  }
  let split = written.lastIndexOf("][");
  while (split > 0 && written[split - 1] === "\\") {
    split = written.lastIndexOf("][", split - 1);
  }
  if (split <= 0 || !written.endsWith("]")) return written;
  const text = written.slice(1, split);
  const identifier = text.replace(/[ \t\r\n]+/gu, " ").toLowerCase();
  if (identifier !== node.identifier) return written;
  return `[${text}]${node.referenceType === "collapsed" ? "[]" : ""}`;
}

/**
 * A `strict` shortcut or collapsed reference whose text the writer escaped keeps its own form,
 * its label written raw. Upstream writes the full form once the escaped text no longer equals
 * the label (`[^a$]` over `[` / `^a$]:a` came back `[^a\$][^a$]`, a full reference), and
 * CommonMark matches labels on their raw spelling, so the escaped text names another label.
 * Only a label of plain text that its raw spelling reads back as: no backslash, reference,
 * bracket or line ending.
 */
function rawForm(node: LinkReference, written: string): string {
  if (node.referenceType === "full") return written;
  const label = node.label;
  if (typeof label !== "string" || /[\\&[\]\r\n]/u.test(label)) return written;
  const only = node.children[0];
  if (
    node.children.length !== 1 ||
    only?.type !== "text" ||
    only.value !== label
  ) {
    return written;
  }
  const form = `[${label}]${node.referenceType === "collapsed" ? "[]" : ""}`;
  return written === form || !written.endsWith(`][${label}]`) ? written : form;
}

/**
 * An image's alt written so remark-parse 8 reads every `&` in it back: it decodes an alt raw, a
 * bare `&` before punctuation after any reference included (`&#x20;` for a line's leading
 * spaces), as that reference, and `\&` too. So such an `&` is written as a reference of its own.
 * The alt ends at the first `]` no backslash escapes: the writer escapes every bracket inside it.
 */
function guardLegacyAlt(written: string): string {
  let end = 2;
  while (end < written.length && written[end] !== "]") {
    end += written[end] === "\\" ? 2 : 1;
  }
  return written.startsWith("![") && end < written.length
    ? `![${guardAmpersands(written.slice(2, end)).replaceAll("\\&", "&#x26;")}${written.slice(end)}`
    : written;
}

export function linkReferenceToMarkdown(
  options: { readonly strict?: boolean } = {},
): Options {
  return {
    handlers: {
      linkReference(
        node: LinkReference,
        parent: Parents | undefined,
        state: State,
        info: Info,
      ) {
        const kept = keptReference(node, parent, state);
        if (kept !== undefined) return kept;
        if (
          node.referenceType === "shortcut" &&
          BLANK.test(node.label ?? node.identifier)
        ) {
          const exit = state.enter("linkReference");
          const label = node.label ?? node.identifier;
          exit();
          return `[${label}]`;
        }
        const written = withSpelledLabel(
          node,
          (own) => defaultHandlers.linkReference(own, parent, state, info),
          !options.strict,
        );
        return balanceLabel(
          node,
          state,
          options.strict ? rawForm(node, written) : ownForm(node, written),
          options.strict,
        );
      },
      // A definition's label as written, under `legacy` (`data.spelledLabel`): written
      // escaped or decoded, `[[]:a` came back `[\[]: a`, another identifier to remark-parse 8.
      definition(
        node: Definition,
        parent: Parents | undefined,
        state: State,
        info: Info,
      ) {
        // A label over lines is its own spelling too: the writer escapes what opens its next
        // line (`[` / `>]:a` came back `[` / `\>]: a`), and both readers match labels on the raw
        // text, so that was another identifier (`pool` census seeds). Not one holding a bracket
        // or a backslash, which the raw text cannot hold as such.
        const multiline =
          node.label !== undefined &&
          node.label !== null &&
          /[\r\n]/u.test(node.label) &&
          !/[[\]\\]/u.test(node.label)
            ? node.label
            : undefined;
        const spelled =
          node.data?.spelledLabel ?? spelledLabels.get(node) ?? multiline;
        const write = (own: Definition) =>
          withEscapedAngle(
            own,
            (angled) => defaultHandlers.definition(angled, parent, state, info),
            !options.strict,
          );
        if (spelled === undefined || decodeString(spelled) !== node.label) {
          return write(node);
        }
        const written = write({ ...node, label: LABEL });
        return written.includes(LABEL)
          ? written.replace(LABEL, () => spelled)
          : write(node);
      },
      image(node: Image, parent: Parents | undefined, state: State, info) {
        let written = withEscapedAngle(
          node,
          (own) => defaultHandlers.image(own, parent, state, info),
          !options.strict,
        );
        // Every `$` in an alt is escaped while `$` math is on, but the writer drops that escape
        // straight before another escaped character, as in text (`textToMarkdown`): an alt ending
        // `$$$$]` came back `\$\$\$$\]`, whose bare `$` paired with one after the image
        // (structure seed 45116). The alt is text, so the escape never changes it.
        if (
          written.startsWith("![") &&
          state.unsafe.some(
            (pattern) =>
              pattern.character === "$" &&
              pattern.inConstruct === "phrasing" &&
              pattern.after === undefined &&
              pattern.before === undefined,
          )
        ) {
          let altEnd = 2;
          while (altEnd < written.length && written[altEnd] !== "]") {
            altEnd += written[altEnd] === "\\" ? 2 : 1;
          }
          const alt = (
            written.slice(2, altEnd).match(/\\[\s\S]|[\s\S]/gu) ?? []
          )
            .map((unit, index, units) =>
              unit === "$" && units[index + 1]?.startsWith("\\") ? "\\$" : unit,
            )
            .join("");
          written = `![${alt}${written.slice(altEnd)}`;
        }
        // And a run of `=`, as in text, where highlights are read: the writer drops the escape on
        // every second `=`, so an alt of `====m===` came back `\====m\===`, whose `==` pairs opened
        // a highlight inside the alt (the nightly invariant sweep, 2026-12-13).
        if (
          written.startsWith("![") &&
          state.unsafe.some(
            (pattern) =>
              pattern.character === "=" && pattern.after === "=[^\\s]",
          )
        ) {
          let altEnd = 2;
          while (altEnd < written.length && written[altEnd] !== "]") {
            altEnd += written[altEnd] === "\\" ? 2 : 1;
          }
          written = `![${guardEqualsRuns(written.slice(2, altEnd))}${written.slice(altEnd)}`;
        }
        // And a `#` that would open a tag, where tags are read: an alt of `![[#t]` was written
        // `!\[\[#t\]]`, whose `#t` read back as a tag inside the brackets and left the alt
        // `![[t]` (strict; the nightly invariant sweep, 2026-12-14). The escape never changes it.
        // `strict` only: remark-parse 8 reads an alt raw, so an escape there would stay.
        if (
          options.strict &&
          written.startsWith("![") &&
          state.unsafe.some(
            (pattern) =>
              pattern.character === "#" &&
              pattern.inConstruct === "phrasing" &&
              pattern.after === "[^\\s]",
          )
        ) {
          let altEnd = 2;
          while (altEnd < written.length && written[altEnd] !== "]") {
            altEnd += written[altEnd] === "\\" ? 2 : 1;
          }
          const alt = (
            written.slice(2, altEnd).match(/\\[\s\S]|[\s\S]/gu) ?? []
          )
            // Only where a tag could start, as the tag writer's own pattern has it: at the alt's
            // start or after whitespace or punctuation, an escape included. After a letter it opens
            // nothing, and in `[[d.pdf#page=3` the escape stayed, the brackets reading back as a
            // wikilink, whose `\#` is literal (census seed 421098).
            .map((unit, index, units) =>
              unit === "#" &&
              /^[^\s#\\]/u.test(units[index + 1] ?? "") &&
              // Not a character reference's `#`, which the writer spells itself (`&#xA;` for a
              // line ending in a heading's alt; census seed 421098).
              units[index - 1] !== "&" &&
              (index === 0 ||
                /^(?:\\|[\s!-/:-@[-`{-~])/u.test(units[index - 1]!))
                ? "\\#"
                : unit,
            )
            .join("");
          written = `![${alt}${written.slice(altEnd)}`;
        }
        if (options.strict) return written;
        // An alt text is text to remark-parse 8 too, so a bare `&` before punctuation after a
        // reference the writer made there (`&#x20;` for a line's leading spaces) read as that
        // reference: `![[i` / `··<u>%%[^&amp;]%%…](u)` lost its `&` to a space (`all-off`). As a
        // reference, since remark-parse 8 decodes an alt raw and `\&` read as the space too.
        // The alt ends at the first `]` no backslash escapes: the writer escapes every bracket
        // inside it.
        return guardLegacyAlt(written);
      },
      imageReference(
        node: ImageReference,
        parent: Parents | undefined,
        state: State,
        info: Info,
      ) {
        const kept = keptReference(node, parent, state);
        if (kept !== undefined) return kept;
        const written = withSpelledLabel(
          node,
          (own) => defaultHandlers.imageReference(own, parent, state, info),
          !options.strict,
        );
        // A reference's alt as an inline image's: ` ![[!` / ` ^[]` / ` &[[]]]][1]` lost its `&` to
        // the `&#x20;` opening its line (`legacy`; the nightly invariants, seed 73234980).
        return options.strict ? written : guardLegacyAlt(written);
      },
    },
  };
}
