// Re-exports the shared export core, so website code has one import site for it.
export {
  TERM_SEP_MAP,
  CARD_SEP_MAP,
  TERM_SEP_PRESETS,
  CARD_SEP_PRESETS,
  resolveTermSep,
  resolveCardSep,
  formatCards,
  toCsv,
  sanitizeFilename,
} from "@qcards/core";

import { sanitizeFilename } from "@qcards/core";

type Data = ArrayBuffer | ArrayBufferView | Uint8Array | string;

/**
 * Save a file via the standard anchor-click download path. The browser's
 * own download manager handles it, the file lands in the user's downloads
 * folder, and it shows up in the browser's downloads bar / chip. No
 * native save dialog. Returns immediately after triggering the download;
 * "cancelled" is never produced (the browser doesn't surface that).
 */
export async function saveFile(
  getData: () => Data | Promise<Data>,
  filename: string,
  mimeType: string,
): Promise<"ok" | "cancelled"> {
  const data = await getData();
  const blob = new Blob([data as BlobPart], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = sanitizeFilename(filename);
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return "ok";
}
