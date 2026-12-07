import { describe, expect, test } from "bun:test";
import { CARD_SEP_MAP, TERM_SEP_MAP, resolveCardSep, resolveTermSep } from "./separators";


// --------------------------------------------------------------------------
// Separator presets
// --------------------------------------------------------------------------

describe("separator presets", () => {
  test("preset names resolve to their characters", () => {
    expect(resolveTermSep("Tab")).toBe("\t");
    expect(resolveCardSep("Newline")).toBe("\n");
    expect(resolveCardSep("Double newline")).toBe("\n\n");
  });

  test("a value that is not a preset name passes through unchanged", () => {
    expect(resolveTermSep(" | ")).toBe(" | ");
    expect(resolveCardSep(";;")).toBe(";;");
  });

  test("every preset key resolves to a non-empty separator", () => {
    for (const key of Object.keys(TERM_SEP_MAP)) expect(resolveTermSep(key)).not.toBe("");
    for (const key of Object.keys(CARD_SEP_MAP)) expect(resolveCardSep(key)).not.toBe("");
  });
});
