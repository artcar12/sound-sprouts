import { MEDIA_MAX_ENTRIES, MEDIA_NETWORK_TIMEOUT_MS, mayStore } from "./rules";

/**
 * The service worker's answer to `/api/media/<key>` (SPEC 19.1), with the cache and fetch passed
 * in so the unit tests run it without a worker. sw.ts wires it to the fetch event.
 *
 * Network first, always with `cache: "no-cache"`: the browser's HTTP cache may hold the file,
 * but it is handed back only after the server's household check answers 304 (TASK-37). A
 * complete 200 is kept in `ss-media`. When the network fails or takes longer than the limit,
 * `ss-media` answers; a Range request (how Safari loads audio) gets the asked-for bytes of the
 * stored file as a 206, so a recording plays offline even without kid mode's in-memory copy.
 * Storing the 200 is best effort: when `ss-media` cannot take it, the page still gets the file.
 */

export type MediaDeps = {
  /** Opens `ss-media`. */
  open: () => Promise<Cache>;
  fetch: (request: Request, init?: RequestInit) => Promise<Response>;
  timeoutMs?: number;
};

export async function answerMedia(request: Request, deps: MediaDeps): Promise<Response> {
  const cache = await deps.open();
  const network = deps.fetch(request, { cache: "no-cache" }).then(async (response) => {
    if (mayStore(response)) {
      // Storing is best effort: a full disk (QuotaExceededError on an iPad near its limit) or a
      // failed trim must not turn the server's 200 into a network error (TASK-37 fix round 1).
      try {
        await cache.put(request.url, response.clone());
        await trimMedia(cache);
      } catch {
        // The page still gets the file; it is just not kept for offline use this time.
      }
    }
    return response;
  });
  // The cache may answer first; a network failure after that is expected, not an error.
  network.catch(() => undefined);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const slow = new Promise<"slow">((resolve) => (timer = setTimeout(() => resolve("slow"), deps.timeoutMs ?? MEDIA_NETWORK_TIMEOUT_MS)));
  const fromCache = async () => {
    const cached = await cache.match(request.url);
    const range = request.headers.get("range");
    return cached && range ? sliceRange(cached, range) : cached;
  };
  try {
    const first = await Promise.race([network, slow]);
    if (first !== "slow") return first;
    return (await fromCache()) ?? (await network);
  } catch (error) {
    const cached = await fromCache();
    if (cached) return cached;
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function trimMedia(cache: Cache): Promise<void> {
  const keys = await cache.keys();
  const extra = keys.length - MEDIA_MAX_ENTRIES;
  // keys() lists in insertion order: drop the oldest.
  for (const old of keys.slice(0, Math.max(0, extra))) await cache.delete(old);
}

export type ByteRange = { start: number; end: number };

/**
 * One `bytes=` range against a file of `size` bytes (RFC 9110 14.1.2), end inclusive.
 * "unsatisfiable" when it starts past the end; null for several ranges or anything unreadable,
 * which is answered with the whole file, as a server may.
 */
export function parseRange(header: string, size: number): ByteRange | "unsatisfiable" | null {
  const m = /^\s*bytes\s*=\s*(\d*)\s*-\s*(\d*)\s*$/.exec(header);
  if (!m) return null;
  const [, a = "", b = ""] = m;
  if (a === "" && b === "") return null;
  if (a === "") {
    const suffix = Number(b);
    if (suffix === 0 || size === 0) return "unsatisfiable";
    return { start: Math.max(0, size - suffix), end: size - 1 };
  }
  const start = Number(a);
  if (b !== "" && Number(b) < start) return null;
  if (start >= size) return "unsatisfiable";
  return { start, end: b === "" ? size - 1 : Math.min(Number(b), size - 1) };
}

/**
 * The stored 200 cut to the asked-for range: a 206, a 416, or the whole file. Read as a Blob and
 * sliced, so a browser whose cached bodies live on disk hands back only the asked-for bytes
 * rather than copying the whole recording into memory for every one of Safari's range requests.
 */
async function sliceRange(stored: Response, header: string): Promise<Response> {
  const body = await stored.blob();
  const size = body.size;
  const range = parseRange(header, size);
  const headers = new Headers(stored.headers);
  headers.set("accept-ranges", "bytes");
  if (range === null) {
    headers.set("content-length", String(size));
    return new Response(body, { status: 200, headers });
  }
  if (range === "unsatisfiable") {
    return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}`, "accept-ranges": "bytes" } });
  }
  const part = body.slice(range.start, range.end + 1);
  headers.set("content-range", `bytes ${range.start}-${range.end}/${size}`);
  headers.set("content-length", String(part.size));
  return new Response(part, { status: 206, headers });
}
