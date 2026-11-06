import { api } from "../api/client";
import { unwrap, useLoad } from "../api/hooks";
import { formatAge } from "../reference";
import { Link } from "../router";
import { useHousehold } from "../session";
import { ErrorBanner, Loading, RefLabel } from "../ui";

export function ChildrenPage() {
  const { household } = useHousehold();
  const children = useLoad(() => unwrap(api.GET("/api/children")), []);
  const mine = (children.data ?? []).filter((c) => c.household_id === household.id);

  return (
    <>
      <div className="page-head">
        <h1>Children</h1>
        <Link to="/parent/children/new" className="button primary">
          Add a child
        </Link>
      </div>
      <ErrorBanner message={children.error} />
      {children.loading && <Loading />}
      {!children.loading && !children.error && mine.length === 0 && (
        <p>No children yet. Add one to set up goals and practice.</p>
      )}
      <ul className="cards">
        {mine.map((c) => (
          <li key={c.id} className="card">
            <Link to={`/parent/children/${c.id}`} className="card-title">
              {c.name}
            </Link>
            <p>{formatAge(c.age_months)}</p>
            <p>
              Approach: <RefLabel entry={c.approach} />
            </p>
            {(c.band_offer || c.settings_moved_from) && <p className="badge info">Settings need a look</p>}
          </li>
        ))}
      </ul>
    </>
  );
}
