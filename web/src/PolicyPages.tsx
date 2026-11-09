import { useText } from "./text";

/**
 * The privacy policy (/privacy) and terms (/terms), SPEC 18, TASK-22. Public: no login, no
 * household, the plain set. Marked as a draft until the owner reviews and publishes them. The
 * wording is in text/policy.ts; each section is a title and a list of paragraphs.
 */

export const POLICY_SECTIONS = ["who", "stores", "where", "leaves", "device", "howLong", "rights", "children", "security", "changes"] as const;
export const TERMS_SECTIONS = ["what", "who", "account", "content", "service", "ending", "liability", "contact"] as const;

function Draft() {
  const { t } = useText();
  return (
    <p role="note" className="banner warn">
      {t("policy.draft")}
    </p>
  );
}

export function PrivacyPolicyPage() {
  const { t, tList } = useText();
  return (
    <main className="page narrow policy">
      <h1>{t("policy.privacy.title")}</h1>
      <Draft />
      <p className="hint">{t("policy.privacy.updated")}</p>
      {POLICY_SECTIONS.map((id) => (
        <section key={id} aria-labelledby={`policy-${id}`}>
          <h2 id={`policy-${id}`}>{t(`policy.privacyTitle.${id}`)}</h2>
          {tList(`policy.privacyBody.${id}`).map((para, i) => (
            <p key={i}>{para}</p>
          ))}
        </section>
      ))}
      <p className="row wrap">
        <a href="/terms">{t("policy.otherTerms")}</a>
        <a href="/parent">{t("policy.back")}</a>
      </p>
    </main>
  );
}

export function TermsPage() {
  const { t, tList } = useText();
  return (
    <main className="page narrow policy">
      <h1>{t("policy.terms.title")}</h1>
      <Draft />
      <p className="hint">{t("policy.terms.updated")}</p>
      {TERMS_SECTIONS.map((id) => (
        <section key={id} aria-labelledby={`terms-${id}`}>
          <h2 id={`terms-${id}`}>{t(`policy.termsTitle.${id}`)}</h2>
          {tList(`policy.termsBody.${id}`).map((para, i) => (
            <p key={i}>{para}</p>
          ))}
        </section>
      ))}
      <p className="row wrap">
        <a href="/privacy">{t("policy.otherPrivacy")}</a>
        <a href="/parent">{t("policy.back")}</a>
      </p>
    </main>
  );
}
