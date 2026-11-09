import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { renderAt, signedInRoutes } from "../test/render";
import { installState, isIos, listenForInstallPrompt, resetInstallForTests } from "./install";

/** The Install section of Settings (SPEC 19.1). */

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const IPADOS = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
const CHROME = "Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36";

function device(userAgent: string, platform = "Linux armv8l", maxTouchPoints = 5) {
  for (const [k, v] of Object.entries({ userAgent, platform, maxTouchPoints })) {
    Object.defineProperty(window.navigator, k, { value: v, configurable: true });
  }
}

function promptEvent(outcome: "accepted" | "dismissed") {
  const e = new Event("beforeinstallprompt", { cancelable: true }) as Event & Record<string, unknown>;
  e.prompt = vi.fn(() => Promise.resolve());
  e.userChoice = Promise.resolve({ outcome });
  return e;
}

beforeEach(() => resetInstallForTests());
afterEach(() => {
  for (const k of ["userAgent", "platform", "maxTouchPoints"]) delete (window.navigator as unknown as Record<string, unknown>)[k];
  delete (window as { matchMedia?: unknown }).matchMedia;
  resetInstallForTests();
});

async function openSettings() {
  renderAt("/parent/settings", signedInRoutes());
  return screen.findByRole("region", { name: "Install the app" });
}

describe("install hint (SPEC 19.1)", () => {
  it("offers the browser's install prompt where there is one, and says installed once accepted", async () => {
    device(CHROME);
    listenForInstallPrompt(window);
    const section = await openSettings();
    expect(section.textContent).toContain("Look in your browser's menu");
    const event = promptEvent("accepted");
    act(() => {
      window.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(true); // no browser mini-infobar over the child's screen
    fireEvent.click(await screen.findByRole("button", { name: "Install Sound Sprouts" }));
    await screen.findByText("Sound Sprouts is installed on this device.");
    expect(event.prompt).toHaveBeenCalledTimes(1);
  });

  it("a dismissed prompt can't be shown again: the button goes", async () => {
    device(CHROME);
    listenForInstallPrompt(window);
    await openSettings();
    act(() => {
      window.dispatchEvent(promptEvent("dismissed"));
    });
    fireEvent.click(await screen.findByRole("button", { name: "Install Sound Sprouts" }));
    await vi.waitFor(() => expect(screen.queryByRole("button", { name: "Install Sound Sprouts" })).toBeNull());
    expect(screen.getByText(/Look in your browser's menu/)).toBeTruthy();
  });

  it("shows the Add to Home Screen steps on iPhone, and on iPad reporting itself as a Mac", async () => {
    device(IPHONE, "iPhone", 5);
    await openSettings();
    const steps = screen.getByRole("list", { name: "Steps to add it to the home screen" });
    expect(steps.textContent).toContain("Share");
    expect(steps.textContent).toContain("Add to Home Screen");
    expect(screen.getByText("On iPhone and iPad, do this in Safari.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Install Sound Sprouts" })).toBeNull();

    device(IPADOS, "MacIntel", 5);
    expect(isIos()).toBe(true);
    device(IPADOS, "MacIntel", 0); // a real Mac
    expect(isIos()).toBe(false);
  });

  it("says it is installed when running from the home screen", async () => {
    device(IPHONE, "iPhone", 5);
    Object.defineProperty(window.navigator, "standalone", { value: true, configurable: true });
    try {
      await openSettings();
      expect(screen.getByText("Sound Sprouts is installed on this device.")).toBeTruthy();
      expect(screen.queryByRole("list", { name: "Steps to add it to the home screen" })).toBeNull();
    } finally {
      delete (window.navigator as unknown as Record<string, unknown>).standalone;
    }
    (window as { matchMedia?: unknown }).matchMedia = (q: string) => ({ matches: q === "(display-mode: standalone)" });
    device(CHROME);
    expect(installState()).toBe("installed");
  });
});
