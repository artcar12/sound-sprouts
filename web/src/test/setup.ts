import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  // Files that run in the node environment (the service worker's media route) have no window.
  if (typeof window !== "undefined") window.history.replaceState(null, "", "/");
});
