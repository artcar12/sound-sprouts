import type { ReactNode } from "react";

import { SyncStatus } from "../kid/SyncStatus";
import { UpdateBanner } from "../pwa/UpdateBanner";
import { Link, useLocation } from "../router";
import { useHousehold, useSession } from "../session";
import { useText } from "../text";

export function ParentLayout({ children }: { children: ReactNode }) {
  const { logout } = useSession();
  const { me, household, setHouseholdId } = useHousehold();
  const { pathname } = useLocation();
  const { t } = useText();
  const nav = [
    { to: "/parent", label: t("parent.nav.children") },
    { to: "/parent/words", label: t("parent.nav.words") },
    { to: "/parent/privacy", label: t("parent.nav.privacy") },
    { to: "/parent/settings", label: t("parent.nav.settings") },
  ];
  const current = (to: string) =>
    to === "/parent" ? pathname === "/parent" || pathname.startsWith("/parent/children") || pathname.startsWith("/parent/goals") : pathname.startsWith(to);

  return (
    <div className="parent">
      <header className="topbar">
        <Link to="/parent" className="brand">
          {t("common.appName")}
        </Link>
        <nav aria-label={t("parent.nav.label")}>
          {nav.map((n) => (
            <Link key={n.to} to={n.to} aria-current={current(n.to) ? "page" : undefined}>
              {n.label}
            </Link>
          ))}
        </nav>
        <div className="topbar-end">
          {me.households.length > 1 && (
            <select aria-label={t("parent.nav.household")} value={household.id} onChange={(e) => setHouseholdId(Number(e.target.value))}>
              {me.households.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name}
                </option>
              ))}
            </select>
          )}
          <button type="button" className="secondary small" onClick={() => void logout()}>
            {t("parent.nav.signOut")}
          </button>
        </div>
      </header>
      <main className="page">
        <UpdateBanner />
        <SyncStatus where="parent" />
        {children}
      </main>
    </div>
  );
}
