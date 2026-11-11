import type { Readable } from "openapi-typescript-helpers";

import type { components } from "./schema";

/**
 * Short names for generated schema types. Aliases only: every shape comes from schema.d.ts,
 * nothing here is hand-written (TASK-6 AC1). They go through openapi-fetch's own `Readable`
 * so they equal what the client returns (it widens tuples such as `[min, max]` to arrays).
 */
type S = { [K in keyof components["schemas"]]: Readable<components["schemas"][K]> };

export type Me = S["Me"];
export type MePatch = S["MePatch"];
export type Household = S["HouseholdOut"];
export type AuditEvent = S["AuditEventOut"];
export type DisplaySettings = S["DisplaySettings"];
export type DisplaySettingsPatch = S["DisplaySettingsPatch"];
export type Child = S["ChildOut"];
export type ChildIn = S["ChildIn"];
export type ChildPatch = S["ChildPatch"];
export type ChildSettings = S["ChildSettings"];
export type AgeDefaultBand = S["AgeDefaultBand"];
export type Reference = S["ReferenceOut"];
export type Approach = S["Approach"];
export type Phoneme = S["Phoneme"];
export type Process = S["Process"];
export type ReviewRef = S["ReviewRef"];
export type ReviewStatus = S["Review"]["status"];
export type ApproachChangePreview = S["ApproachChangePreview"];
export type Goal = S["GoalOut"];
export type GoalTarget = S["GoalTargetOut"];
export type GoalPick = S["GoalPick"];
export type ProposalTarget = S["ProposalTarget"];
export type AgeNormFlag = S["AgeNormFlag"];
export type PairSet = S["PairSet"];
export type Target = S["TargetOut"];
export type RecordingNeed = S["RecordingNeed"];
export type RedactionPreview = S["RedactionPreview"];
export type RedactionTerm = S["RedactionTermOut"];
export type RedactionTermIn = S["RedactionTermIn"];
export type RedactionKind = RedactionTermIn["kind"];
export type Word = S["WordOut"];
export type Picture = S["Picture"];
export type Recording = S["RecordingOut"];
export type ConfusionEntry = S["ConfusionEntryOut"];
export type ConfusionAnalysis = S["ConfusionAnalysisOut"];
export type AnalysisSuggestion = S["AnalysisSuggestion"];
export type Level = GoalPick["level"];
export type TargetKind = GoalPick["kind"];
export type Position = NonNullable<GoalPick["position"]>;

/** A session round, tagged by activity id (SPEC 9): the union the activity registry covers. */
export type Round = S["SessionStart"]["rounds"][number];
export type ActivityId = Round["activity_id"];
export type RoundOf<K extends ActivityId> = Extract<Round, { activity_id: K }>;
export type AttemptIn = S["AttemptIn"];
export type SessionStart = S["SessionStart"];
export type SessionSummary = S["SessionSummary"];
export type Suggestion = S["SuggestionOut"];
export type AutoAssistAgreement = S["AutoAssistAgreement"];
export type AttemptBatchResult = S["AttemptBatchResult"];
export type Probe = S["ProbeOut"];
export type ProbeKind = Probe["kind"];
export type ProbeItem = S["ProbeItemOut"];
export type Rating = S["RatingOut"];
export type RaterLink = S["RaterLinkOut"];
export type RateProbe = S["RateProbeOut"];
export type ChildProgress = S["ChildProgress"];
export type TargetSeries = S["TargetSeries"];
export type AccuracyPoint = S["AccuracyPoint"];
export type LevelMark = S["LevelMark"];
export type ErrorTrend = S["ErrorTrend"];
export type VolumePeriod = S["VolumePeriod"];
export type IntelligibilityPoint = S["IntelligibilityPoint"];
export type RatingIn = S["RatingIn"];
export type Retention = S["RetentionOut"]["recording_retention"];
