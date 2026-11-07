import { createContext, Fragment, type ReactNode, useContext, useMemo } from "react";

import { clinical } from "./clinical";
import { common } from "./common";
import { plain } from "./plain";

/**
 * The text dictionary (SPEC 3.1): every word parent mode and kid mode show comes from here.
 *
 * - `common` holds wording that does not change with the terms setting (buttons, headings,
 *   hints, all of kid mode); `plain` and `clinical` hold the term-bearing wording (levels,
 *   target kinds, positions, activity names, error types, norm and flag phrasing). They have
 *   exactly the same keys.
 * - The active dictionary is `{...common, ...sets[terms]}`, held in React context, so swapping
 *   the set (the terms toggle, or a whole new bundle) re-renders every consumer without a reload.
 * - Keys are dot paths (area.screen.element). Values are a string with `{name}` placeholders,
 *   a plural `{one, other}` chosen by the `count` variable through Intl.PluralRules, or a list
 *   of strings (kid praise lines).
 *
 * Components call `const { t } = useText()`. Helpers outside React take the `t` function as a
 * parameter. The missing-key test (text.test.ts) scans for `t("...")`, `tRich("...")` and
 * `tList("...")` calls, so keys are passed as literals or as a template over a known family
 * (`term.level.${level}`), never through a variable.
 */

export type Plural = { one: string; other: string };
export type Entry = string | Plural | readonly string[];
export type Terms = "plain" | "clinical";
/** Placeholder values; null or undefined fills as "" (as JSX renders them). */
export type Vars = Record<string, string | number | null | undefined>;

type Dictionary = typeof common & typeof plain;
export type Key = keyof Dictionary;
type KeysWhere<V> = { [K in Key]: Dictionary[K] extends V ? K : never }[Key];
/** Keys whose value is a string or a plural. */
export type TextKey = KeysWhere<string | Plural>;
/** Keys whose value is a list of strings. */
export type ListKey = KeysWhere<readonly string[]>;

/** A whole set of wording: the terms-neutral part and the two term sets. */
export type Bundle = {
  common: Record<string, Entry>;
  plain: Record<string, Entry>;
  clinical: Record<string, Entry>;
};

export const defaultBundle: Bundle = { common, plain, clinical };

export type TFn = (key: TextKey, vars?: Vars) => string;
export type TListFn = (key: ListKey) => readonly string[];
export type TRichFn = (key: TextKey, slots: Record<string, ReactNode>, vars?: Vars) => ReactNode;

export type Text = {
  terms: Terms;
  t: TFn;
  tList: TListFn;
  tRich: TRichFn;
};

const pluralRules = new Intl.PluralRules("en");

/** Fill `{name}` placeholders; an unknown placeholder is left as written. */
export function fill(template: string, vars?: Vars): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in vars ? String(vars[name] ?? "") : whole,
  );
}

function isPlural(e: Entry | undefined): e is Plural {
  return typeof e === "object" && e !== null && !Array.isArray(e);
}

/** The active dictionary for a bundle and a terms setting. */
export function dictionaryFor(terms: Terms, bundle: Bundle = defaultBundle): Record<string, Entry> {
  return { ...bundle.common, ...bundle[terms] };
}

/** The text functions over one dictionary. A missing key shows the key itself, never a blank. */
export function makeText(terms: Terms, bundle: Bundle = defaultBundle): Text {
  const dict = dictionaryFor(terms, bundle);
  const template = (key: string, vars?: Vars): string => {
    const e = dict[key];
    if (typeof e === "string") return e;
    if (isPlural(e)) {
      const n = Number(vars?.count ?? 0);
      return pluralRules.select(n) === "one" ? e.one : e.other;
    }
    return key;
  };
  const t: TFn = (key, vars) => fill(template(key, vars), vars);
  const tList: TListFn = (key) => {
    const e = dict[key];
    return Array.isArray(e) ? (e as readonly string[]) : [key];
  };
  const tRich: TRichFn = (key, slots, vars) => {
    const parts = template(key, vars).split(/(\{\w+\})/);
    return parts.map((part, i) => {
      const slot = /^\{(\w+)\}$/.exec(part)?.[1];
      if (slot !== undefined && slot in slots) return <Fragment key={i}>{slots[slot]}</Fragment>;
      return <Fragment key={i}>{fill(part, vars)}</Fragment>;
    });
  };
  return { terms, t, tList, tRich };
}

/** The plain set: what a screen outside the provider (and every test rendering one) gets. */
export const defaultText: Text = makeText("plain");

const TextContext = createContext<Text>(defaultText);

/**
 * Provides the active dictionary. TODO(TASK-34.2): pass `terms` from useDisplaySettings().terms
 * once the household display setting exists; until then every screen gets the plain set.
 */
export function TextProvider({
  terms = "plain",
  bundle = defaultBundle,
  children,
}: {
  terms?: Terms;
  bundle?: Bundle;
  children: ReactNode;
}) {
  const value = useMemo(() => makeText(terms, bundle), [terms, bundle]);
  return <TextContext.Provider value={value}>{children}</TextContext.Provider>;
}

export function useText(): Text {
  return useContext(TextContext);
}
