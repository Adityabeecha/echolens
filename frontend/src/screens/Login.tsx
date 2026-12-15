import { FormEvent, ReactElement, ReactNode, cloneElement, isValidElement, useId, useState } from "react";
import { api, errorMessage, setGuest, setRole, startSession } from "../api";
import { useAsync, useDialog } from "../hooks";
import { Button } from "../ui";
import { SerifHeadline } from "../components/casefile";
import { AccessFrame } from "./landing/AccessFrame";
import { GoogleButton } from "../components/GoogleButton";
import "./landing/public.css";

export function Login({ themeToggle, onAuthed, onClose, onExplore }: {
  themeToggle?: ReactNode;
  onAuthed: () => void;
  /** Back to the landing page underneath. Esc and the scrim do the same. */
  onClose: () => void;
  /** Into the read-only demo, when this deployment allows guests. */
  onExplore?: () => void;
}) {
  const [mode, setMode] = useState<"login" | "signup" | "forgot" | "request">(new URLSearchParams(location.search).has("forgot") ? "forgot" : "login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [app, setApp] = useState("");
  const [note, setNote] = useState("");
  // The server's answer after "Send reset link →" / "Request access".
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ref = useDialog(onClose);
  const titleId = useId();
  const errorId = useId();

  // What this deployment offers. If the call fails (backend asleep), the
  // email form still shows rather than a blank sheet.
  const cfg = useAsync(() => api.authConfig(), []);
  const googleId = cfg.data?.google_enabled ? cfg.data.google_client_id : "";
  // Older servers don't send signup_open; there it was open whenever auth
  // wasn't required (dev). The server still refuses a signup it won't allow.
  const signupOpen = cfg.data ? (cfg.data.signup_open ?? !cfg.data.auth_required) : false;
  const signup = mode === "signup" && signupOpen;
  const forgot = mode === "forgot";
  const request = mode === "request";

  const finish = (r: { role: string; csrf_token?: string }) => {
    setGuest(false);
    startSession(r.csrf_token);
    setRole(r.role);
    onAuthed();
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if ((forgot || request) && !email.trim()) {
      setError("Enter your email address.");
      return;
    }
    if (forgot || request) {
      setBusy(true);
      setError(null);
      try {
        const r = forgot
          ? await api.requestPasswordReset(email.trim())
          : await api.requestAccess({ email: email.trim(), app: app.trim(), note: note.trim() });
        setNotice(r.message);
      } catch (err) {
        setError(plainAuthError(err, true, forgot ? "We couldn't send that. Try again." : "We couldn't send your request. Try again."));
      } finally {
        setBusy(false);
      }
      return;
    }
    if (!email.trim() || !password) {
      setError(!email.trim() ? "Enter your email address." : "Enter your password.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      finish(signup ? await api.signup(email.trim(), password) : await api.login(email.trim(), password));
    } catch (err) {
      setError(plainAuthError(err, signup));
    } finally {
      setBusy(false);
    }
  };

  const signInWithGoogle = async (credential: string) => {
    setBusy(true);
    setError(null);
    try {
      finish(await api.google(credential));
    } catch (err) {
      setError(plainAuthError(err, false, "Google sign-in didn't work. Try again, or use your email."));
    } finally {
      setBusy(false);
    }
  };

  const go = (next: typeof mode) => {
    if (busy) return;
    setPassword("");
    setMode(next);
    setError(null);
    setNotice(null);
  };
  const switchMode = () => go(signup ? "login" : "signup");

  return (
    <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId} className="access-layer">
      <AccessFrame themeToggle={themeToggle} onClose={onClose} demo={!!onExplore}
        state={busy ? (request || forgot ? "SENDING" : signup ? "SAVING" : "CHECKING")
          : notice ? "REQUESTED" : error ? "RETRY"
          : signup ? "INIT ADMIN" : forgot ? "RECOVERY" : request ? "INVITE" : "READY"}>
            <SerifHeadline as="h2" size="card" id={titleId}>
              {signup ? "Initialize first administrator" : forgot ? "Reset your password"
                : request ? "Request workspace access" : "Sign in to EchoLens"}
            </SerifHeadline>
            {/* Once the answer shows, the promise above it ("We'll email you…")
                may no longer be true, so it goes. */}
            {!notice && <p className="pub-sheet__lede">
              {signup
                ? "The first account runs this workspace. You can invite reviewers once you're in."
                : forgot ? "We'll email you a link to choose a new one."
                : request ? "EchoLens is in beta. Tell us who you are and we'll set up an account for you."
                : "Enter your credentials to access the workspace."}
            </p>}

            {notice ? (
              <>
                <div role="status" className="pub-notice">{notice}</div>
                <button type="button" className="pub-text-btn" onClick={() => go("login")}>← Back to sign in</button>
              </>
            ) : (forgot || request) ? (
              <form className="pub-form" onSubmit={submit} noValidate>
                <Field label="Work email">
                  <input data-initial-focus className="pub-input" type="email" name="email" autoComplete="email" autoFocus
                    value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com"
                    aria-invalid={!!error && !email.trim()} aria-describedby={error ? errorId : undefined} />
                </Field>
                {request && (
                  <>
                    <Field label="Your app or company" hint="Optional">
                      <input className="pub-input" name="organization" autoComplete="organization"
                        value={app} onChange={(e) => setApp(e.target.value)} placeholder="e.g. Acme Photos" />
                    </Field>
                    <Field label="Anything we should know?" hint="Optional">
                      <textarea className="pub-input" rows={3} value={note} onChange={(e) => setNote(e.target.value)}
                        placeholder="Where your feedback comes from, how big the team is…" />
                    </Field>
                  </>
                )}
                {error && <div id={errorId} role="alert" className="pub-error">{error}</div>}
                <Button type="submit" variant="primary" loading={busy} className="pub-btn pub-btn--lg pub-wide">
                  {busy ? "Sending…" : forgot ? "Send reset link →" : "Request access →"}
                </Button>
                <button type="button" className="pub-text-btn" onClick={() => go("login")}>← Back to sign in</button>
              </form>
            ) : (<>

            <form className="pub-form" onSubmit={submit} noValidate>
              <Field label="Work email">
                <input data-initial-focus className="pub-input" type="email" name="email" autoComplete="email"
                  value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com"
                  aria-invalid={!!error && !email.trim()} aria-describedby={error ? errorId : undefined} />
              </Field>
              <Field label="Password" hint={signup ? "At least 10 characters." : undefined}
                aside={!signup ? <button type="button" className="pub-text-btn" onClick={() => go("forgot")}>Forgot?</button> : undefined}>
                <input className="pub-input" type="password" name="password"
                  autoComplete={signup ? "new-password" : "current-password"}
                  value={password} onChange={(e) => setPassword(e.target.value)}
                  aria-invalid={!!error && !!email.trim() && !password}
                  aria-describedby={error ? errorId : undefined} />
              </Field>

              {error && <div id={errorId} role="alert" className="pub-error">{error}</div>}

              <Button type="submit" variant="primary" loading={busy} className="pub-btn pub-btn--lg pub-wide">
                {busy ? (signup ? "Creating your account…" : "Signing in…")
                  : signup ? "Initialize workspace →" : "Sign in →"}
              </Button>
            </form>

            {googleId && !signup && <>
              <div className="pub-divider">OR</div>
              <GoogleButton clientId={googleId} onCredential={signInWithGoogle} disabled={busy} />
            </>}
            <div className="access-links">
              {onExplore && !signup && <button type="button" onClick={onExplore}>Explore read-only live demo</button>}
              {!signup && <button type="button" onClick={() => go("request")}>Request access</button>}
              <a href="/security">Security</a>
              <a href="/privacy">Privacy</a>
              <a href="/terms">Terms</a>
              {signupOpen && <button type="button" onClick={switchMode}>
                {signup ? "Back to sign in" : "Create the admin account"}
              </button>}
            </div>
            </>)}
      </AccessFrame>
    </div>
  );
}

/** Server and network failures, in words a person can act on. */
function plainAuthError(err: unknown, signup: boolean, fallback?: string): string {
  const raw = errorMessage(err);
  if (/backend is unavailable|timed out/i.test(raw)) {
    return "We couldn't reach EchoLens. It may be waking up — wait a moment and try again.";
  }
  if (/→ 429|too many/i.test(raw)) return "Too many tries in a row. Wait a minute, then try again.";
  if (!signup && /invalid credentials|→ 401/i.test(raw)) {
    return "That email and password don't match. Check them and try again.";
  }
  if (/→ \d{3}$/.test(raw)) return fallback ?? (signup ? "We couldn't create the account. Try again." : "Sign-in didn't work. Try again.");
  const sentence = raw.charAt(0).toUpperCase() + raw.slice(1);
  return /[.!?]$/.test(sentence) ? sentence : `${sentence}.`;
}

function Field({ label, hint, aside, children }: { label: string; hint?: string; aside?: ReactNode; children: ReactNode }) {
  // `aside` (e.g. "Forgot it?") sits beside the label, outside the <label>, so
  // clicking it does not focus the input instead.
  if (aside) return (
    <div className="pub-field">
      <span style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
        <label className="pub-field__label" htmlFor={`f-${label}`}>{label}</label>{aside}
      </span>
      {withId(children, `f-${label}`)}
      {hint && <span className="pub-field__hint">{hint}</span>}
    </div>
  );
  return (
    <label className="pub-field">
      <span className="pub-field__label">{label}</span>
      {children}
      {hint && <span className="pub-field__hint">{hint}</span>}
    </label>
  );
}

function withId(node: ReactNode, id: string): ReactNode {
  return isValidElement(node) ? cloneElement(node as ReactElement<{ id?: string }>, { id }) : node;
}
