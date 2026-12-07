// The popup's button styles, written once instead of pasted at every call site.
//
// Strings rather than a Button component because the variants differ in small,
// deliberate ways that a prop matrix would obscure: the copy button has no
// disabled state, and the icon-less download buttons carry no gap.

const BASE =
  "ring-offset-background focus-visible:ring-ring inline-flex h-9 w-full items-center justify-center rounded-md text-sm font-medium whitespace-nowrap focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none";

/** Bordered button, no icon. */
export const BTN_OUTLINE = `${BASE} border-input bg-background hover:bg-accent hover:text-accent-foreground border transition-colors duration-150`;

/** Bordered button with a leading icon. */
export const BTN_OUTLINE_ICON = `${BASE} border-input bg-background hover:bg-accent hover:text-accent-foreground gap-2 border transition-colors duration-150`;

/** Filled button with a leading icon, used for the primary action on a screen. */
export const BTN_PRIMARY_ICON = `${BASE} bg-primary text-primary-foreground hover:bg-primary/90 gap-2 transition-colors duration-200 disabled:pointer-events-none disabled:opacity-50`;

/** Filled button whose colours flip once pressed (the copy buttons). */
export const BTN_COPY = `${BASE} gap-2 transition-colors duration-200`;
export const BTN_COPY_IDLE = "bg-primary text-primary-foreground hover:bg-primary/90";
export const BTN_COPY_DONE = "bg-primary/20 text-primary";

/** The text input and its border, shared by the Anki, Knowt and separator fields. */
export const INPUT_SHELL =
  "border-input bg-background ring-offset-background focus-within:ring-ring flex h-9 w-full items-center rounded-md border text-sm focus-within:ring-2 focus-within:ring-offset-2";

/** The "Back" link at the top of every secondary screen. */
export const BTN_BACK =
  "text-muted-foreground hover:text-foreground focus-visible:ring-ring -ml-1 inline-flex items-center gap-1.5 rounded-sm text-sm transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none";

/** Failed-media log button shared between the Anki and Export screens. */
export const BTN_FAILED_MEDIA = `${BASE} border px-3 transition-colors duration-150`;
export const BTN_FAILED_MEDIA_IDLE =
  "bg-destructive/5 hover:bg-destructive/10 border-destructive/20";
export const BTN_FAILED_MEDIA_DONE = "bg-primary/20 text-primary border-transparent";

/** Inline error banner shared between the Anki and Export screens. */
export const ALERT_ERROR =
  "border-destructive/20 bg-destructive/5 text-destructive flex items-start gap-2 rounded-md border px-3 py-2 text-xs";
