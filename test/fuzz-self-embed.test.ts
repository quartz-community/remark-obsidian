import { describe, expect, it } from "vitest";
import {
  asNoteFile,
  nameAnotherNote,
  SELF_EMBED,
} from "./parity/fuzz/self-embed.js";

describe("the sweep's rewrites", () => {
  it("names a missing note in every self-embed, and only there", () => {
    const written = nameAnotherNote(
      "a ![[]] b ![[ #h]] c ![x](#h) d ![x](<#h>) e ![[i.png]] f [[#h]]\n",
    );
    expect(written).toBe(
      "a ![[fuzz-missing-note]] b ![[ fuzz-missing-note#h]] c ![x](fuzz-missing-note#h) " +
        "d ![x](<fuzz-missing-note#h>) e ![[i.png]] f [[#h]]\n",
    );
    expect(SELF_EMBED.test(written)).toBe(false);
  });

  it("reads a lone surrogate as U+FFFD and keeps a pair", () => {
    expect(asNoteFile("a\uD83D b\uDE00 c😀")).toBe("a� b� c😀");
  });
});
