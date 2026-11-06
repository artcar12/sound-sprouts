import { type FormEvent, useState } from "react";

import { useAction } from "./api/hooks";
import { useSession } from "./session";
import { ErrorBanner } from "./ui";

export function LoginPage({ expired }: { expired: boolean }) {
  const { login } = useSession();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const action = useAction(() => login(email.trim(), password));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void action.run();
  };

  return (
    <main className="page narrow login">
      <h1>Sound Sprouts</h1>
      {expired && <p className="banner info">You were signed out. Sign in again to carry on.</p>}
      <form onSubmit={submit} className="stack">
        <label>
          Email
          <input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>
          Password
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
          Sign in
        </button>
      </form>
    </main>
  );
}
