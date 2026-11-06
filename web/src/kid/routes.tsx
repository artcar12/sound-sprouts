import type { Route } from "../router";
import { KidMode } from "./KidMode";

/** Kid mode (TASK-7). The URL carries only the child's numeric id (SPEC 18). */
export const kidRoutes: Route[] = [
  {
    path: "/kid/:childId",
    render: (p) => {
      const id = Number(p.childId);
      return <KidMode key={id} childId={Number.isInteger(id) ? id : 0} />;
    },
  },
];
