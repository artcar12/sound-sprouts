import "./styles.css";

import { kidRoutes } from "./kid/routes";
import { LoginPage } from "./LoginPage";
import { parentRoutes } from "./parent/routes";
import { Redirect, type Route, Router } from "./router";
import { HouseholdProvider, SessionProvider, useSession } from "./session";
import { TextProvider, useText } from "./text";
import { Loading } from "./ui";

const routes: Route[] = [
  { path: "/", render: () => <Redirect to="/parent" /> },
  { path: "/login", render: () => <Redirect to="/parent" /> },
  ...parentRoutes,
  ...kidRoutes,
];

function NotFound() {
  const { t } = useText();
  return (
    <main className="page narrow">
      <h1>{t("app.notFound.title")}</h1>
      <p>
        <a href="/parent">{t("app.backToParent")}</a>
      </p>
    </main>
  );
}

function Shell() {
  const { auth, retry } = useSession();
  const { t } = useText();
  switch (auth.status) {
    case "loading":
      return <Loading />;
    case "error":
      return (
        <main className="page narrow">
          <p role="alert" className="banner error">
            {auth.message}
          </p>
          <button type="button" onClick={retry}>
            {t("common.tryAgain")}
          </button>
        </main>
      );
    case "anon":
      // Shown at whatever URL was asked for, so signing in lands back on it.
      return <LoginPage expired={auth.expired} />;
    case "signed_in":
      return (
        <HouseholdProvider me={auth.me}>
          <Router routes={routes} fallback={<NotFound />} />
        </HouseholdProvider>
      );
  }
}

export function App() {
  // Outer text provider: the plain set for the login screen and session errors, which come
  // before any household. HouseholdProvider nests an inner one that follows the household's
  // terms display setting (SPEC 3.1, TASK-34.2).
  return (
    <TextProvider>
      <SessionProvider>
        <Shell />
      </SessionProvider>
    </TextProvider>
  );
}
