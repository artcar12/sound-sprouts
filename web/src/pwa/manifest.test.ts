import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * The web app manifest and the iOS tags (SPEC 19.1): colors follow the default style's tokens
 * (SPEC 3.2), the app opens standalone at the root, and every icon it names is shipped.
 * tests/test_pwa.py checks the icon files' sizes and the server's headers.
 */

const WEB = join(__dirname, "..", "..");
const manifest = JSON.parse(readFileSync(join(WEB, "public", "manifest.webmanifest"), "utf8")) as {
  start_url: string;
  scope: string;
  display: string;
  theme_color: string;
  background_color: string;
  icons: { src: string; sizes: string; purpose: string }[];
};
const css = readFileSync(join(WEB, "src", "styles.css"), "utf8");
const html = readFileSync(join(WEB, "index.html"), "utf8");

function rootToken(name: string): string {
  const root = /:root\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
  return new RegExp(`--${name}:\\s*([^;]+);`).exec(root)?.[1]?.trim() ?? "";
}

describe("web app manifest (SPEC 19.1)", () => {
  it("uses the soft style's background and accent", () => {
    expect(manifest.background_color).toBe(rootToken("bg"));
    expect(manifest.theme_color).toBe(rootToken("accent"));
    expect(html).toContain(`<meta name="theme-color" content="${rootToken("accent")}" />`);
  });

  it("opens standalone at the app root", () => {
    expect(manifest).toMatchObject({ start_url: "/", scope: "/", display: "standalone" });
  });

  it("names icons for every purpose the platforms need", () => {
    const has = (sizes: string, purpose: string) => manifest.icons.some((i) => i.sizes === sizes && i.purpose === purpose);
    expect(has("192x192", "any") && has("512x512", "any") && has("512x512", "maskable")).toBe(true);
  });

  it("index.html links the manifest and carries the iOS home-screen tags, and keeps no-referrer", () => {
    for (const tag of [
      '<link rel="manifest" href="/manifest.webmanifest" />',
      '<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />',
      '<meta name="apple-mobile-web-app-capable" content="yes" />',
      '<meta name="apple-mobile-web-app-title"',
      '<meta name="referrer" content="no-referrer" />',
    ]) {
      expect(html).toContain(tag);
    }
  });
});
