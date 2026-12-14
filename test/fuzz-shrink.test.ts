import { describe, expect, it } from "vitest";

import {
  candidates,
  familyOf,
  finerCandidates,
  generalize,
} from "./parity/fuzz/shrink.js";

describe("census shrinking", () => {
  it("keys a span violation by its relation, not the node types it names", () => {
    expect(familyOf("span: end PAST source: listItem")).toBe(
      "span: end PAST source",
    );
    expect(familyOf("span: child ENDS AFTER parent: root > list")).toBe(
      "span: child ENDS AFTER parent",
    );
    expect(familyOf("harness threw: TypeError: x")).toBe("harness threw");
    expect(familyOf("format: changes the words")).toBe(
      "format: changes the words",
    );
  });

  it("reduces inside a line", () => {
    const forms = finerCandidates("ab [c]\n");
    expect(forms).toContain("b [c]\n");
    expect(forms).toContain("ab c]\n");
    expect(forms).toContain("a [c]\n");
    expect(forms.every((form) => form.length < "ab [c]\n".length)).toBe(true);
  });

  // A lone surrogate fails a whole batch's recording, so no candidate holds one: halving
  // `==🟣&nbsp==`'s line split the emoji's pair (the nightly run 49338848524).
  it("never splits a surrogate pair", () => {
    const lone =
      /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u;
    const text = "x ==\u{1F7E3}&nbsp== y\n";
    const forms = [...candidates(text), ...finerCandidates(text)];
    expect(forms.length).toBeGreaterThan(0);
    expect(forms.filter((form) => lone.test(form))).toEqual([]);
  });

  // The `---` / `\r` cause: three minimal forms of one cause generalize to one string. A stand-in
  // predicate keeps the test independent of the parser.
  it("generalizes minimal forms of one cause to one string", async () => {
    const fails = async (text: string) => /^---\n\r\S/u.test(text);
    const general = await Promise.all(
      ["---\n\r-\n", "---\n\r[\n", "---\n\r[]()\n"].map((form) =>
        generalize(form, fails),
      ),
    );
    expect(general).toEqual(["---\n\ra\n", "---\n\ra\n", "---\n\ra\n"]);
  });

  it("keeps what the failure needs", async () => {
    const fails = async (text: string) => text.includes("[^");
    expect(await generalize("x [^1] y\n", fails)).toBe("[^\n");
  });
});
