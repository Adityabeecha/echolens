import { useState } from "react";
import { CaseRow, ComplaintTimeline, TodayFocus } from "../../api";
import { stampFor } from "../../components/casefile";
import { DotChart } from "../../components/charts/DotChart";
import { Button, Skeleton } from "../../ui";
import { plainWords } from "./model";

export function FocusProblem({ row, metrics, timeline, loading, onOpen, onTicket }: {
  row: CaseRow; metrics: TodayFocus | null; timeline: ComplaintTimeline | null; loading: boolean;
  onOpen: () => void; onTicket?: () => void;
}) {
  const [days, setDays] = useState<14 | 30>(30);
  const points = timeline?.series.slice(-days) ?? [];
  const verdict = stampFor(row);
  const share = metrics?.one_star_share;
  const release = metrics?.release;
  const drag = metrics?.rating_drag;
  const sources = row.trust?.distinct_sources ?? 0;
  const status = verdict === "hunch" ? "Hunch · needs more evidence"
    : verdict === "reopened" ? "Reopened · complaints returned"
    : "Confirmed issue · active";
  return <article className="today-focus" aria-label={`First problem: ${plainWords(row.title)}`} data-tour="focus" data-case-id={row.id ?? undefined}>
    <div className="today-focus__meta">
      <span>{status}</span>
      {timeline && timeline.series.length > 14 && <div className="today-range" role="group" aria-label="One-star review history">
        {([14,30] as const).map(d => <button key={d} type="button" onClick={() => setDays(d)} aria-pressed={days === d}
          aria-label={d + " days of one-star reviews across the product"}>{d}d</button>)}
      </div>}
    </div>
    <h2>{plainWords(row.title)}</h2>
    {points.length ? <DotChart key={days} unit="1★" label="One-star reviews per day across the product"
      labels={points.map(p => p.date)} values={points.map(p => p.one_star)} />
      : <div className="today-chart-note" role="status">{loading ? <Skeleton rows={2} height={36} />
        : <p>Review history is unavailable. Open the proof for the stored reviews.</p>}</div>}
    <div className="today-measures">
      {drag != null && <span title="Estimated rating loss over the last 7 days compared with the prior 28 days">
        {drag > 0 ? "−" : ""}{drag.toFixed(2)}★ impact</span>}
      {share?.pct != null && <span title={`${share.matching} of ${share.total} one-star reviews over ${share.days} days`}>{share.pct}% of 1★</span>}
      {drag == null && share?.pct == null && <span>Rating impact pending</span>}
    </div>
    <details className="today-measure-notes">
      <summary aria-label={"Review details for problem " + row.id + " from " + sources + " sources"}>
        <span className="today-progress">● Capture → <b>Triage</b> → Fix → Verified</span>
        <span className="today-sources">{sources > 0 ? sources + (sources === 1 ? " source" : " sources") : "Details"}</span>
      </summary>
      {metrics?.quote && <blockquote>“{metrics.quote.text}”</blockquote>}
      {timeline && <p>Daily one-star reviews for the whole product, {points[0]?.date} to {timeline.end}.</p>}
      {drag != null && <p>Estimated rating impact compares the last 7 days with the previous 28.</p>}
      {share && <p>{share.matching} of {share.total} one-star reviews in {share.days} days mention this problem.</p>}
      {release && <p>First complaint {release.days_after} days after version {release.version}.</p>}
      {onTicket && <Button onClick={onTicket}>Send to GitHub</Button>}
    </details>
    <Button variant="primary" onClick={onOpen}>See proof →</Button>
  </article>;
}
