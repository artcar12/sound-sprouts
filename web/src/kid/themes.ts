/**
 * Reward themes from the child's interests (SPEC 10, Rewards). Plain emoji and CSS colours, no
 * external assets. An interest matches a theme when it contains one of the theme's words; the
 * child's interests are matched in order and every matching theme adds its stickers, so a
 * child who likes dinosaurs and trucks gets both. No match falls back to stars.
 *
 * colors are [background, accent]: kid mode's --theme-bg and --theme-accent when the child's
 * color scheme is `theme` (kid/colors.ts). Each pair passes the same contrast checks as the
 * pastel schemes (styles.test.ts): white button text on the accent, the accent on the
 * background and on white.
 */

export type Theme = { id: string; stickers: string[]; colors: [string, string] };

const THEMES: (Theme & { words: string[] })[] = [
  { id: "dinosaurs", words: ["dino", "dinosaur", "t-rex", "trex"], stickers: ["🦕", "🦖", "🥚", "🌋"], colors: ["#d8f3c8", "#4c8132"] },
  { id: "vehicles", words: ["truck", "car", "digger", "tractor", "vehicle", "bus", "fire engine"], stickers: ["🚚", "🚜", "🚗", "🚒", "🏎️"], colors: ["#fde8c8", "#ab630d"] },
  { id: "trains", words: ["train", "railway"], stickers: ["🚂", "🚃", "🚉"], colors: ["#e3e0fb", "#7063de"] },
  { id: "space", words: ["space", "rocket", "planet", "star", "moon", "astronaut"], stickers: ["🚀", "🪐", "🌙", "👩‍🚀"], colors: ["#dfe6ff", "#5568d8"] },
  { id: "ocean", words: ["ocean", "sea", "fish", "shark", "whale", "mermaid"], stickers: ["🐳", "🐠", "🐙", "🦈"], colors: ["#d6f2f7", "#2c7f93"] },
  { id: "animals", words: ["animal", "dog", "puppy", "cat", "kitten", "farm", "horse", "zoo"], stickers: ["🐶", "🐱", "🐮", "🐴", "🦁"], colors: ["#fbeedd", "#a5652b"] },
  { id: "bugs", words: ["bug", "insect", "butterfly", "ladybug", "bee"], stickers: ["🐞", "🦋", "🐝", "🐛"], colors: ["#fff3c4", "#8e7000"] },
  { id: "music", words: ["music", "song", "sing", "dance", "drum"], stickers: ["🎵", "🥁", "🎸", "🎺"], colors: ["#fbe0ef", "#cb3e83"] },
  { id: "royal", words: ["princess", "prince", "castle", "unicorn", "fairy"], stickers: ["👑", "🏰", "🦄", "🧚"], colors: ["#f3e2fb", "#9e52cd"] },
  { id: "sports", words: ["ball", "soccer", "football", "sport", "basketball"], stickers: ["⚽", "🏀", "🏆", "🥇"], colors: ["#e2f5e2", "#358442"] },
];

const STARS: Theme = { id: "stars", stickers: ["🌟", "⭐", "✨", "🌈"], colors: ["#fff6d1", "#946f00"] };

/** Every theme and the stars fallback, for the contrast checks in styles.test.ts. */
export const ALL_THEMES: readonly Theme[] = [...THEMES, STARS];

export function themeFor(interests: readonly string[]): Theme {
  const matched: Theme[] = [];
  for (const interest of interests) {
    const text = interest.toLowerCase();
    for (const t of THEMES) {
      if (!matched.some((m) => m.id === t.id) && t.words.some((w) => text.includes(w))) matched.push(t);
    }
  }
  const first = matched[0];
  if (!first) return STARS;
  return { id: first.id, stickers: matched.flatMap((t) => t.stickers), colors: first.colors };
}

/** The sticker for the nth reward of a session (0-based), cycling through the theme. */
export function stickerFor(theme: Theme, n: number): string {
  return theme.stickers[n % theme.stickers.length] ?? "🌟";
}
