import { describe, expect, test } from "bun:test";
import { sanitizeFilename } from "./formatting";

// toCsv, formatCards and the separator presets moved to @qcards/core, and
// their tests moved with them. What stays here is what is genuinely
// website-only: turning a set title into a download filename.

// --------------------------------------------------------------------------
// sanitizeFilename
//
// Goes straight into a download name, so it must not carry path separators.
// --------------------------------------------------------------------------

describe("sanitizeFilename", () => {
  test("keeps letters, digits, dash, underscore and dot", () => {
    expect(sanitizeFilename("my-set_1.apkg")).toBe("my-set_1.apkg");
  });

  test("replaces everything else, including path separators", () => {
    expect(sanitizeFilename("a/b\\c.apkg")).toBe("a_b_c.apkg");
    expect(sanitizeFilename("héllo wörld!.apkg")).toBe("h_llo_w_rld_.apkg");
  });

  test("caps the length at 200 characters", () => {
    expect(sanitizeFilename("x".repeat(500))).toHaveLength(200);
  });

  test("an empty name stays empty rather than becoming undefined", () => {
    expect(sanitizeFilename("")).toBe("");
  });
});
