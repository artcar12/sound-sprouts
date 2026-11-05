import { useEffect, useState } from "react";

import { api } from "./api/client";

export function App() {
  const [status, setStatus] = useState<string>("checking");

  useEffect(() => {
    api.GET("/api/health").then(
      ({ data }) => setStatus(data?.status ?? "unavailable"),
      () => setStatus("unavailable"),
    );
  }, []);

  return (
    <main>
      <h1>Sound Sprouts</h1>
      <p>API: {status}</p>
    </main>
  );
}
