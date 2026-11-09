// @vitest-environment node
// The worker's globals (Response, Blob, Cache) are Node's here, not jsdom's: jsdom's Blob is not
// one Node's Response can read, and a service worker has no DOM.
import { afterEach, describe, expect, it, vi } from "vitest";

import { answerMedia, parseRange } from "./mediaRoute";
import { MEDIA_MAX_ENTRIES, MEDIA_NETWORK_TIMEOUT_MS } from "./rules";

/**
 * The service worker's media route (SPEC 19.1, TASK-37), run against a stand-in cache and
 * fetch: every request asks the server first and revalidates past the HTTP cache, `ss-media`
 * answers when the network fails or is slow, and a Range request (Safari's audio) is answered
 * from the stored file as a 206.
 */

const URL_ = "https://sprouts.example.test/api/media/rec0000000000000001";
const BODY = "0123456789";

class FakeCache {
  store = new Map<string, Response>();
  async match(request: Request | string): Promise<Response | undefined> {
    const hit = this.store.get(typeof request === "string" ? request : request.url);
    return hit?.clone();
  }
  async put(request: Request | string, response: Response): Promise<void> {
    this.store.set(typeof request === "string" ? request : request.url, response);
  }
  async keys(): Promise<Request[]> {
    return [...this.store.keys()].map((u) => new Request(u));
  }
  async delete(request: Request | string): Promise<boolean> {
    return this.store.delete(typeof request === "string" ? request : request.url);
  }
}

function stored(body = BODY): Response {
  return new Response(body, {
    status: 200,
    headers: { "content-type": "audio/webm", etag: '"abc"', "cache-control": "private, no-cache", "x-content-type-options": "nosniff" },
  });
}

function setup(fetchImpl: (r: Request, init?: RequestInit) => Promise<Response>) {
  const cache = new FakeCache();
  const fetch = vi.fn(fetchImpl);
  return { cache, fetch, deps: { open: async () => cache as unknown as Cache, fetch } };
}

const offline = () => Promise.reject(new TypeError("Failed to fetch"));

afterEach(() => vi.useRealTimers());

describe("media route (SPEC 19.1)", () => {
  it("asks the server with cache no-cache, so the HTTP cache revalidates, and stores the 200", async () => {
    const { cache, fetch, deps } = setup(async () => stored());
    const response = await answerMedia(new Request(URL_), deps);
    expect(await response.text()).toBe(BODY);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0]?.[1]).toEqual({ cache: "no-cache" });
    expect(cache.store.has(URL_)).toBe(true);
  });

  it("still answers the server's 200 when ss-media cannot store it (a full disk), with nothing stored", async () => {
    const { cache, deps } = setup(async () => stored());
    cache.put = vi.fn(async () => {
      throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
    });
    const response = await answerMedia(new Request(URL_), deps);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe(BODY);
    expect(cache.put).toHaveBeenCalledTimes(1);
    expect(cache.store.size).toBe(0);
  });

  it("still answers the server's 200 when trimming ss-media fails", async () => {
    const { cache, deps } = setup(async () => stored());
    for (let i = 0; i < MEDIA_MAX_ENTRIES; i++) await cache.put(`${URL_}-old${i}`, stored());
    cache.delete = vi.fn(async () => {
      throw new DOMException("Delete failed.", "UnknownError");
    });
    const response = await answerMedia(new Request(URL_), deps);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe(BODY);
    expect(cache.delete).toHaveBeenCalled();
    expect(cache.store.has(URL_)).toBe(true);
  });

  it("answers from ss-media when the network fails, and fails when nothing is stored", async () => {
    const { cache, deps } = setup(offline);
    await expect(answerMedia(new Request(URL_), deps)).rejects.toThrow("Failed to fetch");
    await cache.put(URL_, stored());
    expect(await (await answerMedia(new Request(URL_), deps)).text()).toBe(BODY);
  });

  it("handles a network failure that comes after the cache answered a slow request (no unhandled rejection)", async () => {
    vi.useFakeTimers();
    let fail: (e: Error) => void = () => undefined;
    const { cache, deps } = setup(() => new Promise<Response>((_, reject) => (fail = reject)));
    await cache.put(URL_, stored());
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    try {
      const pending = answerMedia(new Request(URL_), deps);
      await vi.advanceTimersByTimeAsync(MEDIA_NETWORK_TIMEOUT_MS + 1);
      expect(await (await pending).text()).toBe(BODY);
      fail(new TypeError("Failed to fetch"));
      vi.useRealTimers();
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off("unhandledRejection", unhandled);
    }
  });

  it("passes a Range request to the server when online and never stores the 206", async () => {
    const { cache, fetch, deps } = setup(async () => new Response("0123", { status: 206, headers: { "content-range": "bytes 0-3/10" } }));
    const response = await answerMedia(new Request(URL_, { headers: { range: "bytes=0-3" } }), deps);
    expect(response.status).toBe(206);
    expect(fetch.mock.calls[0]?.[0].headers.get("range")).toBe("bytes=0-3");
    expect(cache.store.size).toBe(0);
  });

  it("answers a Range request offline from the stored file as a 206", async () => {
    const { cache, deps } = setup(offline);
    await cache.put(URL_, stored());
    const response = await answerMedia(new Request(URL_, { headers: { range: "bytes=2-5" } }), deps);
    expect(response.status).toBe(206);
    expect(await response.text()).toBe("2345");
    expect(response.headers.get("content-range")).toBe("bytes 2-5/10");
    expect(response.headers.get("content-length")).toBe("4");
    expect(response.headers.get("accept-ranges")).toBe("bytes");
    expect(response.headers.get("content-type")).toBe("audio/webm");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");

    const open = await answerMedia(new Request(URL_, { headers: { range: "bytes=7-" } }), deps);
    expect(await open.text()).toBe("789");
    const suffix = await answerMedia(new Request(URL_, { headers: { range: "bytes=-3" } }), deps);
    expect(await suffix.text()).toBe("789");
    expect(suffix.headers.get("content-range")).toBe("bytes 7-9/10");

    const past = await answerMedia(new Request(URL_, { headers: { range: "bytes=10-12" } }), deps);
    expect(past.status).toBe(416);
    expect(past.headers.get("content-range")).toBe("bytes */10");

    // Several ranges, or a header this does not read: the whole file, as a server may answer.
    const many = await answerMedia(new Request(URL_, { headers: { range: "bytes=0-1,4-5" } }), deps);
    expect(many.status).toBe(200);
    expect(await many.text()).toBe(BODY);
  });

  it("falls through to the network error when a Range request finds nothing stored", async () => {
    const { deps } = setup(offline);
    await expect(answerMedia(new Request(URL_, { headers: { range: "bytes=0-1" } }), deps)).rejects.toThrow("Failed to fetch");
  });
});

describe("parseRange", () => {
  it("reads one bytes range against the file size", () => {
    expect(parseRange("bytes=0-0", 10)).toEqual({ start: 0, end: 0 });
    expect(parseRange("bytes=3-100", 10)).toEqual({ start: 3, end: 9 });
    expect(parseRange("bytes=4-", 10)).toEqual({ start: 4, end: 9 });
    expect(parseRange("bytes=-20", 10)).toEqual({ start: 0, end: 9 });
    expect(parseRange(" bytes = 1 - 2 ", 10)).toEqual({ start: 1, end: 2 });
  });

  it("says unsatisfiable past the end, and null for what it does not read", () => {
    expect(parseRange("bytes=10-", 10)).toBe("unsatisfiable");
    expect(parseRange("bytes=-0", 10)).toBe("unsatisfiable");
    expect(parseRange("bytes=0-", 0)).toBe("unsatisfiable");
    expect(parseRange("bytes=5-2", 10)).toBeNull();
    expect(parseRange("bytes=-", 10)).toBeNull();
    expect(parseRange("bytes=0-1,3-4", 10)).toBeNull();
    expect(parseRange("items=0-1", 10)).toBeNull();
  });
});
