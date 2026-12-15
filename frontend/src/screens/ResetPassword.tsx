import { FormEvent, useEffect, useId, useState } from "react";
import { api, errorMessage, setGuest, setRole, startSession } from "../api";
import { Button } from "../ui";
import { SerifHeadline } from "../components/casefile";
import { AccessFrame } from "./landing/AccessFrame";
import "./landing/public.css";

/**
 * Where a reset or invite link lands (/reset-password?token=…). Confirm the password,
 * then you're signed in. Rendered before the app, like a shared brief, so a
 * locked-out person never meets the sign-in wall first.
 */
export function ResetPassword({ token }: { token: string }) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const errorId = useId();
  const [attempt, setAttempt] = useState(0);
  const [link, setLink] = useState<"checking" | "valid" | "invalid" | "unknown">(token ? "checking" : "invalid");
  useEffect(() => {
    if (!token) { setLink("invalid"); return; }
    let current = true;
    setLink("checking");
    // Avoid caching either the recovery link or its validity. The server also
    // rechecks when the user saves, in case the link has since expired.
    // The first StrictMode effect can unmount before a request is needed.
    queueMicrotask(() => {
      if (!current) return;
      void api.passwordResetStatus(token).then(
        r => { if (current) setLink(r.valid ? "valid" : "invalid"); },
        () => { if (current) setLink("unknown"); },
      );
    });
    return () => { current = false; };
  }, [token, attempt]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (password.length < 10) return setError("Use at least 10 characters.");
    if (password !== confirm) return setError("The two passwords don't match.");
    setBusy(true);
    setError(null);
    try {
      const r = await api.confirmPasswordReset(token, password);
      setGuest(false);
      startSession(r.csrf_token);
      setRole(r.role);
      // A clean load of the app, signed in, with the token out of the address bar.
      window.location.replace("/");
    } catch (err) {
      const raw = errorMessage(err);
      if (/link has (already been used|expired)|account no longer exists/i.test(raw)) {
        setLink("invalid");
        setBusy(false);
        return;
      }
      setError(/→ 429|too many/i.test(raw) ? "Too many tries in a row. Wait a minute, then try again."
        : /→ \d{3}$/.test(raw) ? "That didn't work. Try again, or ask for a new link." : raw);
      setBusy(false);
    }
  };

  return (
    <main className="access-layer">
      <AccessFrame state={link === "invalid" ? "TOKEN ERR" : link === "checking" ? "CHECKING"
        : busy ? "SAVING" : link === "valid" ? "VERIFIED" : "RECOVERY"}>
        {link === "invalid" && <span role="alert" className="access-error-tag">[ Error // {token ? "Link no longer valid" : "Reset token missing"} ]</span>}
        <SerifHeadline as="h1" size="card">{link === "invalid" ? "Reset link unavailable" :
          link === "checking" ? "Checking your link…" : "Choose a new password"}</SerifHeadline>
        {link === "invalid" ? (
          <>
            <p className="access-explanation">Invite and recovery links work once. {token ? "This one has expired, was replaced or has already been used." : "The link is incomplete. Open the full link in your email or request a new one."}</p>
            <a className="pub-btn access-recover" href="/?signin&forgot">Request a new reset link →</a>
          </>
        ) : link === "checking" ? <p className="pub-sheet__lede" role="status">Checking whether this link is still valid.</p> : (
          <form className="pub-form" onSubmit={submit} noValidate>
            {link === "valid" ? <p className="pub-sheet__lede">Link verified · Single use</p> :
              <div className="pub-notice" role="status">We couldn’t check the link yet. It will be checked when you save.{" "}
                <button className="pub-text-btn" type="button" onClick={() => setAttempt(n => n + 1)}>Try again</button></div>}
            <label className="pub-field">
              <span className="pub-field__label">New password</span>
              <input className="pub-input" type="password" autoComplete="new-password" autoFocus value={password}
                onChange={(e) => setPassword(e.target.value)} aria-describedby={error ? errorId : undefined} />
              <span className="pub-field__hint">At least 10 characters.</span>
            </label>
            <label className="pub-field">
              <span className="pub-field__label">Confirm password</span>
              <input className="pub-input" type="password" autoComplete="new-password" value={confirm}
                onChange={(e) => setConfirm(e.target.value)} aria-describedby={error ? errorId : undefined} />
            </label>
            {error && <div id={errorId} role="alert" className="pub-error">{error}</div>}
            <Button type="submit" variant="primary" loading={busy} className="pub-btn pub-btn--lg pub-wide">
              {busy ? "Saving…" : "Save password and sign in →"}
            </Button>
            <span className="pub-field__hint">Saving signs you out on other devices.</span>
          </form>
        )}
        <div className="access-links">
          <a href="/?signin">Back to sign in</a>
          <a href="/security">Security</a>
          <a href="/privacy">Privacy</a>
        </div>
      </AccessFrame>
    </main>
  );
}
