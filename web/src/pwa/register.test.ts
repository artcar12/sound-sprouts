import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { applyUpdate, clearMediaCache, registerServiceWorker, resetUpdateForTests, updateReady } from "./register";

/**
 * Registration and the update flow (SPEC 19.1), with a stand-in for the browser's service
 * worker container: a new version waits until a parent asks for it, and only the tab that
 * asked reloads.
 */

class FakeWorker extends EventTarget {
  state = "installing";
  postMessage = vi.fn();
  become(state: string) {
    this.state = state;
    this.dispatchEvent(new Event("statechange"));
  }
}

class FakeRegistration extends EventTarget {
  installing: FakeWorker | null = null;
  waiting: FakeWorker | null = null;
  update = vi.fn(() => Promise.resolve());
  newVersion(): FakeWorker {
    const w = new FakeWorker();
    this.installing = w;
    this.dispatchEvent(new Event("updatefound"));
    return w;
  }
}

function env(controller: object | null, pathname = "/parent", registration = new FakeRegistration()) {
  const container = Object.assign(new EventTarget(), {
    controller,
    register: vi.fn(() => Promise.resolve(registration)),
  });
  const location = { pathname, reload: vi.fn() };
  const document = Object.assign(new EventTarget(), { visibilityState: "visible" as DocumentVisibilityState });
  return { container, location, document, registration };
}

type Env = Parameters<typeof registerServiceWorker>[0];

beforeEach(() => resetUpdateForTests());
afterEach(() => {
  resetUpdateForTests();
  vi.unstubAllGlobals();
});

describe("service worker registration (SPEC 19.1)", () => {
  it("registers /sw.js at the root scope, bypassing the HTTP cache for updates", async () => {
    const e = env(null);
    await registerServiceWorker(e as unknown as Env);
    expect(e.container.register).toHaveBeenCalledWith("/sw.js", { scope: "/", updateViaCache: "none" });
  });

  it("never registers on a rater link's page", async () => {
    for (const path of ["/rate/abc", "/rate"]) {
      const e = env(null, path);
      expect(await registerServiceWorker(e as unknown as Env)).toBeNull();
      expect(e.container.register).not.toHaveBeenCalled();
    }
  });

  it("first install: nothing to offer", async () => {
    const e = env(null);
    await registerServiceWorker(e as unknown as Env);
    e.registration.newVersion().become("installed");
    expect(updateReady()).toBe(false);
  });

  it("a new version waits; Reload activates it and reloads only the tab that asked", async () => {
    const asking = env({});
    await registerServiceWorker(asking as unknown as Env);
    const worker = asking.registration.newVersion();
    worker.become("installed");
    expect(updateReady()).toBe(true);
    expect(worker.postMessage).not.toHaveBeenCalled();

    applyUpdate();
    expect(worker.postMessage).toHaveBeenCalledWith({ type: "SKIP_WAITING" });
    asking.container.dispatchEvent(new Event("controllerchange"));
    expect(asking.location.reload).toHaveBeenCalledTimes(1);
    expect(updateReady()).toBe(false);
  });

  it("a tab that didn't ask (kid mode mid-session) is not reloaded when another tab updates", async () => {
    const kidTab = env({});
    await registerServiceWorker(kidTab as unknown as Env);
    kidTab.registration.newVersion().become("installed");
    kidTab.container.dispatchEvent(new Event("controllerchange"));
    expect(kidTab.location.reload).not.toHaveBeenCalled();
  });

  it("offers a version that was already waiting when the page loaded, and checks again when shown", async () => {
    const registration = new FakeRegistration();
    registration.waiting = new FakeWorker();
    const e = env({}, "/parent", registration);
    await registerServiceWorker(e as unknown as Env);
    expect(updateReady()).toBe(true);
    e.document.dispatchEvent(new Event("visibilitychange"));
    expect(registration.update).toHaveBeenCalled();
  });

  it("deletes the media cache on request", async () => {
    const del = vi.fn(() => Promise.resolve(true));
    vi.stubGlobal("caches", { delete: del });
    await clearMediaCache();
    expect(del).toHaveBeenCalledWith("ss-media");
  });
});
