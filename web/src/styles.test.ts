import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { KID_COLOR_IDS } from "./kid/colors";
import { ALL_THEMES } from "./kid/themes";
import { STYLE_IDS } from "./session";

/**
 * The look lives in styles.css as tokens (SPEC 3.2). This suite parses the stylesheet and checks
 * every style block: :root (the soft default) and each :root[data-style="<id>"] override block.
 *
 * - WCAG 2.x contrast for the pair table below (text 4.5:1, non-text 3:1).
 * - --tap is 44px on :root and no other block sets it.
 * - Error, warning and info backgrounds are apart in hue, and the accent is apart from error and warning.
 * - No color literal (hex, rgb/rgba/hsl/hwb, or a named color) outside a custom property declared in
 *   a token block: :root, :root[data-style], the .kid block (kid mode's child-facing colors) and
 *   the [data-kid-colors] blocks (kid mode's pastel schemes, checked in their own suite).
 * - A :root[data-style] block holds token overrides only, and every var() a rule reads is a token
 *   some token block declares, so overriding tokens restyles the whole parent UI.
 * - Kid mode keeps its own look: no style token reaches a child-facing element (see the kid mode
 *   suite at the end).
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
// Kid mode's pastel color schemes (TASK-51): token overrides of the .kid block.
const KID_COLORS_SELECTOR = /^\[data-kid-colors="([a-z-]+)"\]$/;
const isTokenBlock = (r: Rule) =>
  r.media === null && (r.selector === ":root" || r.selector === ".kid" || STYLE_SELECTOR.test(r.selector) || KID_COLORS_SELECTOR.test(r.selector));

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
  ["--warn-ink", "--warn-bg"],
  ["--error-ink", "--error-bg"],
  ["--error-ink", "--panel"],
  ["--info-ink", "--info-bg"],
  ["--info-ink", "--panel"],
  // Body text inside state surfaces (.banner.ok, .confirm and the like) and hints on them.
  ["--ink", "--ok-bg"],
  ["--ink", "--warn-bg"],
  ["--ink", "--error-bg"],
  ["--ink", "--info-bg"],
  ["--muted", "--ok-bg"],
  ["--muted", "--warn-bg"],
  ["--muted", "--error-bg"],
  ["--muted", "--info-bg"],
  // Disabled buttons (TASK-88): the label on its own fill, and a disabled link on what it sits on.
  ["--disabled-ink", "--disabled-bg"],
  ["--disabled-ink", "--bg"],
  ["--disabled-ink", "--panel"],
  ["--disabled-ink", "--panel-tint"],
];
const NON_TEXT_PAIRS: [string, string][] = [
  ["--field-line", "--field-bg"],
  // WCAG 1.4.11 is against adjacent colors: inputs sit on panels and on the tinted sticky bar.
  ["--field-line", "--panel"],
  ["--field-line", "--panel-tint"],
  ["--focus", "--bg"],
  ["--focus", "--panel"],
  ["--accent", "--panel"],
  // Secondary buttons and the focus ring also sit on --panel-tint (nested sections, sticky bar).
  ["--accent", "--panel-tint"],
  ["--focus", "--panel-tint"],
  // The dashed edge of a disabled button against its own fill (TASK-88).
  ["--disabled-line", "--disabled-bg"],
  ["--ok-line", "--panel"],
  ["--warn-line", "--panel"],
  ["--error-line", "--panel"],
  ["--info-line", "--panel"],
  // Chart series on the panel they sit on (TASK-17).
  ["--chart-1", "--panel"],
  ["--chart-2", "--panel"],
  ["--chart-3", "--panel"],
  ["--chart-4", "--panel"],
  ["--chart-5", "--panel"],
  ["--chart-other", "--panel"],
  ["--chart-untagged", "--panel"],
];

const STYLES = styles(RULES);

describe("styles.css token blocks", () => {
  it("has the soft default on :root", () => {
    expect(ROOT).toHaveLength(1);
    expect(Object.keys(STYLES)).toContain("soft");
  });

  it("has a block for each style the household can pick, and no other (SPEC 3.2, SPEC 6 style)", () => {
    // Soft is :root itself; every other style is exactly one :root[data-style] block, outside media.
    const blocks = RULES.flatMap((r) => {
      const m = STYLE_SELECTOR.exec(r.selector);
      return m ? [{ id: m[1] as string, media: r.media }] : [];
    });
    expect(blocks.map((b) => b.id).sort()).toEqual(STYLE_IDS.filter((id) => id !== "soft").sort());
    expect(blocks.every((b) => b.media === null)).toBe(true);
    expect(Object.keys(STYLES).sort()).toEqual([...STYLE_IDS].sort());
    // Selectors that look like a style switch but are not the exact form would be silently ignored.
    expect(RULES.filter((r) => r.selector.includes("data-style") && !STYLE_SELECTOR.test(r.selector)).map((r) => r.selector)).toEqual([]);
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

    it("draws folded and untagged chart values in this style's own greys (TASK-38)", () => {
      expect(color(tokens, "--chart-other")).toEqual(color(tokens, "--field-line"));
      expect(color(tokens, "--chart-untagged")).toEqual(color(tokens, "--muted"));
      // The two greys sit side by side in the error bars, so they must not be the same color.
      expect(color(tokens, "--chart-other")).not.toEqual(color(tokens, "--chart-untagged"));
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

/*
 * Kid mode keeps its own look (SPEC 3.2): no :root[data-style] block may restyle what the child sees.
 *
 * Kid mode mixes two kinds of element. Child-facing ones (the start, empty and end screens, the
 * activity stage, pictures, feedback, reward) must read only tokens declared on .kid, which no style
 * changes. Parent-facing ones read the shared tokens on purpose: the grown-ups' tap button (.taps,
 * .taps-fill, .taps-label), the parent zone (.parent-zone, .parent-line), the score bar (.scorebar,
 * .score, .score-*), the second tap (.second-tap*), .parent-details, the scoring tips (.scoring-tips*),
 * the gate (.gate*), the session's suggestions in the parent menu (.menu-suggestions), the
 * done screen's grown-up line (.end-hint, borrowing .hint), and the
 * shared parent classes kid mode borrows (.banner, .loading, .stack,
 * button.primary/.secondary/.link).
 *
 * CHILD_FACING lists every child-facing element as its tag and classes. For each one the test finds
 * every rule that can match it (shared element rules such as h1 and button included, ancestors
 * ignored so it over-matches rather than misses), works out which declarations win the cascade
 * (specificity, then source order, with shorthands such as border and background covering their
 * longhands), and checks that every var() a winning declaration reads is kid-safe: declared on
 * .kid, a per-rule knob that no token block declares (--pic, --ms), or --tap (44px, set only on
 * :root and never overridden). Inherited values come through .kid, which must set color and
 * font-family itself so :root's never reach the child. Rules for states (:focus-visible, :disabled,
 * [aria-disabled]) are left out: the focus ring is for keyboard users, and child-facing controls
 * are never disabled.
 *
 * A second check classifies every class kid mode and its activities render, so a new child-facing
 * class cannot slip in unlisted.
 */

type El = { tag: string; classes: string[] };
const el = (tag: string, ...classes: string[]): El => ({ tag, classes });
const CHILD_FACING: El[] = [
  el("main", "kid", "kid-center"),
  el("header", "kid-top"),
  el("div", "progress"),
  el("span", "progress-bar"),
  el("p", "last-one"),
  el("section", "kid-center", "start-screen"),
  el("section", "kid-center", "empty-screen"),
  el("section", "kid-center", "end-screen"),
  el("h1", "kid-hello"),
  el("button", "big-start"),
  el("p", "kid-text"),
  el("p", "kid-subtext"),
  el("p", "end-trophy"),
  el("p", "sticker-row"),
  el("span", "sticker"),
  el("button", "reward"),
  el("span", "reward-sticker"),
  el("span", "reward-text"),
  el("section", "activity", "say-it"),
  el("section", "activity", "minimal-pairs"),
  el("section", "activity", "listening"),
  el("div", "stage"),
  el("div", "mismatch"),
  el("div", "pair"),
  el("figure", "pair-card", "intended"),
  el("figcaption"),
  el("span", "intended-mark"),
  el("span", "sound-bubble"),
  el("span", "pic", "pic-xl", "pic-missing"),
  el("img", "pic", "pic-xl"),
  el("div", "play"),
  el("button", "play-button"),
  el("p", "play-problem"),
  el("div", "feedback", "feedback-praise"),
  el("div", "feedback", "feedback-encourage"),
  el("span", "feedback-icon"),
  el("span", "feedback-text"),
];
const PARENT_FACING_CLASSES = new Set(
  (
    "taps corner taps-fill taps-label parent-zone parent-line scorebar score score-icon score-correct " +
    "score-close score-not_yet second-tap second-tap-title second-tap-tip second-tap-options second-tap-timer skip " +
    "parent-details scoring-tips scoring-tips-actions gate gate-backdrop gate-hint menu-suggestions banner error warn " +
    "loading stack end-hint hint " +
    "primary secondary link"
  ).split(" "),
);
// A status line the grown-up reads, shown on the child's stage: it keeps the warning colors so it
// reads as a warning in every style, while its shape is kid mode's own.
const CHILD_FACING_ALLOWED: Record<string, string[]> = { "play-problem": ["--warn-bg", "--warn-ink"] };

const SHORTHANDS: Record<string, string[]> = (() => {
  const sides = ["top", "right", "bottom", "left"];
  const parts = ["color", "width", "style"];
  return {
    border: [...sides.map((s) => `border-${s}`), ...parts.map((p) => `border-${p}`), ...sides.flatMap((s) => parts.map((p) => `border-${s}-${p}`))],
    ...Object.fromEntries(sides.map((s) => [`border-${s}`, parts.map((p) => `border-${s}-${p}`)])),
    ...Object.fromEntries(parts.map((p) => [`border-${p}`, sides.map((s) => `border-${s}-${p}`)])),
    background: ["background-color", "background-image", "background-position", "background-size", "background-repeat"],
    font: ["font-family", "font-size", "font-weight", "font-style", "line-height"],
    outline: ["outline-color", "outline-width", "outline-style"],
  };
})();
const covers = (prop: string, key: string) => prop === key || (SHORTHANDS[prop]?.includes(key) ?? false);

function specificity(part: string): number {
  const ids = (part.match(/#[\w-]+/g) ?? []).length;
  const cls = (part.match(/\.[\w-]+|\[[^\]]*\]|:(?!:)[\w-]+/g) ?? []).length;
  const tags = (part.match(/(^|[\s>+~])[a-z][\w-]*/gi) ?? []).length;
  return ids * 10000 + cls * 100 + tags;
}

/** The highest specificity of a selector part that matches the element, or null (state rules skipped). */
function matchSpecificity(selector: string, e: El): number | null {
  let best: number | null = null;
  for (const part of selector.split(",").map((p) => p.trim())) {
    const compound = part.split(/\s*[\s>+~]\s*/).pop() as string;
    if (/[:[]/.test(compound)) continue;
    const tag = /^[a-z][\w-]*/i.exec(compound)?.[0];
    const classes = (compound.match(/\.[\w-]+/g) ?? []).map((c) => c.slice(1));
    if (tag && tag !== e.tag) continue;
    if (!classes.every((c) => e.classes.includes(c))) continue;
    const s = specificity(part);
    if (best === null || s > best) best = s;
  }
  return best;
}

type Win = { selector: string; prop: string; value: string };

/** The declarations that win the cascade for the element on at least one property. */
function winning(rules: Rule[], e: El): Win[] {
  const cands: { spec: number; order: number; w: Win }[] = [];
  rules.forEach((r, order) => {
    if (r.media?.startsWith("@keyframes") || r.selector === ":root" || STYLE_SELECTOR.test(r.selector)) return;
    const spec = matchSpecificity(r.selector, e);
    if (spec === null) return;
    for (const d of r.decls) cands.push({ spec, order, w: { selector: r.selector, prop: d.prop, value: d.value } });
  });
  const beats = (a: (typeof cands)[0], b: (typeof cands)[0]) => a.spec > b.spec || (a.spec === b.spec && a.order > b.order);
  return cands
    .filter((c) =>
      [c.w.prop, ...(SHORTHANDS[c.w.prop] ?? [])].some((key) => !cands.some((o) => o !== c && covers(o.w.prop, key) && beats(o, c))),
    )
    .map((c) => c.w);
}

function kidSafe(rules: Rule[]): Set<string> {
  const root = rules.filter((r) => r.selector === ":root");
  const rootTokens = new Set(Object.keys(tokensOf(root)));
  const safe = new Set([...Object.keys(tokensOf(rules.filter((r) => r.selector === ".kid" && r.media === null))), "--tap"]);
  for (const r of rules)
    if (!isTokenBlock(r)) for (const d of r.decls) if (d.prop.startsWith("--") && !rootTokens.has(d.prop)) safe.add(d.prop);
  for (const r of rules.filter((x) => STYLE_SELECTOR.test(x.selector))) for (const d of r.decls) if (!rootTokens.has(d.prop)) safe.delete(d.prop);
  return safe;
}

/** Every var() a child-facing element reads that a style could change, as "<el> <selector> { prop: value }". */
function kidLeaks(rules: Rule[]): string[] {
  const safe = kidSafe(rules);
  const leaks: string[] = [];
  for (const e of CHILD_FACING) {
    const allowed = new Set(e.classes.flatMap((c) => CHILD_FACING_ALLOWED[c] ?? []));
    for (const w of winning(rules, e))
      for (const m of w.value.matchAll(/var\((--[\w-]+)/g)) {
        const name = m[1] as string;
        if (!safe.has(name) && !allowed.has(name)) leaks.push(`${e.tag}.${e.classes.join(".")} ${w.selector} { ${w.prop}: ${w.value} }`);
      }
  }
  // Inherited: whatever :root sets through a token and .kid does not set again reaches the child.
  const kidDecls = rules.filter((r) => r.selector === ".kid" && r.media === null).flatMap((r) => r.decls);
  for (const d of rules.filter((r) => r.selector === ":root" && r.media === null).flatMap((r) => r.decls))
    if (!d.prop.startsWith("--") && /var\(/.test(d.value) && !kidDecls.some((k) => k.prop === d.prop))
      leaks.push(`.kid inherits ${d.prop}: ${d.value} from :root`);
  for (const d of kidDecls)
    if (!d.prop.startsWith("--"))
      for (const m of d.value.matchAll(/var\((--[\w-]+)/g)) if (!safe.has(m[1] as string)) leaks.push(`.kid { ${d.prop}: ${d.value} }`);
  return leaks;
}

const KID_SOURCES = ["kid/KidMode.tsx", "activities/shared.tsx", "activities/MinimalPairs.tsx", "activities/SayIt.tsx", "activities/Listening.tsx"].map((f) => ({
  file: f,
  text: readFileSync(join(__dirname, f), "utf8"),
}));

describe("kid mode keeps its own look", () => {
  it("lets no style reach a child-facing element", () => {
    expect(kidLeaks(RULES)).toEqual([]);
  });

  it("catches a leak (the check above is not vacuous)", () => {
    // A child-facing rule reading a parent token.
    expect(kidLeaks(parse(CSS + ".kid-text { color: var(--ink); }"))).toContain("p.kid-text .kid-text { color: var(--ink) }");
    // A shared element rule reaching the child's greeting when .kid stops re-declaring the heading tokens.
    const bare = parse(CSS).map((r) =>
      r.selector === ".kid" ? { ...r, decls: r.decls.filter((d) => d.prop !== "--font-heading" && d.prop !== "--heading-weight") } : r,
    );
    expect(kidLeaks(bare)).toContain("h1.kid-hello h1, h2, h3, h4 { font-family: var(--font-heading) }");
    // A token a style overrides is never kid-safe, even when a rule sets it for itself.
    expect(kidLeaks(parse(CSS + ':root[data-style="probe"] { --pic: 1px; }'))).not.toEqual([]);
    // A losing declaration is not a leak: .kid-hello's own weight beats the shared h1 rule.
    expect(winning(RULES, el("h1", "kid-hello")).filter((w) => w.prop === "font-weight").map((w) => w.selector)).toEqual([".kid-hello, .kid-text"]);
  });

  it("finds every child-facing element in the kid mode source", () => {
    const all = KID_SOURCES.map((s) => s.text).join("\n");
    for (const e of CHILD_FACING.filter((x) => x.classes.length && !x.classes.includes("pic"))) {
      const first = e.classes[0] as string;
      expect(all, `${e.tag}.${first}`).toMatch(new RegExp(`<${e.tag}\\b[^>]*className=[^>]*\\b${first}\\b`));
    }
  });

  it("classifies every class kid mode renders as child-facing or parent-facing", () => {
    const child = new Set(CHILD_FACING.flatMap((e) => e.classes));
    const unknown: string[] = [];
    for (const { file, text } of KID_SOURCES)
      for (const m of text.matchAll(/className=(?:"([^"]*)"|\{`([^`]*)`\})/g)) {
        const raw = (m[1] ?? m[2] ?? "").replace(/\$\{[^}]*\}/g, "");
        for (const c of raw.split(/\s+/).filter(Boolean))
          // A prefix with a dynamic suffix (theme-, score-, feedback-): its members are listed above.
          if (!child.has(c) && !PARENT_FACING_CLASSES.has(c) && !c.endsWith("-")) unknown.push(`${file}: ${c}`);
      }
    expect(unknown).toEqual([]);
  });
});

/** The last value a top-level rule with exactly this selector gives a property, or undefined. */
function declOf(selector: string, prop: string, media: string | null = null): string | undefined {
  return RULES.filter((r) => r.selector === selector && r.media === media)
    .flatMap((r) => r.decls)
    .filter((d) => d.prop === prop)
    .at(-1)?.value;
}

describe("layout rules jsdom cannot see (TASK-43)", () => {
  it("the gate's tap buttons take every touch: touch-action none, so no tap is swallowed by a pan or a double-tap zoom (TASK-45)", () => {
    expect(declOf(".taps", "touch-action")).toBe("none");
  });

  it("keeps the acknowledgement filled during the third press (TASK-45)", () => {
    expect(declOf('.taps[data-taps="3"] .taps-fill', "width")).toBe("100%");
  });

  it("the Grown-ups corner sits above the sticker overlay and below the gate (SPEC 10)", () => {
    const corner = Number(declOf(".taps.corner", "z-index"));
    expect(declOf(".taps", "position")).toBe("relative");
    expect(corner).toBeGreaterThan(Number(declOf(".reward", "z-index")));
    expect(corner).toBeLessThan(Number(declOf(".gate-backdrop", "z-index")));
  });

  it("a fieldset's legend sits inside the panel, not on its top edge (SPEC 3.2)", () => {
    expect(declOf("legend", "float")).toBe("left");
    expect(declOf("legend", "width")).toBe("100%");
    expect(declOf("legend + *", "clear")).toBe("both");
  });

  it("a setting row lines its control up with the name on the first line, not the paragraph's middle (TASK-90)", () => {
    expect(declOf("label.check.setting", "align-items")).toBe("flex-start");
    expect(declOf("label.check.setting input", "margin-top")).toBe("calc((1.5rem - 24px) / 2)");
    // The nudge's 1.5rem is the :root line-height; a change there must change the nudge too.
    expect(declOf(":root", "line-height")).toBe("1.5");
    expect(declOf(".setting-text", "flex-direction")).toBe("column");
    expect(declOf(".setting-name", "font-weight")).toBe("600");
  });

  it("the parent nav wraps instead of scrolling, so no link is clipped on a phone (SPEC 3.2)", () => {
    expect(declOf(".topbar nav", "flex-wrap")).toBe("wrap");
    expect(declOf(".topbar nav", "overflow-x")).toBeUndefined();
  });

  it("the Approved status pill uses the ok state colors in every style", () => {
    expect(declOf(".status.approved", "background")).toBe("var(--ok-bg)");
    expect(declOf(".status.approved", "color")).toBe("var(--ok-ink)");
  });
});

/**
 * Disabled buttons (TASK-88). One state rule draws every disabled button, whatever its variant, with
 * the --disabled-* tokens: a neutral fill, a grey label (checked at 4.5:1 in every style through
 * TEXT_PAIRS) and a dashed edge, never opacity, which faded white-on-green to unreadable. The
 * cascade check below proves the state rule beats each variant's own fill, label and edge.
 */
const DISABLED_SELECTOR = 'button:disabled, button[aria-disabled="true"], .button[aria-disabled="true"]';
const DISABLED_LINK_SELECTOR = 'button.link:disabled, button.link[aria-disabled="true"]';

/** The declarations of the given props that win for the element, state rules included. */
function winsWithState(e: El, state: string, props: string[]): Record<string, { selector: string; value: string }> {
  const out: Record<string, { selector: string; value: string; spec: number; order: number }> = {};
  RULES.forEach((r, order) => {
    if (r.media !== null || r.selector === ":root" || STYLE_SELECTOR.test(r.selector)) return;
    for (const part of r.selector.split(",").map((x) => x.trim())) {
      const compound = part.split(/\s*[\s>+~]\s*/).pop() as string;
      // Accept the element's own state, drop every other pseudo-class or attribute.
      const bare = compound.replace(state, "");
      if (/[:[]/.test(bare)) continue;
      const tag = /^[a-z][\w-]*/i.exec(bare)?.[0];
      const classes = (bare.match(/\.[\w-]+/g) ?? []).map((c) => c.slice(1));
      if ((tag && tag !== e.tag) || !classes.every((c) => e.classes.includes(c))) continue;
      if (part !== compound) continue; // descendant rules depend on context; none set button colors
      const spec = specificity(part);
      for (const d of r.decls)
        for (const key of props)
          if (covers(d.prop, key)) {
            const cur = out[key];
            if (!cur || spec > cur.spec || (spec === cur.spec && order >= cur.order)) out[key] = { selector: r.selector, value: d.value, spec, order };
          }
    }
  });
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, { selector: v.selector, value: v.value }]));
}

/**
 * Every opening tag of the given JSX element in the source, up to its real closing `>`: a `>` inside
 * a {...} expression (an arrow function, a comparison) or inside a string does not end the tag.
 */
function jsxOpenTags(src: string, tag: string): string[] {
  const out: string[] = [];
  for (const m of src.matchAll(new RegExp(`<${tag}\\b`, "g"))) {
    const start = m.index as number;
    let depth = 0;
    let quote: string | null = null;
    for (let i = start + m[0].length; i < src.length; i++) {
      const ch = src[i] as string;
      if (quote) {
        if (ch === "\\") i++;
        else if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'" || ch === "`") {
        // Outside braces only double and single quotes delimit attribute values; inside, any string.
        if (depth > 0 || ch !== "`") quote = ch;
      } else if (ch === "{") depth++;
      else if (ch === "}") depth--;
      else if (ch === ">" && depth === 0) {
        out.push(src.slice(start, i + 1));
        break;
      }
    }
  }
  return out;
}

/** Whether a JSX opening tag sets disabled or aria-disabled as an attribute (not inside a value). */
function hasDisabled(tag: string): boolean {
  // Blank out quoted values and {...} expressions, keeping only attribute names at the top level.
  let top = "";
  let depth = 0;
  let quote: string | null = null;
  for (let i = 0; i < tag.length; i++) {
    const ch = tag[i] as string;
    if (quote) {
      if (ch === "\\") i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || (ch === "`" && depth > 0)) quote = ch;
    else if (ch === "{") depth++;
    else if (ch === "}") depth--;
    else if (depth === 0) top += ch;
  }
  return /\s(?:aria-)?disabled(?=[\s=/>]|$)/.test(top);
}

const PAINT = ["background-color", "color", "border-top-color", "border-top-style"];

describe("disabled buttons (TASK-88)", () => {
  it("draws the disabled state with tokens, not opacity", () => {
    const decls = RULES.find((r) => r.selector === DISABLED_SELECTOR && r.media === null)?.decls ?? [];
    expect(decls).toContainEqual({ prop: "background", value: "var(--disabled-bg)" });
    expect(decls).toContainEqual({ prop: "color", value: "var(--disabled-ink)" });
    expect(decls).toContainEqual({ prop: "border-color", value: "var(--disabled-line)" });
    expect(decls).toContainEqual({ prop: "border-style", value: "dashed" });
    expect(RULES.filter((r) => /disabled/.test(r.selector) && r.decls.some((d) => d.prop === "opacity")).map((r) => r.selector)).toEqual([]);
  });

  // Every button variant, as a real button (:disabled, [aria-disabled]) and as a .button link.
  const VARIANTS: El[] = [
    el("button"),
    el("button", "primary"),
    el("button", "secondary"),
    el("button", "danger"),
    el("button", "danger-quiet"),
    el("button", "primary", "small"),
    el("button", "secondary", "small"),
    el("button", "score", "score-correct"),
    el("button", "score", "score-close"),
    el("button", "score", "score-not_yet"),
    el("a", "button", "primary"),
    el("a", "button", "secondary"),
  ];
  it.each(VARIANTS.map((v) => [`${v.tag}.${v.classes.join(".")}`, v] as const))("%s takes the disabled fill, label and edge", (_n, v) => {
    const states = v.tag === "a" ? ['[aria-disabled="true"]'] : [":disabled", '[aria-disabled="true"]'];
    for (const state of states) {
      const win = winsWithState(v, state, PAINT);
      for (const key of PAINT) expect(win[key]?.selector, `${state} ${key}`).toBe(DISABLED_SELECTOR);
    }
  });

  it.each([":disabled", '[aria-disabled="true"]'])("keeps a link button bare when %s: grey label, no fill, no edge", (state) => {
    const win = winsWithState(el("button", "link"), state, PAINT);
    expect(win.color?.value).toBe("var(--disabled-ink)");
    expect(win["background-color"]).toEqual({ selector: DISABLED_LINK_SELECTOR, value: "none" });
    expect(win["border-top-style"]).toEqual({ selector: DISABLED_LINK_SELECTOR, value: "none" });
  });

  describe.each(Object.entries(STYLES))("style %s", (_id, tokens) => {
    it("still reads as unavailable: a grey label lighter than the text, on a fill that is not the accent", () => {
      const ink = color(tokens, "--disabled-ink");
      expect(ink).not.toEqual(color(tokens, "--ink"));
      expect(luminance(ink)).toBeGreaterThan(luminance(color(tokens, "--ink")));
      expect(color(tokens, "--disabled-bg")).not.toEqual(color(tokens, "--accent"));
      expect(color(tokens, "--disabled-bg")).not.toEqual(color(tokens, "--error-ink"));
    });
  });

  it("finds a JSX opening tag's real end, past arrow functions and strings in its attributes", () => {
    const src = '<button className="big-start" onClick={() => go(a > b ? "}" : `>`)} disabled>Go</button>';
    expect(jsxOpenTags(src, "button")).toEqual(['<button className="big-start" onClick={() => go(a > b ? "}" : `>`)} disabled>']);
    expect(hasDisabled(jsxOpenTags(src, "button")[0] as string)).toBe(true);
    expect(hasDisabled('<button className="not-disabled-look" onClick={() => x.disabled}>')).toBe(false);
  });

  it("never disables a child-facing kid button, so kid themes never meet the disabled state", () => {
    const childButtons = CHILD_FACING.filter((e) => e.tag === "button").map((e) => e.classes[0] as string);
    let seen = 0;
    for (const { file, text } of KID_SOURCES)
      for (const tag of jsxOpenTags(text, "button")) {
        const m = /\sclassName=(?:"([^"]*)"|\{`([^`]*)`\})/.exec(tag);
        const classes = (m?.[1] ?? m?.[2] ?? "").split(/\s+/);
        if (!classes.some((c) => childButtons.includes(c))) continue;
        seen++;
        expect(hasDisabled(tag), `${file}: ${tag}`).toBe(false);
      }
    // Every child-facing button class is rendered somewhere, so the check above is not vacuous.
    expect(seen).toBeGreaterThanOrEqual(childButtons.length);
  });
});

/**
 * Kid mode's color schemes (SPEC 10, TASK-51). Each pastel scheme is a [data-kid-colors] block that
 * overrides only --theme-bg and --theme-accent on top of .kid; `theme` uses the interest colors from
 * kid/themes.ts instead (every theme and the stars fallback are checked too). The pairs are what
 * kid mode draws with them: kid ink and muted text on the background (greeting, done screen), white
 * on the accent (Start button), and the accent as a non-text mark on the background and on the
 * white cards (progress bar, picture and play-button rings).
 */
const KID_TEXT_PAIRS: [string, string][] = [
  ["--kid-ink", "--theme-bg"],
  ["--kid-muted", "--theme-bg"],
  ["--kid-on-accent", "--theme-accent"],
  ["--kid-ink", "--kid-card"],
];
const KID_NON_TEXT_PAIRS: [string, string][] = [
  ["--theme-accent", "--theme-bg"],
  ["--theme-accent", "--kid-card"],
];
const SCHEME_TOKENS = ["--theme-bg", "--theme-accent"];

function kidSchemes(rules: Rule[]): Record<string, Record<string, string>> {
  const base = tokensOf(rules.filter((r) => r.selector === ".kid" && r.media === null));
  const out: Record<string, Record<string, string>> = {};
  for (const r of rules) {
    const m = KID_COLORS_SELECTOR.exec(r.selector);
    if (m && r.media === null) out[m[1] as string] = { ...base, ...tokensOf([r]) };
  }
  return out;
}
const KID_BASE = tokensOf(KID);
const SCHEMES: Record<string, Record<string, string>> = {
  ...kidSchemes(RULES),
  // The .kid defaults (stars), and every interest theme as kid mode sets it inline.
  "theme (default)": KID_BASE,
  ...Object.fromEntries(
    ALL_THEMES.map((th) => [`theme ${th.id}`, { ...KID_BASE, "--theme-bg": th.colors[0], "--theme-accent": th.colors[1] }]),
  ),
};

describe("kid mode color schemes (TASK-51)", () => {
  it("has a block for each pastel scheme the parent can pick, and no other", () => {
    const blocks = RULES.flatMap((r) => {
      const m = KID_COLORS_SELECTOR.exec(r.selector);
      return m ? [{ id: m[1] as string, media: r.media }] : [];
    });
    expect(blocks.map((b) => b.id).sort()).toEqual(KID_COLOR_IDS.filter((id) => id !== "theme").sort());
    expect(blocks.every((b) => b.media === null)).toBe(true);
    expect(KID_COLOR_IDS.length - 1).toBeGreaterThanOrEqual(5);
    // Look-alike selectors would be silently ignored.
    expect(RULES.filter((r) => r.selector.includes("data-kid-colors") && !KID_COLORS_SELECTOR.test(r.selector)).map((r) => r.selector)).toEqual([]);
  });

  it("changes only the background and accent, after .kid so a scheme wins", () => {
    const kidIndex = RULES.findIndex((r) => r.selector === ".kid" && r.media === null);
    RULES.forEach((r, i) => {
      if (!KID_COLORS_SELECTOR.test(r.selector)) return;
      expect(i).toBeGreaterThan(kidIndex);
      expect(r.decls.map((d) => d.prop).sort()).toEqual([...SCHEME_TOKENS].sort());
    });
    // The .kid block declares both, so a scheme overrides kid tokens and nothing a style sets.
    for (const tok of SCHEME_TOKENS) expect(KID_BASE[tok]).toBeDefined();
  });

  it("covers every interest theme and the stars fallback", () => {
    expect(ALL_THEMES.map((th) => th.id)).toContain("stars");
    expect(ALL_THEMES.length).toBeGreaterThanOrEqual(11);
    expect(KID_BASE["--theme-bg"]).toBe(ALL_THEMES.find((th) => th.id === "stars")?.colors[0]);
    expect(KID_BASE["--theme-accent"]).toBe(ALL_THEMES.find((th) => th.id === "stars")?.colors[1]);
  });

  describe.each(Object.entries(SCHEMES))("scheme %s", (_id, tokens) => {
    it.each(KID_TEXT_PAIRS)("text %s on %s is at least 4.5:1", (fg, bg) => {
      expect(contrast(color(tokens, fg), color(tokens, bg))).toBeGreaterThanOrEqual(4.5);
    });
    it.each(KID_NON_TEXT_PAIRS)("non-text %s on %s is at least 3:1", (fg, bg) => {
      expect(contrast(color(tokens, fg), color(tokens, bg))).toBeGreaterThanOrEqual(3);
    });
  });

  it("leaves the scoring buttons alone: right, close and not yet read no scheme token", () => {
    for (const cls of ["score-correct", "score-close", "score-not_yet"]) {
      const reads = winning(RULES, el("button", "score", cls)).flatMap((w) => [...w.value.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1]));
      expect(reads.filter((v) => SCHEME_TOKENS.includes(v as string)), cls).toEqual([]);
    }
  });

  describe.each(Object.entries(STYLES))("scoring buttons in style %s", (_id, tokens) => {
    it("keep right, close and not yet apart in hue", () => {
      const [ok, warn, info] = ["--ok-bg", "--warn-bg", "--info-bg"].map((t) => hue(color(tokens, t))) as [number, number, number];
      expect(hueGap(ok, warn)).toBeGreaterThanOrEqual(40);
      expect(hueGap(ok, info)).toBeGreaterThanOrEqual(40);
      expect(hueGap(warn, info)).toBeGreaterThanOrEqual(40);
    });
  });
});
