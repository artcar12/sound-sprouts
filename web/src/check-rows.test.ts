import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Checkboxes and radios (TASK-83). styles.css gives every input the text-field look (full width,
 * 44px tall, padding) and every label a column layout, so a checkbox or radio needs its own rule
 * for the control size and a label.check (or label.word-pick) row to sit beside its text.
 */

const CSS = readFileSync(join(__dirname, "styles.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return name.endsWith(".tsx") && !name.endsWith(".test.tsx") ? [path] : [];
  });
}

describe("checkbox and radio sizing (TASK-83)", () => {
  it("one rule sizes every checkbox and radio as a control, not a text field", () => {
    const m = /input\[type="checkbox"\],\s*input\[type="radio"\]\s*\{([^}]*)\}/.exec(CSS);
    expect(m).not.toBeNull();
    const decls = Object.fromEntries(
      (m?.[1] ?? "")
        .split(";")
        .map((d) => d.trim())
        .filter(Boolean)
        .map((d) => [d.slice(0, d.indexOf(":")).trim(), d.slice(d.indexOf(":") + 1).trim()]),
    );
    expect(decls).toMatchObject({
      width: "24px",
      height: "24px",
      "min-height": "0",
      padding: "0",
      flex: "none",
      "accent-color": "var(--accent)",
    });
    // It comes after the generic field rule, so the field's width and min-height never win.
    expect(CSS.indexOf(m?.[0] ?? "")).toBeGreaterThan(CSS.search(/(^|\})\s*input,\s*select,\s*textarea\s*\{/));
  });

  it("every checkbox and radio in the app sits in a label.check or label.word-pick row", () => {
    const loose: string[] = [];
    for (const file of sources(__dirname)) {
      const text = readFileSync(file, "utf8");
      for (const m of text.matchAll(/<input\b[^>]*?\btype="(checkbox|radio)"/g)) {
        const before = text.slice(0, m.index);
        const open = before.lastIndexOf("<label");
        const tag = open === -1 ? "" : before.slice(open, before.indexOf(">", open) + 1);
        // The nearest label opened before the input must still be open, and be a row.
        const closed = open !== -1 && before.indexOf("</label>", open) !== -1;
        if (closed || !/className="(check|word-pick)"/.test(tag)) {
          const line = before.split("\n").length;
          loose.push(`${relative(__dirname, file)}:${line}`);
        }
      }
    }
    expect(loose).toEqual([]);
  });
});
