// Loads the Anki card templates, which live once in @qcards/core/templates.
//
// This loader is per-surface on purpose. The templates cannot be imported from
// shared code, because the two bundlers disagree on how to read a file as text:
// Vite uses the `?raw` suffix, Bun uses `with { type: "text" }`, and `?raw`
// fails outright in Bun's bundler (it works only in its runtime). Keeping one
// small loader on each side is cheaper than a codegen step that could drift
// from the .html files.

import card1Front from "@qcards/core/templates/card1-front.html?raw";
import card1Back from "@qcards/core/templates/card1-back.html?raw";
import card2Front from "@qcards/core/templates/card2-front.html?raw";
import card2Back from "@qcards/core/templates/card2-back.html?raw";
import card3Front from "@qcards/core/templates/card3-front.html?raw";
import card3Back from "@qcards/core/templates/card3-back.html?raw";
import card4Front from "@qcards/core/templates/card4-front.html?raw";
import card4Back from "@qcards/core/templates/card4-back.html?raw";
import styling from "@qcards/core/templates/styling.css?raw";

export {
  card1Front,
  card1Back,
  card2Front,
  card2Back,
  card3Front,
  card3Back,
  card4Front,
  card4Back,
  styling,
};
