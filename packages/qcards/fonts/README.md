# Fonts

`dejavu.ts` holds DejaVu Sans (regular and bold), subset and base64-encoded.

## Why it exists

jsPDF's built-in fonts are the 14 standard PDF Type 1 faces, which use WinAnsi
encoding. WinAnsi has no Cyrillic, Greek or CJK, and jsPDF truncates each
codepoint to its low byte, so `список` was written into the PDF as `A?8A>:`.
PDF itself handles Unicode; the fix is to embed a font that covers the scripts.

## Coverage

Latin including Extended-A (so Polish, Czech, Turkish), Greek, Cyrillic, general
punctuation and the euro sign. Not CJK: those fonts run to several MB, which is
more than this feature is worth in a browser extension.

The exporters only embed it when a set actually contains a character outside
Latin-1. A purely English or German deck still uses Helvetica and its PDF stays
about 3 KB rather than 28 KB.

## Rebuilding

    hb-subset --unicodes="U+0020-017F,U+0370-03FF,U+0400-04FF,U+2010-2027,U+20AC" \
      --output-file=lean.ttf /usr/share/fonts/dejavu-sans-fonts/DejaVuSans.ttf

Repeat for `DejaVuSans-Bold.ttf`, then base64 both into `dejavu.ts`.

## Licence

DejaVu Sans is Bitstream Vera licensed. `DejaVu-LICENSE.txt` is the full text
and must ship with any redistribution, which includes the built extension.
