import type { CSSProperties } from "react";

import type { Child } from "../api/types";
import type { Theme } from "./themes";

/**
 * Kid mode's color scheme, picked per child by the parent in the child form (SPEC 10, TASK-51).
 * `theme` keeps the colors of the child's interest theme (kid/themes.ts); the others are pastel
 * token blocks in styles.css, [data-kid-colors="<id>"]. Nothing about the child picks one.
 */
export type KidColors = Child["kid_colors"];

export const KID_COLOR_IDS = ["theme", "blue", "pink", "mint", "lavender", "sunny", "peach"] as const satisfies readonly KidColors[];
// Fails to compile when the API gains a scheme this list lacks.
const _everyScheme: Exclude<KidColors, (typeof KID_COLOR_IDS)[number]> extends never ? true : never = true;
void _everyScheme;

/** The scheme to show: a known id, else theme (a value from a newer or older server). */
export function kidColorsOf(value: string | null | undefined): KidColors {
  return KID_COLOR_IDS.find((id) => id === value) ?? "theme";
}

/** What an element needs to show a scheme: the data attribute for a pastel scheme, the
 *  interest theme's colors inline for theme. */
export function kidColorProps(scheme: KidColors, theme: Theme): { "data-kid-colors"?: string; style?: CSSProperties } {
  if (scheme !== "theme") return { "data-kid-colors": scheme };
  return { style: { ["--theme-bg" as string]: theme.colors[0], ["--theme-accent" as string]: theme.colors[1] } };
}
