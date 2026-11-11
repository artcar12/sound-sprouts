import {
  type AnchorHTMLAttributes,
  type MouseEvent,
  type ReactNode,
  useEffect,
  useSyncExternalStore,
} from "react";

import { useText } from "./text";

/**
 * A small router on the History API (no dependency). Routes are a flat list of patterns with
 * `:param` segments; parent and kid mode each export their own list and App concatenates them,
 * so TASK-7 adds kid routes without touching the shell.
 *
 * URLs carry only numeric ids, never a child's name or other child data (SPEC 18).
 */

export type Params = Record<string, string>;

export type Route = {
  path: string;
  render: (params: Params) => ReactNode;
};

const NAV_EVENT = "ss:navigate";

function subscribe(onChange: () => void): () => void {
  window.addEventListener("popstate", onChange);
  window.addEventListener(NAV_EVENT, onChange);
  return () => {
    window.removeEventListener("popstate", onChange);
    window.removeEventListener(NAV_EVENT, onChange);
  };
}

const snapshot = () => window.location.pathname + window.location.search;

/** The current path plus query string; re-renders on navigation. */
export function useLocation(): { pathname: string; search: URLSearchParams } {
  const href = useSyncExternalStore(subscribe, snapshot, () => "/");
  const url = new URL(href, "http://x");
  return { pathname: url.pathname, search: url.searchParams };
}

/**
 * Leave guard (TASK-67): pages with unsaved edits register here through useLeaveGuard. In-app
 * navigation asks first, the back and forward buttons are put back if the parent stays, and a
 * close or reload gets the browser's own prompt. A page's own save or send passes `force`.
 */
const guards = new Map<symbol, string>();

/** True when nothing is unsaved, or the parent agreed to leave it. */
export function leaveAllowed(): boolean {
  const message = guards.values().next().value;
  return message === undefined || window.confirm(message);
}

/** Ask before leaving while `dirty` (in-app links, back/forward, close or reload). */
export function useLeaveGuard(dirty: boolean): void {
  const { t } = useText();
  const message = t("common.leaveGuard");
  useEffect(() => {
    if (!dirty) return;
    const key = Symbol("leave-guard");
    guards.set(key, message);
    return () => {
      guards.delete(key);
    };
  }, [dirty, message]);
}

// Each entry this router makes carries its position, so a refused back/forward can be undone.
const IDX = "ssIdx";
const indexOf = (state: unknown): number =>
  typeof state === "object" && state !== null && typeof (state as Record<string, unknown>)[IDX] === "number"
    ? ((state as Record<string, number>)[IDX] as number)
    : 0;
let index = 0;
let lastHref = "";
let restoring = false;

if (typeof window !== "undefined") {
  index = indexOf(window.history.state);
  lastHref = window.location.href;
  // Registered at load, before any router subscriber, so a refused move never re-renders.
  window.addEventListener("popstate", (e) => {
    if (restoring) {
      restoring = false;
      e.stopImmediatePropagation();
      return;
    }
    const to = indexOf(e.state);
    if (!leaveAllowed()) {
      e.stopImmediatePropagation();
      const delta = index - to;
      if (delta !== 0) {
        restoring = true;
        window.history.go(delta);
      } else {
        window.history.pushState({ [IDX]: ++index }, "", lastHref);
      }
      return;
    }
    index = to;
    lastHref = window.location.href;
  });
  window.addEventListener("beforeunload", (e) => {
    if (guards.size === 0) return;
    e.preventDefault();
    e.returnValue = "";
  });
}

/** `replace` (query updates, redirects) never asks; `force` is for a page's own save or send. */
export function navigate(to: string, { replace = false, force = false } = {}): void {
  if (!force && !replace && !leaveAllowed()) return;
  if (replace) window.history.replaceState({ [IDX]: index }, "", to);
  else window.history.pushState({ [IDX]: ++index }, "", to);
  lastHref = window.location.href;
  window.scrollTo?.(0, 0);
  window.dispatchEvent(new Event(NAV_EVENT));
}

export function matchPath(pattern: string, pathname: string): Params | null {
  const want = pattern.split("/").filter(Boolean);
  const got = pathname.split("/").filter(Boolean);
  if (want.length !== got.length) return null;
  const params: Params = {};
  for (let i = 0; i < want.length; i++) {
    const w = want[i] as string;
    const g = got[i] as string;
    if (w.startsWith(":")) params[w.slice(1)] = decodeURIComponent(g);
    else if (w !== g) return null;
  }
  return params;
}

export function Router({ routes, fallback }: { routes: Route[]; fallback: ReactNode }) {
  const { pathname } = useLocation();
  for (const route of routes) {
    const params = matchPath(route.path, pathname);
    if (params) return <>{route.render(params)}</>;
  }
  return <>{fallback}</>;
}

type LinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & { to: string };

export function Link({ to, onClick, children, ...rest }: LinkProps) {
  const handle = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    navigate(to);
  };
  return (
    <a href={to} onClick={handle} {...rest}>
      {children}
    </a>
  );
}

/** Redirect on render (used for "/" and unknown paths). */
export function Redirect({ to }: { to: string }) {
  useEffect(() => navigate(to, { replace: true }), [to]);
  return null;
}
