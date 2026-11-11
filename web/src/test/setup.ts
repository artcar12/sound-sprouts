import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";

// The leave guard (TASK-67) asks with window.confirm, which jsdom lacks: leave by default.
// Tests of the guard stub it again to answer no.
beforeEach(() => {
  if (typeof window !== "undefined") vi.stubGlobal("confirm", vi.fn(() => true));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  // Files that run in the node environment (the service worker's media route) have no window.
  if (typeof window !== "undefined") window.history.replaceState(null, "", "/");
});
