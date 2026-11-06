import { api } from "../api/client";
import { unwrap, useLoad } from "../api/hooks";
import type { Word } from "../api/types";
import { useHousehold } from "../session";

/** The household's word bank (seed + household words) by id, with resolved pictures. */
export function useWords() {
  const { household } = useHousehold();
  const words = useLoad(
    () =>
      unwrap(api.GET("/api/households/{household_id}/words", { params: { path: { household_id: household.id } } })).then(
        (list) => new Map<string, Word>(list.map((w) => [w.id, w])),
      ),
    [household.id],
  );
  return words;
}
