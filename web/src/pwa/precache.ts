import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

import type { PrecacheEntry } from "./rules.ts";

/**
 * The precache list of a built app (SPEC 19.1), for the build plugin: every file under
 * `dist` except the worker itself and source maps, with a content hash as its revision, sorted
 * by URL. The version hashes the whole list, so any change to the app changes the worker.
 * Node only: imported by plugin.ts and the tests, never by the app.
 */

export const SKIPPED = [/^\/sw\.js$/, /\.map$/, /(^|\/)\.[^/]*$/];

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const path = join(dir, d.name);
    return d.isDirectory() ? walk(path) : d.isFile() ? [path] : [];
  });
}

export function precacheManifest(dist: string): PrecacheEntry[] {
  return walk(dist)
    .map((path) => ({ path, url: "/" + relative(dist, path).split(sep).join("/") }))
    .filter(({ url }) => !SKIPPED.some((re) => re.test(url)))
    .map(({ path, url }) => ({ url, revision: createHash("sha256").update(readFileSync(path)).digest("hex").slice(0, 16) }))
    .sort((a, b) => (a.url < b.url ? -1 : a.url > b.url ? 1 : 0));
}

export function precacheVersion(entries: PrecacheEntry[]): string {
  return createHash("sha256").update(JSON.stringify(entries)).digest("hex").slice(0, 12);
}
