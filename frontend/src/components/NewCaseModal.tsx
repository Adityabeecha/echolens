import { useState } from "react";
import { api } from "../api";
import { useDialog } from "../hooks";
import { Button } from "../ui";
import { Icon } from "./Icon";
import { toast } from "./Toast";

const TIERS: { key: string; name: string; cap: string; detail: string }[] = [
  { key: "quick", name: "Quick look", cap: "5 iter · $0.25", detail: "Shallow pass — skims a small sample of recent reviews" },
  { key: "standard", name: "Standard", cap: "12 iter · $0.75", detail: "Balanced corroboration across sources (recommended)" },
  { key: "deep", name: "Deep dive", cap: "30 iter · $2.00", detail: "Widest search and strongest cross-source verification" },
];

export function NewCaseModal({ onClose, onStarted }: { onClose: () => void; onStarted: (investigationId: number) => void }) {
  const [desc, setDesc] = useState("");
  const [tier, setTier] = useState("standard");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ref = useDialog(onClose, true, !busy);

  const submit = async () => {
    if (!desc.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api.startInvestigation({ description: desc, tier });
      toast.ok(`Problem #${r.investigation_id} opened — EchoLens is looking into it now.`);
      onStarted(r.investigation_id);
    } catch (e) {
      const msg = String(e).replace("Error: ", "");
      setError(
        /403|401|token|admin|reviewer/i.test(msg)
          ? "You need reviewer or admin access to start an investigation."
          : msg || "Could not start the investigation. Is the backend awake?"
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="inst-scrim" onClick={() => !busy && onClose()}>
      <div
        className="el-overlay-panel el-new-case-modal inst-modal"
        onClick={(e) => e.stopPropagation()}
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label="Look into a problem"
      >
        <header className="inst-modal__head">
          <div>
            <span className="inst-modal__eyebrow">[ NEW INVESTIGATION // MANUAL TRIGGER ]</span>
            <h2>Look into a problem</h2>
          </div>
          <button type="button" onClick={onClose} disabled={busy} aria-label="Close" className="el-btn el-btn--sm">
            <Icon name="close" size={14} />
          </button>
        </header>

        <div className="inst-modal__body">
          <label className="inst-field">
            <span>What should the investigator look into?</span>
            <textarea
              aria-label="What should the investigator look into?"
              value={desc}
              onChange={(e) => setDesc(e.target.value)}
              placeholder="e.g. Users report the share sheet freezing on Samsung devices since last week"
              rows={3}
            />
          </label>

          <div className="inst-field">
            <span>Investigation depth &amp; budget cap</span>
            <div className="inst-tiers" role="radiogroup" aria-label="Budget">
              {TIERS.map((t) => {
                const active = tier === t.key;
                return (
                  <div
                    key={t.key}
                    className={`inst-tier${active ? " is-active" : ""}`}
                    role="radio"
                    aria-checked={active}
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setTier(t.key); }
                    }}
                    onClick={() => setTier(t.key)}
                  >
                    <div className="inst-tier__top">
                      <strong>{t.name}</strong>
                      <span>[ {t.cap} ]</span>
                    </div>
                    <p>{t.detail}</p>
                  </div>
                );
              })}
            </div>
          </div>

          {error && <div className="inst-modal__error" role="alert">{error}</div>}
        </div>

        <footer className="inst-modal__foot">
          <span className="inst-modal__hint">Runs within your daily and per-case limits.</span>
          <div className="inst-modal__actions">
            <Button variant="ghost" size="sm" disabled={busy} onClick={onClose}>Cancel</Button>
            <Button variant="primary" size="sm" disabled={!desc.trim() || busy} loading={busy} onClick={submit}>
              {busy ? "Starting…" : "Start investigation →"}
            </Button>
          </div>
        </footer>
      </div>
    </div>
  );
}
