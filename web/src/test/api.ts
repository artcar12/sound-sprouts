import { vi } from "vitest";

import type { paths } from "../api/schema";

/**
 * A fetch stub for component tests: routes are "METHOD /api/path/{param}" keys (the generated
 * schema's path templates, so a typo in a route fails tsc) mapped to a handler that returns a
 * status and JSON body. Every request is recorded for assertions. No backend needed.
 */

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
export type RouteKey = `${Method} ${keyof paths & string}`;

export type Call = {
  method: string;
  path: string;
  search: URLSearchParams;
  params: Record<string, string>;
  headers: Headers;
  body: unknown;
};

export type Reply = { status?: number; body?: unknown };
export type Handler = (call: Call) => Reply | Promise<Reply>;

function matchTemplate(template: string, path: string): Record<string, string> | null {
  const want = template.split("/");
  const got = path.split("/");
  if (want.length !== got.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < want.length; i++) {
    const w = want[i] as string;
    const g = got[i] as string;
    const m = /^\{(.+)\}$/.exec(w);
    if (m) params[m[1] as string] = decodeURIComponent(g);
    else if (w !== g) return null;
  }
  return params;
}

export function mockApi(routes: Partial<Record<RouteKey, Handler | Reply>>) {
  const calls: Call[] = [];
  const fetchMock = vi.fn(async (input: Request | string | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const url = new URL(request.url);
    let body: unknown = undefined;
    const type = request.headers.get("content-type") ?? "";
    if (request.method !== "GET" && request.method !== "HEAD") {
      if (type.includes("application/json")) body = await request.json();
      // Multipart is kept as raw text: parsing it into FormData mixes jsdom's File with Node's.
      else {
        const text = await request.text();
        body = text || undefined;
      }
    }
    for (const [key, handler] of Object.entries(routes)) {
      const [method, template] = key.split(" ") as [string, string];
      if (method !== request.method) continue;
      const params = matchTemplate(template, url.pathname);
      if (!params) continue;
      const call: Call = {
        method: request.method,
        path: url.pathname,
        search: url.searchParams,
        params,
        headers: request.headers,
        body,
      };
      calls.push(call);
      const reply = typeof handler === "function" ? await handler(call) : (handler as Reply);
      const status = reply.status ?? 200;
      if (status === 204 || reply.body === undefined) {
        return new Response(null, { status });
      }
      return new Response(JSON.stringify(reply.body), {
        status,
        headers: { "content-type": "application/json" },
      });
    }
    calls.push({
      method: request.method,
      path: url.pathname,
      search: url.searchParams,
      params: {},
      headers: request.headers,
      body,
    });
    return new Response(JSON.stringify({ detail: `unmocked ${request.method} ${url.pathname}` }), {
      status: 404,
      headers: { "content-type": "application/json" },
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  return {
    calls,
    /** Calls to one route, e.g. callsTo("POST /api/children"). */
    callsTo(key: RouteKey): Call[] {
      const [method, template] = key.split(" ") as [string, string];
      return calls.filter((c) => c.method === method && matchTemplate(template, c.path));
    },
  };
}
