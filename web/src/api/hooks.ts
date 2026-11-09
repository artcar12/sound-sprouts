import { type DependencyList, useCallback, useEffect, useRef, useState } from "react";

import { type TFn, useText, type Vars } from "../text";
import { type Coded, type ServerTextFn, useServerText } from "./serverText";

/**
 * What an error says, kept as data until it is shown, so it renders from the dictionary in the
 * active term set (SPEC 3.1, TASK-34.4): a coded server message (`server.<code>`), a message the
 * app writes itself (a dictionary key), or text shown as sent (an old server's detail, a
 * non-API error). `Error.message` holds English for logs only; screens use `useErrorText`.
 */
export type ErrorText =
  | { kind: "server"; coded: Coded; fallback: ErrorText }
  | { kind: "key"; key: ClientError; vars?: Vars }
  | { kind: "raw"; text: string };

/** Errors the app words itself, each an `error.<name>` key in the common part. */
export const CLIENT_ERRORS = ["signInAgain", "serverProblem", "requestFailed", "somethingWrong", "unreachable", "badLogin"] as const;
export type ClientError = (typeof CLIENT_ERRORS)[number];

function english(said: ErrorText): string {
  if (said.kind === "server") return english(said.fallback);
  return said.kind === "raw" ? said.text : `error.${said.key}`;
}

/** An API call that failed: the HTTP status and what to tell the parent. */
export class ApiError extends Error {
  readonly status: number;
  readonly said: ErrorText;
  constructor(status: number, said: ErrorText | string) {
    const s: ErrorText = typeof said === "string" ? { kind: "raw", text: said } : said;
    super(english(s));
    this.name = "ApiError";
    this.status = status;
    this.said = s;
  }
}

type ApiResult<D> = { data?: D; error?: unknown; response: Response };

type Body = { detail?: unknown; code?: unknown; params?: unknown } | undefined;

/** The response without its code: its English detail, else a message for the status. */
function uncoded(error: unknown, response?: Response): ErrorText {
  const detail = (error as Body)?.detail;
  if (typeof detail === "string" && detail) return { kind: "raw", text: detail };
  const message = (detail as { message?: unknown } | undefined)?.message;
  if (typeof message === "string" && message) return { kind: "raw", text: message };
  if (Array.isArray(detail) && detail.length > 0) {
    const text = detail
      .map((d: { loc?: unknown[]; msg?: string }) => {
        const field = (d.loc ?? []).filter((p) => p !== "body").join(".");
        return field ? `${field}: ${d.msg ?? "invalid"}` : (d.msg ?? "invalid");
      })
      .join("; ");
    return { kind: "raw", text };
  }
  if (response) {
    if (response.status === 401) return { kind: "key", key: "signInAgain" };
    if (response.status >= 500) return { kind: "key", key: "serverProblem", vars: { status: response.status } };
    return {
      kind: "key",
      key: "requestFailed",
      vars: { status: response.status, statusText: response.statusText ? ` ${response.statusText}` : "" },
    };
  }
  if (error instanceof Error) return { kind: "raw", text: error.message };
  return { kind: "key", key: "somethingWrong" };
}

/**
 * What a failed response says. FastAPI errors are `{detail}`; parent-facing ones also carry
 * `{code, params}` (app/messages.py), rendered from the dictionary when shown.
 */
export function errorText(error: unknown, response?: Response): ErrorText {
  const body = error as Body;
  const fallback = uncoded(error, response);
  if (typeof body?.code === "string" && body.code) {
    const params = typeof body.params === "object" && body.params !== null ? (body.params as Record<string, unknown>) : {};
    return { kind: "server", coded: { code: body.code, params }, fallback };
  }
  return fallback;
}

/** The server's code and params when `e` is an ApiError the server coded, else null. */
export function serverCode(e: unknown): { code: string; params: Record<string, unknown> } | null {
  if (!(e instanceof ApiError) || e.said.kind !== "server" || !e.said.coded.code) return null;
  return { code: e.said.coded.code, params: e.said.coded.params ?? {} };
}

export function toError(e: unknown): ApiError {
  if (e instanceof ApiError) return e;
  // fetch itself rejects with a TypeError: offline, server down, proxy error.
  if (e instanceof TypeError || !(e instanceof Error)) {
    return new ApiError(0, { kind: "key", key: "unreachable" });
  }
  return new ApiError(0, e.message);
}

/** An error in words, in the active term set. */
export function describeError(t: TFn, server: ServerTextFn, said: ErrorText): string {
  if (said.kind === "server") return server(said.coded, describeError(t, server, said.fallback));
  if (said.kind === "key") return t(`error.${said.key}`, said.vars);
  return said.text;
}

/** Turns any thrown value into words under the active dictionary (TASK-34.4). */
export function useErrorText(): (e: unknown) => string {
  const { t } = useText();
  const server = useServerText();
  return (e) => describeError(t, server, toError(e).said);
}

/** Await an openapi-fetch call; return its typed data or throw an ApiError with the detail. */
export async function unwrap<D>(call: Promise<ApiResult<D>>): Promise<D> {
  let result: ApiResult<D>;
  try {
    result = await call;
  } catch (e) {
    throw toError(e);
  }
  if (!result.response.ok || result.error !== undefined) {
    throw new ApiError(result.response.status, errorText(result.error, result.response));
  }
  return result.data as D;
}

/** Like unwrap, for calls with no response body (204). */
export async function check(call: Promise<ApiResult<unknown>>): Promise<void> {
  await unwrap(call);
}

/**
 * openapi-fetch types multipart file fields as strings; this builds the FormData and keeps the
 * body typed as the generated schema expects.
 */
export function multipart<B extends Record<string, string>>(
  fields: { [K in keyof B]: string | Blob },
  filename = "upload",
): { body: B; bodySerializer: (body: B) => FormData } {
  return {
    body: fields as unknown as B,
    bodySerializer: (body) => {
      const form = new FormData();
      for (const [k, v] of Object.entries(body as Record<string, string | Blob>)) {
        if (typeof v === "string") form.append(k, v);
        else form.append(k, v, typeof (v as File).name === "string" ? (v as File).name : filename);
      }
      return form;
    },
  };
}

export type Loaded<T> = {
  data: T | undefined;
  error: string | null;
  loading: boolean;
  reload: () => void;
  setData: (data: T) => void;
};

/** Load data on mount and whenever deps change. Stale responses are dropped. */
export function useLoad<T>(load: () => Promise<T>, deps: DependencyList): Loaded<T> {
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState<ApiError | null>(null);
  const say = useErrorText();
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError(null);
    loadRef.current().then(
      (d) => {
        if (!live) return;
        setData(d);
        setLoading(false);
      },
      (e: unknown) => {
        if (!live) return;
        setError(toError(e));
        setLoading(false);
      },
    );
    return () => {
      live = false;
    };
  }, [...deps, tick]);

  const reload = useCallback(() => setTick((n) => n + 1), []);
  // Worded on every render, so a terms switch reaches an error already on screen.
  return { data, error: error && say(error), loading, reload, setData };
}

export type Action<A extends unknown[]> = {
  run: (...args: A) => Promise<boolean>;
  busy: boolean;
  error: string | null;
  status: number | null;
  clearError: () => void;
};

/** A user-triggered call: tracks busy and the error to show; run() resolves true on success. */
export function useAction<A extends unknown[]>(fn: (...args: A) => Promise<unknown>): Action<A> {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [status, setStatus] = useState<number | null>(null);
  const say = useErrorText();
  const fnRef = useRef(fn);
  fnRef.current = fn;

  const run = useCallback(async (...args: A) => {
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      await fnRef.current(...args);
      return true;
    } catch (e) {
      const err = toError(e);
      setError(err);
      setStatus(err.status);
      return false;
    } finally {
      setBusy(false);
    }
  }, []);
  const clearError = useCallback(() => setError(null), []);
  return { run, busy, error: error && say(error), status, clearError };
}
