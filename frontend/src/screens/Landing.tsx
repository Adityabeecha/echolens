import { MouseEvent, ReactNode, useState } from "react";
import { api, endSession, setGuest, setRole } from "../api";
import { useAsync } from "../hooks";
import { LogoLockup } from "../components/Logo";
import { Login } from "./Login";
import { HowItWorks } from "./landing/HowItWorks";
import { HonestyChecks } from "./landing/HonestyChecks";
import "./landing/public.css";

export function Landing({ onAuthed, themeToggle }: { onAuthed: () => void; themeToggle: ReactNode }) {
  const [signingIn, setSigningIn] = useState(
    () => typeof window !== "undefined" && new URLSearchParams(window.location.search).has("signin"));
  // The demo is offered unless the server says guests are off. If the call
  // fails (a free-tier backend asleep), the button stays: the page should not
  // hide its main door because of one slow request.
  const cfg = useAsync(() => api.authConfig(), []);
  const demoOn = cfg.data?.allow_guest !== false;

  const explore = () => {
    setGuest(true);
    endSession();
    // Explicitly viewer: a stale "admin" from an old session must not unlock
    // UI the server will refuse. Boot re-confirms this against /auth/me.
    setRole("viewer");
    onAuthed();
  };
  const openSignIn = () => setSigningIn(true);
  const closeSignIn = () => {
    setSigningIn(false);
    if (new URLSearchParams(window.location.search).has("signin")) {
      window.history.replaceState(null, "", window.location.pathname);
    }
  };
  // In-page links: the router owns hashes, so scroll (and move focus) by hand.
  const jump = (id: string) => (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    const target = document.getElementById(id);
    target?.scrollIntoView();
    target?.focus({ preventScroll: true });
  };


  const primary = demoOn ? explore : openSignIn;
  return (
    <div className="pub-page el-landing">
      <div className="plate">
        <header className="plate-head">
          <LogoLockup size={29} />
          <span className="plate-tag">Feedback forensics<br/>for app makers</span>
          <nav aria-label="Page">
            <a href="#how" onClick={jump("how")}>[01 How it works]</a>
            <a href="#honest" onClick={jump("honest")}>[02 Trust]</a>
            <button onClick={openSignIn}>[Sign in]</button>
          </nav>
          <span className="plate-status"><i className="led" /> [Status: {cfg.data ? "01 // Nominal" : cfg.error ? "Offline" : "Checking"}]</span>
          {themeToggle}
          {demoOn && <button className="signal-btn" onClick={explore}><span>Explore live </span>demo</button>}
        </header>
        <div className="rule-scale" aria-hidden />
        <main>
          <section className="instrument-hero">
            <div>
              <span className="plate-label">[System protocol // Continuous forensics]</span>
              <h1>Find the root<br/> cause before<br/> reviews pile up.</h1>
              <p>EchoLens connects user feedback from app stores to GitHub issues and releases. Trace a spike in complaints to its cause and see whether your fix worked.</p>
              <div className="instrument-actions">
                <button className="signal-btn" onClick={primary}>{demoOn ? "Explore live demo" : "Sign in"} →</button>
                <a className="spec-btn" href={GITHUB_URL + "#readme"} target="_blank" rel="noreferrer">View technical spec ↳</a>
              </div>
              <small>Google Play · App Store · GitHub · CSV imports</small>
            </div>
            <div className="instrument-art" role="img" aria-label="EchoLens instrument showing a spike in crashes after version 3.2">
              <div className="pocket-monitor">
                <div><strong>v3.2 crash spike</strong> · Demo signal
                  <svg viewBox="0 0 240 78" preserveAspectRatio="none" aria-hidden>
                    <defs><pattern id="matrix" width="2" height="2" patternUnits="userSpaceOnUse"><rect width="1.65" height="1.65" rx=".3" fill="#ff732c" /></pattern></defs>
                    <path fill="url(#matrix)" d="M0 78V68L6 65 10 69 13 60 18 65 26 59 32 51 36 62 46 64 49 43 52 39 55 60 62 68 69 61 73 57 77 64 86 63 90 66 97 58 100 48 103 61 111 57 117 63 126 66 133 61 137 58 142 64 148 59 152 41 155 6 157 5 160 29 162 19 165 42 168 31 172 45 176 40 179 56 182 54 185 48 188 59 195 63 200 46 202 54 210 58 216 41 219 35 222 55 225 50 230 61 234 55 240 60V78Z" />
                  </svg>
                </div>
                <span><i className="led"/> [ Play Store · Active ]</span>
                <span><i className="led"/> [ GitHub · Synced ]</span>
              </div>
            </div>
          </section>
          <section id="how" tabIndex={-1} className="plate-band">
            <h2 className="plate-label">[Section 02 // Mechanical workflow protocol]</h2>
            <HowItWorks />
          </section>
          <section id="honest" tabIndex={-1} className="plate-band">
            <span className="plate-label">[Section 03 // Code-enforced honesty checks]</span>
            <h2>Code-enforced honesty checks</h2>
            <p>Four checks separate confirmed causes from hunches.</p>
            <HonestyChecks />
          </section>
          <section className="rack">
            <i className="rack-side" aria-hidden /><i className="rack-side rack-side--end" aria-hidden />
            <span className="plate-label">[Protocol 04 // Live system deployment]</span>
            <h2>Stop guessing. Verify your fix.</h2>
            <p>Follow a problem from the first review to the 14-day fix check.</p>
            <button className="signal-btn" onClick={primary}>{demoOn ? "Test live demo →" : "Sign in →"}</button>
            <small>GitHub integration · Play Store · App Store</small>
          </section>
        </main>
        <PublicFooter />
      </div>
      {signingIn && <Login themeToggle={themeToggle} onAuthed={onAuthed} onClose={closeSignIn} onExplore={demoOn ? explore : undefined} />}
    </div>
  );
}

const GITHUB_URL = "https://github.com/Adityabeecha/echolens";

function PublicFooter() {
  return <footer className="plate-footer">
    <div><b>EchoLens</b><p>// Feedback forensics for app makers.</p></div>
    <nav aria-label="Documentation"><b>[Documentation]</b>
      <a href={GITHUB_URL + "#readme"}>Getting started</a>
      <a href={GITHUB_URL + "/blob/main/ARCHITECTURE.md"}>Architecture</a>
      <a href={GITHUB_URL}>GitHub</a>
    </nav>
    <nav aria-label="Legal"><b>[Legal &amp; support]</b>
      <a href="/privacy">Privacy policy</a><a href="/terms">Terms of service</a><a href="/security">Security</a>
    </nav>
    <small>© 2026 EchoLens // Feedback forensics</small>
  </footer>
}