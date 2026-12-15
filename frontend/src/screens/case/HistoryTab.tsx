import { Investigation } from "../../api";
import { when } from "../../format";
import { C } from "../../theme";
import { Button, EmptyState } from "../../ui";
import { Icon } from "../../components/Icon";

const KIND: Record<string, { color: string; icon: string }> = {
  opened: { color: C.muted, icon: "dot" },
  finding: { color: C.accent, icon: "diamond" },
  approved: { color: C.good, icon: "check" },
  challenged: { color: C.bad, icon: "close" },
  reopen: { color: C.info, icon: "retry" },
  merged: { color: C.info, icon: "arrowRight" },
  issue: { color: C.info, icon: "keyboard" },
  fix_shipped: { color: C.accent, icon: "shipped" },
  verified: { color: C.good, icon: "check" },
  regressed: { color: C.bad, icon: "warning" },
  decision: { color: C.info, icon: "diamond" },
  evidence_rejected: { color: C.bad, icon: "close" },
  rec_edited: { color: C.accent, icon: "retry" },
  needs_review: { color: C.bad, icon: "warning" },
  extended: { color: C.accent, icon: "play" },
};

/**
 * Case audit ledger (reference 35-history).
 * Records every investigation event, human decision, challenge, ticket and fix watch.
 */
export function HistoryTab({ inv, onOpenCase }: {
  inv: Investigation; onOpenCase: (id: number, status?: string) => void;
}) {
  const events = inv.history ?? [];
  if (events.length === 0) {
    return (
      <div className="case-history">
        <EmptyState
          title="Nothing has happened to this problem yet"
          body="Reviews, challenges, re-opens, filed issues and verified fixes all appear here as they happen."
        />
      </div>
    );
  }

  function downloadHistory() {
    const file = new Blob([JSON.stringify({ case_id: inv.id, events }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(file);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "echolens-problem-" + inv.id + "-history.json";
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const conf = inv.finding?.confidence != null ? `${Math.round(inv.finding.confidence * 100)}%` : "—";
  const firstAt = events[0]?.at ? when(events[0].at) : "—";
  const lastAt = events[events.length - 1]?.at ? when(events[events.length - 1].at) : "—";

  return (
    <div className="case-history">
      <header>
        <strong>06 // CASE AUDIT LEDGER · {events.length} {events.length === 1 ? "EVENT" : "EVENTS"}</strong>
        <Button size="sm" onClick={downloadHistory}>[ Export audit JSON ↓ ]</Button>
      </header>

      <div className="case-history__summary">
        <div><span>TOTAL EVENTS</span><b>{events.length}</b></div>
        <div><span>CASE STATUS</span><b>{(inv.case_status || inv.status || "open").replace(/_/g, " ")}</b></div>
        <div><span>CONFIDENCE</span><b>{conf}</b></div>
        <div><span>TIMELINE</span><b>{firstAt === lastAt ? firstAt : `${firstAt} → ${lastAt}`}</b></div>
      </div>

      <table>
        <thead>
          <tr><th>Local time</th><th>Event / action</th><th>Actor / agent</th><th>Status</th></tr>
        </thead>
        <tbody>
          {events.map((e, i) => {
            const k = KIND[e.kind] ?? { color: C.muted, icon: "dot" };
            const at = e.at && new Date(e.at);
            return (
              <tr key={i}>
                <td>
                  <time dateTime={e.at ?? undefined}>
                    {when(e.at)}
                    {at && !isNaN(at.getTime()) && <><br />{at.toLocaleTimeString()}</>}
                  </time>
                </td>
                <td>
                  {e.text}
                  {e.case_id != null && (
                    <>{" "}<Button size="sm" variant="quiet" onClick={() => onOpenCase(e.case_id!)}>
                      Open case #{e.case_id} →
                    </Button></>
                  )}
                  {e.note && <blockquote>“{e.note}”</blockquote>}
                  {e.actual_cause && <p className="case-history__cause"><strong>Reviewer’s explanation</strong> · {e.actual_cause}</p>}
                </td>
                <td className="case-history__actor">{e.by || "SYSTEM // AUTO"}</td>
                <td>
                  <span style={{ color: k.color, borderColor: k.color }}>
                    <Icon name={k.icon} size={12} /> [ {e.kind.replace(/_/g, " ")} ]
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {(inv.related_evidence?.length ?? 0) > 0 && (
        <section className="case-history__related">
          <h3>Related evidence from merged problems</h3>
          <p>Linked to the original record. This does not add support to this case's finding.</p>
          <div className="case-history__related-list">
            {inv.related_evidence!.map((e) => (
              <div key={`${e.source_case_id}:${e.id}`} className="case-history__related-item">
                <span>CASE #{e.source_case_id} · {e.id} · {e.source} · {e.ref}</span>
                <p>{e.snippet}</p>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
