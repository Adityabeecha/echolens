import { ReactNode, FormEvent, lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import {
  CASE_VIEW_FILTERS, CaseRow, CaseViewParams, ConfirmedFix, TodayFocus, Incident, SavedView, SignalRow, SpikeCategory, ThemeCandidate,
  api, canReview, errorMessage, isGuest,
} from "../api";
import { toast, withToast } from "../components/Toast";
import { money, plural } from "../format";
import { useAsync, useDialog } from "../hooks";
import { SEVERITY } from "../status";
import { C, R, S, T } from "../theme";
import { Button, ErrorState, Skeleton } from "../ui";
import { Icon } from "../components/Icon";
import { DotChart } from "../components/charts/DotChart";
import { Dropdown, EmptyState, PillTabs, SerifHeadline, Stamp } from "../components/casefile";
import {
  CATEGORY_GROUPS, LEGACY_TABS, PROBLEM_TABS, ProblemSort, ProblemTab, SORTS, detailLine, headline,
  inTab, isWatching, needsDecision, sortRows, verdictOf,
} from "./cases/problems";
import {
  IncidentRow, MutedTopics, OverrideBody, SpikeRow, ThemeMenu, ThemeRow, strengthOf, typeLabel,
} from "./cases/SpikeRows";
import { DemoFinding } from "./DemoFinding";
import "./cases/cases.css";
import { EvidencePanel, FixPanel, RequestPanel } from "./cases/ProblemPanels";

const SpecModal = lazy(() => import("../components/SpecModal").then(m => ({default:m.SpecModal})));

interface Props {
  productName: string | null;
  productId?: number | null;
  params: Record<string, string>;
  setParams: (next: Record<string, string | null>) => void;
  onOpenCase: (id: number, status?: string) => void;
  onNewCase: () => void;
  onSignIn?: () => void;
  onOpenReplies: (id:number) => void;
  onGoPlan: (item?: string | number) => void;
  reloadKey: number;
  bumpReload: () => void;
}

const RANGES: { key: string; label: string; days: number | null }[] = [
  { key: "", label: "Any time", days: null },
  { key: "7", label: "Last 7 days", days: 7 },
  { key: "30", label: "Last 30 days", days: 30 },
  { key: "90", label: "Last 90 days", days: 90 },
];

const SEV_RANK: Record<string, number> = { strong: 3, medium: 2, weak: 1 };
const GROUP_KEYS = new Set<string>(CATEGORY_GROUPS.map((g) => g.id));

/** One untriaged item in New spikes: an incident, a lone spike, or a theme. */
type Item =
  | { kind: "incident"; key: string; z: number; category: SpikeCategory; incident: Incident }
  | { kind: "signal"; key: string; z: number; category: SpikeCategory; signal: SignalRow }
  | { kind: "theme"; key: string; z: number; category: SpikeCategory; theme: ThemeCandidate }
  | { kind: "request"; key: string; z: number; category: SpikeCategory; theme: ThemeCandidate };

/**
 * Problems — every problem, by verdict, and the new spikes waiting for a call.
 *
 * The visible verdict, filters and sorting live in the URL. The lead record
 * gets the daily breakdown without requesting a timeline for every card.
 */
export function Cases({
  productName, productId = null, params, setParams, onOpenCase, onNewCase, onOpenReplies, onGoPlan, onSignIn, reloadKey, bumpReload,
}: Props) {
  // Order matters to the render checks in scripts/: cases first, then themes.
  const view = useAsync(() => api.cases(), [reloadKey]);
  // A new product's first read: say so instead of an empty, "all clear" list.
  const sourceState = useAsync(() => api.sources(), [reloadKey]);
  const readingFirst = !!sourceState.data?.reading_first;
  const candidates = useAsync(() => api.feedCandidates(), [reloadKey]);
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<number | null>(null);
  const [runningNow, setRunningNow] = useState<number | null>(null);
  const [spec, setSpec] = useState<ThemeCandidate | null>(null);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [dismissing, setDismissing] = useState(false);
  const [reason, setReason] = useState("");
  // Local mirror of the search box: writing the URL on every keystroke hit
  // Safari's replaceState limit and blanked the screen mid-search.
  const [search, setSearch] = useState(params.q ?? "");
  useEffect(() => setSearch(params.q ?? ""), [params.q]);
  useEffect(() => {
    const t = setTimeout(() => { if ((params.q ?? "") !== search) setParams({ q: search || null }); }, 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  // Arriving from onboarding's "Review N spikes": bring New spikes into view once.
  const spikesRef = useRef<HTMLElement | null>(null);
  const scrolled = useRef(false);
  useEffect(() => {
    if (scrolled.current || params.signals !== "1" || !view.data) return;
    scrolled.current = true;
    requestAnimationFrame(() => spikesRef.current?.scrollIntoView({ block: "start" }));
  }, [params.signals, view.data]);

  const reviewer = canReview() && !isGuest();
  const legacy = LEGACY_TABS[params.tab ?? ""] ?? null;
  const tab: ProblemTab = PROBLEM_TABS.some((t) => t.id === params.tab) ? params.tab as ProblemTab : "all";
  const sort: ProblemSort = SORTS.some((s) => s.id === params.sort) ? params.sort as ProblemSort : "important";
  const sev = params.sev ?? "";
  const source = params.source ?? "";
  const range = params.range ?? "";
  const q = params.q ?? "";
  const intent = GROUP_KEYS.has(params.intent ?? "") ? params.intent as SpikeCategory : "";

  const all = view.data?.cases ?? [];
  const product = productName ?? view.data?.product ?? null;
  const open = all.filter((c) => c.status !== "dismissed");
  const dismissedCases = all.filter((c) => c.status === "dismissed");
  const sources = useMemo(() => Array.from(new Set(all.map((c) => c.source).filter(Boolean))).sort(), [all]);

  const rows = useMemo(() => {
    const days = RANGES.find((r) => r.key === range)?.days ?? null;
    const needle = q.trim().toLowerCase();
    const base = legacy ? all.filter((c) => legacy.statuses.includes(c.status)) : open.filter((c) => inTab(c, tab));
    return sortRows(base.filter((c) => {
      if (sev && c.severity !== sev) return false;
      if (source && c.source !== source) return false;
      if (days != null && (c.age_days == null || c.age_days > days)) return false;
      if (needle && !`${c.title} ${c.why} #${c.id ?? ""}`.toLowerCase().includes(needle)) return false;
      return true;
    }), sort);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, tab, legacy, sev, source, range, q, sort]);
  const leadId = rows[0]?.id ?? null;
  const lead = useAsync(async () => {
    if (leadId == null) return null;
    const timeline = await api.timeline(30, leadId);
    return { id:leadId, days:timeline.theme?.series };
  }, [leadId, productId, reloadKey]);
  const overview = useAsync(() => leadId == null ? Promise.resolve(null) : api.overview(leadId),
    [leadId, productId, reloadKey]);
  const monitor = tab === "watching" || tab === "fixed";
  const watches = useAsync(() => monitor ? api.fixwatch() : Promise.resolve(null), [monitor, productId, reloadKey]);
  const filtered = !!(sev || source || range || q);
  // Requests waiting under New spikes count toward the Requests tab: it said
  // "Requests 0" above two listed requests.
  const tabCount = (t: ProblemTab) => open.filter((c) => inTab(c, t)).length
    + (t === "requests" ? (candidates.data?.requests ?? []).length : 0);

  // ── New spikes ──
  const signals = view.data?.signals ?? [];
  const incidents = view.data?.incidents ?? [];
  const inIncident = new Set(incidents.flatMap((i) => i.members));
  const bySlug = new Map(signals.map((s) => [s.slug, s]));
  const live = signals.filter((s) => !s.dismissed);
  const lone = live.filter((s) => !inIncident.has(s.slug));
  const dismissedSpikes = signals.filter((s) => s.dismissed);
  const allThemes = candidates.data?.candidates ?? [];
  const themes = allThemes.filter((c) => !c.existing);
  const takenThemes = allThemes.filter((c) => c.existing);
  const requests = candidates.data?.requests ?? [];
  const items: Item[] = [
    ...incidents.map((incident) => ({ kind: "incident" as const, key: incident.lead, z: incident.z,
      category: incident.category ?? "bug", incident })),
    ...lone.map((signal) => ({ kind: "signal" as const, key: signal.slug, z: signal.z,
      category: signal.category ?? "bug", signal })),
    ...themes.map((theme) => ({ kind: "theme" as const, key: theme.slug, z: -1,
      category: theme.category ?? "bug", theme })),
    ...(tab === "requests" && !legacy ? [] : requests).map((theme) => ({ kind: "request" as const, key: theme.slug, z: -2,
      category: "feature_request" as const, theme })),
  ];
  const rank = (i: Item) => i.kind === "incident" ? SEV_RANK[strengthOf(i.incident)]
    : i.kind === "signal" ? SEV_RANK[strengthOf(i.signal)] : 0;
  items.sort((a, b) => rank(b) - rank(a) || b.z - a.z);
  // Spikes, not groups: onboarding said "found 2 spikes" and this page said
  // "1 new spike" for the same two, grouped into one incident.
  const spikeCount = incidents.reduce((n, i) => n + Math.max(1, i.members?.length ?? 1), 0) + lone.length;
  const selectable = incidents.length + lone.length + themes.length;
  const groups = CATEGORY_GROUPS.filter((g) => !intent || g.id === intent)
    .map((g) => ({ ...g, items: items.filter((i) => i.category === g.id) }))
    .filter((g) => g.items.length > 0);

  // ── selection & actions ──
  const selectedSlugs = Object.keys(selected);
  const selectedCount = selectedSlugs.length;
  const themeSlugs = new Set(themes.map((t) => t.slug));
  const spikeSelection = selectedSlugs.filter((s) => !themeSlugs.has(s));
  // An incident is picked by its lead; merging or dismissing it covers every member.
  const expand = (slugs: string[]) => slugs.flatMap((s) => incidents.find((i) => i.lead === s)?.members ?? [s]);
  const toggle = (slug: string, statement: string) => setSelected((cur) => {
    const next = { ...cur };
    if (next[slug]) delete next[slug]; else next[slug] = statement;
    return next;
  });

  const lookInto = async (picks: Record<string, string>) => {
    const slugs = Object.keys(picks);
    if (slugs.length === 0) return;
    setBusy(slugs.length === 1 ? slugs[0] : "queue");
    const result = await withToast(() => api.queueThemes(slugs, picks), {
      success: (r) => r.summary || `${slugs.length} queued.`,
      failure: "Couldn't start looking into those",
    });
    setBusy(null);
    if (result) {
      setSelected({});
      bumpReload();
      if (params.tab) setParams({ tab: null });
    }
  };
  const merge = async () => {
    setBusy("merge");
    const result = await withToast(() => api.mergeSpikes(expand(spikeSelection)), {
      success: (r) => r.summary, failure: "Couldn't merge those",
    });
    setBusy(null);
    if (result) { setSelected({}); bumpReload(); }
  };
  const dismiss = async (e: FormEvent) => {
    e.preventDefault();
    if (!reason.trim()) return;
    setBusy("dismiss");
    const result = await withToast(() => api.dismissSpikes(expand(spikeSelection), reason.trim()), {
      success: (r) => r.summary, failure: "Couldn't dismiss those",
    });
    setBusy(null);
    if (result) { setSelected({}); setDismissing(false); setReason(""); bumpReload(); }
  };
  const run = async <R,>(label: string, fn: () => Promise<R>, success: string | ((r: R) => string)) => {
    setBusy(label);
    await withToast(fn, { success, failure: `${label} didn't work` });
    setBusy(null);
    bumpReload();
  };
  // "Pick for me" used to start investigations straight away, with no word on
  // why one spike beat another. It now shows the picks and reasons first.
  const [picks, setPicks] = useState<PickDecision[] | null>(null);
  const previewPicks = async () => {
    setBusy("Preview");
    try { setPicks((await api.triage(false)).decisions ?? []); }
    catch { toast.fail("EchoLens couldn't pick just now. Try again in a moment, or tick spikes yourself.", previewPicks); }
    finally { setBusy(null); }
  };
  const titleOf = (slug: string) => view.data?.signals.find((x) => x.slug === slug)?.title ?? slug;
  // "Investigate now anyway": one deferred item, past today's limit.
  const runNow = async (row: CaseRow) => {
    if (row.queue_id == null) return;
    setRunningNow(row.queue_id);
    const result = await withToast(() => api.runQueuedNow(row.queue_id!), {
      success: "Started now, outside today's limit.", failure: "Couldn't start that one",
    });
    setRunningNow(null);
    bumpReload();
    if (result?.investigation_id) onOpenCase(result.investigation_id, "running");
  };
  const cancelQueued = async (row: CaseRow) => {
    if (row.queue_id == null) return;
    setCancelling(row.queue_id);
    await withToast(() => api.cancelQueued(row.queue_id!), {
      success: "Taken off the list.", failure: "Couldn't cancel that",
    });
    setCancelling(null);
    bumpReload();
  };
  const editTheme = async (body: OverrideBody, success: string) => {
    await withToast(() => api.setThemeOverride(body), { success, failure: "Couldn't save that change" });
    candidates.reload();
    view.reload();
  };

  const decide = open.filter(needsDecision).length;
  const fixed = open.filter((c) => verdictOf(c) === "fixWorked").length;
  const titles: Record<ProblemTab, string> = {
    all: open.length ? `${open.length} ${plural(open.length, "problem")} · ${decide} awaiting a decision` : headline(decide, spikeCount, 0),
    confirmed: `${tabCount("confirmed")} confirmed · corroborated findings`,
    hunches: `${tabCount("hunches")} early hunches · awaiting proof`,
    requests: `${tabCount("requests")} feature requests`,
    watching: `${tabCount("watching")} under watch`,
    fixed: `${fixed} verified ${plural(fixed, "fix", "fixes")}`,
  };
  const matchingRequests = tab === "requests" && !legacy && !sev && !source && !range
    ? requests.filter(t => t.statement.toLowerCase().includes(q.trim().toLowerCase())) : [];
  const firstDay = !!view.data && all.length === 0 && !filtered && !legacy && tab === "all" && spikeCount > 0;

  const maxRequests = Math.max(1, ...requests.map(t => t.count));
  const renderRecord = (r: CaseRow) => {
    if (legacy || r.id == null) return row(r);
    const id = r.id;
    const onOpen = () => onOpenCase(id, r.status);
    const days = lead.data?.id === id ? lead.data.days : undefined;
    if (monitor) return <FixPanel key={id} row={r} days={days} onOpen={onOpen} onReplies={() => onOpenReplies(id)}
      fix={overview.data?.confirmed_fixes?.find(f => f.investigation_id === id)}
      watch={watches.data?.watches.find(w => w.investigation_id === id)} />;
    if (tab === "confirmed" || tab === "hunches") return <EvidencePanel key={id} row={r}
      daily={days?.map(d => d.negative)} onOpen={onOpen} onPlan={() => onGoPlan(id)}
      metrics={overview.data?.focus?.investigation_id === id ? overview.data.focus : undefined} />;
    return row(r);
  };

  const row = (r: CaseRow) => (
    <ListRowWithExtra key={r.id != null ? `c-${r.id}` : `q-${r.queue_id}`} row={r} reviewer={reviewer}
      daily={lead.data?.id === r.id ? lead.data?.days?.map(d => d.negative) : undefined}
      metrics={overview.data?.focus?.investigation_id === r.id ? overview.data?.focus : undefined}
      fix={overview.data?.confirmed_fixes?.find(f => f.investigation_id === r.id)}
      busy={(r.queue_id != null && cancelling === r.queue_id) || runningNow === r.queue_id}
      onOpen={() => r.id != null && onOpenCase(r.id, r.status)}
      onCancel={() => cancelQueued(r)} onRunNow={() => runNow(r)} />
  );

  if (isGuest() && params.example === "1" && productId != null) {
    return <div className="pr-screen" key="sample">
      <main className="pr-main">
        <Button size="sm" variant="ghost" onClick={() => setParams({example:null})}>← Back to problems</Button>
        <DemoFinding productId={productId} guided onOpen={onOpenCase} onSignIn={onSignIn} />
      </main>
    </div>;
  }

  return (
    <div className="pr-screen" aria-busy={view.loading}>
      <main className="pr-main">
        <header className="pr-head">
          <SerifHeadline as="h1" size="page">
            {view.data ? legacy?.label ?? titles[tab] : "Problems"}
          </SerifHeadline>
          <div className="pr-head__meta">
            {!firstDay && <button type="button" className="pr-tools-toggle" aria-label="Search, sort and saved views" aria-expanded={toolsOpen} aria-controls="pr-tools" onClick={() => setToolsOpen(v => !v)}><Icon name="search" size={16}/></button>}
            {isGuest() && !firstDay && <Button variant="ghost" size="sm" onClick={() => setParams({example:"1"})}>Example case</Button>}
            {reviewer && <Button variant="ghost" size="sm" icon="plus" onClick={onNewCase}>New investigation</Button>}
            {!firstDay && <Button variant="ghost" size="sm" aria-haspopup="dialog" onClick={() => setMoreOpen(true)}>Filters {filtered ? "●" : "▾"}</Button>}
          </div>
        </header>

        {/* A product's first days: no problem exists yet, only spikes. Six tabs
            reading 0, filters with nothing to filter and a "No problems yet" box
            pushed the spikes — the only content — below the fold. */}
        {!firstDay && <>
        {/* tabs, source, search, sort — every value is in the URL */}
        <div className="problem-tools">
            <PillTabs label="Problems by verdict" panelId="pr-problems" value={legacy ? "all" : tab}
              tabs={PROBLEM_TABS.map((t) => ({ id: t.id, label: view.data
                ? `${t.label} · ${tabCount(t.id)}` : t.label }))}
              onChange={(t) => setParams({ tab: t === "all" ? null : t })} />
          <div id="pr-tools" className={"pr-toolbar" + (toolsOpen ? " is-open" : "")}>
            <Dropdown label="Sort" value={sort}
              options={SORTS.map((s) => ({ value: s.id, label: s.label }))}
              onChange={(v) => setParams({ sort: v === "important" ? null : v })} />
            <span className="pr-period">Timeframe · {RANGES.find(r => r.key === range)?.label} {source && " · " + typeLabel(source)} {sev && " · " + sev}</span>
            <input className="pr-search" type="search" value={search} onChange={(e) => setSearch(e.target.value)}
              placeholder="Search problems…" aria-label="Search problems" />
            <span className="pr-toolbar__spacer" />
            <SavedViewsBar key={productId ?? "none"} productId={productId} params={{ ...params, q: search }}
              onApply={(next) => { setSearch(next.q ?? ""); setParams(next); }} />
          </div>
          {filtered && <div className="pr-filter-summary">
            <span>{rows.length + matchingRequests.length} results · {[q && "“" + q + "”",sev,source && typeLabel(source),range && "Last " + range + " days"].filter(Boolean).join(" / ")}</span>
            <button type="button" onClick={() => { setSearch(""); setParams({sev:null,source:null,range:null,q:null}); }}>Clear filters ×</button>
          </div>}
          {moreOpen && <ProblemFilters sources={sources} initial={{sev,source,range}} onClose={() => setMoreOpen(false)}
            onApply={(filters) => { setParams(filters); setMoreOpen(false); }} />}
          {legacy && (
            <span className="pr-chip">Showing: {legacy.label}
              <button type="button" onClick={() => setParams({ tab: null })}>Show all</button></span>
          )}
        </div>

        <section id="pr-problems" role="tabpanel" aria-label="Problems" className="pr-section">
          {view.error ? (
            <ErrorState onRetry={view.reload} />
          ) : view.loading && !view.data ? (
            <Skeleton rows={4} />
          ) : rows.length === 0 && !matchingRequests.length ? (
            <EmptyState title={filtered ? "Nothing matches those filters." : emptyTitle(tab, product)}
              action={filtered ? (
                <Button onClick={() => { setSearch(""); setParams({ sev: null, source: null, range: null, q: null }); }}>
                  Clear filters</Button>
              ) : tab === "requests" && requests.length > 0 ? (
                <Button onClick={() => spikesRef.current?.scrollIntoView({ block: "start" })}>See the requests</Button>
              ) : spikeCount > 0 ? (
                <Button onClick={() => spikesRef.current?.scrollIntoView({ block: "start" })}>See the new spikes</Button>
              ) : undefined}>
              {filtered ? "Widen the filters, or clear them to see every problem."
                : tab === "requests" && requests.length > 0
                  ? `${requests.length} ${plural(requests.length, "request")} from your reviews ${requests.length === 1 ? "is" : "are"} waiting under New spikes. Investigate one to turn it into a problem.`
                  : emptyBody(tab, spikeCount)}
            </EmptyState>
          ) : (
            <div className="pr-list" data-view={tab}>
              {rows.map(renderRecord)}
              {matchingRequests.map((t, i) => <RequestPanel key={t.slug} request={t} index={i} maxCount={maxRequests}
                onPlan={() => onGoPlan(t.slug)} onSpec={() => setSpec(t)} />)}
            </div>
          )}
          {!legacy && tab === "all" && rows.length > 0 && <footer className="pr-total">
            <span>{rows.length} {plural(rows.length, "problem")} shown · {rows.filter(needsDecision).length} awaiting a decision</span>
            <Button onClick={() => onGoPlan()}>Open fix plan &amp; export options →</Button>
          </footer>}
          {!legacy && tab === "all" && dismissedCases.length > 0 && (
            <details className="pr-disclosure" style={{ marginTop: S[3] }}>
              <summary>{dismissedCases.length} dismissed {plural(dismissedCases.length, "problem")}</summary>
              <div className="pr-list">{dismissedCases.map(row)}</div>
            </details>
          )}
        </section>
        </>}

        {spec && <Suspense fallback={<p role="status">Opening the request…</p>}><SpecModal slug={spec.slug} title={spec.statement} onClose={() => setSpec(null)} /></Suspense>}

        {/* Keep the investigation queue available without duplicating requests in their own tab. */}
        {(tab === "all" || !!legacy || items.length > 0 || !!candidates.error || selectedCount > 0) && <section ref={spikesRef} className="pr-section" aria-labelledby="pr-spikes-title" style={{ scrollMarginTop: 16 }}>
          <div className="pr-section__head">
            <SerifHeadline as="h2" size="section" id="pr-spikes-title">New spikes</SerifHeadline>
            <span style={{ fontSize: T.sm, color: C.muted }}>{items.length} waiting</span>
            <span className="pr-head__spacer" />
            <Dropdown label="Kind of spike" align="end" value={intent || ""}
              options={[{ value: "", label: "Every kind" }, ...CATEGORY_GROUPS.map((g) => ({ value: g.id as string, label: g.label }))]}
              onChange={(v) => setParams({ intent: v || null })} />
            {reviewer && (
              <>
                <Button variant="ghost" size="sm" loading={busy === "Scan"}
                  disabled={!!busy || readingFirst}
                  title={readingFirst ? "Available once the first reviews have been read" : "Look for new spikes in the latest reviews and issues"}
                  onClick={() => run("Scan", () => api.scan(), (r) => r.reading_first && r.message
                    ? r.message : "Scan finished — anything new is listed below.")}>
                  Scan now</Button>
                <Button variant="ghost" size="sm" disabled={!!busy || readingFirst} loading={busy === "Preview"}
                  title="See which spikes EchoLens would look into, and why, before anything starts"
                  onClick={previewPicks}>
                  Pick for me</Button>
              </>
            )}
          </div>
          {picks && (
            <PickPreview picks={picks} titleOf={titleOf} onCancel={() => setPicks(null)}
              onStart={() => { setPicks(null); void run("Triage", () => api.triage(true),
                (r) => r.summary || "Started — the picked spikes are being looked into."); }} />
          )}
          <p className="pr-section__note">
            Things EchoLens noticed but hasn't looked into. Tick what's worth it and look into them together —
            they run one at a time, inside today's limit.
          </p>
          {readingFirst && (
            <EmptyState title="Still reading your first reviews.">
              Spikes are found by comparing what people say over time, so there is nothing to compare until the first
              read finishes — usually a minute or two. This list fills in on its own.
            </EmptyState>
          )}

          {groups.length === 0 && takenThemes.length === 0 && dismissedSpikes.length === 0 && (
            <EmptyState title="No new spikes.">
              Everything EchoLens noticed is already a problem, being looked into, or dismissed. Scan to look again.
            </EmptyState>
          )}

          {groups.map((g) => (
            <div key={g.id} className="pr-group" role="group" aria-label={g.label}>
              <h3 className="pr-group__title" title={g.empty}>{g.label} <span>{g.items.length}</span></h3>
              {g.items.map((i) => {
                if (i.kind === "incident") {
                  const inc = i.incident;
                  return <IncidentRow key={i.key} incident={inc}
                    members={inc.members.map((m) => bySlug.get(m)).filter((m): m is SignalRow => !!m)}
                    selected={!!selected[inc.lead]} onToggle={() => toggle(inc.lead, inc.title)}
                    busy={busy === inc.lead}
                    onLook={reviewer ? () => lookInto({ [inc.lead]: inc.title }) : undefined} />;
                }
                if (i.kind === "signal") {
                  const s = i.signal;
                  return <SpikeRow key={i.key} signal={s} selected={!!selected[s.slug]}
                    onToggle={() => toggle(s.slug, s.title)} busy={busy === s.slug}
                    onLook={reviewer ? () => lookInto({ [s.slug]: s.title }) : undefined} />;
                }
                const t = i.theme;
                if (i.kind === "request") {
                  return <ThemeRow key={i.key} theme={t} request
                    menu={reviewer ? <ThemeMenu theme={t} others={requests} onEdit={editTheme} /> : undefined} />;
                }
                return <ThemeRow key={i.key} theme={t} selected={!!selected[t.slug]}
                  onToggle={() => toggle(t.slug, t.statement)} busy={busy === t.slug}
                  onLook={reviewer ? () => lookInto({ [t.slug]: t.statement }) : undefined}
                  menu={reviewer ? <ThemeMenu theme={t} others={allThemes} onEdit={editTheme} /> : undefined} />;
              })}
            </div>
          ))}

          {takenThemes.length > 0 && (
            <p className="pr-section__note" style={{ marginTop: S[3] }}>
              {takenThemes.length} more {plural(takenThemes.length, "complaint is", "complaints are")} already
              being looked into — {takenThemes.length === 1 ? "it is" : "they are"} in the problems above.
            </p>
          )}
          {(candidates.data?.muted ?? 0) > 0 && (
            <MutedTopics count={candidates.data?.muted ?? 0} reviewer={reviewer}
              load={async () => (await api.themeOverrides()).overrides}
              onUnmute={(slug) => editTheme({ slug, action: "unmute" }, "Unmuted — it shows again.")} />
          )}
          {dismissedSpikes.length > 0 && (
            <details className="pr-disclosure">
              <summary>{dismissedSpikes.length} dismissed {plural(dismissedSpikes.length, "spike")}</summary>
              <div className="pr-dismissed">
                {dismissedSpikes.map((s) => (
                  <div key={s.slug} className="pr-dismissed__row">
                    <span className="pr-dismissed__title">{s.title}</span>
                    <span className="pr-dismissed__why" title={s.dismissed_reason ?? undefined}>
                      {s.dismissed_why ?? s.dismissed_reason ?? "Dismissed"}
                    </span>
                  </div>
                ))}
              </div>
            </details>
          )}
        </section>}

        {/* one decision for any number of picks */}
        {reviewer && selectedCount > 0 && (
          <div className="pr-batch" role="group" aria-label="Selected spikes">
            <span className="pr-batch__count" role="status" aria-live="polite">
              <strong>{selectedCount}</strong> selected
            </span>
            <span className="pr-batch__note">
              {view.data?.daily_limit != null
                ? `Up to ${view.data.daily_limit} a day — the rest wait for tomorrow`
                : "Runs one at a time, inside today's limit"}
            </span>
            <span className="pr-batch__spacer" />
            <Button variant="quiet" size="sm" onClick={() => { setSelected({}); setDismissing(false); }}>Clear</Button>
            <Button size="sm" disabled={!!busy || spikeSelection.length === 0}
              title={spikeSelection.length === 0 ? "Recurring complaints are muted from their ⋯ menu instead" : undefined}
              onClick={() => setDismissing((d) => !d)} aria-expanded={dismissing}>Dismiss…</Button>
            <Button size="sm" disabled={!!busy || spikeSelection.length < 2} loading={busy === "merge"}
              title={spikeSelection.length < 2 ? "Pick two or more spikes to merge" : undefined}
              onClick={merge}>Merge into one problem</Button>
            <Button variant="primary" size="sm" loading={busy === "queue"} disabled={!!busy}
              onClick={() => lookInto(selected)}>Look into {selectedCount === 1 ? "it" : "these"}</Button>
            {dismissing && (
              <form onSubmit={dismiss}>
                <input className="pr-input" value={reason} onChange={(e) => setReason(e.target.value)} autoFocus
                  maxLength={300} placeholder="Why? e.g. a known issue we already track"
                  aria-label="Reason for dismissing" />
                <Button type="submit" variant="primary" size="sm" disabled={!reason.trim()} loading={busy === "dismiss"}>
                  Dismiss {spikeSelection.length} {plural(spikeSelection.length, "spike")}
                </Button>
              </form>
            )}
          </div>
        )}
      </main>
    </div>
  );
}

/** A problem row, plus the one line of actions a queued row needs. */
function ListRowWithExtra({ row, daily, metrics, fix, reviewer, busy, onOpen, onCancel, onRunNow }: {
  daily?: number[]; metrics?: TodayFocus | null; fix?: ConfirmedFix;
  row: CaseRow; reviewer: boolean; busy: boolean; onOpen: () => void; onCancel: () => void; onRunNow: () => void;
}) {
  const est = row.estimate;
  const variant = verdictOf(row);
  const status = isWatching(row) ? "Inspect watch" : variant === "fixWorked" ? "View resolution" :
    variant === "hunch" ? "Investigate" : variant === "live" ? "Watch live" : "See proof";
  const confidence = row.confidence == null ? null : Math.round(row.confidence * 100);
  const trend = daily?.some(n => n > 0) ? daily : row.spark;
  const drag = variant === "confirmed" && !isWatching(row) ? metrics?.rating_drag : null;
  const share = metrics?.one_star_share?.pct;
  const quoted = variant === "confirmed" && !isWatching(row) && metrics?.quote?.text;
  const after = fix?.post_rate;
  const before = fix?.baseline_rate;
  const verified = variant === "fixWorked" && after != null && before != null;
  const mark = isWatching(row) ? "Watching" : variant === "fixWorked" ? "Verified resolution" : row.severity;
  const note = verified ? "Complaints fell from " + before.toFixed(2) + " to " + after.toFixed(2) + " per day" +
    (fix?.fixed_in_version ? " after " + fix.fixed_in_version : "") : quoted ? "“" + quoted + "”" : detailLine(row);
  return (
    <>
      <button type="button" className={"problem-record is-" + variant} data-case-id={row.id ?? undefined} onClick={onOpen} disabled={row.id == null}>
        <span className="record-meta">
          <Stamp variant={variant} compact detail={confidence != null ? `${confidence}%` : undefined} />
          <span>{[mark, typeLabel(row.source)].filter(Boolean).join(" · ")}</span>
        </span>
        <span className="record-body">
          <span className="record-index"><Icon name={variant === "fixWorked" ? "check" : variant === "request" ? "comment" : "warning"} size={24}/>
            [ {String(row.id ?? row.queue_id ?? 0).padStart(2, "0")} ]</span>
          <strong>{row.title}</strong>
          {verified ? <span className="record-recovery">↓ {after.toFixed(2)} / day</span>
            : trend?.length ? <DotChart compact label={trend === daily ? "Matching complaints per day" : "Weekly complaints"} values={trend} />
            : <span className="record-signal" aria-hidden />}
        </span>
        <span className="record-foot">
          {drag != null && drag > 0 && <span className="record-impact">−{drag.toFixed(2)}★ impact</span>}
          {share != null && variant !== "fixWorked" && <span>{share}% of 1★</span>}
          {row.trust && <span>{row.trust.evidence_count} {plural(row.trust.evidence_count, "exhibit")} · {row.trust.distinct_sources} {plural(row.trust.distinct_sources, "source")}</span>}
          {confidence != null && <meter min={0} max={100} value={confidence} aria-label="Confidence" />}
          {row.id != null && <b>[ {status} → ]</b>}
        </span>
        {note && <span className="record-note">{note}</span>}
      </button>
      {row.status === "queued" && reviewer && (
        <div className="pr-extra">
          {row.deferred && est && (
            <span className="pr-extra__est" title="An estimate, not a quote — real cost depends on how much proof it needs.">
              {est.basis === "median" ? `about ${money(est.usd)}` : `up to ${money(est.usd)}`}
            </span>
          )}
          {row.deferred && (
            <Button size="sm" variant="ghost" loading={busy} onClick={onRunNow}>Look into it now anyway</Button>
          )}
          <Button size="sm" variant="quiet" disabled={busy} onClick={onCancel}>Cancel</Button>
        </div>
      )}
    </>
  );
}

function emptyTitle(tab: ProblemTab, product: string | null): string {
  const name = product ?? "this product";
  switch (tab) {
    case "confirmed": return "Nothing is confirmed yet.";
    case "hunches": return "No hunches waiting.";
    case "requests": return "No requests turned into problems.";
    case "watching": return "No fix is being watched.";
    case "fixed": return "No confirmed fixes yet.";
    default: return `No problems yet for ${name}.`;
  }
}

function emptyBody(tab: ProblemTab, spikes: number): string {
  switch (tab) {
    case "confirmed": return "A problem is confirmed once two independent kinds of source agree on the cause.";
    case "hunches": return "Hunches are problems with only one kind of proof so far. None are waiting.";
    case "requests": return "What users ask for is listed under New spikes → Requests.";
    case "watching": return "After you send a problem to GitHub and the fix ships, EchoLens watches the reviews here.";
    case "fixed": return "A fix lands here when the reviews show the complaints stopped.";
    default: return spikes > 0
      ? `EchoLens noticed ${spikes} new ${plural(spikes, "spike")}. Pick what's worth looking into below.`
      : "Problems start from a spike EchoLens notices, a recurring complaint, or one you open yourself.";
  }
}

/** Personal filter presets. Applying one clears every filter it did not save. */
export function SavedViewsBar({ productId, params, onApply }: {
  productId: number | null;
  params: Record<string, string>;
  onApply: (params: Record<string, string | null>) => void;
}) {
  const views = useAsync(() => api.savedViews(productId), [productId]);
  const [editing, setEditing] = useState<SavedView | null | undefined>(undefined);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  if (productId == null) return null;
  const guest = isGuest(), canManage = guest || canReview();
  const rows = views.data?.views ?? [];
  const current: CaseViewParams = {};
  for (const key of CASE_VIEW_FILTERS) if (params[key]) current[key] = params[key];
  const begin = (view: SavedView | null) => {
    setEditing(view); setName(view?.name ?? ""); setError(null);
  };
  const mutate = async (operation: () => Promise<unknown>) => {
    setBusy(true); setError(null);
    try {
      await operation();
      if (!alive.current) return;
      setEditing(undefined);
      views.reload();
    } catch (e) {
      if (alive.current) setError(errorMessage(e));
    } finally {
      if (alive.current) setBusy(false);
    }
  };
  return (
    <div className="el-ui-forms-saved-views" aria-label="Saved views" style={{ display: "flex", flexDirection: "column", gap: S[2], minWidth: 0 }}>
      <div style={{ display: "flex", alignItems: "center", gap: S[2], flexWrap: "wrap" }}>
        {rows.map((view) => {
          const active = CASE_VIEW_FILTERS.every(k => (view.params[k] ?? "") === (current[k] ?? ""));
          return (
            <div key={view.id} style={{ display: "inline-flex", alignItems: "center", borderRadius: R.pill,
              border: `1px solid ${active ? C.ink : C.line}`, background: active ? C.soft : C.paper }}>
              <button className="el-btn el-btn--sm" aria-pressed={active} title={view.name}
                disabled={busy} onClick={() => onApply(Object.fromEntries(
                  CASE_VIEW_FILTERS.map(k => [k, view.params[k] || null])))}
                style={{ color: C.ink, padding: `${S[1]} ${S[3]}`, maxWidth: 180 }}>
                <span className="el-truncate">{view.name}</span>
              </button>
              {canManage && <>
                <button className="el-btn el-btn--sm" aria-label={`Rename ${view.name}`} disabled={busy}
                  onClick={() => begin(view)} style={{ color: C.muted, fontSize: T.micro }}>Rename</button>
                <button className="el-btn el-btn--sm" aria-label={`Delete ${view.name}`} disabled={busy}
                  onClick={() => mutate(() => api.deleteSavedView(view.id, productId))} style={{ color: C.muted }}>
                  <Icon name="close" size={12} />
                </button>
              </>}
            </div>
          );
        })}
        {canManage && <button className="el-btn el-btn--ghost el-btn--sm" onClick={() => begin(null)}
          disabled={busy || views.loading || !!views.error || rows.length >= 20}
          title={rows.length >= 20 ? "You can save up to 20 views per product" : "Save these filters as a view"}>
          Save view
        </button>}
        <span style={{ fontSize: T.xs, color: C.muted }}>
          {guest ? "Saved on this browser" : !canManage ? "Reviewer access required to save views" :
            `${rows.length} saved ${plural(rows.length, "view")}`}
        </span>
      </div>
      {editing !== undefined && <ProblemModal title={editing ? "Rename view" : "Save filtered view"}
        busy={busy} onClose={() => { setEditing(undefined); setError(null); }}>
        <p>{Object.entries(editing?.params ?? current).map(([key,value]) => key + " · " + value).join(" / ") || "All problems"}</p>
        <form onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim() || busy) return;
        return mutate(() => editing
          ? api.updateSavedView(editing.id, name, editing.params, productId)
          : api.createSavedView(name, current, productId));
      }} style={{ display: "flex", alignItems: "center", gap: S[2], flexWrap: "wrap" }}>
        <input aria-label="View name" placeholder="Name this view" value={name} maxLength={80} required autoFocus
          disabled={busy} onChange={(e) => setName(e.target.value)} className="pr-input" style={{ width: 220 }} />
        <button className="el-btn el-btn--primary el-btn--sm" type="submit" disabled={busy || !name.trim()}>
          {busy ? "Saving..." : editing ? "Rename view" : "Save"}
        </button>
        <button className="el-btn el-btn--ghost el-btn--sm" type="button" disabled={busy}
          onClick={() => { setEditing(undefined); setError(null); }}>Cancel</button>
      </form>
      {error && <p role="alert">{error}</p>}
      </ProblemModal>}
      {views.error && <div role="alert" style={{ fontSize: T.sm, color: C.ink }}>
        Couldn't load saved views. <button className="el-btn el-btn--sm" onClick={views.reload}>Retry</button>
      </div>}
      {error && editing === undefined && <div role="alert" style={{ fontSize: T.sm, color: C.ink }}>{error}</div>}
    </div>
  );
}


type PickDecision = { anomaly: string; decision: "investigate" | "ignore" | "merge"; reason: string;
                      budget_tier: string | null; merge_into: string | null };

/** What "Pick for me" would do, and why, before it spends anything. */
function PickPreview({ picks, titleOf, onStart, onCancel }: {
  picks: PickDecision[]; titleOf: (slug: string) => string; onStart: () => void; onCancel: () => void;
}) {
  const ref = useDialog(onCancel);
  const go = picks.filter((p) => p.decision === "investigate");
  const rest = picks.filter((p) => p.decision !== "investigate");
  return (
    <div className="el-overlay-scrim" onClick={onCancel}
      style={{ position: "fixed", inset: 0, background: "var(--el-scrim)", zIndex: 60,
        display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby="pick-title" className="el-overlay-panel"
        onClick={(e) => e.stopPropagation()}
        style={{ background: "var(--el-bg)", borderRadius: 16, padding: 24, maxWidth: 560, width: "100%",
          maxHeight: "80vh", overflow: "auto", boxShadow: "var(--el-shadow-lg, 0 20px 60px rgba(0,0,0,.25))" }}>
        <SerifHeadline as="h2" size="section" id="pick-title">
          {go.length ? `EchoLens would look into ${go.length === 1 ? "this one" : `these ${go.length}`}.`
            : "Nothing here is worth an investigation yet."}
        </SerifHeadline>
        {go.length > 0 && <ul style={{ margin: "14px 0", paddingLeft: 18, display: "grid", gap: 10 }}>
          {go.map((p) => <li key={p.anomaly}><strong>{titleOf(p.anomaly)}</strong>
            <div style={{ fontSize: 13, color: "var(--el-muted)" }}>{p.reason}</div></li>)}
        </ul>}
        {rest.length > 0 && <details style={{ margin: "10px 0", fontSize: 13 }}>
          <summary style={{ cursor: "pointer" }}>{rest.length} skipped — why</summary>
          <ul style={{ paddingLeft: 18, display: "grid", gap: 8, marginTop: 8 }}>
            {rest.map((p) => <li key={p.anomaly}><strong>{titleOf(p.anomaly)}</strong> — {p.decision === "merge"
              ? `same problem as “${titleOf(p.merge_into ?? "")}”` : p.reason}</li>)}
          </ul>
        </details>}
        <p style={{ fontSize: 13, color: "var(--el-muted)" }}>
          Each one runs in the background, inside today's limit, and costs a few cents at most.
        </p>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 12 }}>
          <Button variant="ghost" onClick={onCancel}>{go.length ? "Not now" : "Close"}</Button>
          {go.length > 0 && <Button variant="primary" onClick={onStart}>
            Look into {go.length === 1 ? "it" : `these ${go.length}`}</Button>}
        </div>
      </div>
    </div>
  );
}

function ProblemModal({ title, children, onClose, busy = false, side = false }: {
  title:string; children:ReactNode; onClose:()=>void; busy?:boolean; side?:boolean;
}) {
  const ref = useDialog(onClose, true, !busy);
  return <div className={"problem-shade" + (side ? " is-side" : "")}
    onClick={e => { if (!busy && e.target === e.currentTarget) onClose(); }}>
    <div className="problem-modal" role="dialog" aria-modal="true" aria-label={title} ref={ref}>
      <header><h2>{title}</h2><button type="button" className="el-btn" disabled={busy} aria-label="Close" onClick={onClose}>×</button></header>
      {children}
    </div>
  </div>
}

type FilterSet = { sev:string; range:string; source:string };
function ProblemFilters({ initial, sources, onApply, onClose }: {
  initial:FilterSet; sources:string[]; onApply:(filters:Record<keyof FilterSet,string|null>)=>void; onClose:()=>void;
}) {
  const [draft, setDraft] = useState(initial);
  return <ProblemModal title="Filter problems" side onClose={onClose}>
    <form onSubmit={e => { e.preventDefault(); onApply({sev:draft.sev || null, range:draft.range || null, source:draft.source || null}); }}>
      <label>Severity<select value={draft.sev} onChange={e => setDraft({...draft, sev:e.target.value})}>
        <option value="">Any severity</option>
        {Object.entries(SEVERITY).map(([k,m]) => <option value={k} key={k}>{m.label}</option>)}
      </select></label>
      <label>Data source<select value={draft.source} onChange={e => setDraft({...draft, source:e.target.value})}>
        <option value="">Any source</option>
        {sources.map(s => <option key={s} value={s}>{typeLabel(s)}</option>)}
      </select></label>
      <label>Time range<select value={draft.range} onChange={e => setDraft({...draft, range:e.target.value})}>
        {RANGES.map(r => <option key={r.key} value={r.key}>{r.label}</option>)}
      </select></label>
      <footer><Button type="button" onClick={() => setDraft({sev:"",source:"",range:""})}>Reset</Button>
        <Button variant="primary" type="submit">Apply filters →</Button></footer>
    </form>
  </ProblemModal>
}
