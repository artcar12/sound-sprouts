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
 * - Names of reference data (processes, approaches, phonemes) come from the API in both forms
 *   (`name` and `plain_name`, SPEC 5); `refName` (or `useRefName()`) picks one by the terms setting.
 *
 * Components call `const { t } = useText()`. Helpers outside React take the `t` function (and
 * `refName` where they show a reference name) as a parameter. The missing-key test
 * (text.test.tsx) scans for `t("...")`, `tRich("...")` and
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

/** A reference entry in both forms: a process, an approach or a ReviewRef from the API. */
export type Named = { name: string; plain_name?: string | null | undefined };
/** The name to show for an entry under the active terms setting. */
export type RefNameFn = (entry: Named) => string;
/** The description to show: the plain one falls back to the clinical one when an entry has none. */
export type RefDescriptionFn = (entry: { description: string; plain_description?: string | null | undefined }) => string;

export type Text = {
  terms: Terms;
  bundle: Bundle;
  t: TFn;
  tList: TListFn;
  tRich: TRichFn;
  refName: RefNameFn;
  refDescription: RefDescriptionFn;
};

const pluralRules = new Intl.PluralRules("en");

/** Fill `{name}` placeholders; an unknown placeholder is left as written. */
export function fill(template: string, vars?: Vars): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in vars ? String(vars[name] ?? "") : whole,
  );
}

/** "a, b or c". */
export function either(t: TFn, names: string[]): string {
  if (names.length <= 1) return names.join("");
  return t("common.listOr", { rest: names.slice(0, -1).join(t("common.listSep")), last: names[names.length - 1] ?? "" });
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
  const refName: RefNameFn = (entry) => (terms === "plain" ? entry.plain_name || entry.name : entry.name);
  const refDescription: RefDescriptionFn = (entry) =>
    terms === "plain" ? entry.plain_description || entry.description : entry.description;
  return { terms, bundle, t, tList, tRich, refName, refDescription };
}

/** The plain set: what a screen outside the provider (and every test rendering one) gets. */
export const defaultText: Text = makeText("plain");

const TextContext = createContext<Text>(defaultText);

/**
 * Provides the active dictionary. Either prop left out is inherited from the provider above (or
 * the defaults: plain set, default bundle). App.tsx nests two: an outer one above the session
 * (login and session errors, plain set) and an inner one inside HouseholdProvider that passes
 * the household's `terms` display setting, so a change on the Settings screen re-renders every
 * screen at once.
 */
export function TextProvider({ terms, bundle, children }: { terms?: Terms; bundle?: Bundle; children: ReactNode }) {
  const outer = useContext(TextContext);
  const activeTerms = terms ?? outer.terms;
  const activeBundle = bundle ?? outer.bundle;
  const value = useMemo(() => makeText(activeTerms, activeBundle), [activeTerms, activeBundle]);
  return <TextContext.Provider value={value}>{children}</TextContext.Provider>;
}

export function useText(): Text {
  return useContext(TextContext);
}

/** Picks `plain_name` or `name` by the active terms setting (TASK-34.2). */
export function useRefName(): RefNameFn {
  return useContext(TextContext).refName;
}
