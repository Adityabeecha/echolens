import type { ReactNode } from "react";
import { Evidence } from "../api";
import { sourceLabel } from "../format";
import { useDialog } from "../hooks";
import { C, R, S, T, mono } from "../theme";
import { Icon } from "./Icon";
import { TranslationNote } from "../screens/case/Inspector";

/**
 * `children`, when given, replaces the default body — the case detail passes its
 * richer EvidenceDetail (linked causes, reject action) so the narrow-screen
 * sheet and the wide-screen Inspector show one citation the same way.
 */
export function EvidenceSheet({ evidence, onClose, children }: {
  evidence: Evidence | null; onClose: () => void; children?: ReactNode;
}) {
  // Escape, focus-in on open, focus-return on close, and a Tab cycle that
  // stays inside the sheet.
  const ref = useDialog(onClose, !!evidence);

  if (!evidence) return null;

  return (
    <>
      <div className="el-overlay-scrim evidence-scrim" onClick={onClose} aria-hidden="true" />
      <div
        className="el-overlay-panel el-evidence-sheet"
        // Announced as a dialog. Without a role a screen reader treated this as
        // ordinary page content, so focus stayed on the obscured page behind it
        // and Tab cycled through the case detail rather than the sheet.
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label="Evidence detail"
      >
        <header className="evidence-heading">
          <h2>Evidence // Source record</h2>
          <button type="button" aria-label="Close evidence" onClick={onClose}><Icon name="close" size={18} /></button>
        </header>
        {children ? (
          <>
            {children}
          </>
        ) : (<>
        <div style={{ display: "flex", alignItems: "center", gap: S[2] }}>
          <span style={{ fontFamily: mono, fontSize: T.base, color: C.accent }}>{evidence.id}</span>
          <span style={{ fontFamily: mono, fontSize: T.micro, padding: `0 ${S[2]}`, border: `1px solid ${C.border3}`, borderRadius: R.sm, color: C.muted, textTransform: "uppercase" }}>
            {sourceLabel(evidence.source)}
          </span>
        </div>
        <div style={{ padding: 16, background: C.bgRaised, border: `1px solid ${C.border}`, borderRadius: R.control, fontSize: T.base, lineHeight: "var(--el-lh-normal)", color: C.text2 }}>
          “{evidence.snippet}”
        </div>
        {evidence.translation && <TranslationNote translation={evidence.translation} defaultOpen />}
        <div style={{ fontSize: T.sm, color: C.muted, lineHeight: "var(--el-lh-normal)" }}>
          <div>
            <span style={{ color: C.faint }}>Ref</span> — {evidence.ref}
          </div>
          <div>
            <span style={{ color: C.faint }}>Retrieved by</span> — <span style={{ fontFamily: mono }}>{evidence.retrieved_by}</span>
          </div>
          <div>
            <span style={{ color: C.faint }}>Supports</span> — <span style={{ color: C.good }}>{evidence.supports.join(", ") || "—"}</span>
          </div>
          {evidence.contradicts.length > 0 && (
            <div>
              <span style={{ color: C.faint }}>Contradicts</span> — <span style={{ color: C.bad }}>{evidence.contradicts.join(", ")}</span>
            </div>
          )}
        </div>
        <div style={{ fontSize: T.xs, color: C.faint, fontStyle: "italic" }}>
          Raw source preserved verbatim. EchoLens never paraphrases evidence into the record. Press Esc to close.
        </div>
        </>)}
      </div>
    </>
  );
}
