import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from "react";

import { api, setUnauthorizedHandler } from "./api/client";
import { ApiError, check, unwrap, useErrorText } from "./api/hooks";
import { ServerTextReference } from "./api/serverText";
import type { DisplaySettings, DisplaySettingsPatch, Household, Me, Reference } from "./api/types";
import { recoverStoredAttempts, resumeOutbox } from "./kid/outbox";
import { releaseMedia } from "./offline/media";
import { clearMediaCache } from "./pwa/register";
import { TextProvider, useText } from "./text";

/**
 * Who is signed in, which household is active, the reference data (loaded once per login) and
 * the household's display settings (loaded once per household, SPEC 6).
 * A 401 from any call clears the login, which shows the login screen at the same URL, so the
 * parent lands back where they were after signing in again.
 */

type AuthState =
  | { status: "loading" }
  | { status: "anon"; expired: boolean }
  | { status: "error"; message: string }
  | { status: "signed_in"; me: Me };

type SessionValue = {
  auth: AuthState;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  retry: () => void;
  /**
   * Save whether the signed-in user has seen the app intro (TASK-50): true after finishing or
   * skipping it, false to show it again. The flag lives only on the server, per user; the
   * answer replaces `me`. Rejects with an ApiError.
   */
  setIntroSeen: (seen: boolean) => Promise<void>;
};

const SessionContext = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [auth, setAuth] = useState<AuthState>({ status: "loading" });
  const [tick, setTick] = useState(0);
  const { t } = useText();

  useEffect(() => {
    let live = true;
    api.GET("/api/auth/me").then(
      ({ data, response }) => {
        if (!live) return;
        if (data) setAuth({ status: "signed_in", me: data });
        else if (response.status === 401) setAuth({ status: "anon", expired: false });
        else setAuth({ status: "error", message: t("error.serverAnswered", { status: response.status }) });
      },
      () =>
        live &&
        setAuth({
          status: "error",
          message: globalThis.navigator?.onLine === false ? t("error.offline") : t("error.unreachableShort"),
        }),
    );
    return () => {
      live = false;
    };
  }, [tick]);

  useEffect(() => {
    setUnauthorizedHandler(() =>
      setAuth((a) => (a.status === "signed_in" ? { status: "anon", expired: true } : a)),
    );
    return () => setUnauthorizedHandler(null);
  }, []);

  // Signed out or expired: household pictures and recordings leave the device (SPEC 18, 19.1).
  // The attempt queue stays, so tries made before the login lapsed are sent after the next one.
  const anon = auth.status === "anon";
  useEffect(() => {
    if (!anon) return;
    releaseMedia();
    void clearMediaCache();
  }, [anon]);

  const login = useCallback(async (email: string, password: string) => {
    const me = await unwrap(api.POST("/api/auth/login", { body: { email, password } })).catch(
      (e: unknown) => {
        if (e instanceof ApiError && e.status === 401) {
          throw new ApiError(401, { kind: "key", key: "badLogin" });
        }
        throw e;
      },
    );
    setAuth({ status: "signed_in", me });
  }, []);

  const logout = useCallback(async () => {
    await check(api.POST("/api/auth/logout")).catch(() => undefined);
    setAuth({ status: "anon", expired: false });
  }, []);

  const setIntroSeen = useCallback(async (seen: boolean) => {
    const me = await unwrap(api.PATCH("/api/auth/me", { body: { intro_seen: seen } }));
    setAuth((a) => (a.status === "signed_in" ? { status: "signed_in", me } : a));
  }, []);

  const retry = useCallback(() => {
    setAuth({ status: "loading" });
    setTick((n) => n + 1);
  }, []);

  return (
    <SessionContext.Provider value={{ auth, login, logout, retry, setIntroSeen }}>
      {children}
    </SessionContext.Provider>
  );
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error("useSession outside SessionProvider");
  return value;
}

type HouseholdValue = {
  me: Me;
  household: Household;
  setHouseholdId: (id: number) => void;
  reference: Reference;
  /** The household's display settings (TASK-31). Read once after sign-in, kept here. */
  display: DisplaySettings;
  /** Save a change; every screen sees the new value at once. Rejects with an ApiError. */
  updateDisplay: (patch: DisplaySettingsPatch) => Promise<void>;
};

const HouseholdContext = createContext<HouseholdValue | null>(null);

/** Inside a login: the active household, the reference data and the display settings. */
export function HouseholdProvider({ me, children }: { me: Me; children: ReactNode }) {
  const [householdId, setHouseholdId] = useState<number | null>(me.households[0]?.id ?? null);
  const [reference, setReference] = useState<Reference | null>(null);
  // Tagged with the household they belong to, so a switch never shows the old household's.
  const [display, setDisplay] = useState<{ householdId: number; settings: DisplaySettings } | null>(null);
  // What failed to load, worded at render time from the active dictionary.
  const [error, setError] = useState<{ key: "error.loadReference" | "error.loadDisplay"; cause: unknown } | null>(null);
  const [tick, setTick] = useState(0);
  const { t } = useText();
  const sayError = useErrorText();

  // Practice attempts a closed tab, a reload or an offline session left unsent are delivered
  // once a parent is in, and deliveries a 401 paused carry on (SPEC 10, 19.1).
  useEffect(() => {
    resumeOutbox();
    recoverStoredAttempts();
  }, [me.id]);

  useEffect(() => {
    let live = true;
    unwrap(api.GET("/api/reference")).then(
      (r) => live && setReference(r),
      (e: unknown) => live && setError({ key: "error.loadReference", cause: e }),
    );
    return () => {
      live = false;
    };
  }, [tick]);

  useEffect(() => {
    if (householdId === null) return;
    let live = true;
    unwrap(api.GET("/api/households/{household_id}/display-settings", { params: { path: { household_id: householdId } } })).then(
      (settings) => live && setDisplay({ householdId, settings }),
      (e: unknown) => live && setError({ key: "error.loadDisplay", cause: e }),
    );
    return () => {
      live = false;
    };
  }, [householdId, tick]);

  // The household's look (SPEC 3.2): <html data-style> switches the :root[data-style] token block in
  // styles.css. Set at load and on every change (a PATCH result replaces display). While a switched-to
  // household's settings load, style is undefined and the previous look stays, so the loading line
  // does not flash in soft (TASK-43). If those settings fail to load, the error screen belongs to a
  // household whose look is unknown, so the attribute is removed and it shows soft, as a first-load
  // failure does; a reference failure with the settings known keeps the look (TASK-43 fix round 1).
  // Also removed when the provider goes away, so sign-out and the login screen show the soft default.
  const style = display?.householdId === householdId ? display.settings.style : undefined;
  useEffect(() => {
    if (style !== undefined) document.documentElement.dataset.style = style;
    else if (error) delete document.documentElement.dataset.style;
  }, [style, error]);
  useEffect(
    () => () => {
      delete document.documentElement.dataset.style;
    },
    [],
  );

  const updateDisplay = useCallback(
    async (patch: DisplaySettingsPatch) => {
      if (householdId === null) return;
      const settings = await unwrap(
        api.PATCH("/api/households/{household_id}/display-settings", {
          params: { path: { household_id: householdId } },
          body: patch,
        }),
      );
      setDisplay((d) => (d === null || d.householdId === householdId ? { householdId, settings } : d));
    },
    [householdId],
  );

  const household = me.households.find((h) => h.id === householdId);
  if (!household) {
    return (
      <main className="page narrow">
        <h1>{t("app.noHousehold.title")}</h1>
        <p>{t("app.noHousehold.body")}</p>
      </main>
    );
  }
  if (error) {
    return (
      <main className="page narrow">
        <p role="alert" className="error">
          {error.key === "error.loadReference"
            ? t("error.loadReference", { message: sayError(error.cause) })
            : t("error.loadDisplay", { message: sayError(error.cause) })}
        </p>
        <button
          type="button"
          onClick={() => {
            setError(null);
            setTick((n) => n + 1);
          }}
        >
          {t("common.tryAgain")}
        </button>
      </main>
    );
  }
  if (!reference || display?.householdId !== household.id) return <p className="page loading">{t("common.ellipsis", { what: t("common.loading") })}</p>;
  return (
    <HouseholdContext.Provider
      value={{ me, household, setHouseholdId, reference, display: display.settings, updateDisplay }}
    >
      {/* The inner text provider (SPEC 3.1): everything under the household follows its terms
          setting, and a change from the Settings screen re-renders every screen at once. */}
      <ServerTextReference.Provider value={reference}>
        <TextProvider terms={display.settings.terms === "clinical" ? "clinical" : "plain"}>{children}</TextProvider>
      </ServerTextReference.Provider>
    </HouseholdContext.Provider>
  );
}

export function useHousehold(): HouseholdValue {
  const value = useContext(HouseholdContext);
  if (!value) throw new Error("useHousehold outside HouseholdProvider");
  return value;
}

export function useReference(): Reference {
  return useHousehold().reference;
}

/**
 * The household's display settings, or the defaults outside a household (the kid screens and
 * tests that render a piece of parent mode on its own).
 */
export function useDisplaySettings(): DisplaySettings {
  return useContext(HouseholdContext)?.display ?? DEFAULT_DISPLAY;
}

const DEFAULT_DISPLAY: DisplaySettings = {
  show_review_badges: false,
  terms: "plain",
  walkthrough: true,
  walkthrough_seen: [],
  style: "soft",
};

/**
 * The looks a household can pick (SPEC 3.2), in the order Settings offers them. soft is the
 * :root default in styles.css; each other one is a :root[data-style] block there
 * (styles.test.ts checks the two lists match).
 */
export const STYLE_IDS = ["soft", "playful", "calm", "plain"] as const satisfies readonly DisplaySettings["style"][];
// Fails to compile if the API gains a style this list leaves out.
const _everyStyle: Exclude<DisplaySettings["style"], (typeof STYLE_IDS)[number]> extends never ? true : never = true;
void _everyStyle;
