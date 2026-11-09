import { resolve } from "node:path";

import { build, type Plugin } from "vite";

import { precacheManifest, precacheVersion } from "./precache.ts";

/**
 * Builds the service worker after `vite build` (SPEC 19.1): lists the finished dist folder
 * (precache.ts), then compiles src/pwa/sw.ts into dist/sw.js as one IIFE file with that list
 * and its version inlined. Build only; `make dev` and the tests run without a worker.
 */
export function serviceWorker(): Plugin {
  let root = "";
  let outDir = "";
  return {
    name: "sound-sprouts-service-worker",
    apply: "build",
    configResolved(config) {
      root = config.root;
      outDir = resolve(config.root, config.build.outDir);
    },
    async closeBundle() {
      const entries = precacheManifest(outDir);
      await build({
        configFile: false,
        root,
        logLevel: "warn",
        publicDir: false,
        define: {
          __SS_PRECACHE__: JSON.stringify(entries),
          __SS_VERSION__: JSON.stringify(precacheVersion(entries)),
        },
        build: {
          outDir,
          emptyOutDir: false,
          copyPublicDir: false,
          sourcemap: false,
          minify: true,
          lib: {
            entry: resolve(root, "src/pwa/sw.ts"),
            formats: ["iife"],
            name: "soundSproutsWorker",
            fileName: () => "sw.js",
          },
        },
      });
    },
  };
}
