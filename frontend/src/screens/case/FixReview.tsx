import { api, type FixStatus } from "../../api";
import { useAsync } from "../../hooks";
import { Button } from "../../ui";
import { DotChart } from "../../components/charts/DotChart";

function CurrentWatch({ fix, caseId }: { fix: FixStatus; caseId: number }) {
  const { data, loading, error, reload } = useAsync(() => api.timeline(30, caseId), [caseId, fix.fix_date]);
  const start = fix.fix_date || fix.shipped_at;
  const days = fix.window_days;
  const elapsed = start && days ? Math.min(days, Math.max(0, Math.floor((Date.now() - Date.parse(start)) / 86400000))) : null;
  const series = data?.theme?.series;
  return <>
    {start && <div className="recovery-meta">
      <span>Watch opened <b>{start.slice(0,10)}</b></span>
      <span>Before release <b>{fix.baseline_rate == null ? "Unavailable" : fix.baseline_rate.toFixed(2) + "/day"}</b></span>
      <span>After release <b>{fix.post_rate == null ? "Pending" : fix.post_rate.toFixed(2) + "/day"}</b></span>
    </div>}
    {days != null && elapsed != null && Number.isFinite(elapsed) && <div className="recovery-progress">
      <label>Observation window · {elapsed} of {days} days elapsed
        <progress value={elapsed} max={days} />
      </label>
      <p>{elapsed < days ? `${days - elapsed} days remain in the window.` : "Window elapsed."} Verification still depends on observed complaint rates.</p>
    </div>}
    {loading && <p role="status">Reading related reviews…</p>}
    {error && <Button onClick={reload}>Retry review history</Button>}
    {!!series?.length && <figure className="sample-signal">
      <figcaption>Related negative reviews · {series.length} days <span>Review history</span></figcaption>
      <DotChart label="Related negative reviews by date" values={series.map(d => d.negative)} labels={series.map(d => d.date)} unit="reviews"/>
      <div><time>{series[0].date}</time><time>{series.at(-1)?.date}</time></div>
    </figure>}
    {fix.shipped_note && <p>{fix.shipped_note}</p>}
  </>;
}

function CompletedWatch({chart}: {chart: NonNullable<FixStatus["chart"]>}) {
  const { before, after, fix_date, window_days } = chart;
  const peak = Math.max(1,...before.map(p=>p.count),...after.map(p=>p.count));
  return <>
    <figure className="recovery-chart">
      <figcaption>Complaint counts · {window_days}-day comparison <time>{fix_date}</time></figcaption>
      <div className="recovery-plot">
        {[before,after].map((span,i)=><div key={i} className="recovery-bars">
          {span.map(day=><div key={day.date} title={day.date+" · "+day.count+" complaints"}>
            <i style={{height:Math.max(2, day.count / peak * 94)+"%"}}/>
          </div>)}
        </div>)}
      </div>
      <div className="recovery-axis"><span>Before · {before.reduce((n,d)=>n+d.count,0)}</span>
        <span>After · {after.reduce((n,d)=>n+d.count,0)}</span></div>
    </figure>
    <details className="recovery-table"><summary>Daily counts</summary>
      <table><thead><tr><th>Before</th><th>Count</th><th>After</th><th>Count</th></tr></thead>
        <tbody>{Array.from({length:Math.max(before.length,after.length)},(_,i)=>
          <tr key={i}><td>{before[i]?.date}</td><td>{before[i]?.count}</td><td>{after[i]?.date}</td><td>{after[i]?.count}</td></tr>)}</tbody>
      </table>
    </details>
  </>;
}

export function FixReview({ fix, caseId, onReview, onEngineering }: {
  fix: FixStatus; caseId: number; onReview?: () => void; onEngineering: () => void;
}) {
  const verified = fix.status === "confirmed";
  const active = fix.status === "watching";
  const { baseline_rate: pre, post_rate: post } = fix;
  return <section data-watch={fix.status} className={"case-recovery"+(verified ? " verified" : "")}>
    <header><h2>{verified ? "✓ Verified fix" : active ? "Active fix watch" : fix.status.replaceAll("_"," ")}
      {fix.fixed_in_version ? " · v" + fix.fixed_in_version : ""}</h2>
      {verified && <span>[ Fix worked ]</span>}{active && <span>[ Collecting ]</span>}
    </header>
    {!active && pre != null && post != null && <div className="recovery-rates">
      <span>Complaint rate</span>
      <strong>{pre.toFixed(2)}/day → {post.toFixed(2)}/day</strong>
      {pre > 0 && post < pre && <span>{Math.round((1 - post/pre)*100)}% reduction</span>}
    </div>}
    {active ? <CurrentWatch fix={fix} caseId={caseId} /> : fix.chart && <CompletedWatch chart={fix.chart} />}
    <Button variant={verified ? "primary" : "ghost"} onClick={verified && onReview ? onReview : onEngineering}>
      {verified ? "Review customer replies →" : "Inspect watch →"}
    </Button>
  </section>;
}
