import { createContext, useContext } from "react";

import { isActivityName, LEVELS, phonemeInText, type TargetLike, targetTitle } from "../reference";
import { either, type Text, type TFn, useText, type Vars } from "../text";
import { isServerCode, type ServerCode } from "./serverCodes";
import type { Goal, Level, Reference, TargetKind } from "./types";

type GoalStatus = Goal["status"];

/**
 * Text the server sends, rendered from the dictionary (SPEC 3.1, TASK-34.4). The server sends a
 * stable code plus parameters next to its English (app/messages.py); this turns them into words
 * from `server.<code>` in the active term set. Parameters are ids, named here under the terms
 * setting: `approach`/`approaches`, `process_id`, `phoneme_id`, `sounds`, `level`/`levels`/
 * `*_level`, `kind`, `activity`, `status`, `target` (and `what`, the target or "this target"),
 * `source`; anything else is shown as sent. A response with no code (an old server, a proxy
 * error page, text stored before codes existed) shows its English as sent.
 */

export type Coded = { code?: string | null; params?: Record<string, unknown> | null };

/** The reference data for naming ids in server text; HouseholdProvider supplies it once loaded. */
export const ServerTextReference = createContext<Reference | null>(null);

const LEVEL_IDS: readonly string[] = LEVELS;
const isLevel = (v: unknown): v is Level => typeof v === "string" && LEVEL_IDS.includes(v);
const KINDS: readonly string[] = ["pattern", "sound", "sound_position"] satisfies TargetKind[];
const isKind = (v: unknown): v is TargetKind => typeof v === "string" && KINDS.includes(v);
const STATUSES: readonly string[] = ["draft", "approved", "archived"] satisfies GoalStatus[];
const isStatus = (v: unknown): v is GoalStatus => typeof v === "string" && STATUSES.includes(v);

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);

function listAnd(t: TFn, items: string[]): string {
  if (items.length === 0) return t("server.param.none");
  if (items.length === 1) return items[0] ?? "";
  return t("common.listAnd", { rest: items.slice(0, -1).join(t("common.listSep")), last: items[items.length - 1] ?? "" });
}

function isTarget(v: unknown): v is TargetLike {
  return typeof v === "object" && v !== null && isKind((v as { kind?: unknown }).kind);
}

/** Template variables for a code's parameters, every id named in the active term set. */
export function serverVars(text: Pick<Text, "t" | "refName">, reference: Reference | null, params: Record<string, unknown>): Vars {
  const { t, refName } = text;
  const approachName = (id: unknown) => {
    const a = reference?.approaches[String(id)];
    return a ? refName(a) : String(id);
  };
  const levelName = (v: unknown) => (isLevel(v) ? t(`term.levelShort.${v}`) : String(v));
  const sound = (id: unknown) => (reference ? phonemeInText(t, reference, String(id), refName) : String(id));
  const vars: Vars = {};
  for (const [name, value] of Object.entries(params)) {
    if (Array.isArray(value)) vars[name] = value.map(String).join(t("common.listSep"));
    else if (value === null || typeof value === "string" || typeof value === "number") vars[name] = value;
    else vars[name] = String(value);
  }
  if ("approach" in params) vars.approach = approachName(params.approach);
  if ("approaches" in params) vars.approaches = listAnd(t, strings(params.approaches).map(approachName));
  if (typeof params.process_id === "string") {
    const p = reference?.processes[params.process_id];
    vars.process = p ? refName(p) : params.process_id;
  }
  if (typeof params.phoneme_id === "string") vars.phoneme = sound(params.phoneme_id);
  if ("sounds" in params) vars.sounds = either(t, strings(params.sounds).map(sound)) || t("parent.soundModel.theSound");
  for (const name of Object.keys(params)) {
    if (name === "level" || name.endsWith("_level")) vars[name] = levelName(params[name]);
  }
  if (params.level === "isolation" || params.level === "syllable") vars.how = t(`term.how.${params.level}`);
  if ("levels" in params) vars.levels = listAnd(t, strings(params.levels).map(levelName));
  if ("words" in params && Array.isArray(params.words)) vars.words = listAnd(t, strings(params.words));
  if (isKind(params.kind)) vars.kind = t(`term.kindShort.${params.kind}`);
  if (typeof params.activity === "string") {
    const id = params.activity;
    vars.activity = isActivityName(id) ? t(`term.activity.${id}`) : id.replace(/_/g, " ");
  }
  if (isStatus(params.status)) vars.status = t(`parent.goalStatus.${params.status}`);
  if ("target" in params) {
    const target = params.target;
    vars.target = isTarget(target) && reference ? targetTitle(t, refName, reference, target) : "";
  }
  vars.what = vars.target || t("server.param.thisTarget");
  if ("source" in params) vars.source = params.source ? t("server.param.source", { source: String(params.source) }) : "";
  if (typeof params.count === "number") vars.count = params.count;
  return vars;
}

/** One coded server message in words, or `fallback` (its English) when there is no known code. */
export function serverText(text: Pick<Text, "t" | "refName">, reference: Reference | null, coded: Coded, fallback: string): string {
  const code = coded.code;
  if (!isServerCode(code)) return fallback;
  return text.t(`server.${code satisfies ServerCode}`, serverVars(text, reference, coded.params ?? {}));
}

export type ServerTextFn = (coded: Coded, fallback: string) => string;

/** `serverText` bound to the active dictionary and the household's reference data. */
export function useServerText(): ServerTextFn {
  const text = useText();
  const reference = useContext(ServerTextReference);
  return (coded, fallback) => serverText(text, reference, coded, fallback);
}
