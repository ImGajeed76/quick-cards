# QuickCards

Browser extension (Chrome and Firefox) to export Quizlet flashcards quickly.

Copy to clipboard, download as PDF, Anki, TXT, CSV, or JSON, or import directly into your Knowt account, all from a clean dark-themed popup.

[<img src="store/cws-badge.png" alt="Available in the Chrome Web Store" height="58">](https://chromewebstore.google.com/detail/quickcards/kjbjdolelcchfcmainniifnpkgikjfkc)
[<img src="store/amo-badge.svg" alt="Get the Add-on for Firefox" height="58">](https://addons.mozilla.org/addon/quickcards/)

> Also available as a web app at **[quickcards.org](https://quickcards.org)**. Paste vocab lists, JSON, or CSV and get the same exports, no install.

![Popup main screen](../assets/popup_main.png)

## Features

- **No login required.** Fetches cards directly via Quizlet's web API, no account needed.
- **Re-import dedup.** Anki notes use stable, set-derived GUIDs, so re-importing the same Quizlet set updates existing notes in place instead of creating duplicates.
- **Local cache.** Sets and downloaded media are cached in IndexedDB (per-extension origin, 500 MB media cap). Re-exports skip the network for unchanged sets and audio.
- **Merge sets.** Combine cards from multiple open Quizlet tabs into a single export, with automatic duplicate removal.
- **Instant copy.** One click from the floating banner or popup.
- **Export formats.** PDF vocab list, PDF printable flashcards, Anki `.apkg` (with images and audio bundled), TXT, CSV, JSON.
- **Import to Knowt.** Create a new flashcard set on your Knowt account with one click. Reuses your existing Knowt session; no separate login, no API key.
- **Anki export with media + optional pacing.** Cards land in two decks (flip + typing) on a media-aware notetype: images, user audio, and Quizlet TTS bundled into the `.apkg`. Set-level language tagging is applied to every card, so non-Latin sets (Korean, Japanese, Chinese, etc.) get correct TTS and `lang` attributes. Optional toggle ships an FSRS preset tuned to your deadline; off uses Anki's default scheduling.
- **Failed-media log.** If any media downloads fail during an Anki export, the popup surfaces the count and offers a one-click copy of the failed URLs (with timestamp, set title, and extension version) for diagnosis.
- **Customizable separators.** Pick a preset or type your own for term-definition and card separators.
- **Floating banner.** Auto-appears on Quizlet set pages with card count and quick copy.
- **PDF vocab list.** Formatted table with title, numbering, and alternating row tints.
- **PDF flashcards.** 2x4 grid, double-sided (terms front, definitions back mirrored for printing), auto-wrapping text with syllable-based hyphenation.
- **Settings persistence.** Separator preferences saved across sessions.

## Screenshots

### Floating banner

Appears automatically on Quizlet set pages (bottom-right).

![Floating banner](../assets/floating_bottom_right.png)

### Export screen

Separator combos, clipboard copy, and all download options.

![Export screen](../assets/pupup_export.png)

### Merge sets

Combine cards from multiple open Quizlet tabs into one export.

|                       Main screen                        |                Merge screen                 |                      Merged export                       |
| :------------------------------------------------------: | :-----------------------------------------: | :------------------------------------------------------: |
| ![Main with merge](../assets/main_screen_with_merge.png) | ![Merge screen](../assets/merge_screen.png) | ![Export after merge](../assets/export_merge_screen.png) |

### Anki export

Two decks: the main flashcards deck (both directions) and a typing deck (both directions, skipped on cards with no typeable answer). The notetype is media-aware: images, user-recorded audio, and Quizlet TTS are downloaded in parallel and bundled into the `.apkg` so cards work offline. Toggle "Pace to deadline" on to bundle an FSRS preset tuned to the date you pick (shorter deadlines = higher desired retention + more aggressive learning steps); off ships no preset and Anki uses its default scheduling.

|                  Paced                   |                      No preset                       |
| :--------------------------------------: | :--------------------------------------------------: |
| ![Anki paced](../assets/anki_screen.png) | ![Anki no preset](../assets/anki_screen_no_pace.png) |

### Import to Knowt

Create a new flashcard set on your Knowt account in one click. Title and description prefill from the Quizlet set; new sets default to private.

|                        Form                        |                        Importing                         |
| :------------------------------------------------: | :------------------------------------------------------: |
| ![Knowt form](../assets/knowt_import_settings.png) | ![Knowt importing](../assets/knowt_importing_screen.png) |

### Vocab list PDF

Formatted table with violet header and alternating row tints.

![PDF vocab list](../assets/pdf_list.png)

### Flashcards PDF

Double-sided 2x4 grid with cut guides. Print, fold, study.

![PDF flashcards](../assets/pdf_cards.png)

## Install

Install with one click from either store (Chrome, Edge, Brave, Opera via Chrome Web Store; Firefox via Firefox Add-ons):

[<img src="store/cws-badge.png" alt="Available in the Chrome Web Store" height="58">](https://chromewebstore.google.com/detail/quickcards/kjbjdolelcchfcmainniifnpkgikjfkc)
[<img src="store/amo-badge.svg" alt="Get the Add-on for Firefox" height="58">](https://addons.mozilla.org/addon/quickcards/)

### Sideload (manual install)

For developers or users who want to run a local build:

**From a release ZIP**

1. Download the latest ZIP from [Releases](https://github.com/ImGajeed76/quick-cards/releases): `quick-cards-chrome-v*.zip` for Chromium browsers, `quick-cards-firefox-v*.zip` for Firefox.
2. Unzip the archive.
3. Chrome: open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, pick the unzipped folder.
   Firefox: open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on...**, pick any file in the unzipped folder.

**From source**

1. Clone the repo and install dependencies:

   ```bash
   git clone https://github.com/ImGajeed76/quick-cards.git
   cd quick-cards/extension
   bun install
   ```

2. Build the extension:

   ```bash
   bun run build
   ```

3. Load in Chrome:
   - Open `chrome://extensions`
   - Enable **Developer mode**
   - Click **Load unpacked** and select the `dist/chrome/` folder

   Or in Firefox:
   - Open `about:debugging#/runtime/this-firefox`
   - Click **Load Temporary Add-on...** and pick any file inside `dist/firefox/`

## Development

```bash
# Build extension (outputs: dist/chrome/, dist/firefox/)
bun run build

# Dev preview (Vite, opens localhost:3000)
bun run dev

# Generate test PDFs (output: test/output/)
bun run pdf:samples
```

## Releasing

Pushing a version tag triggers a GitHub Actions workflow that builds the extension for Chrome and Firefox, zips both, and creates a GitHub Release with auto-generated notes (`quick-cards-chrome-vX.Y.Z.zip` and `quick-cards-firefox-vX.Y.Z.zip`).

```bash
git tag v1.7.0
git push origin v1.7.0
```

The manifest version is automatically patched to match the tag. Pre-release tags (e.g. `v2.0.0-beta.1`) are marked as pre-releases.

### Verifying a release ZIP

Each release ZIP is published with a build provenance attestation, signed by the
workflow's own short-lived identity. There is no signing key, so there is none to
leak. Check a downloaded ZIP with:

```bash
gh attestation verify quick-cards-chrome-v1.7.2.zip --repo ImGajeed76/quick-cards
```

That tells you which commit and which workflow run produced those exact bytes,
so you do not have to take on trust that the upload matches the tagged source.

**What it does not cover.** The Chrome Web Store re-signs the extension with
Google's own key, and Firefox Add-ons does the same, so the file your browser
installs is not the file that was attested. The attestation covers the ZIP on the
GitHub release. Tying that to what a store serves means unpacking the installed
extension and comparing it against the ZIP by hand.

The build is also not byte-reproducible yet, so a third party cannot rebuild the
tag and expect an identical ZIP. Until that is true, the attestation says "this
workflow built this", not "anyone can independently derive this".

## How it works

QuickCards fetches flashcard data directly from Quizlet's web API. Each export hits two endpoints: `/webapi/3.4/sets/{id}` for set metadata (title, languages, thumbnail, `lastModified` watermark) and `/webapi/3.4/studiable-item-documents` for the cards (paginated). No login or account beyond your existing Quizlet session is required.

Both responses are cached in IndexedDB on the extension origin (separate from Quizlet's own storage). Subsequent exports of the same set are served from cache when the `lastModified` watermark matches, so unchanged sets do not re-hit the network. Downloaded media (images, user audio, TTS) is cached by URL with a 500 MB LRU cap; URLs are content-addressed, so cached bytes can never be stale.

**Import to Knowt** uses the same trick in reverse. When you click the button, the extension reads Knowt's Cognito ID token from the cookie already set on `knowt.com`, decodes your user ID from it, and calls Knowt's AppSync GraphQL endpoint, the same one Knowt's own web app uses. If the set contains images, it first exchanges that ID token with Knowt's Cognito Identity Pool for short-lived credentials and uploads each unique image to Knowt's S3 attachment bucket so Knowt can serve them from `assets.knowt.com`. Then two mutations run: one creates the set shell with your title and description, and the second fills in the cards and uploaded image URLs (chunked in batches of 100). Nothing is stored; the token is sent only to Knowt's AppSync and Cognito endpoints.

## Tech stack

- [Bun](https://bun.sh) for build, bundle, and tests
- [TypeScript](https://www.typescriptlang.org)
- [Svelte 5](https://svelte.dev) for popup interactivity, compiled at build time
- [Tailwind CSS v4](https://tailwindcss.com) for styling
- [jsPDF](https://github.com/parallax/jsPDF) for PDF generation
- [hyphen](https://github.com/ytiurin/hyphen) for syllable-based word breaking in PDFs
- [ankipack](https://github.com/ImGajeed76/ankipack) for `.apkg` generation
- [sql.js](https://github.com/sql-js/sql.js), SQLite in WebAssembly (used by ankipack)
- Manifest V3 (Chrome and Firefox)

## License

[MIT](../LICENSE)
