/**
 * The whitespace run opening (`start`) or closing (`end`) `value`, or `undefined` when there is
 * none. Counted rather than matched: the ReDoS lint reads a trailing-anchored `\s+$` as a
 * second-degree polynomial.
 */
export function edgeRun(
  value: string,
  side: "start" | "end",
): string | undefined {
  let at = side === "start" ? 0 : value.length;
  if (side === "start") {
    while (at < value.length && /\s/u.test(value[at]!)) at += 1;
    return at === 0 ? undefined : value.slice(0, at);
  }
  while (at > 0 && /\s/u.test(value[at - 1]!)) at -= 1;
  return at === value.length ? undefined : value.slice(at);
}
