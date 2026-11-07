import { api } from "../api/client";
import { unwrap, useLoad } from "../api/hooks";
import { formatAge } from "../reference";
import { Link } from "../router";
import { useHousehold } from "../session";
import { useText } from "../text";
import { ErrorBanner, Loading, RefLabel } from "../ui";

export function ChildrenPage() {
  const { household } = useHousehold();
  const { t, tRich } = useText();
  const children = useLoad(() => unwrap(api.GET("/api/children")), []);
  const mine = (children.data ?? []).filter((c) => c.household_id === household.id);

  return (
    <>
      <div className="page-head">
        <h1>{t("parent.children.title")}</h1>
        <Link to="/parent/children/new" className="button primary">
          {t("parent.children.add")}
        </Link>
      </div>
      <ErrorBanner message={children.error} />
      {children.loading && <Loading />}
      {!children.loading && !children.error && mine.length === 0 && (
        <p>{t("parent.children.none")}</p>
      )}
      <ul className="cards">
        {mine.map((c) => (
          <li key={c.id} className="card">
            <Link to={`/parent/children/${c.id}`} className="card-title">
              {c.name}
            </Link>
            <p>{formatAge(t, c.age_months)}</p>
            <p>{tRich("parent.children.approach", { approach: <RefLabel entry={c.approach} /> })}</p>
            {(c.band_offer || c.settings_moved_from) && <p className="badge info">{t("parent.children.settingsLook")}</p>}
          </li>
        ))}
      </ul>
    </>
  );
}
