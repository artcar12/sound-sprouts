import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { me } from "./test/fixtures";
import { renderAt, signedInRoutes } from "./test/render";

describe("login flow", () => {
  it("shows the login form when signed out, and the parent area after signing in", async () => {
    let signedIn = false;
    const { api } = renderAt("/parent", {
      ...signedInRoutes(),
      "GET /api/auth/me": () => (signedIn ? { body: me } : { status: 401, body: { detail: "not signed in" } }),
      "POST /api/auth/login": ({ body }) => {
        const { password } = body as { password: string };
        if (password !== "correct horse battery") return { status: 401, body: { detail: "wrong email or password" } };
        signedIn = true;
        return { body: me };
      },
    });

    const email = await screen.findByLabelText("Email");
    fireEvent.change(email, { target: { value: "parent@example.test" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "nope nope nope" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect((await screen.findByRole("alert")).textContent).toMatch("don't match");

    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "correct horse battery" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("heading", { name: "Children" })).toBeTruthy();
    expect(await screen.findByText("Testy")).toBeTruthy();

    const login = api.callsTo("POST /api/auth/login");
    expect(login).toHaveLength(2);
    // CSRF header on every state-changing request (SPEC 18).
    expect(login[1]?.headers.get("X-Requested-With")).toBeTruthy();
    expect(login[1]?.body).toEqual({ email: "parent@example.test", password: "correct horse battery" });
  });

  it("returns to the login screen when a call answers 401", async () => {
    renderAt("/parent/children/3", {
      ...signedInRoutes(),
      "GET /api/children/{child_id}": { status: 401, body: { detail: "not signed in" } },
    });
    expect(await screen.findByText(/signed out/i)).toBeTruthy();
    expect(screen.getByLabelText("Email")).toBeTruthy();
    expect(window.location.pathname).toBe("/parent/children/3");
  });

  it("shows the server's detail for a 4xx", async () => {
    renderAt("/parent/children/3", {
      ...signedInRoutes(),
      "GET /api/children/{child_id}": { status: 404, body: { detail: "Not Found" } },
    });
    expect((await screen.findByRole("alert")).textContent).toMatch("Not Found");
  });

  it("signs out", async () => {
    const { api } = renderAt("/parent", {
      ...signedInRoutes(),
      "POST /api/auth/logout": { status: 204 },
    });
    fireEvent.click(await screen.findByRole("button", { name: "Sign out" }));
    expect(await screen.findByLabelText("Email")).toBeTruthy();
    expect(api.callsTo("POST /api/auth/logout")).toHaveLength(1);
  });

  it("opens kid mode at its start screen, with no parent navigation", async () => {
    renderAt("/kid/3", { ...signedInRoutes() });
    expect(await screen.findByRole("heading", { name: "Hi Testy!" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /let's play/i })).toBeTruthy();
    expect(screen.queryByRole("link")).toBeNull();
  });
});
