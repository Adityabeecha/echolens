import { useEffect, useState } from "react";
import { LogoLockup } from "../components/Logo";
import { ThemeToggle } from "../components/ThemeToggle";
import { SerifHeadline } from "../components/casefile";
import { ThemeMode, applyTheme, persistTheme, resolveTheme } from "../themeMode";
import "./landing/public.css";

export type LegalKind = "privacy" | "terms" | "security";

const GITHUB_ISSUES_URL = "https://github.com/Adityabeecha/echolens/issues";
const GITHUB_URL = "https://github.com/Adityabeecha/echolens";
const UPDATED_DATE = "5 December 2026";

/**
 * Public Privacy Policy (/privacy) and Terms of Service (/terms), rendered
 * directly from main.tsx so visitors, signed-in users, and OAuth verification
 * checks can read them without signing in or waiting on the backend.
 */
export function LegalPage({ kind }: { kind: LegalKind }) {
  const [theme, setTheme] = useState<ThemeMode>(() => resolveTheme());
  const isPrivacy = kind === "privacy";
  const title = isPrivacy ? "Privacy Policy" : kind === "security" ? "Security & Contact" : "Terms of Service";

  useEffect(() => {
    applyTheme(theme);
    persistTheme(theme);
  }, [theme]);

  useEffect(() => {
    document.title = title + " · EchoLens";
  }, [title]);

  return (
    <div className={"pub-page pub-legal-page" + (kind === "security" ? " pub-security" : "")}>
      <header className="pub-wrap pub-legal-top">
        <a href="/" className="pub-legal-brand" aria-label="EchoLens home">
          <LogoLockup size={28} />
        </a>
        <nav aria-label="Legal documents" className="pub-legal-nav">
          <a href="/privacy" aria-current={isPrivacy ? "page" : undefined}>Privacy policy</a>
          <a href="/terms" aria-current={kind === "terms" ? "page" : undefined}>Terms of service</a>
          <a href="/security" aria-current={kind === "security" ? "page" : undefined}>Security</a>
        </nav>
        <span className="pub-top__spacer" />
        <ThemeToggle mode={theme} onChange={setTheme} compact />
      </header>

      <main className="pub-wrap pub-legal">
        <a href="/" className="pub-legal__back">← Back to EchoLens</a>
        <SerifHeadline as="h1" size="page">
          {title}
        </SerifHeadline>
        <p className="pub-legal__updated">Last updated {UPDATED_DATE}</p>

        {isPrivacy ? <PrivacyBody /> : kind === "terms" ? <TermsBody /> : <SecurityBody />}
      </main>

      <footer className="pub-wrap pub-footer" aria-label="Legal and project links">
        <span className="pub-footer__brand">EchoLens — feedback forensics for app makers</span>
        <nav className="pub-footer__links" aria-label="Footer">
          <a href="/">Home</a>
          <a href="/privacy" aria-current={isPrivacy ? "page" : undefined}>Privacy policy</a>
          <a href="/terms" aria-current={kind === "terms" ? "page" : undefined}>Terms of service</a>
          <a href={GITHUB_URL} target="_blank" rel="noreferrer">GitHub</a>
        </nav>
      </footer>
    </div>
  );
}

function PrivacyBody() {
  return (
    <>
      <p className="pub-legal__lede">
        EchoLens brings app-store reviews, developer issues, and imported feedback into one workspace.
        This policy explains plainly what data EchoLens collects, how Google Sign-In is used, where
        data is processed, and how to remove it.
      </p>

      <section className="pub-legal__section">
        <h2>Google Sign-In</h2>
        <p>
          When you choose <b>Sign in with Google</b>, EchoLens uses Google Identity Services to verify a
          signed Google ID token. EchoLens verifies the token signature, issuer, audience, expiry, and
          that your email address is verified.
        </p>
        <p>
          EchoLens stores only your verified email address, workspace role (<code>admin</code>,{" "}
          <code>reviewer</code>, or <code>viewer</code>), a sign-in marker (<code>!sso-google</code>), and
          the last product you viewed. EchoLens does <b>not</b> request access to your Gmail, Google
          Drive, Calendar, Contacts, or any other Google account data.
        </p>
      </section>

      <section className="pub-legal__section">
        <h2>Other information collected</h2>
        <ul>
          <li>
            <b>Account &amp; access records:</b> your email address and either a bcrypt password hash or the
            Google sign-in marker. Password reset and invite links store only a single-use, expiring
            SHA-256 hash. Beta access requests store the email address, optional app/company name, and
            note you submit.
          </li>
          <li>
            <b>Product feedback &amp; imports:</b> public app-store reviews (Google Play, App Store), public
            posts (Hacker News, Stack Overflow), GitHub issues/releases/discussions, and CSV/XLSX feedback
            files connected or uploaded by your workspace administrator.
          </li>
          <li>
            <b>Investigations &amp; team discussion:</b> hypotheses, cited evidence snippets, investigation
            trace previews, findings, recommendations, reviewer approvals, and comments.
          </li>
          <li>
            <b>AI usage ledger:</b> model name, token counts, estimated cost, latency, and related product
            or investigation IDs for budget tracking. Full prompts and responses are not written to the
            usage ledger.
          </li>
        </ul>
      </section>

      <section className="pub-legal__section">
        <h2>Where data goes</h2>
        <ul>
          <li>
            <b>Hosting &amp; database:</b> the web interface runs on Vercel and connects to the EchoLens API
            on Northflank and a PostgreSQL database (Supabase in the hosted beta deployment), using TLS in
            transit and provider-managed encryption at rest.
          </li>
          <li>
            <b>AI processing (OpenAI API):</b> excerpts of collected feedback, finding context, and questions
            you ask are sent to the OpenAI API during investigations, Chat/Ask, triage, theme discovery,
            and recommendations. OpenAI&apos;s handling of API data is governed by{" "}
            <a href="https://openai.com/policies/" target="_blank" rel="noreferrer">
              OpenAI&apos;s API policies
            </a>
            . Do not import data you are not permitted to share with OpenAI.
          </li>
          <li>
            <b>Optional workspace integrations:</b> if an administrator configures Slack webhooks, SMTP
            email alerts, GitHub issue creation, or Sentry error monitoring, relevant alerts or error
            events are sent to those providers. Sentry error reports exclude review text, cookies, headers,
            and request bodies.
          </li>
        </ul>
        <p>EchoLens does not sell user data or run third-party advertising trackers.</p>
      </section>

      <section className="pub-legal__section">
        <h2>Cookies &amp; browser storage</h2>
        <ul>
          <li>
            <b><code>echolens_session</code>:</b> an <code>HttpOnly</code>, <code>Secure</code> session
            cookie that keeps signed-in users authenticated.
          </li>
          <li>
            <b><code>echolens_csrf</code>:</b> a cookie paired with <code>X-CSRF-Token</code> to protect
            write requests against cross-site request forgery.
          </li>
          <li>
            <b>Browser <code>localStorage</code>:</b> stores non-secret interface preferences and hints
            (<code>echolens_theme</code>, <code>echolens_session</code> sign-in hint,{" "}
            <code>echolens_guest</code>, cached role label, sidebar/tour state).
          </li>
        </ul>
      </section>

      <section className="pub-legal__section">
        <h2>Retention, deletion &amp; contact</h2>
        <p>
          Workspace administrators can delete an entire product and its corpus, investigations, evidence,
          findings, and comments from Settings, and remove users from Settings → Team. When automated
          retention (<code>RETENTION_DAYS</code>) is enabled on a deployment, raw feedback older than the
          configured window (minimum 180 days) is pruned while cited evidence stays with its problem.
        </p>
        <p>
          To request account deletion or ask privacy questions, open an issue titled{" "}
          <b>&ldquo;Privacy request&rdquo;</b> at{" "}
          <a href={GITHUB_ISSUES_URL} target="_blank" rel="noreferrer">
            GitHub issues
          </a>{" "}
          (without posting personal details publicly; the maintainer will reply to move to a private
          channel), or contact the user support email shown on the Google sign-in consent prompt.
        </p>
      </section>
    </>
  );
}

function TermsBody() {
  return (
    <>
      <p className="pub-legal__lede">
        EchoLens is a beta product-feedback investigation tool. By accessing the site, exploring the
        demo, or signing in, you agree to these terms.
      </p>

      <section className="pub-legal__section">
        <h2>1. What EchoLens is</h2>
        <p>
          EchoLens collects and analyzes product feedback to surface anomalies, trace possible causes to
          source quotes, and draft recommended actions. It is an active beta and demonstration workspace;
          features may change, reset, or be unavailable without notice, and no uptime SLA is guaranteed.
        </p>
      </section>

      <section className="pub-legal__section">
        <h2>2. Human review &amp; accuracy</h2>
        <p>
          EchoLens attaches evidence exhibits and runs programmatic honesty checks on every investigation,
          but automated analysis and AI-generated summaries can still be wrong, incomplete, or out of date.
          You remain responsible for verifying findings before relying on them or creating external
          engineering tickets.
        </p>
      </section>

      <section className="pub-legal__section">
        <h2>3. Your data &amp; acceptable use</h2>
        <ul>
          <li>
            Only connect feedback sources or upload files you are authorized to use and permitted to process
            through EchoLens&apos;s hosting and AI providers.
          </li>
          <li>
            Do not upload sensitive personal information you do not have a lawful basis to share.
          </li>
          <li>
            Do not attempt to bypass authentication, role controls, or AI spend/rate limits, probe the
            service for weaknesses outside responsible disclosure, or disrupt other workspaces.
          </li>
        </ul>
      </section>

      <section className="pub-legal__section">
        <h2>4. Accounts &amp; access</h2>
        <p>
          Workspace administrators control user roles, invitations, and allowed Google sign-in accounts or
          domains. Read-only guest mode, when enabled, displays demo products only. Access may be revoked
          or accounts removed if these terms are violated.
        </p>
      </section>

      <section className="pub-legal__section">
        <h2>5. No warranty &amp; liability</h2>
        <p>
          EchoLens is provided &ldquo;as is&rdquo; and &ldquo;as available&rdquo;, without warranties of any
          kind, express or implied. To the fullest extent permitted by law, the maintainer is not liable
          for any indirect, incidental, or consequential loss, or decisions made from EchoLens outputs.
        </p>
      </section>

      <section className="pub-legal__section">
        <h2>6. Security &amp; contact</h2>
        <p>
          To report a security issue privately, open an issue titled{" "}
          <b>&ldquo;Security contact request&rdquo;</b> (without exploit details) at{" "}
          <a href={GITHUB_ISSUES_URL} target="_blank" rel="noreferrer">
            GitHub issues
          </a>
          . For consent or support questions, use the support email shown on the Google sign-in screen.
        </p>
        <p>
          These terms may be updated from time to time; the date at the top reflects the latest version.
        </p>
      </section>
    </>
  );
}

function SecurityBody() {
  return <div className="contact-layout">
    <div className="contact-cards">
      <section className="pub-legal__section">
        <h2>Private reporting</h2>
        <p>Start with a contact request on GitHub. Use only the title “Security contact request”. Keep all details private.</p>
      </section>
      <section className="pub-legal__section">
        <h2>Next steps</h2>
        <p>A maintainer will reply with a private reporting channel. Wait for that channel before sharing details.</p>
      </section>
      <section className="pub-legal__section">
        <h2>Reporting policy</h2>
        <p>Check which versions are supported and when to expect a response.</p>
        <a href={GITHUB_URL + "/security/policy"}>Read the security policy ↗</a>
      </section>
      <section className="pub-legal__section">
        <h2>Data and access</h2>
        <p>See what the workspace stores and how to request data removal.</p>
        <a href="/privacy">Read the privacy policy →</a>
      </section>
    </div>
    <aside className="contact-panel" aria-label="Security contact">
      <div className="contact-receiver" aria-hidden="true">
        <div><span>SYS–06 // CONTACT</span><b>SECURITY</b><span>REQUEST CHANNEL</span></div>
      </div>
      <section>
        <h2>Security contact</h2>
        <p>GitHub · Public title only</p>
        <a className="el-btn el-btn--primary" href={GITHUB_ISSUES_URL + "/new?title=Security%20contact%20request"}>Request private contact ↗</a>
      </section>
    </aside>
  </div>;
}
