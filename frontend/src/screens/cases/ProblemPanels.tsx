import { useState } from "react";
import { CaseRow, ConfirmedFix, FixWatchRow, ThemeCandidate, TimelineDay, TodayFocus } from "../../api";
import { Stamp } from "../../components/casefile";
import { DotChart } from "../../components/charts/DotChart";
import { Icon } from "../../components/Icon";
import { Button } from "../../ui";
import { plural } from "../../format";
import { watchProgress } from "../today/model";
import { hunchGap, verdictOf } from "./problems";
import { typeLabel } from "./SpikeRows";
import "./panels.css";

function Segments({ value, total, label }: { value: number; total: number; label: string }) {
  if (total <= 0) return null;
  const ticks = Math.min(25, total);
  return <span className="pr-segments" role="meter" aria-valuemin={0} aria-valuemax={total}
    aria-valuenow={Math.min(total, Math.max(0, value))} aria-label={label}>
    {Array.from({ length:ticks }, (_, i) => <i key={i}><span style={{width:Math.max(0,Math.min(1,value * ticks/total - i)) * 100 + "%"}} /></i>)}
  </span>;
}

export function RequestPanel({ request, index, maxCount, onPlan, onSpec }: {
  request: ThemeCandidate; index: number; maxCount: number; onPlan: () => void; onSpec: () => void;
}) {
  const [quotes, setQuotes] = useState(false);
  const channels = Object.entries(request.source_counts ?? {}).sort((a,b)=>b[1]-a[1]);
  const dates = [request.first_seen, request.last_seen].filter(Boolean).join(" → ");
  return <article className="pr-panel pr-demand">
    <header><Stamp variant="request" detail={String(index + 1).padStart(2, "0")}/><span>{request.trend === "up" ? "↗ Rising" : request.trend === "down" ? "↘ Declining" : "→ Steady"} demand</span></header>
    <div className="pr-panel-body">
      <Icon name="comment" size={24} />
      <div className="pr-panel-data">
        <h2>{request.statement}</h2>
        <p>{request.count} requesting {plural(request.count,"review")}{request.avg_rating != null && " · " + request.avg_rating.toFixed(1) + "★ average"}</p>
        <div className="pr-readout"><span>Demand</span>
          <Segments label="Request volume compared with the most requested feature" total={maxCount} value={request.count} />
          <span>{request.count} / {maxCount}</span>
        </div>
        <small>Compared with the most requested feature</small>
      </div>
      <div className="pr-panel-actions">
        {(!!request.verbatims.length || !!channels.length) && <Button size="sm" aria-expanded={quotes} onClick={() => setQuotes(v => !v)}>
          {quotes ? "Hide request details" : "Request details & quotes"}</Button>}
        <Button size="sm" onClick={onSpec}>Read spec →</Button>
        <Button size="sm" onClick={onPlan}>Review in plan →</Button>
      </div>
    </div>
    {quotes && <section className="pr-request-detail" aria-label="Feature request details">
      <header><h3>01 // Demand breakdown</h3><span>{request.count} review signals · {dates || "Dates unavailable"}</span></header>
      {channels.length ? <div className="request-channels">
        {channels.map(([channel, count])=><div key={channel}>
          <b>{channel.replaceAll("_"," ")}</b>
          <Segments value={count} total={request.count} label={channel+" share of reviews"} />
          <span>{count} · {request.count ? Math.round(100*count/request.count)+"%" : "—"}</span>
        </div>)}
      </div> : <p>Channel counts aren’t available for this request.</p>}
      <header><h3>02 // Verbatim feedback</h3><span>{request.verbatims.length} distinct {plural(request.verbatims.length,"example")}</span></header>
      <div className="pr-panel-quote">{request.verbatims.map((quote, i) => <blockquote key={i}>“{quote}”</blockquote>)}</div>
    </section>}
  </article>;
}

export function EvidencePanel({ row, daily, metrics, onOpen, onPlan }: {
  row: CaseRow; daily?: number[]; metrics?: TodayFocus | null; onOpen: () => void; onPlan: () => void;
}) {
  const variant = verdictOf(row);
  const tentative = variant === "hunch";
  const confidence = row.confidence != null ? Math.round(row.confidence*100) : null;
  const trend = daily?.some(n => n > 0) ? daily : row.spark;
  const sources = row.trust?.distinct_sources;
  const impact = metrics?.rating_drag;
  const reports = row.impact?.affected_volume;
  return <article className={"pr-panel " + (tentative ? "pr-tentative" : "pr-confirmed")}>
    <header><Stamp variant={variant} detail={confidence == null ? undefined : confidence + "%"} />
      {tentative && confidence != null ? <div className="pr-calibration">
        <Segments label="Confidence" value={confidence} total={100} />
        <div><span>0</span><span>50</span><span>100%</span></div>
      </div> : <span>Case {String(row.id).padStart(2,"0")} · {typeLabel(row.source)}</span>}
    </header>
    <div className="pr-panel-body">
      <Icon name={tentative ? "search" : "warning"} size={24} />
      <div className="pr-panel-data">
        <h2><button type="button" onClick={onOpen}>{row.title}</button></h2>
        <p>{!tentative && impact != null && impact > 0 && "−" + impact.toFixed(2) + "★ impact · "}
          {reports != null && reports > 0 && reports + " " + plural(reports,"report") + " · "}
          {sources != null ? sources + " " + plural(sources, "source") : typeLabel(row.source)}
          {row.trust && " · " + row.trust.evidence_count + " " + plural(row.trust.evidence_count,"exhibit")}</p>
        {tentative ? <p className="pr-panel-info">Evidence gap · {hunchGap(row)}</p> :
          <div className="pr-confirmed-detail">
            {trend && trend.length > 0 && <figure><DotChart compact label="Complaint matches" values={trend} />
              <figcaption>{trend === daily ? "Daily" : "Weekly"} matches · {trend.length} {trend === daily ? "days" : "weeks"}</figcaption></figure>}
            {confidence != null && <div><span>{confidence}% confidence</span>
              <Segments label="Confidence" value={confidence} total={100}/>
            </div>}
          </div>}
      </div>
      <div className="pr-panel-actions">
        <Button size="sm" onClick={onOpen}>{tentative ? "Investigate deeper" : "See proof"} →</Button>
        {!tentative && <Button size="sm" onClick={onPlan}>Review in plan →</Button>}
      </div>
    </div>
  </article>;
}

type Point = { date: string; count: number };

function Series({ points, split }: { points: Point[]; split?: number }) {
  if (points.length < 2) return null;
  const peak = Math.max(1,...points.map(p => p.count));
  const x = (index: number) => index * 500 / (points.length - 1);
  const y = (count: number) => 90 - count * 78 / peak;
  return <figure className="pr-series">
    <figcaption>Matching complaints · {points.length} days</figcaption>
    <svg width="100%" viewBox="0 0 500 100" role="img" aria-label={"Daily matches " + points.map(p => p.count).join(", ")}>
      {split != null && split > 0 && split < points.length && <path stroke="var(--el-green)" strokeDasharray="4 4"
        d={"M" + x(split - .5) + " 0v100"} />}
      <polyline points={points.map((p,i) => x(i)+","+y(p.count)).join(" ")} fill="none" stroke="currentColor" strokeWidth={1.8}/>
      {points.map((p,i) => <circle key={i} cx={x(i)} cy={y(p.count)} r={3.5}
        fill={split != null && i >= split ? "var(--el-green)" : "currentColor"}><title>{p.date} · {p.count}</title></circle>)}
    </svg>
    <div><span>{points[0].date}</span>{split != null && <span>Before / after</span>}<span>{points[points.length - 1].date}</span></div>
  </figure>;
}

export function FixPanel({ row, watch, fix, days, onOpen, onReplies }: {
  row: CaseRow; watch?: FixWatchRow; fix?: ConfirmedFix; days?: TimelineDay[]; onOpen: () => void; onReplies: () => void;
}) {
  const done = verdictOf(row) === "fixWorked";
  const chart = fix?.chart ?? watch?.chart;
  const before = fix?.baseline_rate ?? watch?.baseline_rate;
  const after = fix?.post_rate ?? watch?.post_rate;
  const total = watch?.window_days ?? chart?.window_days;
  const start = watch?.release_seen_at || watch?.fix_date;
  const passed = watch?.status === "watching" && start && total ? Math.min(total, Math.max(0,Math.floor((Date.now()-Date.parse(start))/86400000))) : 0;
  const version = fix?.fixed_in_version || watch?.fixed_in_version;
  return <article className={"pr-panel pr-monitor" + (done ? " is-done" : "")}>
    <header>{done ? <Stamp variant="fixWorked" /> : <span>[ Watching · #{row.id} ]</span>}
      <span>{version ? "Version " + version : watch?.issue_number ? "Issue #" + watch.issue_number : "Problem #" + row.id}</span></header>
    <div className="pr-monitor-body">
      <div className="pr-panel-data">
        <h2><button type="button" onClick={onOpen}>{row.title}</button></h2>
        {before != null && <p>Complaints per day</p>}
        {before != null && <strong>{before.toFixed(2)} {after != null && "→ " + after.toFixed(2)}</strong>}
        {done && after != null && before != null && before > after && <p className="pr-drop">↓ {Math.round(100*(before-after)/before)}% after the fix</p>}
        {!done && watch && <>
          {total != null && <Segments label="Days monitored since the fix" value={passed} total={total} />}
          <p>{watchProgress(watch)}</p>
        </>}
        {done && total != null && <p>Verified over {total} {plural(total,"day")}</p>}
      </div>
      {chart ? <Series points={[...chart.before,...chart.after]} split={chart.before.length}/>
        : days?.some(d => d.negative) && <Series points={days.map(d => ({date:d.date,count:d.negative}))} />}
    </div>
    <footer><Button size="sm" onClick={onOpen}>{done ? "View verification report" : "Inspect watch"} →</Button>
      {fix && fix.reply_count > 0 && <Button size="sm" onClick={onReplies}>
        Draft {fix.reply_count} {plural(fix.reply_count,"reply","replies")} →</Button>}</footer>
  </article>;
}
