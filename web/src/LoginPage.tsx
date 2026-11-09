import { type FormEvent, useState } from "react";

import { useAction } from "./api/hooks";
import { useSyncState } from "./kid/outbox";
import { useSession } from "./session";
import { useText } from "./text";
import { ErrorBanner } from "./ui";

export function LoginPage({ expired }: { expired: boolean }) {
  const { login } = useSession();
  const { t, tRich } = useText();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const action = useAction(() => login(email.trim(), password));
  const sync = useSyncState();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void action.run();
  };

  return (
    <main className="page narrow login">
      <h1>{t("common.appName")}</h1>
      {expired && <p className="banner info">{t("login.expired")}</p>}
      {sync.queued > 0 && <p className="banner warn">{t("login.syncWaiting", { count: sync.queued })}</p>}
      <form onSubmit={submit} className="stack">
        <label>
          {t("login.email")}
          <input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>
          {t("login.password")}
          <input
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        <ErrorBanner message={action.error} />
        <button type="submit" className="primary" disabled={action.busy}>
          {t("login.signIn")}
        </button>
      </form>
      <p className="hint">
        {tRich("login.policyLinks", {
          privacy: <a href="/privacy">{t("policy.otherPrivacy")}</a>,
          terms: <a href="/terms">{t("policy.otherTerms")}</a>,
        })}
      </p>
    </main>
  );
}
