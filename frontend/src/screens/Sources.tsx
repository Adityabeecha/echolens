import { useEffect, useState } from "react";
import { api, canReview, isAdmin } from "../api";
import { count, duration, plural, relativeWhen, when } from "../format";
import { useAsync, useDialog } from "../hooks";
import { Button, Centered, ErrorState } from "../ui";
import { SerifHeadline } from "../components/casefile";
import { ImportPanel } from "./sources/ImportPanel";
import { toast } from "../components/Toast";
import "./settings/ps.css";

/** The collector's status, as one of four plain states. */
type State = "healthy" | "late" | "broken" | "reading" | "waiting" | "off" | "empty";
function stateOf(status: string, volume?: string): State {
  if (status === "Unavailable") return "off";
  // Read without error but found nothing: a green "Healthy" next to "0 items"
  // read as either a broken search or a silent failure.
  if (status === "Healthy" && /^0 /.test(volume ?? "")) return "empty";
  if (status === "Healthy") return "healthy";
  if (status === "Error" || status === "Disconnected") return "broken";
  if (status === "Syncing…") return "reading";
  if (status === "Stale" || status === "Rate-limited") return "late";
  return "waiting";
}
const STATE_WORDS: Record<State, string> = {
  healthy: "Healthy", late: "Late", broken: "Broken", reading: "Reading now", waiting: "Not read yet",
  off: "Can't be read", empty: "Nothing found yet",
};

/**
 * Sources: one row per connected source — healthy, late or broken, when it was
 * last read and how much — with "Read now" and "Start over". Tools EchoLens
 * can't read directly are listed honestly, with the file import as the way in.
 */
export function Sources({ onAddProduct, productName, openImport = false, onConsumeImport }: {
  onAddProduct?: () => void; productName: string | null;
  /** Arrive with the import panel open (the header's "Import CSV"). */
  openImport?: boolean;
  onConsumeImport?: () => void;
}) {
  const { data, loading, error, reload } = useAsync(() => api.sources(), []);
  // Check back every few seconds while a new product's first read runs.
  useEffect(() => {
    if (!data?.reading_first) return;
    const timer = window.setTimeout(reload, 5000);
    return () => window.clearTimeout(timer);
  }, [data, reload]);
  const [showConnect, setShowConnect] = useState(false);
  const [showImport, setShowImport] = useState(openImport && isAdmin());
  useEffect(() => {
    if (openImport) {
      if (isAdmin()) setShowImport(true);
      onConsumeImport?.();
    }
  }, [openImport, onConsumeImport]);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [resetTarget, setResetTarget] = useState<{ source: string; identifier: string } | null>(null);
  const resetDialog = useDialog(() => setResetTarget(null), !!resetTarget, !busy);
  const reviewer = canReview();
  const admin = isAdmin();

  const resetSource = async () => {
    if (!resetTarget || busy || !isAdmin()) return;
    const { source, identifier } = resetTarget;
    setBusy(`reset-${source}-${identifier}`);
    setMsg(null);
    try {
      const r = await api.collectorsReset(source, identifier);
      setMsg(r.error ? `Starting over didn't work: ${r.error}` :
        `Started ${identifier} over: ${count(r.inserted)} new ${plural(r.inserted, "item")}, ${count(r.skipped_duplicate)} ${plural(r.skipped_duplicate, "duplicate")} skipped from ${count(r.fetched)} fetched in ${duration(r.duration_seconds)}.`);
      reload();
    } catch (e) {
      setMsg(String(e).replace("Error: ", ""));
    } finally {
      setBusy(null);
      setResetTarget(null);
    }
  };

  const readNow = async (source: string, identifier: string) => {
    setBusy(`read-${source}-${identifier}`);
    setMsg(null);
    try {
      const r = await api.collectorsRetry(source, identifier);
      // A toast as well as the banner: the banner sits at the top of the page,
      // out of sight when "Read now" was pressed on a row further down.
      const said = r.error ? `Reading ${identifier} didn't work: ${r.error}`
        : r.inserted ? `Read ${identifier} — ${count(r.inserted)} new ${plural(r.inserted, "item")}.`
        : `Read ${identifier} — up to date, nothing new since the last read.`;
      setMsg(said);
      if (r.error) toast.fail(said); else toast.ok(said);
      reload();
    } catch (e) {
      setMsg(String(e).replace("Error: ", ""));
    } finally {
      setBusy(null);
    }
  };

  const readAll = async () => {
    setBusy("collect");
    setMsg(null);
    try {
      const r = await api.collectorsRun();
      const got = r.results.reduce((n, x) => n + x.inserted, 0);
      const failed = r.results.filter((x) => x.error).length;
      const said = `Read ${count(got)} new ${plural(got, "item")} across ${r.results.length} ${plural(r.results.length, "source")} in ${r.duration_seconds.toFixed(1)}s${
        failed ? ` — ${failed} ${plural(failed, "source needs", "sources need")} a look.` : "."}`;
      setMsg(said);
      if (failed) toast.info(said); else toast.ok(said);
      reload();
    } catch (e) {
      setMsg(String(e).replace("Error: ", ""));
    } finally {
      setBusy(null);
    }
  };

  const translate = async () => {
    if (!reviewer || busy) return;
    setBusy("translate");
    setMsg(null);
    try {
      const r = await api.translateReviews();
      setMsg(`Translated ${count(r.translated)} ${plural(r.translated, "review")}, ${count(r.pending)} still to do${
        r.stopped ? ` — stopped: ${r.stopped}` : ""}.${r.note ? ` ${r.note}` : ""}`);
      reload();
    } catch (e) {
      setMsg(`Couldn't translate reviews: ${String(e).replace("Error: ", "")}`);
    } finally {
      setBusy(null);
    }
  };

  if (loading && !data) return <Centered>Loading sources…</Centered>;
  if (error && !data) {
    return <div style={{ padding: 28 }}><ErrorState title="Couldn't load your sources" onRetry={reload} /></div>;
  }

  const connected = data?.connected ?? [];
  const states = connected.map((s) => stateOf(s.status, s.volume));
  const needLook = states.filter((s) => s === "broken" || s === "late").length;
  // Off sources (can't run on this server) are neither reading nor broken.
  const off = states.filter((s) => s === "off").length;
  const healthy = states.filter(s => s === "healthy").length;
  const answer = connected.length === 0 ? (admin ? "Connect a source or import feedback to start collecting reviews." : "No sources connected yet. Ask your workspace admin to add one.")
    : data?.reading_first ? "Reading your sources for the first time…"
    : healthy === connected.length ? "All connected sources are up to date."
    : "Review the collection status and last successful read for each source.";

  return (
    <div className="ps-screen ps-source-screen">
      {resetTarget && admin && (
        <div className="el-overlay-scrim" onClick={() => !busy && setResetTarget(null)}
          style={{ position: "fixed", inset: 0, background: "var(--el-scrim)", zIndex: 60,
            display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
          <div ref={resetDialog} className="el-overlay-panel" role="dialog" aria-modal="true"
            aria-labelledby="source-reset-title" aria-describedby="source-reset-description"
            onClick={(e) => e.stopPropagation()}
            style={{ width: "100%", maxWidth: 480, background: "var(--el-paper)", border: "1px solid var(--el-line)",
              borderRadius: 24, padding: 28, boxShadow: "var(--el-e4)", color: "var(--el-ink)" }}>
            <h2 id="source-reset-title" className="ps-h2" style={{ fontSize: 26, marginBottom: 12 }}>
              Start this source over?
            </h2>
            <div style={{ fontFamily: "var(--el-mono)", fontSize: 13, color: "var(--el-muted)", overflowWrap: "anywhere" }}>
              {resetTarget.identifier}
            </div>
            <p id="source-reset-description" className="ps-note">
              EchoLens forgets where it stopped reading (the collection watermark) and reads again with the normal backfill.
              Existing feedback is kept. Anything it has already read is recognised as a duplicate, so nothing is counted twice.
            </p>
            {busy && <div role="status" className="ps-banner">Re-syncing this source…</div>}
            <div className="ps-row" style={{ justifyContent: "flex-end", marginTop: 16 }}>
              <button type="button" onClick={() => setResetTarget(null)} disabled={!!busy} className="el-btn el-btn--ghost">Cancel</button>
              <button type="button" onClick={resetSource} disabled={!!busy} className="el-btn el-btn--primary">
                {busy ? "Re-syncing…" : "Start over"}
              </button>
            </div>
          </div>
        </div>
      )}

      <main className="ps-main">
        <header className="ps-head">
          <div className="ps-head__meta">
            <span>{productName ?? data?.product ?? "This product"}
              {data?.last_synced && data.last_synced.sources > 0 && (
                <> · {data.last_synced.last_synced_at ? <>last read <RelativeDate iso={data.last_synced.last_synced_at} /></> : "not read yet"}</>
              )}</span>
            <span className="ps-spacer" />
            {reviewer && (
              <>
                <Button variant="ghost" size="sm" loading={busy === "collect"} disabled={!!busy} onClick={readAll}>Read every source now</Button>
                <Button variant="ghost" size="sm" loading={busy === "translate"} disabled={!!busy} onClick={translate}
                  title="Adds English beside reviews written in other languages">Translate other languages</Button>
              </>
            )}
            {onAddProduct && admin && <Button variant="ghost" size="sm" icon="plus" onClick={onAddProduct}>Add a product</Button>}
          </div>
          <SerifHeadline as="h1" size="page">Feedback sources &amp; collection health</SerifHeadline>
          <p className="ps-note">{answer}</p>
        </header>
        <div className="ps-display" aria-label="Collection health">
          <div><strong>{connected.length}</strong>Connected</div>
          <div><strong>{healthy}</strong>Healthy</div>
          <div className={needLook+off ? "is-alert":""}><strong>{needLook+off}</strong>Need attention</div>
        </div>

        {msg && <div role="status" aria-live="polite" className="ps-banner">{msg}</div>}

        <section className="ps-section ps-frame" aria-labelledby="ps-connected">
          <h2 id="ps-connected" className="ps-h2">01 // Connected sources · {connected.length}</h2>
          {connected.length === 0 ? (
            <div className="ps-panel">
              <p className="ps-note">EchoLens has nothing to read for {data?.product || "this product"} yet. Connect a store
                listing or a GitHub repo — or import a file of reviews you already have — and reading starts at once.</p>
            </div>
          ) : (
            <div className="ps-sources">
              {connected.map((s, i) => {
                const st = states[i];
                const key = `${s.source}-${s.identifier}`;
                const real = !!(s.source && s.identifier) && st !== "off";
                return (
                  <div key={`${i}-${s.name}-${s.detail}`} className="ps-source">
                    <div className="ps-source__name">
                      <strong>{s.name}</strong>
                      <span title={s.detail}>{s.detail}</span>
                    </div>
                    <span className={`ps-state is-${st === "waiting" || st === "off" || st === "empty" ? "late" : st}`}>
                      <i className="ps-dot" aria-hidden />{STATE_WORDS[st]}
                    </span>
                    <div className="ps-source__when" title={s.why || undefined}>
                      <span>{s.lastSuccess ? <>Read <RelativeDate iso={s.lastSuccess} /></> : <SourceActivity text={s.lastPull} />} · {s.volume}</span>
                      {s.why && <span><SourceActivity text={s.why} lastPull={s.lastPull} /></span>}
                    </div>
                    <div className="ps-source__actions">
                      {reviewer && real && (
                        <button type="button" onClick={() => readNow(s.source!, s.identifier!)}
                          disabled={!!busy || st === "reading"}>
                          {busy === `read-${key}` ? "Reading…" : "Read now"}
                        </button>
                      )}
                      {admin && real && (
                        <button type="button" onClick={() => setResetTarget({ source: s.source!, identifier: s.identifier! })}
                          disabled={!!busy || s.status === "Syncing…"}
                          title="Read this source again from the start; nothing is counted twice">
                          Start over
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="ps-section ps-frame" aria-labelledby="ps-unsupported">
          <h2 id="ps-unsupported" className="ps-h2">02 // Connect or import feedback</h2>
          {admin ? (
            <div className="ps-actions">
              <Button variant="ghost" aria-haspopup="dialog" onClick={() => setShowConnect(true)}>+ Connect a source</Button>
              <Button variant="primary" aria-haspopup="dialog" onClick={() => setShowImport(true)}>Import CSV or Excel →</Button>
            </div>
          ) : <p className="ps-note">Only workspace admins can connect a source or import a file. Ask an admin to add feedback here.</p>}
          <div className="ps-file-info">
            <strong>Manual CSV &amp; spreadsheet intake</strong>
            <p>Export tickets or reviews from {data?.available?.length ? data.available.join(", ") : "other tools"}.
              Preview the file and match the columns before importing.</p>
          </div>
        </section>
        {showConnect && admin && <ConnectForm onClose={() => setShowConnect(false)}
          onDone={() => { setShowConnect(false); setMsg("Source connected. Use Read now to collect feedback."); reload(); }} />}
        {showImport && admin && <ImportPanel onCancel={() => setShowImport(false)}
          onDone={m => { setShowImport(false); setMsg(m); reload(); }} />}
      </main>
    </div>
  );
}

function RelativeDate({ iso }: { iso: string }) {
  const date = new Date(iso);
  const valid = Number.isFinite(date.getTime());
  return (
    <time dateTime={valid ? date.toISOString() : undefined}
      title={valid ? `${when(iso)} · ${date.toLocaleTimeString()} (${iso})` : undefined}>
      {relativeWhen(iso)}
    </time>
  );
}

function SourceActivity({ text, lastPull }: { text: string; lastPull?: string }) {
  // Collector error times are UTC; lastPull supplies the date of the same run.
  const day = lastPull?.match(/\d{4}-\d{2}-\d{2}/)?.[0];
  const activity = day
    ? text.replace(/^collector failed at (\d{2}:\d{2}):/, `Reading failed ${day}T$1:00Z:`)
    : text.replace(/^pulled /, "read ");
  return <>{activity.split(/(\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?)?)/).map((part, i) =>
    /^\d{4}-\d{2}-\d{2}/.test(part) ? <RelativeDate key={i} iso={part} /> : part)}</>;
}

function ConnectForm({ onDone, onClose }: { onDone: () => void; onClose: () => void }) {
  const [source, setSource] = useState("");
  const [identifier, setIdentifier] = useState("");
  const [product, setProduct] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Served from the collector registry so the form can never offer a source
  // that has no collector behind it.
  const dialog = useDialog(onClose, true, !busy);
  const { data: available, error: loadError, loading, reload } = useAsync(() => api.availableSources(), []);
  const options = available?.sources ?? [];
  const choice = options.find(o => o.source === source);

  const submit = async () => {
    if (!identifier.trim() || !choice || busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.connectSource(source, identifier.trim(), product.trim() || undefined);
      onDone();
    } catch (e) {
      setError(String(e).replace("Error: ", ""));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="el-overlay-scrim ps-scrim" onClick={e=>{if (e.target===e.currentTarget && !busy) onClose();}}>
      <div className="ps-dialog el-overlay-panel" ref={dialog} role="dialog" aria-modal="true" aria-labelledby="connect-title">
        <header><h2 id="connect-title">Sources // Connect a new source</h2>
          <Button disabled={busy} aria-label="Close" onClick={onClose}>×</Button></header>
        <h3>Choose a feedback source to connect</h3>
        {loading && <p role="status">Reading available sources…</p>}
        {loadError && <ErrorState title="Couldn't read available sources" onRetry={reload} />}
        {!loading && !loadError && !options.length && <p>No collectors are available on this server. You can import a file instead.</p>}
        <div className="ps-options">
          {options.map(o=><button type="button" key={o.source} disabled={busy} aria-pressed={source===o.source}
            onClick={()=>{if(o.source!==source){setSource(o.source);setIdentifier("");setError(null);}}}>
            <strong>{o.label}</strong><span>{o.hint}</span>
          </button>)}
        </div>
        {choice && <div className="ps-map">
          <label className="ps-field"><span>{choice.label} identifier</span>
            <input className="ps-input" value={identifier} onChange={e => setIdentifier(e.target.value)}
              placeholder={choice.hint} disabled={busy} aria-label="Source identifier" /></label>
          <label className="ps-field"><span>Product name (optional)</span>
            <input className="ps-input" value={product} onChange={e=>setProduct(e.target.value)} disabled={busy} /></label>
        </div>}
        {error && <div role="alert" className="ps-banner">{error}</div>}
        <footer><Button disabled={busy} onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={busy} disabled={!choice || !identifier.trim()} onClick={submit}>Connect source →</Button>
        </footer>
      </div>
    </div>
  );
}
