# Permission justifications

---

## API permissions

### `activeTab`

```
Used to detect whether the user is on a Quizlet set page and to read the URL of the active tab so the extension can fetch that specific set's flashcards. Without this, the popup cannot tell which set the user wants to export.
```

### `tabs`

```
Used by the optional "merge sets" feature, which combines flashcards from multiple Quizlet tabs the user has open in the current window. We enumerate tabs that match Quizlet URL patterns (*://*.quizlet.com/*) to offer them as merge candidates. URLs of tabs that don't match Quizlet are not used.
```

### `storage`

```
Stores the user's preferred separator characters (the character between term and definition, and between cards) in chrome.storage.sync, so the preferences persist across sessions and devices. Also stores a transient flag in chrome.storage.local that tells the popup which screen to open when the user clicks the floating widget on a Quizlet page.
```

### `clipboardWrite`

```
Writes the formatted flashcards to the clipboard when the user clicks the "Copy" button in the popup or in the floating widget injected on a Quizlet set page. The clipboard write is always triggered by an explicit user click.
```

### `downloads`

```
Used to save the user's exported file (TXT, CSV, JSON, PDF, or Anki .apkg) to their downloads folder via chrome.downloads.download. The download is always triggered by an explicit user click on an export button.
```

### `cookies`

```
Required only for the optional "Import to Knowt" feature. The extension calls chrome.cookies.getAll on knowt.com to read the session cookie Knowt has already set on the user's browser (specifically, the Cognito ID token cookie), so the user does not have to re-enter their Knowt credentials. The cookie is read inside the background service worker and sent only to Knowt's own AWS backend: Knowt's AppSync GraphQL API (3gso5evnnzbr7l4ubazdtfa4wq.appsync-api.us-east-1.amazonaws.com) to create the set, and, when the set includes images, Knowt's Cognito Identity Pool (cognito-identity.us-east-1.amazonaws.com) to obtain short-lived upload credentials for Knowt's S3 attachment bucket (the same endpoints Knowt's own web app calls). It is never copied, logged, transmitted to our servers, or sent to any other destination. The token is not exposed to the rest of the extension: it stays inside the closure that reads it, which hands back authenticated request and image-upload methods rather than the token itself.
```

### `declarativeNetRequestWithHostAccess`

```
Used only while an export (PDF, Anki .apkg, or Knowt import with images) is downloading card media (images and audio) from a Quizlet media host (such as o.quizlet.com) that Cloudflare gates behind the user's partitioned quizlet.com session cookie. When the background service worker gets a 403, the extension registers a temporary session-scoped rule limited to the open Quizlet tab and that specific failing Quizlet host's fetch requests, replacing the wildcard Access-Control-Allow-Origin header with the tab's exact origin and Access-Control-Allow-Credentials: true so the content script can read the media bytes it already has access to render. The rule is removed immediately when the export finishes, never modifies non-Quizlet hosts, and never blocks or inspects unrelated traffic.
```

---

## Host permissions

The Chrome Web Store dashboard collects all host-permission justifications in
a single 1,000-character field. Paste the block below verbatim.

```
- *://*.quizlet.com/*
Reads the open set via Quizlet's web API / page data and injects a small floating copy/export widget on /{numeric-id}/{slug} set pages. Also downloads linked images (for PDF, Anki, and Knowt) and audio (TTS and recordings for Anki).

- https://knowt.com/*
Reads Knowt's session cookie via chrome.cookies when the user clicks "Import to Knowt". No content scripts run on knowt.com.

- https://3gso5evnnzbr7l4ubazdtfa4wq.appsync-api.us-east-1.amazonaws.com/*
Knowt's GraphQL API (createFlashcardSetV2 and batchUpdateFlashcard only).

- https://cognito-identity.us-east-1.amazonaws.com/*
Knowt's Cognito identity pool, used only during a Knowt import with images to get short-lived upload credentials.

- https://knowt-user-attachments.s3.us-east-1.amazonaws.com/*
Knowt's own S3 bucket, used only to upload card images during a Knowt import so they render on knowt.com.
```

---

## Remote code

"Are you using remote code?": **No**.

Justification:

```
The extension does not load or execute any remote code. All scripts and assets, including jsPDF, Svelte, ankipack, and sql.js (with its WebAssembly file), are bundled at build time via Bun and ship as part of the extension package. Svelte compiles to plain JavaScript at build time; no template is interpreted at runtime. The Content Security Policy in the manifest restricts script-src to 'self' and 'wasm-unsafe-eval' (for sql.js), and disallows remote sources. None of our own code uses eval, the Function constructor, dynamic import(), or any fetch-then-execute path. The bundled jsPDF library pulls in DOMPurify, which contains a defensive Function-constructor fallback; the CSP above forbids it from running, and nothing in the PDF export path we use reaches it. Source build pipeline: https://github.com/ImGajeed76/quick-cards/blob/main/extension/build.ts
```

---

## Network destinations

<!-- BEGIN GENERATED: network destinations -->

<!-- Generated from packages/qcards/src/egress.ts. Do not edit by hand: run
     `bun run scripts/generate-disclosure.ts` in packages/qcards. -->

Every host the product itself contacts, and why. `egressFetch` refuses
anything not on this list, so it cannot grow without a visible change here.

Images and audio are the exception, and are covered separately below,
because a flashcard set can reference a file anywhere.

| Host                                                             | Used by            | Sends your cookies                        | Why                                                                                                                                                                   |
| ---------------------------------------------------------------- | ------------------ | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `quizlet.com`                                                    | extension, website | extension only (website sends no cookies) | Reads the set you have open (extension), and fetches Quizlet TTS audio referenced by a set (website sends no cookies).                                                |
| `*.quizlet.com`                                                  | extension, website | extension only (website sends no cookies) | Fetches the images and audio a set references. See the media note below: the extension uses your Quizlet session only on Quizlet hosts, the website sends no cookies. |
| `3gso5evnnzbr7l4ubazdtfa4wq.appsync-api.us-east-1.amazonaws.com` | extension          | no                                        | Knowt's API. Creates the set you asked to import, authenticated with the token Knowt already issued you.                                                              |
| `cognito-identity.us-east-1.amazonaws.com`                       | extension          | no                                        | Knowt's Cognito identity pool. Exchanges your existing Knowt session token for short-lived S3 credentials when importing a set with images.                           |
| `knowt-user-attachments.s3.us-east-1.amazonaws.com`              | extension          | no                                        | Knowt's image storage bucket. Uploads the images referenced by your set during a Knowt import so they render on knowt.com.                                            |
| `analytics.oseifert.ch`                                          | extension, website | no                                        | Self-hosted usage counter. Records that an action happened, never what you converted.                                                                                 |
| `api.github.com`                                                 | website            | no                                        | Reads the repository's star count for the site header. Runs while the site is being built, so your browser never contacts GitHub. (build time only)                   |

### Turning analytics off

The extension's popup has a Privacy screen, reachable from its main screen
and from the screen shown on any non-Quizlet tab. One toggle controls the
usage events, and turning it off applies to the next action rather than the
next session. Nothing else on the list is affected: those requests are what
the user asked for.

On Firefox the events are declared as optional `technicalAndInteraction`
consent, so they stay off until you grant permission (during install or
from the Privacy screen). You can revoke it anytime in about:addons.
That refusal wins: the extension checks it before sending, and its own
toggle cannot override it.

The Knowt import is declared separately, as `websiteContent`, because it is
the one action that sends the text of your cards to somebody else's server.
It is optional rather than required: converting a set never needs it, so
Firefox asks the first time you use it and not at install.

### Media referenced by a set

A set can point its images and audio at any host, so this is the one path
the list above does not bound. The two surfaces handle it differently:

- **Extension.** Fetches HTTPS media from wherever the set points. Your
  Quizlet session cookies are sent only to Quizlet hosts; media on other
  domains is fetched without cookies. Restricting extension media to a fixed
  list would silently drop media whenever Quizlet moved a CDN, and the user
  could not do anything about it until the next release.
- **Website.** Fetches from Quizlet hosts above without cookies. Anything
  else is blocked and named, and loads only if you choose to allow that
  host.

<!-- END GENERATED: network destinations -->
