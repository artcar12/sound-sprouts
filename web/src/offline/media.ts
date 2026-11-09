/**
 * In-memory copies of a practice session's pictures and recordings (SPEC 19.1). When a
 * session starts, kid mode fetches every uploaded picture and word recording its rounds name
 * and keeps each as an object URL; `mediaUrl()` (api/client.ts) returns the copy while it
 * exists, so the rounds keep working with the network gone. The same fetches pass through the
 * service worker, which also keeps them in its media cache.
 *
 * Copies live only in memory, are released when the next session starts and on sign-out, and
 * are capped at MAX_BYTES. Nothing here is written to storage. A release also ends the copying
 * that was under way: a fetch that answers afterwards makes no copy (TASK-37).
 */

export const MAX_BYTES = 60 * 1024 * 1024;
export const PREFETCH_WAIT_MS = 8_000;
const CONCURRENCY = 4;

const copies = new Map<string, { url: string; bytes: number }>();
let total = 0;
/** Bumped by every release; a copy started under an older one is dropped. */
let generation = 0;

export function localMediaUrl(key: string): string | undefined {
  return copies.get(key)?.url;
}

/**
 * Every media key a session's rounds name: `model_recording_key` values and uploaded
 * pictures (`{kind: "upload", value: key}`), found by walking the rounds, so a new activity's
 * round shape is covered without changes here. Emoji pictures need no copy.
 */
export function mediaKeysOf(value: unknown): string[] {
  const keys = new Set<string>();
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) {
      v.forEach(walk);
      return;
    }
    if (!v || typeof v !== "object") return;
    const o = v as Record<string, unknown>;
    if (o.kind === "upload" && typeof o.value === "string" && o.value) keys.add(o.value);
    for (const [k, child] of Object.entries(o)) {
      if (k === "model_recording_key" && typeof child === "string" && child) keys.add(child);
      else walk(child);
    }
  };
  walk(value);
  return [...keys];
}

function canCopy(): boolean {
  return typeof URL.createObjectURL === "function" && typeof globalThis.fetch === "function";
}

async function copyOne(key: string, started: number): Promise<void> {
  if (copies.has(key)) return;
  const url = new URL(`/api/media/${encodeURIComponent(key)}`, globalThis.location?.href);
  // no-cache: a copy the browser kept is used only after the server's household check (SPEC 18).
  const response = await fetch(url, { credentials: "same-origin", cache: "no-cache" });
  if (!response.ok || started !== generation) return;
  const blob = await response.blob();
  if (started !== generation || total + blob.size > MAX_BYTES || copies.has(key)) return;
  copies.set(key, { url: URL.createObjectURL(blob), bytes: blob.size });
  total += blob.size;
}

/**
 * Copy these files into memory, a few at a time. Resolves when all are done or after
 * `waitMs`, whichever is first; copies still in flight carry on in the background. A file
 * that fails to load is skipped: playback then uses the network URL, as before.
 */
export async function keepMediaOffline(keys: string[], waitMs = PREFETCH_WAIT_MS): Promise<void> {
  if (!keys.length || !canCopy()) return;
  const queue = [...keys];
  const started = generation;
  const worker = async () => {
    for (let key = queue.shift(); key !== undefined && started === generation; key = queue.shift()) {
      await copyOne(key, started).catch(() => undefined);
    }
  };
  const all = Promise.all(Array.from({ length: Math.min(CONCURRENCY, keys.length) }, worker));
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([all, new Promise<void>((resolve) => (timer = setTimeout(resolve, waitMs)))]);
  clearTimeout(timer);
}

/** Release every copy (the next session starts, sign-out). */
export function releaseMedia(): void {
  generation += 1;
  copies.forEach(({ url }) => URL.revokeObjectURL?.(url));
  copies.clear();
  total = 0;
}

export function copiedBytes(): number {
  return total;
}
