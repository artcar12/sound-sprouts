import { type ReactNode, useEffect, useRef } from "react";

import { useSyncState } from "../kid/outbox";
import { SyncStatus } from "../kid/SyncStatus";
import { UpdateBanner } from "../pwa/UpdateBanner";
import { Link, useLocation } from "../router";
import { useHousehold, useSession } from "../session";
import { useText } from "../text";
import { ConfirmButton } from "../ui";
import { AppIntro } from "./AppIntro";

export function ParentLayout({ children }: { children: ReactNode }) {
  const { me, household, setHouseholdId } = useHousehold();
  const { pathname } = useLocation();
  const { t } = useText();
  const nav = [
    { to: "/parent", label: t("parent.nav.children") },
    { to: "/parent/words", label: t("parent.nav.words") },
    { to: "/parent/privacy", label: t("parent.nav.privacy") },
    { to: "/parent/settings", label: t("parent.nav.settings") },
  ];
  // The app intro (TASK-50) opens over the page while this user hasn't finished or skipped it.
  const introOpen = !me.intro_seen;
  useIntroFocusReturn(introOpen);
  const current = (to: string) =>
    to === "/parent" ? pathname === "/parent" || pathname.startsWith("/parent/children") || pathname.startsWith("/parent/goals") : pathname.startsWith(to);

  return (
    <div className="parent">
      <header className="topbar" inert={introOpen} aria-hidden={introOpen || undefined}>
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
          <SignOutButton />
        </div>
      </header>
      <main className="page" inert={introOpen} aria-hidden={introOpen || undefined}>
        <UpdateBanner />
        <SyncStatus where="parent" />
        {children}
      </main>
      {introOpen && <AppIntro />}
    </div>
  );
}

/**
 * Focus for the app intro (TASK-50): remembers what had focus when it opened (Settings' Show
 * the intro again) and puts focus back there when it closes; at first sign-in nothing had
 * focus, so it goes to the page's heading (or the page itself while that is still loading).
 */
function useIntroFocusReturn(open: boolean): void {
  const opener = useRef<Element | null>(null);
  const wasOpen = useRef(false);
  // Read in render, before the commit makes the page inert and the browser drops its focus.
  if (open && !wasOpen.current && opener.current === null) opener.current = document.activeElement;
  useEffect(() => {
    if (open) {
      wasOpen.current = true;
      return;
    }
    if (!wasOpen.current) return;
    wasOpen.current = false;
    const back = opener.current;
    opener.current = null;
    if (back instanceof HTMLElement && back !== document.body && back.isConnected) {
      back.focus();
      return;
    }
    const main = document.querySelector<HTMLElement>("main.page");
    const target = main?.querySelector<HTMLElement>("h1") ?? main;
    if (!target) return;
    if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
    target.focus();
  }, [open]);
}

/**
 * Sign out, after a warning when practice tries are still on this device (SPEC 19.1, TASK-37):
 * they stay and are sent after the next sign-in, so this only makes sure the parent knows.
 */
function SignOutButton() {
  const { logout } = useSession();
  const { t } = useText();
  const s = useSyncState();
  if (s.queued === 0 && s.ending === 0 && s.refused === 0) {
    return (
      <button type="button" className="secondary small" onClick={() => void logout()}>
        {t("parent.nav.signOut")}
      </button>
    );
  }
  return (
    <ConfirmButton
      label={t("parent.nav.signOut")}
      question={
        <>
          {s.queued > 0 ? t("sync.signOut.waiting", { count: s.queued }) : s.ending > 0 ? t("sync.signOut.finishing") : null}
          {s.queued > 0 || s.ending > 0 ? " " : null}
          {s.refused > 0 ? <>{t("sync.signOut.refused", { count: s.refused })} </> : null}
          {t("sync.signOut.otherHousehold")}
        </>
      }
      confirmLabel={t("sync.signOut.confirm")}
      onConfirm={() => void logout()}
    />
  );
}
