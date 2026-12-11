/**
 * A marker's type and metadata, split at the first `|` as Obsidian splits them: `[!not|e]` is the
 * type `not` with metadata `e` (`data-callout="not" data-callout-metadata="e"`, title `Not`;
 * recorded, 1.15.0; the nightly `pool` sweep, 2026-12-11).
 */
export function calloutTypeParts(raw: string): {
  calloutType: string;
  calloutMetadata?: string;
} {
  const bar = raw.indexOf("|");
  if (bar === -1) return { calloutType: raw.trim() };
  return {
    calloutType: raw.slice(0, bar).trim(),
    calloutMetadata: raw.slice(bar + 1).trim(),
  };
}
