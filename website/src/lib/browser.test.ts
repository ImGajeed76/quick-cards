import { describe, expect, test } from "bun:test";
import { BROWSER_STORES, detectBrowser, orderedStores } from "./browser";

describe("detectBrowser", () => {
  test("detects desktop Firefox and Gecko forks", () => {
    expect(
      detectBrowser("Mozilla/5.0 (X11; Linux x86_64; rv:136.0) Gecko/20100101 Firefox/136.0"),
    ).toBe("firefox");
    expect(
      detectBrowser(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 14.7; rv:136.0) Gecko/20100101 Firefox/136.0",
      ),
    ).toBe("firefox");
  });

  test("excludes SeaMonkey from Firefox", () => {
    expect(
      detectBrowser(
        "Mozilla/5.0 (X11; Linux x86_64; rv:91.0) Gecko/20100101 Firefox/91.0 SeaMonkey/2.53.18",
      ),
    ).toBe("other");
  });

  test("detects desktop Chromium browsers", () => {
    expect(
      detectBrowser(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36",
      ),
    ).toBe("chromium");
    expect(
      detectBrowser(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36 Edg/134.0.0.0",
      ),
    ).toBe("chromium");
    expect(
      detectBrowser(
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36 OPR/118.0.0.0",
      ),
    ).toBe("chromium");
  });

  test("returns other for Safari, mobile browsers, and bots", () => {
    expect(
      detectBrowser(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
      ),
    ).toBe("other");
    expect(
      detectBrowser(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/134.0.0.0 Mobile/15E148 Safari/604.1",
      ),
    ).toBe("other");
    expect(
      detectBrowser(
        "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Mobile Safari/537.36",
      ),
    ).toBe("other");
    expect(
      detectBrowser("Mozilla/5.0 (Android 14; Mobile; rv:136.0) Gecko/136.0 Firefox/136.0"),
    ).toBe("other");
    expect(detectBrowser("Mozilla/5.0 (compatible; Googlebot/2.1)")).toBe("other");
    expect(detectBrowser("")).toBe("other");
  });

  test("excludes modern rendering crawlers and headless browsers", () => {
    expect(
      detectBrowser(
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.6998.165 Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
      ),
    ).toBe("other");
    expect(
      detectBrowser(
        "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm) Chrome/134.0.0.0 Safari/537.36",
      ),
    ).toBe("other");
    expect(
      detectBrowser(
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/134.0.0.0 Safari/537.36",
      ),
    ).toBe("other");
  });

  test("excludes embedded Chromium runtimes (Electron, QtWebEngine, Android WebView)", () => {
    expect(
      detectBrowser(
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.6099.268 Electron/28.3.3 Safari/537.36",
      ),
    ).toBe("other");
    expect(
      detectBrowser(
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) QtWebEngine/6.6.2 Chrome/112.0.5615.213 Safari/537.36",
      ),
    ).toBe("other");
    expect(
      detectBrowser(
        "Mozilla/5.0 (Linux; U; en-US; wv) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36",
      ),
    ).toBe("other");
  });

  test("excludes incompatible Goanna/XUL forks that include Firefox/", () => {
    expect(
      detectBrowser(
        "Mozilla/5.0 (X11; Linux x86_64; rv:102.0) Gecko/20100101 Goanna/6.6 Firefox/102.0 PaleMoon/33.0.0",
      ),
    ).toBe("other");
    expect(
      detectBrowser(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:68.0) Gecko/20100101 Goanna/6.2 Firefox/68.0 Basilisk/20240101",
      ),
    ).toBe("other");
  });

  test("excludes Android tablets and phones in desktop mode via runtime hints", () => {
    const linuxChromeUa =
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36";
    const linuxFirefoxUa = "Mozilla/5.0 (X11; Linux x86_64; rv:136.0) Gecko/20100101 Firefox/136.0";

    expect(detectBrowser(linuxChromeUa, { uaDataMobile: true })).toBe("other");
    expect(detectBrowser(linuxChromeUa, { uaDataPlatform: "Android" })).toBe("other");
    expect(detectBrowser(linuxFirefoxUa, { coarsePointerOnly: true })).toBe("other");
    // Real Linux desktop with mouse/trackpad still classifies normally
    expect(
      detectBrowser(linuxChromeUa, {
        uaDataMobile: false,
        uaDataPlatform: "Linux",
        coarsePointerOnly: false,
      }),
    ).toBe("chromium");
    expect(detectBrowser(linuxFirefoxUa, { coarsePointerOnly: false })).toBe("firefox");
  });
});

describe("orderedStores", () => {
  test("puts Firefox first when Firefox is detected", () => {
    expect(orderedStores("firefox")).toEqual([BROWSER_STORES.firefox, BROWSER_STORES.chromium]);
  });

  test("puts Chrome first for Chromium and other", () => {
    expect(orderedStores("chromium")).toEqual([BROWSER_STORES.chromium, BROWSER_STORES.firefox]);
    expect(orderedStores("other")).toEqual([BROWSER_STORES.chromium, BROWSER_STORES.firefox]);
  });
});
