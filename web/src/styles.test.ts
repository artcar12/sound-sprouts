import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The look lives in styles.css as tokens (SPEC 3.2). This suite parses the stylesheet and checks
 * every style block: :root (the soft default) and each :root[data-style="<id>"] override block.
 *
 * - WCAG 2.x contrast for the pair table below (text 4.5:1, non-text 3:1).
 * - --tap is 44px on :root and no other block sets it.
 * - Error, warning and info backgrounds are apart in hue, and the accent is apart from error and warning.
 * - No color literal (hex, rgb/rgba/hsl/hwb, or a named color) outside a custom property declared in
 *   a token block: :root, :root[data-style] and the .kid block (kid mode's child-facing colors).
 * - A :root[data-style] block holds token overrides only, and every var() a rule reads is a token
 *   some token block declares, so overriding tokens restyles the whole parent UI.
 */

const CSS = readFileSync(join(__dirname, "styles.css"), "utf8");

type Decl = { prop: string; value: string };
type Rule = { selector: string; media: string | null; decls: Decl[] };

function parse(css: string): Rule[] {
  const src = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const rules: Rule[] = [];
  const walk = (text: string, media: string | null) => {
    let i = 0;
    while (i < text.length) {
      const open = text.indexOf("{", i);
      if (open === -1) break;
      const prelude = text.slice(i, open).trim();
      let depth = 1;
      let j = open + 1;
      while (j < text.length && depth > 0) {
        if (text[j] === "{") depth++;
        else if (text[j] === "}") depth--;
        j++;
      }
      const body = text.slice(open + 1, j - 1);
      if (/^@(media|supports)/.test(prelude)) walk(body, prelude);
      else if (/^@keyframes/.test(prelude)) walk(body, prelude);
      else {
        const decls = body
          .split(";")
          .map((d) => d.trim())
          .filter(Boolean)
          .map((d) => {
            const k = d.indexOf(":");
            return { prop: d.slice(0, k).trim(), value: d.slice(k + 1).trim() };
          });
        rules.push({ selector: prelude.replace(/\s+/g, " "), media, decls });
      }
      i = j;
    }
  };
  walk(src, null);
  return rules;
}

const STYLE_SELECTOR = /^:root\[data-style="([a-z-]+)"\]$/;
const isTokenBlock = (r: Rule) => r.media === null && (r.selector === ":root" || r.selector === ".kid" || STYLE_SELECTOR.test(r.selector));

// CSS named colors (CSS Color 4), minus transparent and currentcolor, which carry no palette.
const NAMED = new Set(
  (
    "aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood " +
    "cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray " +
    "darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen " +
    "darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue " +
    "firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew " +
    "hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan " +
    "lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray " +
    "lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue " +
    "mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred " +
    "midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid " +
    "palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple " +
    "rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue " +
    "slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white " +
    "whitesmoke yellow yellowgreen"
  ).split(" "),
);

/** The color literals in a declaration value (quoted strings, such as font names, are skipped). */
function colorLiterals(value: string): string[] {
  const v = value.replace(/"[^"]*"|'[^']*'/g, "");
  const found = [...v.matchAll(/#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/gi)].map((m) => m[0]);
  for (const word of v.toLowerCase().match(/[a-z-]+/g) ?? []) if (NAMED.has(word)) found.push(word);
  return found;
}

const RULES = parse(CSS);
const ROOT = RULES.filter((r) => r.selector === ":root" && r.media === null);
const KID = RULES.filter((r) => r.selector === ".kid" && r.media === null);

function tokensOf(rules: Rule[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const r of rules) for (const d of r.decls) if (d.prop.startsWith("--")) out[d.prop] = d.value;
  return out;
}

/** Every style: soft is :root alone; another style is :root with its override block on top. */
function styles(rules: Rule[]): Record<string, Record<string, string>> {
  const base = tokensOf(rules.filter((r) => r.selector === ":root" && r.media === null));
  const out: Record<string, Record<string, string>> = { soft: base };
  for (const r of rules) {
    const m = STYLE_SELECTOR.exec(r.selector);
    if (m && r.media === null) out[m[1] as string] = { ...base, ...tokensOf([r]) };
  }
  return out;
}

type RGB = { r: number; g: number; b: number; a: number };

function resolve(tokens: Record<string, string>, value: string, seen: string[] = []): string {
  const m = /^var\((--[\w-]+)(?:\s*,\s*(.+))?\)$/.exec(value.trim());
  if (!m) return value.trim();
  const name = m[1] as string;
  if (seen.includes(name)) throw new Error(`var() cycle: ${[...seen, name].join(" -> ")}`);
  const next = tokens[name] ?? m[2];
  if (next === undefined) throw new Error(`undefined token ${name}`);
  return resolve(tokens, next, [...seen, name]);
}

function toRGB(value: string): RGB {
  const v = value.trim().toLowerCase();
  const hex = /^#([0-9a-f]{3,8})$/.exec(v);
  if (hex) {
    let h = hex[1] as string;
    if (h.length <= 4) h = [...h].map((c) => c + c).join("");
    const n = (i: number) => parseInt(h.slice(i, i + 2), 16);
    return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) / 255 : 1 };
  }
  const fn = /^rgba?\((.+)\)$/.exec(v);
  if (fn) {
    const parts = (fn[1] as string).split(/[\s,/]+/).filter(Boolean);
    const ch = (p: string) => (p.endsWith("%") ? (parseFloat(p) / 100) * 255 : parseFloat(p));
    const alpha = parts[3] === undefined ? 1 : parts[3].endsWith("%") ? parseFloat(parts[3]) / 100 : parseFloat(parts[3]);
    return { r: ch(parts[0] as string), g: ch(parts[1] as string), b: ch(parts[2] as string), a: alpha };
  }
  if (v === "white") return { r: 255, g: 255, b: 255, a: 1 };
  throw new Error(`not a color: ${value}`);
}

function color(tokens: Record<string, string>, name: string): RGB {
  const c = toRGB(resolve(tokens, `var(${name})`));
  if (c.a !== 1) throw new Error(`${name} is not opaque, so its contrast is not fixed`);
  return c;
}

function luminance({ r, g, b }: RGB): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(a: RGB, b: RGB): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

function hue({ r, g, b }: RGB): number {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d === 0) return 0;
  let h: number;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

const hueGap = (a: number, b: number) => {
  const d = Math.abs(a - b) % 360;
  return Math.min(d, 360 - d);
};

// [foreground, background]: text pairs need 4.5:1 (WCAG 1.4.3), non-text pairs 3:1 (1.4.11).
const TEXT_PAIRS: [string, string][] = [
  ["--ink", "--bg"],
  ["--ink", "--panel"],
  ["--ink", "--panel-tint"],
  ["--muted", "--bg"],
  ["--muted", "--panel"],
  ["--muted", "--panel-tint"],
  ["--muted", "--neutral-bg"],
  ["--accent", "--panel"],
  ["--accent", "--bg"],
  ["--accent", "--accent-soft"],
  ["--accent-ink", "--accent"],
  ["--on-danger", "--error-ink"],
  ["--ok-ink", "--ok-bg"],
  ["--ok-ink", "--accent-soft"],
  ["--warn-ink", "--warn-bg"],
  ["--error-ink", "--error-bg"],
  ["--error-ink", "--panel"],
  ["--info-ink", "--info-bg"],
  ["--info-ink", "--panel"],
];
const NON_TEXT_PAIRS: [string, string][] = [
  ["--field-line", "--field-bg"],
  ["--focus", "--bg"],
  ["--focus", "--panel"],
  ["--accent", "--panel"],
  ["--ok-line", "--panel"],
  ["--warn-line", "--panel"],
  ["--error-line", "--panel"],
  ["--info-line", "--panel"],
];

const STYLES = styles(RULES);

describe("styles.css token blocks", () => {
  it("has the soft default on :root", () => {
    expect(ROOT).toHaveLength(1);
    expect(Object.keys(STYLES)).toContain("soft");
  });

  describe.each(Object.entries(STYLES))("style %s", (_id, tokens) => {
    it.each(TEXT_PAIRS)("text %s on %s is at least 4.5:1", (fg, bg) => {
      expect(contrast(color(tokens, fg), color(tokens, bg))).toBeGreaterThanOrEqual(4.5);
    });

    it.each(NON_TEXT_PAIRS)("non-text %s on %s is at least 3:1", (fg, bg) => {
      expect(contrast(color(tokens, fg), color(tokens, bg))).toBeGreaterThanOrEqual(3);
    });

    it("keeps error, warning and info apart in hue, and the accent apart from error and warning", () => {
      const [error, warn, info] = ["--error-bg", "--warn-bg", "--info-bg"].map((t) => hue(color(tokens, t))) as [number, number, number];
      expect(hueGap(error, warn)).toBeGreaterThanOrEqual(40);
      expect(hueGap(error, info)).toBeGreaterThanOrEqual(40);
      expect(hueGap(warn, info)).toBeGreaterThanOrEqual(40);
      const accent = hue(color(tokens, "--accent"));
      expect(hueGap(accent, error)).toBeGreaterThanOrEqual(30);
      expect(hueGap(accent, warn)).toBeGreaterThanOrEqual(30);
    });

    it("keeps the 44px touch target", () => {
      expect(tokens["--tap"]).toBe("44px");
    });
  });

  it("sets --tap only on :root", () => {
    const setters = RULES.filter((r) => r.decls.some((d) => d.prop === "--tap")).map((r) => r.selector);
    expect(setters).toEqual([":root"]);
  });

  it("has no color literal outside the custom properties of a token block", () => {
    const stray: string[] = [];
    for (const r of RULES) {
      for (const d of r.decls) {
        if (isTokenBlock(r) && d.prop.startsWith("--")) continue;
        const lits = colorLiterals(d.value);
        if (lits.length) stray.push(`${r.media ? r.media + " " : ""}${r.selector} { ${d.prop}: ${d.value} }`);
      }
    }
    expect(stray).toEqual([]);
  });

  it("sees literals of every kind (the rule above is not vacuous)", () => {
    expect(colorLiterals("1px solid #abc")).toEqual(["#abc"]);
    expect(colorLiterals("rgba(0, 0, 0, 0.4)")).toEqual(["rgba("]);
    expect(colorLiterals("hsl(10 20% 30%)")).toEqual(["hsl("]);
    expect(colorLiterals("2px solid White")).toEqual(["white"]);
    expect(colorLiterals('ui-rounded, "Nunito", system-ui')).toEqual([]);
    expect(colorLiterals("color-mix(in srgb, var(--accent) 25%, transparent)")).toEqual([]);
  });

  it("reads only tokens that a token block declares", () => {
    const declared = new Set([...Object.keys(tokensOf(ROOT)), ...Object.keys(tokensOf(KID))]);
    // Per-rule knobs a rule sets for itself or for its children (picture size, hold and timer lengths).
    for (const r of RULES) for (const d of r.decls) if (d.prop.startsWith("--") && !isTokenBlock(r)) declared.add(d.prop);
    const missing: string[] = [];
    for (const r of RULES)
      for (const d of r.decls)
        for (const m of d.value.matchAll(/var\((--[\w-]+)(\s*,)?/g)) {
          const hasFallback = Boolean(m[2]);
          if (!declared.has(m[1] as string) && !hasFallback) missing.push(`${r.selector} ${d.prop}: ${m[1]}`);
        }
    expect(missing).toEqual([]);
  });

  it("holds only token overrides in a :root[data-style] block", () => {
    for (const r of RULES.filter((x) => STYLE_SELECTOR.test(x.selector))) {
      expect(r.media).toBeNull();
      expect(r.decls.filter((d) => !d.prop.startsWith("--"))).toEqual([]);
    }
  });

  it("switches style by data-style on the root element (proved by parsing an override block)", () => {
    const extra = ':root[data-style="probe"] { --bg: #101010; --ink: #f0f0f0; --panel: #202020; }';
    const probe = styles(parse(CSS + extra));
    expect(Object.keys(probe)).toEqual([...Object.keys(STYLES), "probe"]);
    const p = probe.probe as Record<string, string>;
    expect(p["--bg"]).toBe("#101010");
    // Tokens the block leaves alone fall back to :root, and var() chains resolve through the override.
    expect(p["--accent"]).toBe(STYLES.soft?.["--accent"]);
    expect(resolve(p, "var(--ink)")).toBe("#f0f0f0");
    // The page background and text come from the tokens, so the block restyles them.
    const rootRule = ROOT[0] as Rule;
    expect(rootRule.decls).toContainEqual({ prop: "background", value: "var(--bg)" });
    expect(rootRule.decls).toContainEqual({ prop: "color", value: "var(--ink)" });
  });

  it("gives each banner state a 4px left edge in its own line color", () => {
    const banner = (sel: string) => RULES.find((r) => r.selector === sel)?.decls ?? [];
    expect(banner(".banner")).toContainEqual({ prop: "border-left", value: "4px solid var(--banner-line, transparent)" });
    for (const [sel, line] of [
      [".banner.error", "--error-line"],
      [".banner.info", "--info-line"],
      [".banner.warn, .banner.notice", "--warn-line"],
      [".banner.ok", "--ok-line"],
    ] as const)
      expect(banner(sel)).toContainEqual({ prop: "--banner-line", value: `var(${line})` });
  });

  it("draws panels, cards, fieldsets and the top bar with soft shadows over a transparent edge", () => {
    for (const sel of [".panel", ".card", "fieldset", ".topbar"]) {
      const decls = RULES.find((r) => r.selector === sel)?.decls ?? [];
      expect(decls, sel).toContainEqual({ prop: "box-shadow", value: "var(--shadow-sm)" });
      expect(decls.some((d) => d.prop.startsWith("border") && d.value.includes("var(--panel-border)")), sel).toBe(true);
    }
  });
});
