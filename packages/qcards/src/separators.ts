// The separator presets offered by both surfaces' export screens.

export const TERM_SEP_MAP: Record<string, string> = {
  Tab: "\t",
  ",": ",",
  ":": ":",
  "→": "→",
};

export const CARD_SEP_MAP: Record<string, string> = {
  Newline: "\n",
  "Double newline": "\n\n",
  ";": ";",
};

export const TERM_SEP_PRESETS = Object.keys(TERM_SEP_MAP);
export const CARD_SEP_PRESETS = Object.keys(CARD_SEP_MAP);

/** Turn a preset name into the character it stands for, or pass a custom
 *  separator through unchanged. */
export function resolveTermSep(value: string): string {
  return TERM_SEP_MAP[value] ?? value;
}

export function resolveCardSep(value: string): string {
  return CARD_SEP_MAP[value] ?? value;
}
