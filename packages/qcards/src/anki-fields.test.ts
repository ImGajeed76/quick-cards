import { describe, expect, test } from "bun:test";
import { FIELD_NAMES, MediaIndex, flashcardToFields, hashName } from "./anki-fields";
import type { Flashcard } from "./types";

// --------------------------------------------------------------------------
// Helpers
// --------------------------------------------------------------------------

/** Index of a field by name, so assertions read as names rather than numbers. */
function at(fields: string[], name: (typeof FIELD_NAMES)[number]): string {
  return fields[FIELD_NAMES.indexOf(name)];
}

function card(overrides: Partial<Flashcard> = {}): Flashcard {
  return { term: "das Haus", definition: "the house", ...overrides };
}

// --------------------------------------------------------------------------
// Field layout
//
// The array flashcardToFields returns is positional: index N lands in the
// notetype field declared at index N in anki.ts's FIELDS. A reordering here
// silently rewrites every note in the user's deck, so the order is pinned.
// --------------------------------------------------------------------------

describe("field layout", () => {
  test("returns exactly one value per declared field", () => {
    expect(flashcardToFields(card(), new MediaIndex())).toHaveLength(FIELD_NAMES.length);
    expect(FIELD_NAMES).toHaveLength(12);
  });

  test("field order is Term, Definition, then term media before definition media", () => {
    expect([...FIELD_NAMES]).toEqual([
      "Term",
      "Definition",
      "TermImage",
      "TermAudio",
      "TermTTS",
      "TermLang",
      "DefinitionImage",
      "DefinitionAudio",
      "DefinitionTTS",
      "DefinitionLang",
      "AddReverse",
      "QuizletId",
    ]);
  });

  test("term and definition are placed unchanged", () => {
    const fields = flashcardToFields(card(), new MediaIndex());
    expect(at(fields, "Term")).toBe("das Haus");
    expect(at(fields, "Definition")).toBe("the house");
  });

  test("AddReverse is always set, so the reverse card generates", () => {
    expect(at(flashcardToFields(card(), new MediaIndex()), "AddReverse")).toBe("1");
  });

  test("absent media and IDs become empty strings, never undefined", () => {
    const fields = flashcardToFields(card(), new MediaIndex());
    for (const value of fields) expect(typeof value).toBe("string");
    expect(at(fields, "TermImage")).toBe("");
    expect(at(fields, "QuizletId")).toBe("");
  });
});

// --------------------------------------------------------------------------
// Escaping
//
// Anki renders note fields as HTML in a webview and does not sanitise them.
// Card text is plain text everywhere it originates (Quizlet gives us
// `plainText`, the website gets pasted text), so anything HTML-special in it
// is content, not markup. Leaving it raw both breaks display (a `<` swallows
// the rest of the line) and lets a crafted share link inject into the deck.
// --------------------------------------------------------------------------

describe("escaping", () => {
  test("angle brackets in a term are escaped, not left as markup", () => {
    const fields = flashcardToFields(
      { term: "a < b", definition: "x > y" },
      new MediaIndex(),
    );
    expect(at(fields, "Term")).toBe("a &lt; b");
    expect(at(fields, "Definition")).toBe("x &gt; y");
  });

  test("a script tag cannot survive into a field", () => {
    const fields = flashcardToFields(
      { term: "<script>alert(1)</script>", definition: "ok" },
      new MediaIndex(),
    );
    expect(at(fields, "Term")).not.toInclude("<script>");
    expect(at(fields, "Term")).toBe("&lt;script&gt;alert(1)&lt;/script&gt;");
  });

  test("an ampersand is escaped once, not doubled", () => {
    const fields = flashcardToFields({ term: "R&D", definition: "b" }, new MediaIndex());
    expect(at(fields, "Term")).toBe("R&amp;D");
  });

  test("quotes are escaped so a field cannot break out of an attribute", () => {
    const fields = flashcardToFields(
      { term: `say "hi"`, definition: "it's fine" },
      new MediaIndex(),
    );
    expect(at(fields, "Term")).toBe("say &quot;hi&quot;");
    expect(at(fields, "Definition")).toBe("it&#39;s fine");
  });

  test("text with nothing special is left byte-for-byte alone", () => {
    const fields = flashcardToFields({ term: "das Haus", definition: "the house" }, new MediaIndex());
    expect(at(fields, "Term")).toBe("das Haus");
    expect(at(fields, "Definition")).toBe("the house");
  });

  test("our own media markup is not escaped, or Anki would stop resolving it", () => {
    const fields = flashcardToFields(
      { term: "t", definition: "d", termMedia: { image: "https://x.com/p.jpg" } },
      new MediaIndex(),
    );
    expect(at(fields, "TermImage")).toStartWith("<img src=");
  });
});

// --------------------------------------------------------------------------
// Language values
//
// TermLang lands inside `lang="{{TermLang}}"` in six card templates, which is
// an HTML ATTRIBUTE, a different sink from the text fields above. On the
// website nothing produces this value except a decoded share link.
// --------------------------------------------------------------------------

describe("language values", () => {
  test("a normal language code passes through", () => {
    const fields = flashcardToFields(card(), new MediaIndex(), { wordLang: "de" });
    expect(at(fields, "TermLang")).toBe("de");
  });

  test("a regional code with a hyphen passes through", () => {
    const fields = flashcardToFields(card(), new MediaIndex(), { wordLang: "pt-BR" });
    expect(at(fields, "TermLang")).toBe("pt-BR");
  });

  test("a value that would break out of the attribute is rejected", () => {
    const fields = flashcardToFields(card(), new MediaIndex(), {
      wordLang: `en" onload="alert(1)`,
    });
    expect(at(fields, "TermLang")).toBe("");
  });

  test("a rejected per-media language also yields empty", () => {
    const fields = flashcardToFields(
      card({ termMedia: { language: '"><script>' } }),
      new MediaIndex(),
    );
    expect(at(fields, "TermLang")).toBe("");
  });
});

// --------------------------------------------------------------------------
// Media references
//
// Anki only resolves media when the field contains these exact shapes.
// --------------------------------------------------------------------------

describe("media references", () => {
  test("images become an img tag pointing at the packaged filename", () => {
    const media = new MediaIndex();
    const fields = flashcardToFields(card({ termMedia: { image: "https://x.com/p.jpg" } }), media);
    expect(at(fields, "TermImage")).toBe('<img src="a24ddd3f.jpg">');
  });

  test("audio and TTS become Anki sound references", () => {
    const fields = flashcardToFields(
      card({ termMedia: { audio: "https://x.com/a.mp3", tts: "https://x.com/t.mp3" } }),
      new MediaIndex(),
    );
    expect(at(fields, "TermAudio")).toStartWith("[sound:");
    expect(at(fields, "TermAudio")).toEndWith(".mp3]");
    expect(at(fields, "TermTTS")).toStartWith("[sound:");
  });

  test("term media never leaks into the definition side", () => {
    const fields = flashcardToFields(
      card({ termMedia: { image: "https://x.com/p.jpg" } }),
      new MediaIndex(),
    );
    expect(at(fields, "DefinitionImage")).toBe("");
  });

  test("image extension is normalised, lowercased, and query strings ignored", () => {
    const cases: [string, string][] = [
      ["https://x.com/a.PNG?v=2", "png"],
      ["https://x.com/a.jpeg", "jpg"],
      ["https://x.com/a.gif", "gif"],
      ["https://x.com/a.webp", "webp"],
      ["https://x.com/a-with-no-extension", "jpg"],
    ];
    for (const [url, ext] of cases) {
      const fields = flashcardToFields(card({ termMedia: { image: url } }), new MediaIndex());
      expect(at(fields, "TermImage")).toEndWith(`.${ext}">`);
    }
  });
});

// --------------------------------------------------------------------------
// Language
//
// Per-media languageCode is unreliable on some Quizlet sets (every side tagged
// "en" even when the text is not Latin), so a set-level value must win.
// --------------------------------------------------------------------------

describe("language", () => {
  test("set-level language overrides the per-media value", () => {
    const fields = flashcardToFields(card({ termMedia: { language: "en" } }), new MediaIndex(), {
      wordLang: "de",
    });
    expect(at(fields, "TermLang")).toBe("de");
  });

  test("per-media language is used when no set-level value is given", () => {
    const fields = flashcardToFields(card({ termMedia: { language: "es" } }), new MediaIndex());
    expect(at(fields, "TermLang")).toBe("es");
  });

  test("term and definition languages are independent", () => {
    const fields = flashcardToFields(card(), new MediaIndex(), {
      wordLang: "de",
      defLang: "en",
    });
    expect(at(fields, "TermLang")).toBe("de");
    expect(at(fields, "DefinitionLang")).toBe("en");
  });

  test("missing language is empty, not the string undefined", () => {
    expect(at(flashcardToFields(card(), new MediaIndex()), "TermLang")).toBe("");
  });
});

// --------------------------------------------------------------------------
// MediaIndex
//
// One filename per distinct URL. If the same URL produced two filenames the
// package would carry the same bytes twice.
// --------------------------------------------------------------------------

describe("MediaIndex", () => {
  test("the same URL always yields the same filename and is stored once", () => {
    const media = new MediaIndex();
    const first = media.add("https://x.com/p.jpg", "jpg");
    const second = media.add("https://x.com/p.jpg", "jpg");
    expect(second).toBe(first);
    expect(media.size()).toBe(1);
    expect(media.entries()).toEqual([{ url: "https://x.com/p.jpg", filename: first }]);
  });

  test("distinct URLs yield distinct filenames", () => {
    const media = new MediaIndex();
    const a = media.add("https://x.com/a.jpg", "jpg");
    const b = media.add("https://x.com/b.jpg", "jpg");
    expect(a).not.toBe(b);
    expect(media.size()).toBe(2);
  });

  test("a fresh index starts empty", () => {
    const media = new MediaIndex();
    expect(media.size()).toBe(0);
    expect(media.entries()).toEqual([]);
  });

  test("one card referencing the same URL on both sides packages it once", () => {
    const media = new MediaIndex();
    const url = "https://x.com/shared.jpg";
    flashcardToFields(card({ termMedia: { image: url }, definitionMedia: { image: url } }), media);
    expect(media.size()).toBe(1);
  });
});

// --------------------------------------------------------------------------
// hashName
//
// Media filenames are derived from this. Changing the algorithm renames every
// file, so a user re-importing a set would get a second copy of every image.
// The exact values are pinned deliberately.
// --------------------------------------------------------------------------

describe("hashName", () => {
  test("known inputs keep their hashes", () => {
    expect(hashName("https://example.com/a.jpg")).toBe("690cfb22");
    expect(hashName("")).toBe("811c9dc5");
  });

  test("output is always 8 lowercase hex characters", () => {
    for (const input of ["", "a", "https://x.com/very/long/path?with=query&more=1", "ünïcodé"]) {
      const hash = hashName(input);
      expect(hash).toHaveLength(8);
      expect(hash).toMatch(/^[0-9a-f]{8}$/);
    }
  });

  test("different inputs hash differently", () => {
    expect(hashName("a")).not.toBe(hashName("b"));
  });
});

// --------------------------------------------------------------------------
// Degenerate cards
// --------------------------------------------------------------------------

describe("degenerate cards", () => {
  test("empty term and definition still produce a full field array", () => {
    const fields = flashcardToFields({ term: "", definition: "" }, new MediaIndex());
    expect(fields).toHaveLength(FIELD_NAMES.length);
    expect(at(fields, "Term")).toBe("");
  });

  test("a term equal to its definition is passed through unchanged", () => {
    const fields = flashcardToFields(
      { term: "Kindergarten", definition: "Kindergarten" },
      new MediaIndex(),
    );
    expect(at(fields, "Term")).toBe("Kindergarten");
    expect(at(fields, "Definition")).toBe("Kindergarten");
  });

  test("a very long definition is not truncated", () => {
    const long = "x".repeat(4000);
    const fields = flashcardToFields({ term: "t", definition: long }, new MediaIndex());
    expect(at(fields, "Definition")).toHaveLength(4000);
  });

  test("quizletId is carried through when present", () => {
    const fields = flashcardToFields(card({ quizletId: "12345" }), new MediaIndex());
    expect(at(fields, "QuizletId")).toBe("12345");
  });
});
