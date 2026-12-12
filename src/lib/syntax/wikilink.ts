import type {
  Code,
  Construct,
  Effects,
  Extension,
  State,
  TokenizeContext,
} from "micromark-util-types";
import { codes } from "micromark-util-symbol";

const EXCLAMATION = 33;
const HASH = 35;
const LEFT_BRACKET = 91;
const BACKSLASH = 92;
const RIGHT_BRACKET = 93;
const PIPE = 124;

function isLineEnding(code: Code): boolean {
  return (
    code === codes.lineFeed ||
    code === codes.carriageReturn ||
    code === codes.carriageReturnLineFeed ||
    // U+2028 and U+2029, which Obsidian also reads as ending a wikilink (found by
    // `fuzz/charclass-sweep.ts`); micromark does not count them as line endings.
    code === 0x2028 ||
    code === 0x2029
  );
}

/**
 * Lookahead for `]]`, so a single `]` can stay in the path.
 *
 * Only a doubled bracket closes a wikilink, and Obsidian reads a lone one as part
 * of the target: `[[[](u)]]` links to `[](u)`. Consuming the first `]` as a marker
 * and rejecting when the second is missing made the whole wikilink fail, and
 * CommonMark's link construct then claimed `[](u)` instead -- so we reported a link
 * to `u` where Obsidian reports a wikilink.
 *
 * It has to be a `check`: the decision needs the character *after* the bracket, and
 * by the time a tokenizer has seen it the bracket is already consumed. `check`
 * rewinds, so both branches resume on the `]` itself.
 */
const closerAhead: Construct = {
  partial: true,
  tokenize(effects: Effects, ok: State, nok: State): State {
    return first;

    function first(code: Code): State | undefined {
      if (code !== RIGHT_BRACKET) return nok(code);
      effects.enter("wikilinkCloserCheck");
      effects.consume(code);
      return second;
    }

    function second(code: Code): State | undefined {
      if (code !== RIGHT_BRACKET) return nok(code);
      effects.consume(code);
      effects.exit("wikilinkCloserCheck");
      return ok(code);
    }
  },
};

export function wikilinkSyntax(): Extension {
  return {
    text: {
      [LEFT_BRACKET]: { name: "wikilink", tokenize },
      [EXCLAMATION]: { name: "wikilink", tokenize },
    },
  };
}

function tokenize(
  this: TokenizeContext,
  effects: Effects,
  ok: State,
  nok: State,
): State {
  let hasPath = false;
  let pathChars = 0;
  // A body opening with `|` holds no alias: every `|` in it is an ordinary character, while a
  // `#` still opens the heading, which then runs to the closer. `[[||b]]` links to `||b` and
  // `[[|a#b|c]]` to `|a` under `b|c` (recorded, 1.15.0; the nightly `pool` sweep, 2026-12-12).
  let pipeLed = false;
  let hasHeading = false;
  let hasAlias = false;

  return start;

  function start(code: Code): State | undefined {
    if (code === EXCLAMATION) {
      effects.enter("wikilink");
      effects.enter("wikilinkEmbedMarker");
      effects.consume(code);
      effects.exit("wikilinkEmbedMarker");
      return openFirst;
    }

    if (code === LEFT_BRACKET) {
      effects.enter("wikilink");
      return openFirst(code);
    }

    return nok(code);
  }

  function openFirst(code: Code): State | undefined {
    if (code !== LEFT_BRACKET) return nok(code);
    effects.enter("wikilinkMarker");
    effects.consume(code);
    return openSecond;
  }

  function openSecond(code: Code): State | undefined {
    if (code !== LEFT_BRACKET) return nok(code);
    effects.consume(code);
    effects.exit("wikilinkMarker");
    return pathStart;
  }

  function pathStart(code: Code): State | undefined {
    if (code === HASH) return headingMarker(code);
    if (code === null || isLineEnding(code)) return nok(code);
    effects.enter("wikilinkPath");
    hasPath = true;
    // A leading `|` is a path character, not an alias separator: `[[|b]]` is a
    // link whose target is `|b`. Obsidian only splits where the split leaves a
    // target behind, and declining here made the whole construct fail instead.
    if (code === PIPE) {
      pipeLed = true;
      pathChars++;
      effects.consume(code);
      return path;
    }
    return path(code);
  }

  function path(code: Code): State | undefined {
    if (code === BACKSLASH) {
      pathChars++;
      effects.consume(code);
      return pathEscape;
    }

    // A single `[` is a legal target character but `[[` is not, so `[[[[x]]` has a
    // path of `[x` and `![[![[x]]]]` resolves the inner embed. Rejecting here lets
    // micromark retry one position along until the path is clean.
    if (code === LEFT_BRACKET) {
      pathChars++;
      effects.consume(code);
      return pathBracket;
    }

    if (code === HASH) {
      effects.exit("wikilinkPath");
      return headingMarker(code);
    }

    if (code === PIPE && !pipeLed) {
      effects.exit("wikilinkPath");
      return aliasMarker(code);
    }

    if (code === RIGHT_BRACKET) {
      return effects.check(closerAhead, pathCloses, pathLiteralBracket)(code);
    }

    if (code === null || isLineEnding(code)) return nok(code);

    pathChars++;
    effects.consume(code);
    return path;
  }

  /**
   * An empty target is not a link, so a `]]` reached with nothing consumed does not
   * close -- the bracket becomes content and the scan goes on. That is what makes
   * `[[]]]` a link to `]`: the first bracket is taken in, and the second and third
   * then close it. `[[]]` still rejects, because the scan runs out of line with no
   * closer left. `[[ ]]` is unaffected and stays a link with an empty path, since a
   * space is a character.
   */
  function pathCloses(code: Code): State | undefined {
    if (pathChars === 0) return pathLiteralBracket(code);
    effects.exit("wikilinkPath");
    return closeFirst(code);
  }

  /** A lone `]` belongs to the target, so it stays in the path. */
  function pathLiteralBracket(code: Code): State | undefined {
    pathChars++;
    effects.consume(code);
    return path;
  }

  function pathBracket(code: Code): State | undefined {
    if (code === LEFT_BRACKET) return nok(code);
    return path(code);
  }

  function pathEscape(code: Code): State | undefined {
    if (code === PIPE && !pipeLed) {
      effects.exit("wikilinkPath");
      return aliasMarker(code);
    }
    // Obsidian does not let a backslash escape the closer, so `[[target\]]` is a
    // link to `target\` rather than literal text. The escape is already ignored
    // for `|` just above; this keeps `]` consistent with it and with the app. A
    // `]` that no second one follows is content, as anywhere in the path:
    // `[[a\]b]]` links to `a\]b` (recorded live, 1.15.0). Closing on it rejected
    // the link.
    if (code === RIGHT_BRACKET) return path(code);
    // Nor the fragment separator: `[[a\#b]]` is a link whose target is `a\` and
    // whose heading is `b`, so the backslash stays in the target and the `#`
    // splits anyway. Same rule as `|` and `]` above -- inside a wikilink a
    // backslash is an ordinary character, never an escape.
    if (code === HASH) {
      effects.exit("wikilinkPath");
      return headingMarker(code);
    }
    if (code === null || isLineEnding(code)) return nok(code);
    // A `[` after the backslash is still a `[`, so `[[\[[a|b]]]]` holds a doubled
    // bracket in its target and cancels exactly as `[[[[a|b]]]]` does -- Obsidian
    // reports no link there and shows the whole run as text. Consuming it here
    // instead let the backslash smuggle the bracket past `pathBracket`.
    if (code === LEFT_BRACKET) {
      pathChars++;
      effects.consume(code);
      return pathBracket;
    }
    effects.consume(code);
    return path;
  }

  function headingMarker(code: Code): State | undefined {
    if (code !== HASH) return nok(code);
    effects.enter("wikilinkHeadingMarker");
    effects.consume(code);
    effects.exit("wikilinkHeadingMarker");
    return headingStart;
  }

  function headingStart(code: Code): State | undefined {
    if (code === null || isLineEnding(code)) return nok(code);

    // Allow empty heading: [[page#]] or [[page#|alias]]
    if (code === RIGHT_BRACKET) {
      hasHeading = true;
      return closeFirst(code);
    }
    if (code === PIPE && !pipeLed) {
      hasHeading = true;
      return aliasMarker(code);
    }

    effects.enter("wikilinkHeading");
    hasHeading = true;
    return heading(code);
  }

  function heading(code: Code): State | undefined {
    if (code === BACKSLASH) {
      effects.consume(code);
      return headingEscape;
    }

    if (code === PIPE && !pipeLed) {
      effects.exit("wikilinkHeading");
      return aliasMarker(code);
    }

    // A lone `]` belongs to the fragment, exactly as it does to the path.
    // `[[a#^blk](target]]` indexes `a#^blk](target`, so the run continues to the
    // `]]`; going straight to `closeFirst` here ended the fragment on the first
    // bracket and then failed for want of a second. `path` has had the rewindable
    // check since the start and this is the same one -- the two scans had drifted.
    if (code === RIGHT_BRACKET) {
      return effects.check(
        closerAhead,
        headingCloses,
        headingLiteralBracket,
      )(code);
    }

    // A `[[` inside the fragment abandons the opener, exactly as it does inside the
    // path. The two scans had drifted apart: `path` routes a bracket through
    // `pathBracket` and rejects a doubled one, while this one consumed any bracket at
    // all. One character isolates it -- `![[d.pdf. [[word]]` abandons correctly and
    // lets the inner wikilink win, where `![[d.pdf#page=3. [[word]]` built an embed
    // whose *heading* was `page=3. [[word`. A single `[` is still ordinary content, so
    // targets like `[link](u)` keep working; 94 recorded cases hold a bracket inside
    // an opener and nearly all of them match.
    if (code === LEFT_BRACKET) {
      effects.consume(code);
      return headingBracket;
    }

    if (code === null || isLineEnding(code)) return nok(code);

    effects.consume(code);
    return heading;
  }

  function headingCloses(code: Code): State | undefined {
    effects.exit("wikilinkHeading");
    return closeFirst(code);
  }

  /** A lone `]` belongs to the fragment, so it stays in it. */
  function headingLiteralBracket(code: Code): State | undefined {
    effects.consume(code);
    return heading;
  }

  function headingBracket(code: Code): State | undefined {
    if (code === LEFT_BRACKET) return nok(code);
    return heading(code);
  }

  function headingEscape(code: Code): State | undefined {
    if (code === PIPE && !pipeLed) {
      effects.exit("wikilinkHeading");
      return aliasMarker(code);
    }
    // As in the path: `[[a#b\]c]]` has the heading `b\]c`.
    if (code === RIGHT_BRACKET) return heading(code);
    if (code === null || isLineEnding(code)) return nok(code);
    // A backslash is never an escape inside a wikilink, so it cannot shield the first
    // bracket of a `[[` either: `#page=3 \ \[[target]]` holds a doubled bracket in the
    // source and Obsidian abandons the opener on it. Routing through the bracket state
    // rather than straight back to the heading is what lets the *next* bracket be seen
    // as the second of a pair.
    if (code === LEFT_BRACKET) {
      effects.consume(code);
      return headingBracket;
    }
    effects.consume(code);
    return heading;
  }

  function aliasMarker(code: Code): State | undefined {
    if (code !== PIPE) return nok(code);
    effects.enter("wikilinkAliasMarker");
    effects.consume(code);
    effects.exit("wikilinkAliasMarker");
    return aliasStart;
  }

  function aliasStart(code: Code): State | undefined {
    if (code === RIGHT_BRACKET) return closeFirst(code);
    if (code === null || isLineEnding(code)) return nok(code);
    effects.enter("wikilinkAlias");
    hasAlias = true;
    return alias(code);
  }

  function alias(code: Code): State | undefined {
    // A lone `]` belongs to the alias, as it does to the path and the fragment:
    // `[[a|b](c]]` is a link to `a` displaying `b](c`.
    if (code === RIGHT_BRACKET) {
      return effects.check(closerAhead, aliasCloses, aliasLiteralBracket)(code);
    }

    // A doubled `[` is no more legal in an alias than in a target, and rejecting
    // here is what lets the inner link win: `![[a|[[b]]]]` is not an embed of `a`
    // to Obsidian, it is the literal text `![[a|` around a link to `b`. Accepting
    // it gave an embed of `a` aliased `[[b`, which indexed the wrong target and
    // lost the real one. Same retry-one-position-along mechanism as `pathBracket`.
    if (code === LEFT_BRACKET) {
      effects.consume(code);
      return aliasBracket;
    }

    if (code === null || isLineEnding(code)) return nok(code);

    effects.consume(code);
    return alias;
  }

  function aliasCloses(code: Code): State | undefined {
    effects.exit("wikilinkAlias");
    return closeFirst(code);
  }

  /** A lone `]` belongs to the alias, so it stays in it. */
  function aliasLiteralBracket(code: Code): State | undefined {
    effects.consume(code);
    return alias;
  }

  function aliasBracket(code: Code): State | undefined {
    if (code === LEFT_BRACKET) return nok(code);
    return alias(code);
  }

  function closeFirst(code: Code): State | undefined {
    if (code !== RIGHT_BRACKET) return nok(code);
    if (!hasPath && !hasHeading && !hasAlias) return nok(code);
    effects.enter("wikilinkMarker");
    effects.consume(code);
    return closeSecond;
  }

  function closeSecond(code: Code): State | undefined {
    if (code !== RIGHT_BRACKET) return nok(code);
    effects.consume(code);
    effects.exit("wikilinkMarker");
    effects.exit("wikilink");
    return ok;
  }
}
