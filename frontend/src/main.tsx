import React, { Suspense, lazy, useEffect, useState } from "react";
import ReactDOM from "react-dom/client";
import { currentLocation, legacyHashTarget, shareToken } from "./nav";
import { Centered } from "./ui";
import { initMonitoring } from "./monitor";
import "@fontsource-variable/inter";
import "@fontsource-variable/roboto-mono";
import "./tokens.css";
import "./instrument.css";

initMonitoring();

// Lazy-load the main app too so public share, legal, and password-reset pages
// never download the entire signed-in workspace bundle.
const App = lazy(() => import("./App"));

// Public share links are rare and never need the signed-in app, so their page
// is its own chunk rather than weight on every normal visit.
const SharedBrief = lazy(() => import("./screens/SharedBrief").then((m) => ({ default: m.SharedBrief })));
const ResetPassword = lazy(() => import("./screens/ResetPassword").then((m) => ({ default: m.ResetPassword })));
const LegalPage = lazy(() => import("./screens/LegalPage").then((m) => ({ default: m.LegalPage })));

function normalizePath(pathname: string): string {
  return pathname.replace(/\/+$/, "") || "/";
}

// Links from older builds are hash routes (/#/p/2/today, /#/share/<token>):
// bookmarks, Slack and email notifications, shared briefs. Rewrite them to the
// clean path BEFORE anything reads the location, so the router, the boot
// sequence and the share page only ever see one URL format.
const legacy = legacyHashTarget(window.location.hash);
if (legacy) window.history.replaceState(null, "", legacy);

/** A public share link renders on its own, never mounting the signed-in app. */
function Root() {
  const [share, setShare] = useState(() => shareToken(currentLocation()));
  const [pathname, setPathname] = useState(() => normalizePath(window.location.pathname));
  useEffect(() => {
    const on = () => {
      setShare(shareToken(currentLocation()) ?? shareToken(window.location.hash));
      setPathname(normalizePath(window.location.pathname));
    };
    window.addEventListener("popstate", on);
    window.addEventListener("hashchange", on);
    return () => {
      window.removeEventListener("popstate", on);
      window.removeEventListener("hashchange", on);
    };
  }, []);
  if (pathname === "/privacy") {
    return <Suspense fallback={<Centered>Loading…</Centered>}><LegalPage kind="privacy" /></Suspense>;
  }
  if (pathname === "/security") return <Suspense fallback={<Centered>Loading…</Centered>}><LegalPage kind="security" /></Suspense>;
  if (pathname === "/terms") {
    return <Suspense fallback={<Centered>Loading…</Centered>}><LegalPage kind="terms" /></Suspense>;
  }
  // A reset or invite link: set a password before anything asks you to sign in.
  if (pathname === "/reset-password") {
    const token = new URLSearchParams(window.location.search).get("token") ?? "";
    return <Suspense fallback={<Centered>Loading…</Centered>}><ResetPassword token={token} /></Suspense>;
  }
  return share
    ? <Suspense fallback={<Centered>Loading the shared brief…</Centered>}><SharedBrief token={share} /></Suspense>
    : <Suspense fallback={<Centered>Loading…</Centered>}><App /></Suspense>;
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>
);
