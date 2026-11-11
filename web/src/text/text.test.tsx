import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { act, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";

import { Feedback, ScoreBar } from "../activities/shared";
import type { AgeNormFlag, ChildSettings, DisplaySettings, Goal, Level, Position, ProbeKind, TargetKind } from "../api/types";
import { CLIENT_ERRORS } from "../api/hooks";
import { SERVER_CODES } from "../api/serverCodes";
import { KID_COLOR_IDS } from "../kid/colors";
import { FEEDBACK_BANNED, type Result } from "../kid/feedback";
import { NormLine, SettingsList } from "../parent/describe";
import { IPA_SOURCES, TRANSCRIPTION_ROUTES, VOWEL_IDS } from "../parent/HouseholdWords";
import { CHANGE_REASONS, GROUPS, RANGE_WEEKS } from "../parent/ProgressPage";
import { POLICY_SECTIONS, TERMS_SECTIONS } from "../PolicyPages";
import { RecordingWarning, SOUND_LEVELS } from "../parent/soundModels";
import { ACTIVITY_NAMES, LEVELS, POSITIONS, SCHEDULER_CONFIG_KEYS, SCHEDULER_IDS, TARGET_KINDS } from "../reference";
import { reference } from "../test/fixtures";
import { FlagView } from "../ui";
import { clinical } from "./clinical";
import { common, commonParts } from "./common";
import { type Bundle, defaultBundle, dictionaryFor, type Entry, makeText, type Terms, TextProvider } from "./index";
import { plain } from "./plain";

/**
 * The missing-key guarantee (TASK-34 AC #6, SPEC 3.1). tsc already rejects an unknown key at
 * compile time; these tests are the explicit failure, and they also check what tsc can't.
 */

const SRC = join(__dirname, "..");

// Every enum a template-literal key is built over. Where the enum comes from the API types,
// `satisfies Record<...>` makes tsc fail when it gains a value, so a new level, kind, position,
// goal status or look can't slip past this test (the template key would also fail tsc). Activity
// names and scheduler ids/keys come from the lists in reference.ts that the app itself uses, as
// do SOUND_LEVELS, CLIENT_ERRORS and SERVER_CODES; reference.ts's LEVELS, TARGET_KINDS and
// POSITIONS are plain arrays, so a test below compares them with the sets here.
const LEVEL_SET = { isolation: true, syllable: true, word: true, phrase: true, sentence: true } satisfies Record<
  Level,
  true
>;
const KIND_SET = { pattern: true, sound: true, sound_position: true } satisfies Record<TargetKind, true>;
const POSITION_SET = { initial: true, medial: true, final: true } satisfies Record<Position, true>;
const GOAL_STATUS_SET = { draft: true, approved: true, archived: true } satisfies Record<Goal["status"], true>;
const LOOK_SET = { simple: true, game: true } satisfies Record<ChildSettings["visual_complexity"], true>;
const PROBE_KIND_SET = { naming: true, free_speech: true } satisfies Record<ProbeKind, true>;
const STYLE_SET = { soft: true, playful: true, calm: true, plain: true } satisfies Record<DisplaySettings["style"], true>;
const FLAG_PARTS = {
  typical_for_age: true,
  beyond_typical: true,
  mastery: true,
  elimination: true,
} satisfies Record<AgeNormFlag["kind"] | AgeNormFlag["norm"], true>;
const RESULTS = { correct: true, close: true, not_yet: true } satisfies Record<Result, true>;

const FAMILIES: Record<string, readonly string[]> = {
  "term.level.": Object.keys(LEVEL_SET),
  "term.levelShort.": Object.keys(LEVEL_SET),
  "term.kind.": Object.keys(KIND_SET),
  "term.kindShort.": Object.keys(KIND_SET),
  // Every code the server sends (app/messages.py, generated into api/serverCodes.ts, TASK-34.4).
  "server.": SERVER_CODES,
  "error.": CLIENT_ERRORS,
  "term.position.": Object.keys(POSITION_SET),
  "term.where.": Object.keys(POSITION_SET),
  "term.how.": SOUND_LEVELS,
  "term.activity.": ACTIVITY_NAMES,
  "term.scheduler.": SCHEDULER_IDS,
  "term.schedulerConfig.": SCHEDULER_CONFIG_KEYS,
  "parent.goalStatus.": Object.keys(GOAL_STATUS_SET),
  "term.probeKind.": Object.keys(PROBE_KIND_SET),
  "rate.intro.": Object.keys(PROBE_KIND_SET),
  "parent.settingsList.lookValue.": Object.keys(LOOK_SET),
  "parent.settings.styleName.": Object.keys(STYLE_SET),
  "parent.settings.styleHint.": Object.keys(STYLE_SET),
  "parent.childForm.kidColorsName.": KID_COLOR_IDS,
  "parent.childForm.kidColorsHint.": KID_COLOR_IDS,
  "term.flag.": Object.keys(FLAG_PARTS),
  "activity.score.": Object.keys(RESULTS),
  "kid.scoringTips.score.": Object.keys(RESULTS),
  // Household words (TASK-15): vowel labels, transcription routes and sources.
  // Progress screen (TASK-17): range choices, period groups, level change reasons.
  "parent.progress.range.": RANGE_WEEKS.map(String),
  "parent.progress.group.": GROUPS,
  "parent.progress.why.": CHANGE_REASONS,
  "term.vowel.": VOWEL_IDS,
  "term.vowelShort.": VOWEL_IDS,
  "parent.householdWords.route.": TRANSCRIPTION_ROUTES,
  "parent.householdWords.source.": IPA_SOURCES,
  // Privacy policy and terms sections (TASK-22).
  "policy.privacyTitle.": POLICY_SECTIONS,
  "policy.privacyBody.": POLICY_SECTIONS,
  "policy.termsTitle.": TERMS_SECTIONS,
  "policy.termsBody.": TERMS_SECTIONS,
};

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "test" || name === "text" ? [] : sourceFiles(path);
    if (!/\.tsx?$/.test(name) || /\.test\.tsx?$/.test(name) || name.endsWith(".d.ts")) return [];
    return [path];
  });
}

type Use = { file: string; line: number; key: string };
type Problem = { file: string; line: number; call: string };

/** Every t("..."), tRich("...") and tList("...") in the app, plus anything that isn't a literal key. */
function scan(): { uses: Use[]; problems: Problem[] } {
  const uses: Use[] = [];
  const problems: Problem[] = [];
  for (const path of sourceFiles(SRC)) {
    const text = readFileSync(path, "utf8");
    const file = relative(SRC, path);
    for (const m of text.matchAll(/\b(?:t|tRich|tList)\(\s*/g)) {
      const at = (m.index ?? 0) + m[0].length;
      const line = text.slice(0, at).split("\n").length;
      const call = text.slice(m.index, at + 40).split("\n")[0] ?? "";
      const quote = text[at];
      if (quote !== '"' && quote !== "'" && quote !== "`") {
        problems.push({ file, line, call });
        continue;
      }
      const end = text.indexOf(quote, at + 1);
      const literal = text.slice(at + 1, end);
      if (quote !== "`" || !literal.includes("${")) {
        uses.push({ file, line, key: literal });
        continue;
      }
      // A template: exactly `<family prefix>${expr}`.
      const family = /^([\w.]+\.)\$\{[^}]+\}$/.exec(literal)?.[1];
      const values = family ? FAMILIES[family] : undefined;
      if (!family || !values) {
        problems.push({ file, line, call });
        continue;
      }
      for (const v of values) uses.push({ file, line, key: `${family}${v}` });
    }
  }
  return { uses, problems };
}

const placeholders = (e: Entry): string[] => {
  const strings = typeof e === "string" ? [e] : Array.isArray(e) ? [...e] : Object.values(e);
  return [...new Set(strings.flatMap((s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1] ?? "")))].sort();
};

describe("text dictionary keys (TASK-34)", () => {
  it("finds the keys the app uses, all passed as literals or known template families", () => {
    const { uses, problems } = scan();
    expect(problems, "t()/tRich()/tList() called with a key that isn't a literal or a known family").toEqual([]);
    expect(uses.length).toBeGreaterThan(200);
  });

  it("has every key the app uses, in the common part or in both term sets", () => {
    const missing = scan()
      .uses.filter(({ key }) => !(key in common) && !(key in plain && key in clinical))
      .map(({ file, line, key }) => `${file}:${line} ${key}`);
    expect(missing).toEqual([]);
  });

  it("has a key in both term sets for every code the server sends (TASK-34.4)", () => {
    expect(SERVER_CODES.length).toBeGreaterThan(40);
    const missing = SERVER_CODES.filter((c) => !(`server.${c}` in common) && !(`server.${c}` in plain && `server.${c}` in clinical));
    expect(missing).toEqual([]);
    const known = new Set<string>(SERVER_CODES);
    const stale = Object.keys(plain).filter((k) => /^server\.\w+$/.test(k) && !known.has(k.slice("server.".length)));
    expect(stale, "a server.<code> key for a code the server no longer sends").toEqual([]);
  });

  it("uses app lists that cover their whole enum", () => {
    expect([...LEVELS].sort()).toEqual(Object.keys(LEVEL_SET).sort());
    expect([...TARGET_KINDS].sort()).toEqual(Object.keys(KIND_SET).sort());
    expect([...POSITIONS].sort()).toEqual(Object.keys(POSITION_SET).sort());
  });

  it("gives the plain and clinical sets the same keys, none of them also in common", () => {
    expect(Object.keys(clinical).sort()).toEqual(Object.keys(plain).sort());
    expect(Object.keys(plain).filter((k) => k in common)).toEqual([]);
  });

  it("defines no key twice across the parts of the common dictionary", () => {
    const seen = new Map<string, string>();
    const twice: string[] = [];
    for (const [part, entries] of Object.entries(commonParts)) {
      for (const key of Object.keys(entries)) {
        if (seen.has(key)) twice.push(`${key} in ${seen.get(key)} and ${part}`);
        seen.set(key, part);
      }
    }
    expect(twice).toEqual([]);
  });

  it("has no empty values, and plurals and lists are complete", () => {
    const bad: string[] = [];
    for (const [key, e] of Object.entries({ ...common, ...plain, ...clinical } as Record<string, Entry>)) {
      if (typeof e === "string") {
        if (!e.trim()) bad.push(key);
      } else if (Array.isArray(e)) {
        if (e.length === 0 || e.some((s) => !s.trim())) bad.push(key);
      } else {
        const p = e as { one?: string; other?: string };
        if (!p.one?.trim() || !p.other?.trim()) bad.push(key);
      }
    }
    expect(bad).toEqual([]);
  });

  it("uses the same placeholders in a plain value and its clinical counterpart", () => {
    const differ = Object.keys(plain).filter((k) => {
      const key = k as keyof typeof plain;
      return placeholders(plain[key]).join() !== placeholders(clinical[key]).join();
    });
    expect(differ).toEqual([]);
  });
});

describe("t(), tRich() and tList()", () => {
  const { t, tRich, tList } = makeText("plain");

  it("fills placeholders and leaves unknown ones as written", () => {
    expect(t("kid.hello", { name: "Testy" })).toBe("Hi Testy!");
    expect(t("kid.hello")).toBe("Hi {name}!");
  });

  it("picks the plural form with Intl.PluralRules", () => {
    expect(t("common.age.years", { count: 1 })).toBe("1 year");
    expect(t("common.age.years", { count: 4 })).toBe("4 years");
    expect(t("common.age.years", { count: 0 })).toBe("0 years");
    expect(t("sync.waiting", { count: 1 })).toMatch(/^1 practice try is saved/);
    expect(t("sync.waiting", { count: 3 })).toMatch(/^3 practice tries are saved/);
  });

  it("puts elements into rich text slots", () => {
    render(<p data-testid="rich">{tRich("activity.model", { text: <q>bee</q> })}</p>);
    expect(screen.getByTestId("rich").textContent).toBe("Model: bee");
    expect(screen.getByTestId("rich").querySelector("q")?.textContent).toBe("bee");
  });

  it("returns lists whole", () => {
    expect(tList("kid.feedback.praise")).toContain("Great job!");
  });
});

describe("scoring tips (SPEC 10)", () => {
  it("say nothing about how a Close counts, which close_weight decides and may set to 0 (TASK-42)", () => {
    expect(common["kid.scoringTips.score.close"]).not.toMatch(/count|right answer|part of/i);
  });
});

describe("kid feedback in the dictionary (SPEC 10)", () => {
  const banned = (text: string) => {
    const lower = ` ${text.toLowerCase().replace(/[^a-z' ]/g, " ")} `;
    return FEEDBACK_BANNED.find((w) => lower.includes(` ${w} `));
  };

  it("never uses a banned word, in either term set", () => {
    for (const terms of ["plain", "clinical"] as Terms[]) {
      const dict = dictionaryFor(terms);
      const keys = Object.keys(dict).filter((k) => k.startsWith("kid.feedback."));
      expect(keys.length).toBe(3);
      for (const key of keys) {
        const lines = dict[key] as readonly string[];
        expect(lines.length).toBeGreaterThan(0);
        for (const line of lines) expect(banned(line), `${terms} ${key}: ${line}`).toBeUndefined();
      }
    }
  });
});

describe("swapping the dictionary at runtime (TASK-34.1 AC #3)", () => {
  const settings: ChildSettings = {
    session_minutes: [5, 10],
    attempt_goal: [20, 30],
    show_text: false,
    reward_every: 5,
    visual_complexity: "simple",
    listening_items: 8,
  };
  const flag: AgeNormFlag = {
    kind: "typical_for_age",
    norm: "elimination",
    norm_age_months: 42,
    child_age_months: 40,
    review_status: "reviewed",
    review_note: null,
    source_id: "test",
  };

  const mark = (prefix: string, set: Record<string, Entry>): Record<string, Entry> =>
    Object.fromEntries(
      Object.entries(set).map(([k, e]) => [
        k,
        typeof e === "string"
          ? `${prefix}${e}`
          : Array.isArray(e)
            ? e.map((s) => `${prefix}${s}`)
            : { one: `${prefix}${(e as { one: string }).one}`, other: `${prefix}${(e as { other: string }).other}` },
      ]),
    );

  function Consumers() {
    return (
      <>
        <FlagView flag={flag} subject="Velar fronting" />
        <NormLine reference={reference} target={{ kind: "sound", phoneme_id: "k" }} />
        <RecordingWarning reference={reference} need={{ level: "isolation", sounds: ["k"] }} />
        <SettingsList settings={settings} />
        <ScoreBar onScore={() => undefined} />
        <Feedback result="correct" n={0} />
      </>
    );
  }

  let swap: (to: { terms?: Terms; bundle?: Bundle }) => void = () => undefined;
  function Harness({ bundle }: { bundle: Bundle }) {
    const [state, setState] = useState<{ terms: Terms; bundle: Bundle }>({ terms: "plain", bundle });
    swap = (to) => setState((s) => ({ ...s, ...to }));
    return (
      <TextProvider terms={state.terms} bundle={state.bundle}>
        <Consumers />
      </TextProvider>
    );
  }

  it("switches the term set and every term-bearing consumer re-renders", () => {
    const bundle: Bundle = { ...defaultBundle, clinical: mark("C:", defaultBundle.clinical) };
    const { container } = render(<Harness bundle={bundle} />);
    expect(container.textContent).not.toContain("C:");
    expect(container.textContent).toContain("Most children say it by 3 years 6 months");
    expect(container.textContent).toContain("To practise “k” on its own");

    act(() => swap({ terms: "clinical" }));
    expect(container.textContent).toContain("C:Typical for age: Velar fronting is C:usually gone by 3 years 6 months");
    expect(container.textContent).toContain("C:Usually mastered by 3 years 6 months");
    expect(container.textContent).toContain("To practise /k/ C:on its own");
    // Terms-neutral wording stays as it was.
    expect(screen.getByRole("button", { name: /^Correct$/ })).toBeTruthy();

    act(() => swap({ terms: "plain" }));
    expect(container.textContent).not.toContain("C:");
  });

  it("switches a whole bundle (another language, say) and every consumer re-renders", () => {
    const { container } = render(<Harness bundle={defaultBundle} />);
    expect(container.textContent).toContain("Great job!");
    const other: Bundle = {
      common: mark("§", defaultBundle.common),
      plain: mark("§", defaultBundle.plain),
      clinical: mark("§", defaultBundle.clinical),
    };
    act(() => swap({ bundle: other }));
    expect(screen.getByText("§Great job!")).toBeTruthy();
    expect(screen.getByRole("button", { name: /§Correct/ })).toBeTruthy();
    expect(screen.getByText("§Session length")).toBeTruthy();
    expect(screen.getByText("§every 5 tries on average")).toBeTruthy();
    expect(container.textContent).toContain("§Common at this age");
    expect(container.textContent).toContain("§Most children say it by §§3 years §6 months") // age is itself two marked entries;
  });
});
