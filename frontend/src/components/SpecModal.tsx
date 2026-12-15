import { useState } from "react";
import { TrackerId, api, canReview } from "../api";
import { useAsync, useDialog } from "../hooks";
import { plural } from "../format";
import { Button, ErrorState } from "../ui";
import { Icon } from "./Icon";
import { withToast } from "./Toast";

/**
 * The spec (PRD) EchoLens writes from a feature request (reference 78-request-detail).
 * Markdown a PM can copy into a doc or file straight into a tracker.
 */
export function SpecModal({ slug, title, onClose }: { slug: string; title: string; onClose: () => void }) {
  const spec = useAsync(() => api.requestSpec(slug), [slug]);
  const trackers = useAsync(() => api.trackers(), []);
  const [busy, setBusy] = useState<TrackerId | null>(null);
  const ref = useDialog(onClose, true, busy == null);
  const reviewer = canReview();
  const ready = (trackers.data?.trackers ?? []).filter((t) => t.configured);

  const copy = () => spec.data && withToast(() => navigator.clipboard.writeText(spec.data!.markdown), {
    success: "Spec copied to your clipboard.",
    failure: "Your browser blocked the clipboard",
  });
  const file = async (tracker: TrackerId, label: string) => {
    setBusy(tracker);
    await withToast(() => api.createRequestTicket(slug, tracker), {
      success: (res) => `Filed in ${label}${res.number != null ? ` as ${tracker === "github" ? "#" : ""}${res.number}` : ""}.`,
      failure: `Couldn't file the ${label} issue`,
    });
    setBusy(null);
  };

  return (
    <div className="inst-scrim" onClick={() => busy == null && onClose()}>
      <div
        className="el-overlay-panel inst-modal inst-modal--wide"
        onClick={(e) => e.stopPropagation()}
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={`Spec: ${title}`}
      >
        <header className="inst-modal__head">
          <div style={{ minWidth: 0 }}>
            <span className="inst-modal__eyebrow">[ FEATURE REQUEST SPEC // PRD ]</span>
            <h2>{title}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" disabled={busy != null} className="el-btn el-btn--sm">
            <Icon name="close" size={14} />
          </button>
        </header>

        <div className="inst-modal__body inst-modal__body--scroll">
          {spec.error ? (
            <ErrorState title="Couldn't write the spec" detail={spec.error} onRetry={spec.reload} />
          ) : !spec.data ? (
            <div className="inst-modal__copy">Writing the spec from customer reviews…</div>
          ) : (
            <>
              <div className="inst-spec-meta">
                <span>
                  {spec.data.engine === "model"
                    ? "STORIES + CRITERIA REWRITTEN BY MODEL · EVIDENCE-CHECKED"
                    : spec.data.rejected
                      ? `TEMPLATE · MODEL REWRITE REFUSED (${spec.data.rejected.toUpperCase()})`
                      : "TEMPLATE"}
                </span>
                <b>[ {spec.data.evidence_count} {plural(spec.data.evidence_count, "QUOTED REVIEW").toUpperCase()} ]</b>
              </div>
              <pre className="inst-spec-pre">{spec.data.markdown}</pre>
            </>
          )}
        </div>

        {spec.data && (
          <footer className="inst-modal__foot">
            <span className="inst-modal__hint">
              {reviewer && trackers.data && ready.length === 0
                ? "No issue tracker configured yet (see Settings → Integrations)."
                : "Filed tickets match this exact preview."}
            </span>
            <div className="inst-modal__actions">
              <Button variant="primary" size="sm" icon="check" onClick={copy}>Copy Markdown</Button>
              {reviewer && ready.map((t) => (
                <Button key={t.id} variant="ghost" size="sm" icon="external"
                  loading={busy === t.id} disabled={busy != null && busy !== t.id}
                  onClick={() => file(t.id, t.label)}>
                  {busy === t.id ? "Filing…" : `File in ${t.label}`}
                </Button>
              ))}
            </div>
          </footer>
        )}
      </div>
    </div>
  );
}
