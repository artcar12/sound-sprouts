import type { ReactNode } from "react";

import type { Route } from "../router";
import { ChildForm } from "./ChildForm";
import { ChildPage } from "./ChildPage";
import { ChildrenPage } from "./ChildrenPage";
import { ConfusionPage } from "./ConfusionPage";
import { GoalFromLists } from "./GoalFromLists";
import { GoalFromText } from "./GoalFromText";
import { GoalReview } from "./GoalReview";
import { IntelligibilityPage } from "./IntelligibilityPage";
import { ParentLayout } from "./ParentLayout";
import { PrivacyPage } from "./PrivacyPage";
import { ProgressPage } from "./ProgressPage";
import { SettingsPage } from "./SettingsPage";
import { WordsPage } from "./WordsPage";

const id = (v: string | undefined) => Number(v);
const page = (node: ReactNode) => <ParentLayout>{node}</ParentLayout>;

/**
 * Parent mode. Paths carry numeric ids only, never names (SPEC 18).
 *   /parent                              children
 *   /parent/children/new                 add a child
 *   /parent/children/:id                 child: settings, band notices, approach, goals, targets
 *   /parent/children/:id/edit            edit profile and settings
 *   /parent/children/:id/goals/new       goal from lists (?replaces=<goal id> to regenerate)
 *   /parent/children/:id/goals/paste     goal from SLP text (?replaces=<goal id>)
 *   /parent/children/:id/confusion       confusion log quick-add and recent entries
 *   /parent/children/:id/intelligibility intelligibility checks, listening links, answers (?replaces=)
 *   /parent/children/:id/progress        progress charts: accuracy, error types, practice, intelligibility
 *   /parent/goals/:id                    review, edit, approve, regenerate
 *   /parent/words                        pictures, model recordings, missing pictures (?q=)
 *   /parent/privacy                      household redaction list
 *   /parent/settings                     household display settings
 */
export const parentRoutes: Route[] = [
  { path: "/parent", render: () => page(<ChildrenPage />) },
  { path: "/parent/children/new", render: () => page(<ChildForm />) },
  { path: "/parent/children/:id", render: (p) => page(<ChildPage key={p.id} childId={id(p.id)} />) },
  { path: "/parent/children/:id/edit", render: (p) => page(<ChildForm key={p.id} childId={id(p.id)} />) },
  { path: "/parent/children/:id/goals/new", render: (p) => page(<GoalFromLists key={p.id} childId={id(p.id)} />) },
  { path: "/parent/children/:id/goals/paste", render: (p) => page(<GoalFromText key={p.id} childId={id(p.id)} />) },
  { path: "/parent/children/:id/confusion", render: (p) => page(<ConfusionPage key={p.id} childId={id(p.id)} />) },
  {
    path: "/parent/children/:id/intelligibility",
    render: (p) => page(<IntelligibilityPage key={p.id} childId={id(p.id)} />),
  },
  { path: "/parent/children/:id/progress", render: (p) => page(<ProgressPage key={p.id} childId={id(p.id)} />) },
  { path: "/parent/goals/:id", render: (p) => page(<GoalReview key={p.id} goalId={id(p.id)} />) },
  { path: "/parent/words", render: () => page(<WordsPage />) },
  { path: "/parent/privacy", render: () => page(<PrivacyPage />) },
  { path: "/parent/settings", render: () => page(<SettingsPage />) },
];
