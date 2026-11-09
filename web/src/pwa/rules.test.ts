import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { precacheManifest, precacheVersion } from "./precache";
import { isRaterPath, mayStore, precacheKey, type RequestInfo, routeFor } from "./rules";

/**
 * The service worker's caching rules (SPEC 19.1), read from rules.ts rather than a running
 * worker: which requests it answers from the precache, the app shell or the media cache, and
 * which it must leave to the network.
 */

const ORIGIN = "https://sprouts.example.test";
const PRECACHED = new Set(["/index.html", "/assets/index-abc.js", "/manifest.webmanifest", "/icons/icon-192.png"]);
const KEY = "AbC123_-xyz";

function req(path: string, over: Partial<RequestInfo> = {}): RequestInfo {
  return { method: "GET", url: path.startsWith("http") ? path : ORIGIN + path, mode: "cors", ...over };
}
const route = (path: string, over: Partial<RequestInfo> = {}) => routeFor(req(path, over), ORIGIN, PRECACHED);

describe("service worker routing (SPEC 19.1)", () => {
  it("answers precached app files from the shell cache", () => {
    expect(route("/assets/index-abc.js", { mode: "no-cors" })).toBe("precache");
    expect(route("/manifest.webmanifest")).toBe("precache");
    expect(route("/icons/icon-192.png")).toBe("precache");
    // Not in this version's list (an old hashed asset), or with a query: the network.
    expect(route("/assets/index-old.js")).toBe("network");
    expect(route("/assets/index-abc.js?v=2")).toBe("network");
  });

  it("answers SPA navigations with the app shell, including deep routes", () => {
    for (const path of ["/", "/parent", "/parent/children/3", "/kid/3", "/parent/settings?x=1", "/login"]) {
      expect(route(path, { mode: "navigate" }), path).toBe("app-shell");
    }
  });

  it("never answers a rater link, page or API, navigation or not", () => {
    for (const path of ["/rate", "/rate/", `/rate/${"A".repeat(43)}`, "/api/rate/tok", "/api/rate/tok/recording"]) {
      expect(route(path, { mode: "navigate" }), path).toBe("network");
      expect(route(path), path).toBe("network");
    }
    expect(isRaterPath("/rate/abc")).toBe(true);
    expect(isRaterPath("/parent/rate")).toBe(false);
    expect(isRaterPath("/rates")).toBe(false);
  });

  it("caches household media only: never JSON, the PDF, auth or any other /api path", () => {
    expect(route(`/api/media/${KEY}`)).toBe("media");
    expect(route(`/api/media/${KEY}`, { mode: "no-cors" })).toBe("media");
    for (const path of [
      "/api",
      "/api/",
      "/api/auth/me",
      "/api/children/3",
      "/api/children/3/slp-summary.pdf",
      "/api/children/3/progress",
      "/api/reference",
      "/api/media/",
      "/api/media/a.b",
      "/api/media/a/b",
      `/api/media/${KEY}?download=1`,
      "/api/docs",
    ]) {
      expect(route(path), path).toBe("network");
      expect(route(path, { mode: "navigate" }), path).toBe("network");
    }
  });

  it("routes media by path alone, so range requests (Safari's audio) reach the media route too (TASK-37)", () => {
    // RequestInfo carries no headers: a Range request is routed like any other media GET, and
    // mediaRoute.ts answers it (mediaRoute.test.ts).
    expect(route(`/api/media/${KEY}`, { mode: "no-cors" })).toBe("media");
  });

  it("never touches a mutating request or another origin", () => {
    for (const method of ["POST", "PUT", "PATCH", "DELETE", "HEAD"]) {
      expect(route(`/api/media/${KEY}`, { method }), method).toBe("network");
      expect(route("/parent", { method, mode: "navigate" }), method).toBe("network");
      expect(route("/index.html", { method }), method).toBe("network");
    }
    expect(route(`https://evil.example.test/api/media/${KEY}`)).toBe("network");
    expect(route("https://cdn.example.test/assets/index-abc.js")).toBe("network");
    expect(route("not a url")).toBe("network");
  });

  it("leaves navigations to files to the network (a direct load of /sw.js or the manifest)", () => {
    expect(route("/sw.js", { mode: "navigate" })).toBe("network");
    expect(route("/manifest.webmanifest", { mode: "navigate" })).toBe("network");
    expect(route("/sw.js")).toBe("network"); // never precached
  });

  it("stores only complete responses whose sender allows it", () => {
    const res = (status: number, headers: Record<string, string> = {}, type = "basic") => ({
      status,
      type,
      headers: new Headers(headers),
    });
    expect(mayStore(res(200, { "cache-control": "private, no-cache" }))).toBe(true);
    expect(mayStore(res(200))).toBe(true);
    expect(mayStore(res(200, { "cache-control": "no-store" }))).toBe(false);
    expect(mayStore(res(200, { "cache-control": "private, no-store" }))).toBe(false);
    expect(mayStore(res(200, { "Cache-Control": "Private,No-Store" }))).toBe(false);
    expect(mayStore(res(200, { vary: "*" }))).toBe(false);
    for (const status of [206, 301, 401, 403, 404, 500]) expect(mayStore(res(status)), String(status)).toBe(false);
    expect(mayStore(res(200, {}, "opaque"))).toBe(false);
  });

  it("keys precached files by URL and revision", () => {
    expect(precacheKey({ url: "/index.html", revision: "abc" })).toBe("/index.html?__rev=abc");
  });
});

describe("precache list built from dist (SPEC 19.1)", () => {
  function dist(files: Record<string, string>): string {
    const root = mkdtempSync(join(tmpdir(), "ss-dist-"));
    for (const [path, body] of Object.entries(files)) {
      mkdirSync(join(root, path, ".."), { recursive: true });
      writeFileSync(join(root, path), body);
    }
    return root;
  }

  it("lists every built file except the worker, source maps and dotfiles, with content revisions", () => {
    const root = dist({
      "index.html": "<html>",
      "assets/index-abc.js": "app",
      "assets/index-abc.js.map": "{}",
      "icons/icon-192.png": "png",
      "manifest.webmanifest": "{}",
      "sw.js": "worker",
      ".DS_Store": "x",
    });
    const entries = precacheManifest(root);
    expect(entries.map((e) => e.url)).toEqual(["/assets/index-abc.js", "/icons/icon-192.png", "/index.html", "/manifest.webmanifest"]);
    entries.forEach((e) => expect(e.revision).toMatch(/^[0-9a-f]{16}$/));
  });

  it("changes the version when any file changes, and only then", () => {
    const a = precacheVersion(precacheManifest(dist({ "index.html": "one", "assets/x.js": "x" })));
    const same = precacheVersion(precacheManifest(dist({ "index.html": "one", "assets/x.js": "x" })));
    const b = precacheVersion(precacheManifest(dist({ "index.html": "two", "assets/x.js": "x" })));
    expect(a).toBe(same);
    expect(a).not.toBe(b);
  });
});
