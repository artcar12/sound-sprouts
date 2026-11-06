import "./styles.css";

import { kidRoutes } from "./kid/routes";
import { LoginPage } from "./LoginPage";
import { parentRoutes } from "./parent/routes";
import { Redirect, type Route, Router } from "./router";
import { HouseholdProvider, SessionProvider, useSession } from "./session";
import { Loading } from "./ui";

const routes: Route[] = [
  { path: "/", render: () => <Redirect to="/parent" /> },
  { path: "/login", render: () => <Redirect to="/parent" /> },
  ...parentRoutes,
  ...kidRoutes,
];

function NotFound() {
  return (
    <main className="page narrow">
      <h1>Page not found</h1>
      <p>
        <a href="/parent">Back to the parent area</a>
      </p>
    </main>
  );
}

function Shell() {
  const { auth, retry } = useSession();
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
            Try again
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
  return (
    <SessionProvider>
      <Shell />
    </SessionProvider>
  );
}
