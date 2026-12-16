import { ReactNode, useState } from "react";
import { Investigation, api, canReview } from "../../api";
import { withToast } from "../../components/Toast";
import { Exhibit as ExhibitCard } from "../../components/casefile";
import { Icon } from "../../components/Icon";
import { DotChart } from "../../components/charts/DotChart";
import { useAsync } from "../../hooks";
import { Button } from "../../ui";
import type { Exhibit } from "./caseFile";

const TILTS = [-0.5, 0.4, -0.3, 0.6, -0.4, 0.3];

/** This is review volume for the problem, separate from the selected source. */
function RelatedReviews({ id }: { id: number }) {
  const { data, error, reload } = useAsync(() => api.timeline(30, id), [id]);
  const days = data?.theme?.series;
  if (error) return <Button variant="quiet" onClick={reload}>Retry review history</Button>;
  if (!days?.length) return null;
  const counts = days.map(day=>day.negative);
  return <figure className="cv-related-reviews">
    <figcaption>Problem #{id} · Negative reviews <strong>[ {counts.reduce((a,b)=>a+b,0)} ]</strong></figcaption>
    <DotChart label="Daily negative reviews matching this problem" values={counts}
      labels={days.map(d=>d.date)} unit="negative reviews" />
    <div><span>{days[0].date}</span><span>{days[days.length-1].date}</span></div>
  </figure>;
}

/** The quote with only the exact words the finding quotes marked, when known. */
function quoteWith(x: Exhibit): { node: ReactNode; exact: boolean } {
  const text = `“${x.quote}”`;
  const h = x.highlight?.trim();
  const at = h ? text.toLowerCase().indexOf(h.toLowerCase()) : -1;
  if (!h || at < 0) return { node: text, exact: false };
  return {
    exact: true,
    node: <>{text.slice(0, at)}<mark className="cv-exact-mark">{text.slice(at, at + h.length)}</mark>{text.slice(at + h.length)}</>,
  };
}

/**
 * The proof, as exhibits: letter, kind · date, the quote. Picking one lights
 * its sentences in the story; the picked one opens its source, its details and
 * — for reviewers — "This doesn't prove it". The shared Exhibit marks the whole
 * quote when selected; a small wrapper (`cv-exact`) narrows that to the exact
 * quoted words when the citation map knows them.
 */
export function ExhibitsRail({ inv, exhibits, lit, onPick, onDetails, onReload, className = "", heading = true }: {
  inv: Investigation;
  exhibits: Exhibit[];
  lit: Set<string>;
  onPick: (letter: string) => void;
  onDetails: (x: Exhibit) => void;
  onReload: () => Promise<unknown> | void;
  className?: string;
  heading?: boolean;
}) {
  const kinds = new Set(exhibits.map((x) => x.kind.replace(/ ★\d| #\d+/g, ""))).size;
  const sheet = !heading;
  const selectedExhibit = exhibits.find(x => lit.has(x.letter)) ?? exhibits[0];
  const displayed = sheet && selectedExhibit ? [selectedExhibit] : exhibits;
  const [filter, setFilter] = useState("all");
  const groups = Array.from(new Set(exhibits.map(x => x.evidence.source)));
  const activeFilter = groups.includes(filter) ? filter : "all";
  return (
    <aside aria-label="Exhibits" className={`cv-rail ${className}`}>
      {heading && (
        <div className="cv-rail__head">
          <h2>02 // Exhibits</h2>
          <span>{exhibits.length} {exhibits.length === 1 ? "piece" : "pieces"} · {kinds} {kinds === 1 ? "kind" : "kinds"}</span>
        </div>
      )}
      {exhibits.length === 0 && (
        <p style={{ margin: 0, fontSize: 15, color: "var(--el-muted)", lineHeight: 1.5 }}>
          {inv.status === "running" ? "Proof appears here as EchoLens finds it." : "No proof was recorded for this problem."}
        </p>
      )}
      {sheet && <div className="cv-exhibit-pick" role="group" aria-label="Choose exhibit">
        {exhibits.map(x => <button key={x.letter} type="button" aria-pressed={x === selectedExhibit}
          aria-label={"Select exhibit " + x.letter} onClick={() => onPick(x.letter)}>[ {x.letter} ]</button>)}
      </div>}
      {sheet && selectedExhibit && <RelatedReviews key={inv.id} id={inv.id} />}
      {!sheet && className.includes("filterable") && groups.length > 1 &&
        <div className="cv-exhibit-pick" role="group" aria-label="Evidence sources">
          {["all", ...groups].map(s => <button key={s} type="button" aria-pressed={activeFilter === s} onClick={() => setFilter(s)}>
            {s === "all" ? "All · " + exhibits.length : s.replaceAll("_", " ") + " · " + exhibits.filter(x => x.evidence.source === s).length}
          </button>)}
        </div>}
      {displayed.filter(x => activeFilter === "all" || x.evidence.source === activeFilter).map((x, i) => {
        const selected = lit.has(x.letter);
        const q = quoteWith(x);
        return (
          <div key={x.id} id={heading ? "case-exhibit-" + x.letter : undefined}
            data-cited={x.cited && !x.evidence.rejected && x.citation?.claim_spans.length ? x.letter : undefined}
            className={`cv-exhibit-wrap${q.exact ? " cv-exact" : ""}${x.evidence.rejected ? " cv-struck" : ""}`}>
            <ExhibitCard letter={x.letter} kind={x.kind} date={x.date} quote={q.node} selected={selected}
              tilt={TILTS[i % TILTS.length]} onSelect={onPick} />
            {(sheet || className.includes("filterable")) && <dl className="cv-exhibit-facts">
              <div><dt>Reference</dt><dd>{x.evidence.ref}</dd></div>
              {x.iso && <div><dt>Date</dt><dd>{x.iso}</dd></div>}
              {x.citation?.rating != null && <div><dt>Rating</dt><dd>{x.citation.rating} / 5 ★</dd></div>}
              {x.evidence.supports.length > 0 && <div><dt>Supports</dt><dd>{[...new Set(x.evidence.supports)].join(" · ")}</dd></div>}
              {x.evidence.contradicts.length > 0 && <div><dt>Contradicts</dt><dd>{x.evidence.contradicts.join(" · ")}</dd></div>}
            </dl>}
            {x.evidence.rejected ? (
              <div className="cv-exhibit-note">
                Struck by a reviewer{x.evidence.rejected.note ? `: “${x.evidence.rejected.note}”` : ""} — not counted as proof.
              </div>
            ) : x.cited && x.citation && x.citation.claim_spans.length > 0 ? (
              <div className="cv-exhibit-verified" aria-label="Citation verified">
                <span className="cv-exhibit-verified__dot" aria-hidden>✓</span> CITATION VERIFIED
              </div>
            ) : <div className="cv-exhibit-note">{x.cited ? "Cited in the finding" : "Related evidence"}</div>}
            {(selected || sheet) && <ExhibitActions x={x} inv={inv} onDetails={() => onDetails(x)} onReload={onReload} sheet={sheet} />}
          </div>
        );
      })}
    </aside>
  );
}

function ExhibitActions({ x, inv, onDetails, onReload, sheet }: {
  x: Exhibit; inv: Investigation; onDetails: () => void; onReload: () => Promise<unknown> | void;
  sheet: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const f = inv.finding;
  const canStrike = canReview() && !!f && f.status !== "challenged" && !x.evidence.rejected;

  const strike = async () => {
    if (!f) return;
    setBusy(true);
    const r = await withToast(() => api.rejectEvidence(f.id, x.id, note.trim()), {
      success: (res) => res.message || "Struck — EchoLens re-checked whether the rest still proves it.",
      failure: "Couldn't strike that exhibit",
    });
    setBusy(false);
    if (r) { setOpen(false); setNote(""); await onReload(); }
  };

  return (
    <>
      <div className="cv-exhibit-actions">
        {sheet && x.quote && <button type="button" className="cv-link" onClick={() => withToast(
          async () => { await navigator.clipboard.writeText(x.quote); return true; },
          { success: "Quote copied.", failure: "Couldn't copy the quote" },
        )}>Copy quote</button>}
        {x.url && (
          <a href={x.url} target="_blank" rel="noreferrer noopener">
            Open the source <Icon name="external" size={11} style={{ display: "inline" }} />
          </a>
        )}
        <button type="button" className="cv-link" onClick={onDetails}>View full details</button>
        {canStrike && !open && (
          <button type="button" className="cv-link" onClick={() => setOpen(true)}
            title="Strike it from the proof; EchoLens re-checks whether two independent sources still agree">
            This doesn't prove it
          </button>
        )}
      </div>
      {open && (
        <div className="cv-reject">
          <label className="cv-field">
            <span>Why doesn't it prove it? (optional)</span>
            <textarea className="cv-input" rows={2} value={note} onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. it's about charging, not battery drain" />
          </label>
          <div className="cv-row">
            <Button variant="primary" size="sm" loading={busy} onClick={strike}>Strike exhibit {x.letter}</Button>
            <Button variant="quiet" size="sm" onClick={() => setOpen(false)}>Cancel</Button>
          </div>
        </div>
      )}
    </>
  );
}
