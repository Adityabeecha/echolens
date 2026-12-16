import { lazy, Suspense, useEffect, useState } from "react";
import { CaseRow, RequestPlanItem, api, canReview, getActiveProduct, isAdmin, isGuest } from "../api";
import { EmptyState, ListRow, SerifHeadline, stampFor } from "../components/casefile";
import { withToast } from "../components/Toast";
import { plural } from "../format";
import { useAsync } from "../hooks";
import { Button, ErrorState, ScreenBody, Skeleton } from "../ui";
import { FocusProblem } from "./today/FocusProblem";
import { GoodNews, openEngineering } from "./today/GoodNews";
import { CollectionNote, HealthDetails, QueuedWork, WeeklyUpdate } from "./today/TodayDetails";
import { headline, liveStep, openProblems, plainWords } from "./today/model";
import "./today/today.css";

const SpecModal = lazy(() => import("../components/SpecModal").then(m => ({ default:m.SpecModal })));

interface Props {
  productName: string | null;
  onOpenCase: (id: number, status?: string) => void;
  onGoCases: (tab?: string) => void;
  onGoSources: () => void;
  onGoPlan: () => void;
  onAddProduct?: () => void;
  onSignIn?: () => void;
  reloadKey: number;
  bumpReload: () => void;
}

/** One decision first. All sentences and measurements come from stored data. */
export function Today({ productName, onOpenCase, onGoCases, onGoSources, onGoPlan, onAddProduct,
  onSignIn, reloadKey, bumpReload }: Props) {
  const productId = getActiveProduct();
  const cases = useAsync(() => api.cases(), [productId, reloadKey], { key: "cases", staleTime: 15_000 });
  const portfolio = useAsync(() => api.portfolio(), [productId, reloadKey], { key: "portfolio", staleTime: 30_000 });
  const fixwatch = useAsync(() => api.fixwatch(), [productId, reloadKey], { key: "fixwatch", staleTime: 30_000 });
  const rows = cases.data?.cases ?? [];
  const running = rows.filter(r => r.status === "running");
  const queued = rows.filter(r => r.status === "queued");
  const hasActiveWork = running.length + queued.length > 0;
  const live = useAsync(
    () => (hasActiveWork ? api.liveInvestigations() : Promise.resolve({ investigations: [] })),
    [productId, reloadKey, hasActiveWork],
    { key: "live-investigations" },
  );
  const snapshot = useAsync(() => api.snapshot(), [productId, reloadKey], { key: "snapshot", staleTime: 30_000 });
  const sources = useAsync(() => api.sources(), [productId, reloadKey], { key: "sources", staleTime: 30_000 });
  const brief = useAsync(() => api.brief(), [productId, reloadKey], { key: "brief", staleTime: 30_000 });
  const requests = useAsync(() => api.backlogPlan(undefined, "requests"), [productId, reloadKey], { key: "backlog-requests", staleTime: 30_000 });
  const watches = fixwatch.data?.watches ?? [];
  const problems = openProblems(rows, watches);
  const focus = problems[0];
  // Wait for cases to resolve before requesting focus overview so we don't
  // fire a wasted GET /today/overview with focus=undefined first.
  const overview = useAsync(
    () => (cases.data ? api.overview(focus?.id ?? undefined) : Promise.resolve(null)),
    [productId, reloadKey, cases.data != null, focus?.id],
    { key: "today-overview", staleTime: 20_000 },
  );
  const timeline = useAsync(() => api.timeline(30), [productId, reloadKey], { key: "timeline-30", staleTime: 30_000 });
  const metrics = overview.data?.focus?.investigation_id === focus?.id ? overview.data?.focus ?? null : null;
  const [spec, setSpec] = useState<RequestPlanItem | null>(null);
  const [cancelling, setCancelling] = useState<number | null>(null);
  const [collecting, setCollecting] = useState(false);
  const guest = isGuest();
  const reviewer = canReview() && !guest;
  const product = productName ?? cases.data?.product ?? "Your product";
  const me = portfolio.data?.products.find(p => p.product_id === productId) ?? null;
  const hasData = me?.has_data ?? ((snapshot.data?.reviews ?? 0) > 0 || rows.length > 0);
  const stale = (sources.data?.connected ?? []).filter(s => s.stale || s.error);
  const readingFirst = !!sources.data?.reading_first;
  // `||`, not `??`: no incidents is an empty list, and it hid real spikes.
  // Individual spikes, counted the same way onboarding and All problems count them.
  const spikes = cases.data?.signals.filter(s => !s.dismissed).length || me?.untriaged || 0;
  // Name what jumped, in the topic's own words ("quick unlock", "system tray").
  const spikeTopics = (cases.data?.signals ?? []).filter(s => !s.dismissed)
    .map(s => (s.metric.match(/'([^']+)'/)?.[1] ?? "").trim()).filter(Boolean)
    .filter((t, i, all) => all.indexOf(t) === i).slice(0, 3);
  // A source that errored is not "out of date" — it could not be read at all.
  const broken = stale.filter(s => s.error);
  const sourceNote = broken.length
    ? `${broken.length} ${plural(broken.length, "source")} couldn't be read; the rest are up to date.`
    : "Some feedback is out of date. Check your sources before calling this a quiet day.";
  const decisions = problems.filter(r => ["needs_review", "needs_human", "regressed"].includes(r.status)).length;
  const loading = cases.loading || (portfolio.loading && !hasData);
  const requestRows = [...(requests.data?.proposed ?? []), ...(requests.data?.deferred ?? [])]
    .filter((r): r is RequestPlanItem => r.kind === "request");
  const fixes = overview.data?.confirmed_fixes ?? [];
  const also = problems.slice(1, 3);
  const extra = problems.length - 1 - also.length;
  const otherCount = also.length + Math.min(1, requestRows.length) + running.length;
  const date = new Date();
  const greeting = date.getHours() < 12 ? "Good morning" : date.getHours() < 18 ? "Good afternoon" : "Good evening";

  // While a new product's first read runs, check back every few seconds and
  // refresh everything the moment it finishes.
  useEffect(() => {
    if (!readingFirst || sources.loading || sources.refreshing) return;
    const timer = window.setTimeout(() => { sources.reload(); cases.reload(); portfolio.reload(); }, 5000);
    return () => window.clearTimeout(timer);
  }, [readingFirst, sources.data, sources.loading, sources.refreshing, sources.reload, cases.reload, portfolio.reload]);

  // Poll only while work is active, and wait for each read to finish first.
  useEffect(() => {
    if (live.loading || live.refreshing || !(running.length + queued.length)) return;
    const timer = window.setTimeout(live.reload, 5000);
    return () => window.clearTimeout(timer);
  }, [live.data, live.loading, live.refreshing, live.reload, running.length, queued.length]);

  const cancel = async (row: CaseRow) => {
    if (row.queue_id == null) return;
    setCancelling(row.queue_id);
    const result = await withToast(() => api.cancelQueued(row.queue_id!), {
      success:"Removed from the queue.", failure:"Couldn't cancel that queued item",
    });
    setCancelling(null);
    if (result) { cases.reload(); live.reload(); bumpReload(); }
  };
  const collect = async () => {
    setCollecting(true);
    await withToast(() => api.collectorsRun(), {
      success:r => `Collected ${r.results.reduce((n, x) => n + x.inserted, 0)} new items.`,
      failure:"Couldn't collect. Check your sources and try again.",
    });
    setCollecting(false);
    sources.reload(); overview.reload(); bumpReload();
  };
  const retry = () => { cases.reload(); overview.reload(); portfolio.reload(); fixwatch.reload(); };

  return <div className="today-v2"><ScreenBody style={{ padding:"36px var(--el-gutter) 64px" }}>
    <div className={focus && !loading && !cases.error ? "today-v2__content has-focus" : "today-v2__content"}>
      <div className="today-intro" aria-busy={loading} data-focus-id={!loading && !cases.error ? focus?.id : undefined}>
        {!guest && !canReview() && <div className="today-readonly">Viewer role · Read-only inspection · Contact an admin to approve or ship</div>}
        <SerifHeadline>{loading ? "Reading today's reviews…" : cases.error ? "Your problems couldn't be loaded."
          : !readingFirst && focus && stampFor(focus) === "confirmed" && metrics?.rating_drag && metrics.rating_drag > 0
            ? `One bug costs ~${metrics.rating_drag.toFixed(2)}★`
          : headline({ focus, count:problems.length, drag:metrics?.rating_drag, hasData,
            spikes, stale:stale.length, readingFirst, product })}</SerifHeadline>
        <div className="today-summary">
          {loading ? "Checking problems…" : <>
            <Button variant="quiet" onClick={() => onGoCases("needs-review")}>{decisions} {plural(decisions, "decision")} waiting</Button>
            <i className="today-pips" aria-hidden />
            {(running.length > 0 || queued.length > 0) && <span>{running.length} being looked into{queued.length > 0 ? ` · ${queued.length} waiting to start` : ""}</span>}
          </>}
        </div>
        {!loading && focus && <p className="today-deck">Estimated rating impact across {product.replace(/\s*\(demo\)$/i, "")} reviews. Open the proof to see which complaints match and what changed.</p>}
      </div>

      {cases.error ? <ErrorState title="Your problems couldn't be loaded" detail="Try again to refresh Today." onRetry={retry} />
        : loading ? <div className="today-placeholder" role="status" aria-label="Reading your problems"><div><Skeleton rows={2} height={34} /><Skeleton rows={1} height={125} /><Skeleton rows={1} height={46} /></div>
            <div><Skeleton rows={4} height={84} /></div></div>
        : focus ? <FocusProblem row={focus} metrics={metrics} timeline={timeline.data} loading={timeline.loading}
            onOpen={() => onOpenCase(focus.id!, focus.status)}
            onTicket={reviewer && focus.finding_id != null ? () => openEngineering(focus.id!) : undefined} />
        : readingFirst ? <EmptyState title="Your first reviews are on their way."
            action={<Button variant="primary" onClick={onGoSources}>Watch the sources</Button>}>
            EchoLens is reading every connected source for the first time. Spikes, health and problems show up
            here as soon as there is something to measure — usually within a minute or two. Nothing is wrong yet;
            nothing has been measured yet.
          </EmptyState>
        : <EmptyState title={spikes > 0 ? "Pick which spikes EchoLens should look into."
            : stale.length ? (broken.length ? "Some sources couldn't be read." : "Refresh your feedback before deciding.")
            : hasData ? "Nothing needs a decision from you." : "Connect your first feedback source."}
          action={<Button variant="primary" onClick={spikes > 0 || (!stale.length && hasData) ? () => onGoCases("all") : onGoSources}>
            {spikes > 0 ? "Look at the spikes" : stale.length ? "Review sources" : hasData ? "See all problems" : "Connect a source"}</Button>}>
          {spikes > 0
            ? <>{spikeTopics.length > 0 ? <>Things that jumped: <strong>{spikeTopics.join(", ")}</strong>. </> : null}
                Nothing is investigated until you choose — each one takes a few minutes and shows its proof.
                {stale.length > 0 && <> {sourceNote}</>}</>
            : stale.length ? sourceNote
            : running.length + queued.length > 0 ? `EchoLens is working through ${running.length + queued.length} ${plural(running.length + queued.length, "investigation")}. You can follow the work below.`
            : watches.some(w => w.status === "watching") ? "EchoLens is watching the complaints after your shipped fixes. Their progress is below."
            : me?.has_data ? "EchoLens is watching connected reviews for new complaints. Any problem that needs your decision will appear here."
            : "Connect reviews so EchoLens can spot what changed and show you the proof."}
        </EmptyState>}
      {overview.error && !loading && <p className="today-muted">The latest measurements couldn't be loaded. Stored problems are still available. <Button variant="quiet" onClick={overview.reload}>Retry measurements</Button></p>}

      {!loading && <div className="today-columns">
        <section className="today-section" aria-labelledby="today-also-title">
          <SerifHeadline as="h2" size="section" id="today-also-title">Also worth a look · {otherCount} {plural(otherCount, "item")}</SerifHeadline>
          <div>
            {also.map(row => <ListRow key={row.id} variant={stampFor(row)} title={plainWords(row.title)}
              detail={row.impact?.affected_volume ? row.impact.affected_volume + " " + plural(row.impact.affected_volume, "review")
                : row.trust?.distinct_sources ? row.trust.distinct_sources + " " + plural(row.trust.distinct_sources, "source")
                : stampFor(row) === "hunch" ? "Needs proof" : "See proof →"}
              onClick={() => onOpenCase(row.id!, row.status)} />)}
            {requestRows.slice(0, 1).map(row => <ListRow key={row.slug} variant="request" title={plainWords(row.summary)}
              detail={`${row.count} ${plural(row.count, "request")}`} onClick={() => setSpec(row)} />)}
            {running.map(row => {
              const step = live.data?.investigations.find(i => i.id === row.id)?.current_step;
              return <ListRow key={row.id} variant="live" title={`Looking into: ${plainWords(row.title)}`}
                detail={<em className="today-live-step">{row.paused ? "Paused — open the problem to continue" : liveStep(step ?? null)}</em>}
                onClick={() => onOpenCase(row.id!, "running")} />;
            })}
          </div>
          {requests.loading && <p className="today-muted">Reading repeated requests…</p>}
          {requests.error && <p className="today-muted">Repeated requests couldn't be loaded. <Button variant="quiet" onClick={requests.reload}>Retry requests</Button></p>}
          {!also.length && !requestRows.length && !running.length && !requests.loading && !requests.error && <p className="today-muted">No other problems or repeated requests to show. New ones will appear as your sources update.</p>}
          {live.error && running.length > 0 && <p className="today-muted">Live progress couldn't be refreshed. Open a problem for its stored steps.</p>}
        </section>
        <section className="today-section today-results" aria-labelledby="today-good-title">
          <SerifHeadline as="h2" size="section" id="today-good-title">Good news</SerifHeadline>
          {fixwatch.error ? <p className="today-muted">Fix checks couldn't be loaded. <Button variant="quiet" onClick={fixwatch.reload}>Try again</Button></p>
            : <GoodNews fixes={fixes} watches={watches} onOpen={onOpenCase} onReload={() => { overview.reload(); fixwatch.reload(); }} />}
        </section>
        <div className="today-actions today-more">
          <Button variant="quiet" onClick={() => onGoCases("all")}>See all problems {extra > 0 ? "(+" + extra + ")" : ""} →</Button>
          <Button variant="quiet" onClick={onGoPlan}>Plan what to fix →</Button>
        </div>
      </div>}

      {!loading && <div className="today-context">
        <div className="today-greeting">{greeting} · {product} · {date.toLocaleDateString(undefined, { weekday:"long", month:"long", day:"numeric" })} · health{" "}
          {me?.has_data ? <><strong>{Math.round(me.health)}</strong>/100</> : portfolio.loading ? "…" : "not measured yet"}
          {readingFirst ? " (measured after the first read)" : ""}
          <span title="Health is higher when fewer problems and review spikes need attention."> · higher is healthier</span></div>
        <CollectionNote freshness={overview.data?.freshness} staleCount={stale.length} collecting={collecting}
          onSources={onGoSources} onCollect={reviewer ? collect : undefined} />
        {sources.error && <div className="today-context-line"><span>Source health couldn't be checked.</span><Button variant="quiet" onClick={onGoSources}>Review sources</Button></div>}
        <WeeklyUpdate brief={brief.data} error={brief.error} onRetry={brief.reload} onOpen={id => onOpenCase(id, "resolved")} spikes={spikes} />
        <HealthDetails product={me} snapshot={snapshot.data} overview={overview.data} onOpen={id => onOpenCase(id, "resolved")} />
        <QueuedWork rows={queued} busy={cancelling} onCancel={reviewer ? cancel : undefined} onCases={() => onGoCases("queued")} />
        {guest ? <div className="today-context-line"><span>You're exploring a demo product. Sign in to connect your own app and investigate its reviews.</span>
          {onSignIn && <Button onClick={onSignIn}>Sign in</Button>}</div>
          : isAdmin() && onAddProduct ? <div className="today-context-line"><span>Ready to track another app?</span><Button onClick={onAddProduct}>Add a product</Button></div>
          : <p className="today-muted">Your workspace admin can connect another product.</p>}
      </div>}
    </div>
    {spec && <Suspense fallback={<p role="status">Opening the request…</p>}><SpecModal slug={spec.slug} title={spec.summary} onClose={() => setSpec(null)} /></Suspense>}
  </ScreenBody></div>;
}
