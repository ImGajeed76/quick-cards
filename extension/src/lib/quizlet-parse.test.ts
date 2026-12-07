import { describe, expect, test } from "bun:test";
import { parseNextDataSet, setIdFromQuizletPath } from "./quizlet-parse";

// This decides both "show the on-page banner" and "which set are we exporting",
// and it is a regex, so the accepted and rejected shapes are pinned here.

describe("setIdFromQuizletPath", () => {
  test("a plain set page", () => {
    expect(setIdFromQuizletPath("/123456789/german-basics")).toBe("123456789");
    expect(setIdFromQuizletPath("/123456789/german-basics/")).toBe("123456789");
  });

  test("an international set page keeps its country prefix optional", () => {
    expect(setIdFromQuizletPath("/ch/123/x")).toBe("123");
    expect(setIdFromQuizletPath("/de/123/x")).toBe("123");
  });

  test("learning modes are NOT set pages", () => {
    // The banner must not offer to export from a page with no set on it.
    for (const mode of ["learn", "test", "match", "flashcards", "spell", "write"]) {
      expect(setIdFromQuizletPath(`/123/slug/${mode}`)).toBeNull();
    }
  });

  test("non-set paths are rejected", () => {
    for (const path of [
      "/",
      "/latest",
      "/123",
      "/123/",
      "/abc/slug",
      "/explanations/textbook-solutions",
      "/ch/",
      "/toolong/123/slug",
    ]) {
      expect(setIdFromQuizletPath(path)).toBeNull();
    }
  });

  test("only the digits are returned, never the slug", () => {
    expect(setIdFromQuizletPath("/987/12345-more-digits")).toBe("987");
  });
});

describe("parseNextDataSet", () => {
  function buildNextData(reduxState: unknown): string {
    return JSON.stringify({
      props: {
        pageProps: {
          dehydratedReduxStateKey: JSON.stringify(reduxState),
        },
      },
    });
  }

  test("extracts cards, metadata, and rewrites TTS URLs with wordLang/defLang", () => {
    const raw = buildNextData({
      setPage: {
        set: {
          id: 1198796517,
          title: "English File Pre Unit 5 A",
          description: "Unit 5 vocab",
          wordLang: "en-US",
          defLang: "ru",
          _thumbnailUrl: "https://o.quizlet.com/thumb.png",
        },
      },
      studyModesCommon: {
        studiableData: {
          studiableItems: [
            {
              id: 42,
              cardSides: [
                {
                  media: [
                    {
                      type: 1,
                      plainText: "list",
                      ttsUrl: "https://quizlet.com/tts/en.mp3?b=bGlzdA==",
                    },
                  ],
                },
                {
                  media: [
                    {
                      type: 1,
                      plainText: "список",
                      ttsUrl: "https://quizlet.com/tts/en.mp3?b=0YHQv9C40YHQvtC6",
                    },
                    { type: 2, url: "https://o.quizlet.com/cart.png" },
                  ],
                },
              ],
            },
          ],
        },
      },
    });

    const parsed = parseNextDataSet(raw, "1198796517");
    expect(parsed).toEqual({
      title: "English File Pre Unit 5 A",
      description: "Unit 5 vocab",
      wordLang: "en",
      defLang: "ru",
      thumbnailUrl: "https://o.quizlet.com/thumb.png",
      cards: [
        {
          quizletId: "42",
          term: "list",
          definition: "список",
          termMedia: { tts: "https://quizlet.com/tts/en.mp3?b=bGlzdA==" },
          definitionMedia: {
            tts: "https://quizlet.com/tts/ru.mp3?b=0YHQv9C40YHQvtC6",
            image: "https://o.quizlet.com/cart.png",
          },
        },
      ],
    });
  });

  test("rejects stale __NEXT_DATA__ belonging to a different set ID", () => {
    const raw = buildNextData({
      setPage: { set: { id: 111, title: "Old Set" } },
      studyModesCommon: {
        studiableData: {
          studiableItems: [
            {
              cardSides: [
                { media: [{ type: 1, plainText: "a" }] },
                { media: [{ type: 1, plainText: "b" }] },
              ],
            },
          ],
        },
      },
    });

    expect(parseNextDataSet(raw, "222")).toBeNull();
  });

  test("rejects __NEXT_DATA__ with missing set ID when expectedSetId is supplied", () => {
    const raw = buildNextData({
      setPage: { set: { title: "Unverifiable Set" } },
      studyModesCommon: {
        studiableData: {
          studiableItems: [
            {
              cardSides: [
                { media: [{ type: 1, plainText: "a" }] },
                { media: [{ type: 1, plainText: "b" }] },
              ],
            },
          ],
        },
      },
    });

    expect(parseNextDataSet(raw, "222")).toBeNull();
  });

  test("handles malformed runtime shapes in __NEXT_DATA__ without throwing", () => {
    const raw = buildNextData({
      setPage: {
        set: {
          id: 222,
          title: "Weird Set",
          wordLang: 42,
          defLang: { code: "en" },
        },
      },
      studyModesCommon: {
        studiableData: {
          studiableItems: [
            {
              id: 1,
              cardSides: [
                { media: "not-an-array" },
                { media: [null, { type: 1, plainText: 123 }, { type: 1, plainText: "ok" }] },
              ],
            },
            {
              id: 2,
              cardSides: "not-an-array",
            },
          ],
        },
      },
    });

    const parsed = parseNextDataSet(raw, "222");
    expect(parsed).not.toBeNull();
    expect(parsed?.cards).toEqual([{ quizletId: "1", term: "", definition: "ok" }]);
  });

  test("returns null for malformed JSON or empty items", () => {
    expect(parseNextDataSet("")).toBeNull();
    expect(parseNextDataSet("{not json")).toBeNull();
    expect(parseNextDataSet(buildNextData({ studyModesCommon: {} }))).toBeNull();
  });
});
