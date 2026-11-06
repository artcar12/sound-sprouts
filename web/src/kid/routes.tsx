import type { Route } from "../router";
import { Link } from "../router";

/** Kid mode (TASK-7). A placeholder entry point until session play exists. */
function KidPlaceholder({ childId }: { childId: string }) {
  return (
    <main className="page narrow kid">
      <h1>Practice time</h1>
      <p>Practice sessions arrive in the next build.</p>
      <p>
        <Link to={`/parent/children/${childId}`}>Back to the parent area</Link>
      </p>
    </main>
  );
}

export const kidRoutes: Route[] = [
  { path: "/kid/:childId", render: (p) => <KidPlaceholder childId={p.childId ?? ""} /> },
];
