import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./App";
import { listenForInstallPrompt } from "./pwa/install";
import { registerServiceWorker } from "./pwa/register";

// Installable app and offline practice (SPEC 19.1). The install prompt can fire before any
// screen mounts, so it is caught here. The worker exists only in production builds.
listenForInstallPrompt();
if (import.meta.env.PROD) {
  window.addEventListener("load", () => void registerServiceWorker().catch(() => undefined));
}

const root = document.getElementById("root");
if (!root) throw new Error("#root element missing from index.html");

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
