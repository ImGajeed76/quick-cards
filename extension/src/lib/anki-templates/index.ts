// Loads the Anki card templates, which live once in @qcards/core/templates.
//
// This loader is per-surface on purpose. The templates cannot be imported from
// shared code, because the two bundlers disagree on how to read a file as text:
// Bun uses `with { type: "text" }`, Vite uses the `?raw` suffix, and `?raw`
// fails outright in Bun's bundler (it works only in its runtime).
//
// Bun honors `with { type: "text" }` at runtime (the imported value IS a
// string), but bun-types declares `*.html` as `HTMLBundle` for the dev-server
// HTML-bundling path, so TypeScript flags the imports here. We cast through
// `unknown` once and expose typed string constants for the rest of the code.

import card1FrontRaw from "@qcards/core/templates/card1-front.html" with { type: "text" };
import card1BackRaw from "@qcards/core/templates/card1-back.html" with { type: "text" };
import card2FrontRaw from "@qcards/core/templates/card2-front.html" with { type: "text" };
import card2BackRaw from "@qcards/core/templates/card2-back.html" with { type: "text" };
import card3FrontRaw from "@qcards/core/templates/card3-front.html" with { type: "text" };
import card3BackRaw from "@qcards/core/templates/card3-back.html" with { type: "text" };
import card4FrontRaw from "@qcards/core/templates/card4-front.html" with { type: "text" };
import card4BackRaw from "@qcards/core/templates/card4-back.html" with { type: "text" };
import stylingRaw from "@qcards/core/templates/styling.css" with { type: "text" };

export const card1Front = card1FrontRaw as unknown as string;
export const card1Back = card1BackRaw as unknown as string;
export const card2Front = card2FrontRaw as unknown as string;
export const card2Back = card2BackRaw as unknown as string;
export const card3Front = card3FrontRaw as unknown as string;
export const card3Back = card3BackRaw as unknown as string;
export const card4Front = card4FrontRaw as unknown as string;
export const card4Back = card4BackRaw as unknown as string;
export const styling = stylingRaw as unknown as string;
