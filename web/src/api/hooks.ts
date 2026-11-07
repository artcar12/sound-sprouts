import { type DependencyList, useCallback, useEffect, useRef, useState } from "react";

import { defaultText } from "../text";

/**
 * Error text the app writes itself, outside React: the terms-neutral part of the dictionary
 * through the default set. Server `detail` text passes through as sent (TASK-34 follow-up).
 */
const { t } = defaultText;

/** An API call that failed: the HTTP status and the server's `detail`, readable for a parent. */
export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

type ApiResult<D> = { data?: D; error?: unknown; response: Response };

/** FastAPI errors: `{detail: string}` from HTTPException, `{detail: [{loc, msg}]}` from 422s. */
export function errorMessage(error: unknown, response?: Response): string {
  const detail = (error as { detail?: unknown } | undefined)?.detail;
  if (typeof detail === "string" && detail) return detail;
  if (Array.isArray(detail) && detail.length > 0) {
    return detail
      .map((d: { loc?: unknown[]; msg?: string }) => {
        const field = (d.loc ?? []).filter((p) => p !== "body").join(".");
        return field ? `${field}: ${d.msg ?? t("error.invalid")}` : (d.msg ?? t("error.invalid"));
      })
      .join("; ");
  }
  if (response) {
    if (response.status === 401) return t("error.signInAgain");
    if (response.status >= 500) return t("error.serverProblem", { status: response.status });
    return t("error.requestFailed", {
      status: response.status,
      statusText: response.statusText ? ` ${response.statusText}` : "",
    });
  }
  if (error instanceof Error) return error.message;
  return t("error.somethingWrong");
}

function toError(e: unknown): ApiError {
  if (e instanceof ApiError) return e;
  // fetch itself rejects with a TypeError: offline, server down, proxy error.
  if (e instanceof TypeError || !(e instanceof Error)) {
    return new ApiError(0, t("error.unreachable"));
  }
  return new ApiError(0, e.message);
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
    throw new ApiError(result.response.status, errorMessage(result.error, result.response));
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
  const [error, setError] = useState<string | null>(null);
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
        setError(toError(e).message);
        setLoading(false);
      },
    );
    return () => {
      live = false;
    };
  }, [...deps, tick]);

  const reload = useCallback(() => setTick((n) => n + 1), []);
  return { data, error, loading, reload, setData };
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
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<number | null>(null);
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
      setError(err.message);
      setStatus(err.status);
      return false;
    } finally {
      setBusy(false);
    }
  }, []);
  const clearError = useCallback(() => setError(null), []);
  return { run, busy, error, status, clearError };
}
