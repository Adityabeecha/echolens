import { useCallback, useEffect, useState } from "react";
import { ShareBrief, api } from "../api";
import { when } from "../format";
import { applyTheme, resolveTheme } from "../themeMode";
import { Exhibit, NumberedSteps, SerifHeadline, Stamp, stampFor } from "../components/casefile";
import { LogoLockup } from "../components/Logo";
import "./landing/public.css";

const LETTERS = "ABCDEFGH";
const TILTS = [-0.5, 0.4, -0.3, 0.6, -0.6, 0.3, -0.4, 0.5];

interface ShareError {
  message: string;
  status: number | null;
}

function classifyError(err: ShareError) {
  const s = err.status;
  if (s === 404) {
    return {
      pill: "[ STATUS: UNAVAILABLE // 404 ]",
      hazard: "[ PROTOCOL // BRIEF LINK UNAVAILABLE ]",
      code: "[ HTTP 404 // BRIEF NOT FOUND OR UNAVAILABLE ]",
      title: "This forensic brief is unavailable",
      copy: "This share link does not match an active brief. It may have been typed incompletely, expired, or turned off by the workspace owner.",
      statusText: "UNAVAILABLE ●",
      retryable: false,
    };
  }
  if (s === 410) {
    return {
      pill: "[ STATUS: EXPIRED // 410 ]",
      hazard: "[ PROTOCOL // EXPIRED LINK ]",
      code: "[ HTTP 410 // BRIEF LINK EXPIRED ]",
      title: "This forensic brief has expired",
      copy: "This shareable snapshot link has passed its retention window and is no longer available.",
      statusText: "EXPIRED ●",
      retryable: false,
    };
  }
  if (s === 429) {
    return {
      pill: "[ STATUS: RATE LIMITED // 429 ]",
      hazard: "[ PROTOCOL // RATE LIMIT ACTIVE ]",
      code: "[ HTTP 429 // TOO MANY REQUESTS ]",
      title: "Too many requests right now",
      copy: "Please wait a moment and try opening this forensic brief again.",
      statusText: "RATE LIMITED ●",
      retryable: true,
    };
  }
  if (s != null && s >= 500) {
    return {
      pill: `[ STATUS: SERVER ERROR // ${s} ]`,
      hazard: "[ PROTOCOL // TEMPORARY SERVICE ERROR ]",
      code: `[ HTTP ${s} // SERVER UNAVAILABLE ]`,
      title: "EchoLens couldn't load this brief right now",
      copy: "The server returned a temporary error. Your link may still be valid — try again in a moment.",
      statusText: "SERVER ERROR ●",
      retryable: true,
    };
  }
  return {
    pill: "[ STATUS: CONNECTION ERROR ]",
    hazard: "[ PROTOCOL // NETWORK UNAVAILABLE ]",
    code: "[ NETWORK ERROR // COULD NOT REACH SERVER ]",
    title: "Couldn't reach EchoLens",
    copy: "Check your internet connection and try opening this shared brief again.",
    statusText: "OFFLINE ●",
    retryable: true,
  };
}

/**
 * Public, read-only forensic brief (/share/<token> or #/share/<token>).
 * Follows Idea A references 70-brief and 71-expired with truthful HTTP status reporting.
 */
export function SharedBrief({ token }: { token: string }) {
  const [brief, setBrief] = useState<ShareBrief | null>(null);
  const [error, setError] = useState<ShareError | null>(null);
  const [selected, setSelected] = useState("A");

  useEffect(() => { applyTheme(resolveTheme()); }, []);

  const load = useCallback(() => {
    let alive = true;
    setBrief(null);
    setError(null);
    api.publicShare(token)
      .then((b) => { if (alive) setBrief(b); })
      .catch((e: Error & { status?: number }) => {
        if (alive) setError({ message: e.message, status: typeof e.status === "number" ? e.status : null });
      });
    return () => { alive = false; };
  }, [token]);

  useEffect(() => load(), [load]);

  useEffect(() => {
    if (brief) document.title = `${brief.headline} · EchoLens`;
  }, [brief]);

  const verdict = brief?.verdict;
  const stamp = verdict
    ? stampFor({ support_level: verdict.support_level, needs_review: verdict.needs_review, fix: verdict.fix })
    : null;
  const sure = verdict && verdict.confidence > 0 ? Math.round(verdict.confidence * 100) : null;
  const shortToken = token.length > 14 ? `${token.slice(0, 12)}…` : token;
  const errMeta = error ? classifyError(error) : null;

  const topPill = error && errMeta
    ? errMeta.pill
    : brief
      ? "[ READ-ONLY SNAPSHOT ]"
      : "[ STATUS: LOADING BRIEF… ]";

  return (
    <main className="pub-share">
      <div className="pub-share__plate">
        <header className="pub-share__top">
          <div className="pub-share__brand">
            <LogoLockup size={26} />
            <span className="pub-share__tag">// READ-ONLY FORENSIC BRIEF</span>
          </div>
          <div className="pub-share__controls">
            <span className="pub-share__pill">
              <i className={`pub-share__led${error ? " is-err" : !brief ? " is-loading" : ""}`} aria-hidden="true" />
              {topPill}
            </span>
            {brief && (
              <button type="button" className="pub-share__btn" onClick={() => window.print()}>
                [ Print / PDF ]
              </button>
            )}
          </div>
        </header>

        {!brief && !error && (
          <div role="status" className="pub-share__state">
            <span className="pub-share__eyebrow">[ LOADING SNAPSHOT ]</span>
            <p>Opening the shared forensic brief…</p>
          </div>
        )}

        {error && errMeta && (
          <section role="alert" className="pub-share__expired">
            <div className="pub-share__hazard">
              <span>{errMeta.hazard}</span>
            </div>
            <div className="pub-share__expired-body">
              <span className="pub-share__code">{errMeta.code}</span>
              <h1>{errMeta.title}</h1>
              <p>{errMeta.copy}</p>
              <div className="pub-share__meta-grid">
                <div><span>LINK ID</span><b>{shortToken}</b></div>
                <div><span>STATUS</span><b className="is-revoked">{errMeta.statusText}</b></div>
                <div><span>SERVER RESPONSE</span><b>{error.message.replace(/\.$/, "")}</b></div>
              </div>
              <div className="pub-share__expired-actions">
                {errMeta.retryable ? (
                  <button type="button" className="signal-btn" onClick={() => load()}>[ Try again → ]</button>
                ) : (
                  <a className="signal-btn" href="/?signin=1">[ Sign in to workspace → ]</a>
                )}
                <a className="spec-btn" href="/">[ Return to EchoLens ]</a>
              </div>
            </div>
          </section>
        )}

        {brief && (
          <article className="pub-share__body" aria-labelledby="pub-share-title">
            <div className="pub-share__eyebrow-row">
              <span>
                PRODUCT: {(brief.product || "WORKSPACE").toUpperCase()}
                {brief.shared_at ? ` · SHARED ${when(brief.shared_at).toUpperCase()}` : ""}
              </span>
              {stamp && stamp !== "live" && <Stamp variant={stamp} compact />}
            </div>

            <SerifHeadline as="h1" size="case" id="pub-share-title" className="pub-share__headline">
              {brief.headline}
            </SerifHeadline>

            <div className="pub-share__metrics">
              <div>
                <span>IMPACT</span>
                <b>{brief.impact || "Documented in summary"}</b>
              </div>
              <div>
                <span>CONFIDENCE</span>
                <b>{sure != null ? `${sure}%${stamp === "hunch" ? " (HUNCH)" : " CONFIRMED"}` : "Not scored"}</b>
              </div>
              <div>
                <span>EXHIBITS</span>
                <b>{brief.quotes.length} {brief.quotes.length === 1 ? "RECORD" : "RECORDS"}</b>
              </div>
              <div>
                <span>RECOMMENDATIONS</span>
                <b>{brief.actions.length} {brief.actions.length === 1 ? "STEP" : "STEPS"}</b>
              </div>
            </div>

            {brief.why && brief.why !== brief.headline && (
              <section className="pub-share__band">
                <h2>01 // Executive summary</h2>
                <p className="pub-share__prose">{brief.why}</p>
              </section>
            )}

            <section className="pub-share__band" aria-label="Shared exhibits">
              <h2>02 // Shared exhibits ({brief.quotes.length})</h2>
              {brief.quotes.length === 0 ? (
                <p className="pub-share__empty">No quotes were shared with this problem.</p>
              ) : (
                <div className="pub-share__exhibits">
                  {brief.quotes.slice(0, LETTERS.length).map((q, i) => (
                    <Exhibit
                      key={i}
                      letter={LETTERS[i]}
                      kind={`Exhibit ${LETTERS[i]}`}
                      date={q.source || "source not named"}
                      quote={`“${q.text}”`}
                      tilt={TILTS[i]}
                      selected={selected === LETTERS[i]}
                      onSelect={setSelected}
                    />
                  ))}
                </div>
              )}
            </section>

            {brief.actions.length > 0 && (
              <section className="pub-share__band">
                <h2>03 // Recommended next steps</h2>
                <NumberedSteps
                  label="Recommended actions"
                  steps={brief.actions.map((a, i) => ({
                    id: String(i),
                    text: (
                      <>
                        {a.action}
                        {(a.impact || a.effort) && (
                          <span className="pub-share__step-meta">
                            {[a.impact && `${a.impact} impact`, a.effort && `${a.effort} effort`].filter(Boolean).join(" · ")}
                          </span>
                        )}
                      </>
                    ),
                  }))}
                />
              </section>
            )}
          </article>
        )}

        <footer className="pub-share__foot">
          <span>
            SHARED VIA ECHOLENS · FEEDBACK FORENSICS FOR APP MAKERS
            {brief?.shared_at ? ` · SNAPSHOT ${when(brief.shared_at).toUpperCase()}` : ""}
          </span>
          <a className="pub-share__btn" href="/">Explore live demo →</a>
        </footer>
      </div>
    </main>
  );
}
