import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { api } from "./api/client";
import { App } from "./App";

describe("scaffold smoke test", () => {
  it("renders the app shell", () => {
    expect(renderToString(<App />)).toContain("Sound Sprouts");
  });

  it("exposes a typed API client", () => {
    expect(typeof api.GET).toBe("function");
  });
});
