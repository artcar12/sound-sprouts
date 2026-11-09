import { useSyncExternalStore } from "react";

/**
 * Installing the app (SPEC 19.1). Chrome, Edge and Android fire `beforeinstallprompt` once,
 * often before any screen mounts, so main.tsx starts listening at startup and the event is kept
 * here until the parent taps Install in Settings. iPhone and iPad have no prompt: Settings
 * shows the Add to Home Screen steps instead.
 */

export type InstallPromptEvent = Event & {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

/** installed: running from the home screen. prompt: the browser offers an install prompt. */
export type InstallState = "installed" | "prompt" | "ios" | "other";

let deferred: InstallPromptEvent | null = null;
let installedNow = false;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((fn) => fn());

export function listenForInstallPrompt(target: Pick<Window, "addEventListener"> = window): void {
  target.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault(); // keep the browser's own mini-infobar away; Settings offers it
    deferred = e as InstallPromptEvent;
    notify();
  });
  target.addEventListener("appinstalled", () => {
    installedNow = true;
    deferred = null;
    notify();
  });
}

type Nav = Pick<Navigator, "userAgent" | "platform" | "maxTouchPoints"> & { standalone?: boolean };

export function isStandalone(nav: Nav = navigator, win: Pick<Window, "matchMedia"> = window): boolean {
  return nav.standalone === true || Boolean(win.matchMedia?.("(display-mode: standalone)").matches);
}

/** iPhone, iPod or iPad, including iPadOS, which reports itself as a Mac with touch. */
export function isIos(nav: Nav = navigator): boolean {
  return /iPad|iPhone|iPod/.test(nav.userAgent) || (nav.platform === "MacIntel" && nav.maxTouchPoints > 1);
}

export function installState(nav: Nav = navigator, win: Pick<Window, "matchMedia"> = window): InstallState {
  if (installedNow || isStandalone(nav, win)) return "installed";
  if (deferred) return "prompt";
  if (isIos(nav)) return "ios";
  return "other";
}

export function subscribeInstall(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function useInstallState(): InstallState {
  return useSyncExternalStore(subscribeInstall, () => installState(), () => "other");
}

/** Show the browser's install prompt. True when the parent accepted it. */
export async function promptInstall(): Promise<boolean> {
  const event = deferred;
  if (!event) return false;
  deferred = null; // a prompt can be shown once
  notify();
  await event.prompt();
  const { outcome } = await event.userChoice;
  if (outcome === "accepted") {
    installedNow = true;
    notify();
  }
  return outcome === "accepted";
}

/** For tests. */
export function resetInstallForTests(): void {
  deferred = null;
  installedNow = false;
  listeners.clear();
}
