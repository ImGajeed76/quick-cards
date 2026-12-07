// Tiny valid PNGs, generated rather than committed as binaries: the tests
// need known aspect ratios, and 40x10 vs 10x40 is the whole point.

export const WIDE_PNG = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAACgAAAAKCAIAAABJ+IsHAAAAGklEQVR4nGP4z8AwIGhgbB21eNTiUYuHhcUAaRuOgDO6NfgAAAAASUVORK5CYII="), (c) => c.charCodeAt(0));
export const TALL_PNG = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAoAAAAoCAIAAABINPzXAAAAGklEQVR4nGP4z8CAB+GTG5UelR6VHpUelNIAwyKOgN7qCFQAAAAASUVORK5CYII="), (c) => c.charCodeAt(0));
export const SQUARE_PNG = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAABQAAAAUCAIAAAAC64paAAAAG0lEQVR4nGP4z8BANiJf56jmUc2jmkc1U0UzADHNjoAymaoJAAAAAElFTkSuQmCC"), (c) => c.charCodeAt(0));
