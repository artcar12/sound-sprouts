import type { ReactNode } from "react";

import { Link, useLocation } from "../router";
import { useHousehold, useSession } from "../session";

const NAV = [
  { to: "/parent", label: "Children" },
  { to: "/parent/words", label: "Words & pictures" },
  { to: "/parent/privacy", label: "Privacy" },
  { to: "/parent/settings", label: "Settings" },
];

export function ParentLayout({ children }: { children: ReactNode }) {
  const { logout } = useSession();
  const { me, household, setHouseholdId } = useHousehold();
  const { pathname } = useLocation();
  const current = (to: string) =>
    to === "/parent" ? pathname === "/parent" || pathname.startsWith("/parent/children") || pathname.startsWith("/parent/goals") : pathname.startsWith(to);

  return (
    <div className="parent">
      <header className="topbar">
        <Link to="/parent" className="brand">
          Sound Sprouts
        </Link>
        <nav aria-label="Parent">
          {NAV.map((n) => (
            <Link key={n.to} to={n.to} aria-current={current(n.to) ? "page" : undefined}>
              {n.label}
            </Link>
          ))}
        </nav>
        <div className="topbar-end">
          {me.households.length > 1 && (
            <select aria-label="Household" value={household.id} onChange={(e) => setHouseholdId(Number(e.target.value))}>
              {me.households.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name}
                </option>
              ))}
            </select>
          )}
          <button type="button" className="secondary small" onClick={() => void logout()}>
            Sign out
          </button>
        </div>
      </header>
      <main className="page">{children}</main>
    </div>
  );
}
