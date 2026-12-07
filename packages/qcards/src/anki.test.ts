import { beforeAll, describe, expect, test } from "bun:test";
import { dirname, join } from "node:path";
import { Collection } from "ankipack";
import initSqlJs from "sql.js";
import type { SqlJsStatic } from "sql.js";
import { buildAnkiPackage, deadlineTuning } from "./anki";
import { FIELD_NAMES } from "./anki-fields";
import type { AnkiTemplates } from "./anki";
import type { MediaDownloader } from "./media";
import type { FlashcardSet } from "./types";

// The contracts here are only observable in the artifact: a note GUID and a
// deck preset exist inside the package, not in any return value. So these tests
// build a real one and read it back with ankipack's own reader, which also
// means the layout it writes is the layout being asserted against.

// Resolved through the package rather than a relative path: the workspace uses
// an isolated node_modules layout, so sql.js is not at a fixed depth from here.
const WASM = join(dirname(require.resolve("sql.js")), "sql-wasm.wasm");

let SQL: SqlJsStatic;
let templates: AnkiTemplates;

/** These fixtures reference no media, so nothing needs fetching. */
const noMedia: MediaDownloader = async () => ({
  files: new Map(),
  failedUrls: [],
  blockedHosts: [],
});

async function loadTemplates(): Promise<AnkiTemplates> {
  const dir = join(import.meta.dir, "../templates");
  const read = (name: string) => Bun.file(join(dir, name)).text();
  return {
    card1Front: await read("card1-front.html"),
    card1Back: await read("card1-back.html"),
    card2Front: await read("card2-front.html"),
    card2Back: await read("card2-back.html"),
    card3Front: await read("card3-front.html"),
    card3Back: await read("card3-back.html"),
    card4Front: await read("card4-front.html"),
    card4Back: await read("card4-back.html"),
    styling: await read("styling.css"),
  };
}

beforeAll(async () => {
  SQL = await initSqlJs({ locateFile: () => WASM });
  templates = await loadTemplates();
});

// --------------------------------------------------------------------------
// Helpers
// --------------------------------------------------------------------------

function set(cards: FlashcardSet["cards"], title = "Test Set"): FlashcardSet {
  return { id: "t", title, description: "", cards };
}

interface OpenedNote {
  guid: string;
  notetype: string;
  fields: Record<string, string>;
}

interface Opened {
  /** Note GUIDs keyed by the notetype name that generated them. */
  guidsByModel: Record<string, string[]>;
  deckNames: string[];
  presetNames: string[];
  noteCount: number;
  cardCount: number;
  /** Field order as shipped, keyed by notetype. Order is positional in a note. */
  fieldNamesByModel: Record<string, string[]>;
  notes: OpenedNote[];
  /** Filenames actually packaged, not the ones the fields ask for. */
  mediaNames: string[];
}

/**
 * Filenames a field asks Anki to load, read out of the two forms Anki uses.
 * Scanned rather than matched, because a regex here would be a second, untested
 * parser of the thing under test.
 */
function mediaReferences(field: string): string[] {
  const found: string[] = [];
  for (const [open, close] of [
    ['src="', '"'],
    ["[sound:", "]"],
  ] as const) {
    let at = field.indexOf(open);
    while (at !== -1) {
      const start = at + open.length;
      const end = field.indexOf(close, start);
      if (end === -1) break;
      found.push(field.slice(start, end));
      at = field.indexOf(open, end);
    }
  }
  return found;
}

async function buildAndOpen(
  source: FlashcardSet,
  opts: { withPreset?: boolean; downloadMedia?: MediaDownloader } = {},
): Promise<Opened> {
  const { bytes } = await buildAnkiPackage({
    set: source,
    days: 14,
    SQL,
    withPreset: opts.withPreset ?? true,
    templates,
    downloadMedia: opts.downloadMedia ?? noMedia,
  });

  const col = Collection.open(bytes, SQL);
  const notes = col.notes();

  const guidsByModel: Record<string, string[]> = {};
  const fieldNamesByModel: Record<string, string[]> = {};
  const opened: OpenedNote[] = [];
  for (const note of notes) {
    (guidsByModel[note.notetypeName] ??= []).push(note.guid);
    fieldNamesByModel[note.notetypeName] ??= [...note.fieldNames];
    const fields: Record<string, string> = {};
    for (const name of note.fieldNames) fields[name] = note.field(name);
    opened.push({ guid: note.guid, notetype: note.notetypeName, fields });
  }

  return {
    guidsByModel,
    deckNames: [...col.deckNames()].sort(),
    presetNames: col.data.deckConfig.map((c) => c.name),
    noteCount: notes.length,
    cardCount: col.data.cards.length,
    fieldNamesByModel,
    notes: opened,
    mediaNames: col.data.media.map((m) => m.name),
  };
}

const WITH_IDS = set([
  { term: "das Haus", definition: "the house", quizletId: "111" },
  { term: "der Baum", definition: "the tree", quizletId: "222" },
]);

// --------------------------------------------------------------------------
// Note GUIDs
//
// This is the contract that decides whether re-importing a set UPDATES the
// user's existing notes or DUPLICATES them. It lands in real collections and
// there is no way to observe it except by reading the package.
// --------------------------------------------------------------------------

describe("note GUIDs", () => {
  test("a Quizlet ID produces qc-f- for flip and qc-t- for typing", async () => {
    const pkg = await buildAndOpen(WITH_IDS);
    expect(pkg.guidsByModel["QuickCards v1"].sort()).toEqual([
      "qc-f-111",
      "qc-f-222",
    ]);
    expect(pkg.guidsByModel["QuickCards Typing v1"].sort()).toEqual([
      "qc-t-111",
      "qc-t-222",
    ]);
  }, 30_000);

  test("the two notetypes never share a GUID for the same card", async () => {
    const pkg = await buildAndOpen(WITH_IDS);
    const flip = pkg.guidsByModel["QuickCards v1"];
    const typing = pkg.guidsByModel["QuickCards Typing v1"];
    expect(flip.some((g) => typing.includes(g))).toBe(false);
  }, 30_000);

  test("building the same set twice yields identical GUIDs", async () => {
    const first = await buildAndOpen(WITH_IDS);
    const second = await buildAndOpen(WITH_IDS);
    expect(second.guidsByModel).toEqual(first.guidsByModel);
  }, 30_000);

  test("cards without a Quizlet ID fall back to a generated GUID", async () => {
    const pkg = await buildAndOpen(set([{ term: "a", definition: "b" }]));
    const all = Object.values(pkg.guidsByModel).flat();
    expect(all).toHaveLength(2);
    for (const guid of all) {
      expect(guid).not.toStartWith("qc-");
      expect(guid.length).toBeGreaterThan(0);
    }
  }, 30_000);

  test("a set mixing cards with and without IDs keeps the IDs it has", async () => {
    const pkg = await buildAndOpen(
      set([
        { term: "a", definition: "b", quizletId: "999" },
        { term: "c", definition: "d" },
      ]),
    );
    const flip = pkg.guidsByModel["QuickCards v1"];
    expect(flip).toContain("qc-f-999");
    expect(flip.filter((g) => g.startsWith("qc-"))).toHaveLength(1);
  }, 30_000);
});

// --------------------------------------------------------------------------
// Deck presets
//
// Regression lock for A1: passing `undefined` here instead of `null` makes
// ankipack auto-generate a preset named "<deck> Config", so a user who turned
// the pacing toggle OFF still got two new presets in their collection.
// --------------------------------------------------------------------------

describe("deck presets", () => {
  test("with the toggle off, no QuickCards preset is shipped", async () => {
    const pkg = await buildAndOpen(WITH_IDS, { withPreset: false });
    expect(pkg.presetNames.filter((n) => n !== "Default")).toEqual([]);
  }, 30_000);

  test("with the toggle off, nothing named after the deck is shipped", async () => {
    const pkg = await buildAndOpen(WITH_IDS, { withPreset: false });
    for (const name of pkg.presetNames) expect(name).not.toInclude("Test Set");
  }, 30_000);

  test("with the toggle on, one deadline preset per deck is shipped", async () => {
    const pkg = await buildAndOpen(WITH_IDS, { withPreset: true });
    const ours = pkg.presetNames.filter((n) => n.startsWith("QuickCards"));
    expect(ours).toHaveLength(2);
    expect(ours.some((n) => n.includes("typing"))).toBe(true);
  }, 30_000);
});

// --------------------------------------------------------------------------
// Package shape
// --------------------------------------------------------------------------

describe("package shape", () => {
  test("builds a flip deck and a typing deck named after the set", async () => {
    const pkg = await buildAndOpen(WITH_IDS);
    expect(pkg.deckNames).toEqual(["Test Set", "Test Set (Typing)"]);
  }, 30_000);

  test("every card produces one note per notetype", async () => {
    const pkg = await buildAndOpen(WITH_IDS);
    expect(pkg.noteCount).toBe(4);
  }, 30_000);

  test("a single-card set builds without a stray extra note", async () => {
    const pkg = await buildAndOpen(
      set([{ term: "a", definition: "b", quizletId: "1" }]),
    );
    expect(pkg.noteCount).toBe(2);
  }, 30_000);

  test("an untitled set falls back to a default deck name", async () => {
    const pkg = await buildAndOpen(set([{ term: "a", definition: "b" }], ""));
    expect(pkg.deckNames).toEqual(["QuickCards", "QuickCards (Typing)"]);
  }, 30_000);
});

// --------------------------------------------------------------------------
// Deadline preset values
//
// These numbers are the whole of the deadline feature and they land in the
// user's real collection. The .apkg only carries them protobuf-encoded inside
// deck_config, so they are pinned here at the seam instead.
// --------------------------------------------------------------------------

describe("deadline tuning", () => {
  test("maximumReviewInterval is the deadline itself", () => {
    // The point of the feature: never schedule a card past the exam.
    expect(deadlineTuning(1, 10, false).maximumReviewInterval).toBe(1);
    expect(deadlineTuning(14, 10, false).maximumReviewInterval).toBe(14);
    expect(deadlineTuning(365, 10, false).maximumReviewInterval).toBe(365);
  });

  test("retention rises as the deadline tightens, and is clamped both ways", () => {
    // 0.9 + (14 - days) * 0.005, clamped to [0.9, 0.95].
    expect(deadlineTuning(14, 10, false).desiredRetention).toBeCloseTo(0.9, 10);
    expect(deadlineTuning(10, 10, false).desiredRetention).toBeCloseTo(
      0.92,
      10,
    );
    // Ten days out would be 0.965 unclamped.
    expect(deadlineTuning(4, 10, false).desiredRetention).toBeCloseTo(0.95, 10);
    expect(deadlineTuning(1, 10, false).desiredRetention).toBeCloseTo(0.95, 10);
    // Past the deadline window it must not fall below the floor.
    expect(deadlineTuning(365, 10, false).desiredRetention).toBeCloseTo(
      0.9,
      10,
    );
  });

  test("typing decks run 0.05 lower, with their own floor", () => {
    expect(deadlineTuning(14, 10, true).desiredRetention).toBeCloseTo(0.85, 10);
    expect(deadlineTuning(1, 10, true).desiredRetention).toBeCloseTo(0.9, 10);
  });

  test("learn steps get denser at each deadline boundary", () => {
    // The boundaries are days <= 4 and days <= 7, so both sides of each matter.
    expect(deadlineTuning(4, 10, false).learnSteps).toEqual([1, 5, 10, 30, 60]);
    expect(deadlineTuning(5, 10, false).learnSteps).toEqual([1, 5, 10, 30]);
    expect(deadlineTuning(7, 10, false).learnSteps).toEqual([1, 5, 10, 30]);
    expect(deadlineTuning(8, 10, false).learnSteps).toEqual([1, 10]);
    expect(deadlineTuning(14, 10, false).learnSteps).toEqual([1, 10]);
  });

  test("the easy graduating interval shortens inside a week", () => {
    expect(deadlineTuning(7, 10, false).graduatingIntervalEasy).toBe(2);
    expect(deadlineTuning(8, 10, false).graduatingIntervalEasy).toBe(4);
    expect(deadlineTuning(8, 10, false).graduatingIntervalGood).toBe(1);
  });

  test("newPerDay covers the whole set so Anki does not throttle it", () => {
    expect(deadlineTuning(14, 250, false).newPerDay).toBe(250);
    // An empty set must not ask Anki for zero new cards a day.
    expect(deadlineTuning(14, 0, false).newPerDay).toBe(1);
    // Nor may a huge set exceed Anki's own ceiling for the option.
    expect(deadlineTuning(14, 50_000, false).newPerDay).toBe(9999);
  });

  test("every value Anki stores as a whole number is one", () => {
    // The Days field is type="number" with no step, so "3.5" is reachable by
    // typing. Anki either rewrites a fractional preset value or refuses the
    // package outright, so it must never get one.
    for (const days of [1, 3.5, 7.2, 13.6, 365.9]) {
      const t = deadlineTuning(days, 42.7, false);
      expect(Number.isInteger(t.maximumReviewInterval)).toBe(true);
      expect(Number.isInteger(t.newPerDay)).toBe(true);
      expect(Number.isInteger(t.graduatingIntervalGood)).toBe(true);
      expect(Number.isInteger(t.graduatingIntervalEasy)).toBe(true);
      for (const step of t.learnSteps)
        expect(Number.isInteger(step)).toBe(true);
    }
  });

  test("a fractional deadline rounds rather than landing between buckets", () => {
    // 4.4 is a four-day deadline, and must get the four-day learn steps.
    expect(deadlineTuning(4.4, 10, false).learnSteps).toEqual([
      1, 5, 10, 30, 60,
    ]);
    expect(deadlineTuning(4.6, 10, false).learnSteps).toEqual([1, 5, 10, 30]);
    expect(deadlineTuning(3.5, 10, false).maximumReviewInterval).toBe(4);
  });

  test("desiredRetention stays inside the range Anki accepts", () => {
    // Anki accepts 0.7 to 0.99 and replaces anything outside with its own
    // default rather than clamping, so an out-of-range value is silently lost.
    for (const days of [1, 4, 7, 14, 30, 365]) {
      for (const typing of [false, true]) {
        const dr = deadlineTuning(days, 10, typing).desiredRetention;
        expect(dr).toBeGreaterThanOrEqual(0.7);
        expect(dr).toBeLessThanOrEqual(0.99);
      }
    }
  });
});

// --------------------------------------------------------------------------
// What actually lands in the note
//
// Reading a package back is new in ankipack 0.3, and it closes the gap these
// tests could not reach before: the field helpers were tested in isolation, but
// nothing checked their output survived into the artifact a user imports.
// --------------------------------------------------------------------------

describe("shipped note contents", () => {
  const RICH = set([
    {
      term: "AT&T",
      definition: "a <b>bold</b> & 'quoted'",
      quizletId: "111",
      termMedia: {
        image: "https://o.quizlet.com/pic.png",
        tts: "https://quizlet.com/tts/a.mp3",
        language: "de",
      },
      definitionMedia: {
        audio: "https://o.quizlet.com/rec.mp3",
        language: "en",
      },
    },
  ]);

  /** Fills every requested filename, so media reaches the package. */
  const fakeMedia: MediaDownloader = async (entries) => ({
    files: new Map(entries.map((e) => [e.filename, new Uint8Array([1, 2, 3])])),
    failedUrls: [],
    blockedHosts: [],
  });

  const buildRich = (): Promise<Opened> =>
    buildAndOpen(RICH, { downloadMedia: fakeMedia });

  test("the shipped notetype carries the fields in FIELD_NAMES order", async () => {
    // Field order is positional in a note. If the order shipped ever stops
    // matching FIELD_NAMES, every value lands in the wrong field on re-import.
    const pkg = await buildRich();
    for (const names of Object.values(pkg.fieldNamesByModel)) {
      expect(names).toEqual([...FIELD_NAMES]);
    }
  }, 30_000);

  test("HTML-special card text reaches the package escaped", async () => {
    const pkg = await buildRich();
    const note = pkg.notes.find((n) => n.guid === "qc-f-111");
    expect(note?.fields.Term).toBe("AT&amp;T");
    expect(note?.fields.Definition).toBe(
      "a &lt;b&gt;bold&lt;/b&gt; &amp; &#39;quoted&#39;",
    );
    // The thing escaping exists to prevent: no live markup in a rendered field.
    expect(note?.fields.Definition).not.toInclude("<b>");
  }, 30_000);

  test("every media file a field references is actually packaged", async () => {
    // The check done by hand on a real 160-card export: referenced == packaged.
    // A missing file is silent, since Anki renders a broken image and plays
    // nothing rather than refusing the import.
    const pkg = await buildRich();
    const referenced = pkg.notes.flatMap((n) =>
      Object.values(n.fields).flatMap(mediaReferences),
    );
    expect(referenced.length).toBeGreaterThan(0);
    for (const name of referenced) expect(pkg.mediaNames).toContain(name);
  }, 30_000);

  test("nothing is packaged that no field asks for", async () => {
    // The other direction: dead weight in the .apkg the user downloads.
    const pkg = await buildRich();
    const referenced = new Set(
      pkg.notes.flatMap((n) =>
        Object.values(n.fields).flatMap(mediaReferences),
      ),
    );
    for (const name of pkg.mediaNames) expect(referenced).toContain(name);
  }, 30_000);

  test("media lands in the field for its own side", async () => {
    const pkg = await buildRich();
    const note = pkg.notes.find((n) => n.guid === "qc-f-111");
    expect(note?.fields.TermImage).toInclude("<img src=");
    expect(note?.fields.TermTTS).toInclude("[sound:");
    expect(note?.fields.DefinitionAudio).toInclude("[sound:");
    // A side with no image of its own must not borrow the other side's.
    expect(note?.fields.DefinitionImage).toBe("");
  }, 30_000);

  test("language codes reach the lang attribute fields", async () => {
    const pkg = await buildRich();
    const note = pkg.notes.find((n) => n.guid === "qc-f-111");
    expect(note?.fields.TermLang).toBe("de");
    expect(note?.fields.DefinitionLang).toBe("en");
  }, 30_000);

  test("a text-only set packages no media at all", async () => {
    const pkg = await buildAndOpen(WITH_IDS);
    expect(pkg.mediaNames).toEqual([]);
    for (const note of pkg.notes) {
      expect(Object.values(note.fields).flatMap(mediaReferences)).toEqual([]);
    }
  }, 30_000);
});

describe("ankipack 0.3 hardening", () => {
  test("duplicate quizletIds do not crash export and keep the first canonical GUID", async () => {
    const pkg = await buildAndOpen(
      set([
        { term: "a", definition: "1", quizletId: "dup-1" },
        { term: "b", definition: "2", quizletId: "dup-1" },
      ]),
    );
    const flip = pkg.guidsByModel["QuickCards v1"];
    expect(flip).toHaveLength(2);
    expect(flip).toContain("qc-f-dup-1");
    expect(new Set(flip).size).toBe(2);
    const typing = pkg.guidsByModel["QuickCards Typing v1"];
    expect(typing).toHaveLength(2);
    expect(typing).toContain("qc-t-dup-1");
    expect(new Set(typing).size).toBe(2);
  }, 30_000);

  test("lone UTF-16 surrogates and NUL bytes in title, fields, or IDs do not crash", async () => {
    const broken = set(
      [
        {
          term: "hi\uD800there",
          definition: "bye\uDC00now",
          quizletId: "id\uD800\0x",
        },
      ],
      "Deck\uD800\0Title",
    );
    const pkg = await buildAndOpen(broken);
    expect(pkg.noteCount).toBe(2);
    expect(pkg.deckNames).toContain("Deck\uFFFDTitle");
  }, 30_000);

  test("whitespace-only title falls back to QuickCards and trims surrounding spaces", async () => {
    const blank = await buildAndOpen(set([{ term: "a", definition: "b" }], "   "));
    expect(blank.deckNames).toEqual(["QuickCards", "QuickCards (Typing)"]);
    const padded = await buildAndOpen(
      set([{ term: "a", definition: "b" }], "  Biology  "),
    );
    expect(padded.deckNames).toEqual(["Biology", "Biology (Typing)"]);
  }, 30_000);

  test("days above 36500 and fractional days clamp cleanly in tuning and preset names", async () => {
    expect(deadlineTuning(50_000, 10, false).maximumReviewInterval).toBe(36500);
    expect(deadlineTuning(Number.NaN, 10, false).maximumReviewInterval).toBe(14);

    const { bytes } = await buildAnkiPackage({
      set: WITH_IDS,
      days: 50_000,
      SQL,
      withPreset: true,
      templates,
      downloadMedia: noMedia,
    });
    const col = Collection.open(bytes, SQL);
    const presetNames = col.data.deckConfig.map((c) => c.name);
    expect(presetNames).toContain("QuickCards · Test Set (36500d)");
    expect(presetNames).toContain("QuickCards · Test Set (36500d, typing)");

    const frac = await buildAnkiPackage({
      set: WITH_IDS,
      days: 3.5,
      SQL,
      withPreset: true,
      templates,
      downloadMedia: noMedia,
    });
    const fracPresets = Collection.open(frac.bytes, SQL).data.deckConfig.map(
      (c) => c.name,
    );
    expect(fracPresets).toContain("QuickCards · Test Set (4d)");
  }, 30_000);

  test("image-only cards with blank text are omitted from the typing deck", async () => {
    const pkg = await buildAndOpen(
      set([
        {
          term: "",
          definition: "",
          quizletId: "img-only",
          termMedia: { image: "https://o.quizlet.com/a.png" },
          definitionMedia: { image: "https://o.quizlet.com/b.png" },
        },
        {
          term: "has text",
          definition: "also text",
          quizletId: "text-card",
        },
      ]),
    );
    expect(pkg.guidsByModel["QuickCards v1"]?.sort()).toEqual([
      "qc-f-img-only",
      "qc-f-text-card",
    ]);
    expect(pkg.guidsByModel["QuickCards Typing v1"]).toEqual(["qc-t-text-card"]);
  }, 30_000);
});

