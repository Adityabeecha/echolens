import { useEffect, useState } from "react";
import { ProductRow, api, getRole, isAdmin, isGuest } from "../api";
import { withToast } from "../components/Toast";
import { PillTabs, SerifHeadline } from "../components/casefile";
import { money } from "../format";
import { useAsync, useMediaQuery } from "../hooks";
import { SettingsSection } from "../nav";
import { Button, Centered, ErrorState, Skeleton } from "../ui";
import { Calibration } from "./Calibration";
import { Costs } from "./Costs";
import { CostsSection, HonestySection, IntegrationsSection, SensitivitySection } from "./settings/Sections";
import { AccountSection, TeamSection } from "./settings/AccountSections";
import "./settings/ps.css";

function ConfidenceScale({ label, value }: { label: string; value: number }) {
  const percent = Math.round(value * 100);
  return <div className="ps-scale">
    <div>{label} <strong>[ {percent}% ]</strong></div>
    <div className="ps-scale__track" role="meter" aria-label={label}
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
      <span style={{ width: percent + "%" }} />
    </div>
    <div className="ps-scale__ticks" aria-hidden>
      {Array.from({length:11}, (_, i) => <span key={i}>{i * 10}%</span>)}
    </div>
  </div>;
}

function ConfidenceThresholds() {
  const { data, error, reload } = useAsync(() => api.guardsConfig(), []);
  return <section className="ps-panel ps-thresholds" aria-labelledby="thresholds-title">
    <header><h2 id="thresholds-title">Confidence thresholds</h2><span>[ Read only ]</span></header>
    {error ? <div>Unable to read the thresholds. <Button onClick={reload}>Retry</Button></div>
      : !data ? <Skeleton rows={2} height={64} /> : <>
        <ConfidenceScale label="Confirmation floor" value={data.two_source.support_confidence} />
        <p>Confirmation also requires at least {data.two_source.min_items} pieces of evidence from {data.two_source.min_sources} independent sources.
          {" "}A single source caps confidence at {Math.round(data.single_source_cap * 100)}%.</p>
        {data.insufficient_confidence != null && <>
          <ConfidenceScale label="Human review floor" value={data.insufficient_confidence} />
          <p>When the investigation budget runs out, unresolved cases at or above this level go to a reviewer.
            Below it, EchoLens reports insufficient evidence.</p>
        </>}
      </>}
  </section>;
}

interface Props {
  product: ProductRow | null;
  onGoCosts: () => void;
  onGoSources: () => void;
  onAddProduct: () => void;
  onDeleteProduct: (p: ProductRow) => void;
  /** Which section is open; in the URL as ?section= so it can be linked. */
  section?: SettingsSection;
  onSection?: (section: SettingsSection) => void;
  onGoReview?: () => void;
}

const SECTIONS: { id: SettingsSection; label: string }[] = [
  { id: "general", label: "General & limits" },
  { id: "costs", label: "Costs" },
  { id: "sensitivity", label: "Sensitivity" },
  { id: "honesty", label: "Honesty" },
  { id: "integrations", label: "Integrations" },
  { id: "calibration", label: "Calibration" },
  { id: "account", label: "Account" },
  { id: "team", label: "Team" },
];

/**
 * Settings — how EchoLens runs for this product: limits, what it costs, how
 * sensitive spike detection is, the honesty checks (read-only), alerts and
 * trackers, and calibration.
 */
export function Settings({
  product, onGoCosts, onGoSources, onAddProduct, onDeleteProduct, section = "general", onSection, onGoReview,
}: Props) {
  const guest = isGuest();
  const compact = useMediaQuery("(max-width: 767px)");
  const admin = isAdmin() && !guest;
  const why = guest ? "Sign in with an admin account to change this." : "Only admins can change this.";
  const needsCosts = section === "general" || section === "costs" || section === "sensitivity";
  const costs = useAsync(() => (needsCosts ? api.costsSummary() : Promise.resolve(null)), [needsCosts]);

  const body = () => {
    if (section === "honesty") return <HonestySection />;
    if (section === "account") return <AccountSection />;
    if (section === "team") return <TeamSection admin={admin} />;
    if (section === "integrations") return <IntegrationsSection admin={admin} why={why} trackers={<TrackersPanel />} />;
    if (section === "calibration") {
      return (
        <div className="ps-sections">
          <SerifHeadline as="h1" size="page">Confidence calibration</SerifHeadline>
          <ConfidenceThresholds />
          <Calibration embedded onGoCases={() => onGoReview?.()} />
        </div>
      );
    }
    // The section's shape while its numbers load, not a centred "Loading…"
    // that read as the page hanging.
    if (costs.loading && !costs.data) return (
      <div className="ps-sections" role="status" aria-label="Loading settings">
        <div style={{ height: 48, width: "60%", borderRadius: 12, background: "var(--el-soft)" }} />
        <Skeleton rows={3} height={84} />
      </div>
    );
    if (costs.error || !costs.data) return <ErrorState title="Couldn't load your settings" onRetry={costs.reload} />;
    if (section === "costs") {
      // The per-problem ledger (was the Costs screen; /costs links land here).
      return <CostsSection data={costs.data}><Costs data={costs.data} /></CostsSection>;
    }
    if (section === "sensitivity") return <SensitivitySection data={costs.data} admin={admin} why={why} onSaved={costs.reload} />;
    return (
      <GeneralSection limits={costs.data.limits} product={product} spent={costs.data.month_to_date}
        budget={costs.data.budget} admin={admin} why={why} onSaved={costs.reload} onGoCosts={onGoCosts}
        onGoSources={onGoSources} onAddProduct={onAddProduct} onDeleteProduct={onDeleteProduct} />
    );
  };

  return (
    <div className="ps-screen ps-settings">
      <main className="ps-main">
        <div className="ps-head">
          <div className="ps-head__meta">
            <span>Settings{product ? <> · <b>{product.name}</b></> : null}</span>
            <span className="ps-spacer" />
            <span>{guest ? "Exploring the demo (read-only)" : `Signed in as ${getRole()}`}</span>
          </div>
          <PillTabs label="Settings sections" panelId="ps-settings" value={section}
            tabs={compact ? SECTIONS.map(tab => tab.id === "general" ? {...tab, label:"General"} : tab) : SECTIONS} onChange={(s) => onSection?.(s)} />
        </div>
        {/* Guests saw disabled controls with no reason up front, which read as
            broken. Say what this page is before anything is greyed out. */}
        {guest && (
          <div className="ps-banner" role="note">Demo settings are read-only. Sign in to manage your own product.</div>
        )}
        <div id="ps-settings" role="tabpanel" aria-label={SECTIONS.find((s) => s.id === section)?.label}>
          {body()}
        </div>
      </main>
    </div>
  );
}

type Limits = { daily_investigations: number; per_case_budget: number; per_case_wall_min: number };

function GeneralSection({ limits, product, spent, budget, admin, why, onSaved, onGoCosts, onGoSources, onAddProduct,
  onDeleteProduct }: {
  limits: Limits; product: ProductRow | null; spent: number; budget: number; admin: boolean; why: string;
  onSaved: () => void; onGoCosts: () => void; onGoSources: () => void; onAddProduct: () => void;
  onDeleteProduct: (p: ProductRow) => void;
}) {
  return (
    <div className="ps-sections">
      <SerifHeadline as="h1" size="page">General &amp; limits</SerifHeadline>
      <p className="ps-note">{money(spent)} of {money(budget)} spent this month.{" "}
        <button type="button" className="ps-link" onClick={onGoCosts}>View cost breakdown →</button></p>
      <section className="ps-section" aria-labelledby="ps-limits">
        <h2 id="ps-limits">Daily investigation limits{admin ? "" : " · read-only"}</h2>
        {!admin && <span className="ps-muted">{why}</span>}
        <LimitsPanel limits={limits} onSaved={onSaved} admin={admin} />
      </section>
      <section className="ps-section" aria-labelledby="ps-product">
        <h2 id="ps-product">Product &amp; connected sources</h2>
        <div className="ps-card">
          <Field label="Name" value={product?.name ?? "—"} />
          <Field label="Google Play app" value={product?.package_name ?? "not connected"} />
          <Field label="GitHub repo" value={product?.github_repo ?? "not connected"} />
          <div className="ps-row">
            <Button variant="ghost" size="sm" onClick={onGoSources}>Manage sources</Button>
            {admin && <Button variant="ghost" size="sm" onClick={onAddProduct}>Add another product</Button>}
          </div>
        </div>
      </section>
      {product && <section className="ps-section ps-danger" aria-labelledby="ps-delete">
        <h2 id="ps-delete">Danger zone // Delete product</h2>
        <p className="ps-note">Deleting {product.name} removes its feedback and investigation history. This action cannot be undone.</p>
        <div className="ps-row">
          <Button variant="danger" size="sm" disabled={!admin} title={admin ? undefined : why}
            onClick={() => admin && onDeleteProduct(product)}>Delete {product.name}</Button>
          {!admin && <span className="ps-muted">{why}</span>}
        </div>
      </section>}
    </div>
  );
}

/** Which trackers a problem can be sent to. Set up on the server only. */
function TrackersPanel() {
  const { data, loading, error, reload } = useAsync(() => api.trackers(), []);
  const ENV: Record<string, string> = {
    github: "GITHUB_TOKEN", linear: "LINEAR_API_KEY + LINEAR_TEAM_ID",
    jira: "JIRA_BASE_URL, JIRA_EMAIL, JIRA_API_TOKEN, JIRA_PROJECT_KEY",
  };
  return (
    <div className="settings-trackers">
      {loading && !data && <span className="ps-muted">Checking…</span>}
      {error && !data && <span className="ps-muted">Couldn't check. <button type="button" className="ps-link" onClick={reload}>Retry</button></span>}
      {data?.trackers.map((t) => (
        <div key={t.id} className="ps-card">
          <span><i className={`ps-dot ${t.configured ? "is-healthy" : ""}`} aria-hidden
            style={{ display: "inline-block", marginRight: 8, background: t.configured ? undefined : "var(--el-line-strong)" }} />{t.label}</span>
          <span className="ps-muted" title={t.configured ? undefined : `Set ${ENV[t.id]} on the server`}>
            {!t.configured ? "Not set up on the server"
              : t.target ? <>Problems are filed into <b style={{ fontFamily: "var(--el-mono)" }}>{t.target}</b></>
              : t.id === "github" ? "Connected, but this product has no repo to file into"
              : "Connected — problems can be sent here"}</span>
        </div>
      ))}
    </div>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="ps-row" style={{ justifyContent: "space-between" }}>
      <span className="ps-muted">{label}</span>
      <span style={{ fontFamily: "var(--el-mono)", fontSize: 13, overflowWrap: "anywhere" }}>{value}</span>
    </div>
  );
}

function LimitsPanel({ limits, onSaved, admin }: { limits: Limits; onSaved: () => void; admin: boolean }) {
  const [state, setState] = useState(limits);
  const [saving, setSaving] = useState(false);
  useEffect(() => setState(limits), [limits]);
  const adjust = async (key: keyof Limits, delta: number, min: number, max: number) => {
    if (saving) return;
    const before = state;
    const next = Math.min(max, Math.max(min, +(state[key] + delta).toFixed(2)));
    if (next === state[key]) return;
    setSaving(true);
    setState({ ...state, [key]: next });
    const ok = await withToast(() => api.setLimits({ [key]: next }), { success: "Saved.", failure: "Couldn't save that limit" });
    setSaving(false);
    if (!ok) setState(before);
    else onSaved();
  };
  const fields: { key: keyof Limits; name: string; explain: string; fmt: (v: number) => string;
                  step: number; min: number; max: number }[] = [
    { key: "daily_investigations", name: "Investigations per day",
      explain: "Past this, new ones wait for tomorrow — nothing is dropped.", fmt: (v) => `${v} a day`, step: 1, min: 1, max: 50 },
    { key: "per_case_budget", name: "Budget per problem",
      explain: "A problem that reaches this stops and says it ran out of budget.", fmt: (v) => `$${v.toFixed(2)}`, step: 0.25, min: 0.25, max: 10 },
    { key: "per_case_wall_min", name: "Time per problem",
      explain: "EchoLens stops investigating when it reaches this time limit.", fmt: (v) => `${v} min`, step: 5, min: 5, max: 240 },
  ];
  return (
    <div className="ps-checks">
      {fields.map((f) => (
        <div key={f.key} className="ps-check" style={{ gap: 10 }}>
          <span className="ps-muted">{f.name}</span>
          <div className="ps-row" style={{ justifyContent: "space-between" }}>
            <strong style={{ fontSize: 28, fontWeight: 600, letterSpacing: "-1px" }}>{f.fmt(state[f.key])}</strong>
            {admin && (
              <span className="ps-row" style={{ gap: 6 }}>
                <Button variant="ghost" size="sm" disabled={saving || state[f.key]<=f.min} aria-label={`Decrease ${f.name}`} onClick={() => adjust(f.key, -f.step, f.min, f.max)}>−</Button>
                <Button variant="ghost" size="sm" disabled={saving || state[f.key]>=f.max} aria-label={`Increase ${f.name}`} onClick={() => adjust(f.key, f.step, f.min, f.max)}>+</Button>
              </span>
            )}
          </div>
          <div className="ps-meter" aria-hidden><span style={{width:(100 * (state[f.key]-f.min)/(f.max-f.min))+"%"}} /></div>
          <span className="ps-muted">{f.explain}</span>
        </div>
      ))}
    </div>
  );
}
