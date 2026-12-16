import { useState } from "react";
import type { PortfolioProduct, Snapshot } from "../../api";
import { plainWords } from "./model";

function dateLabel(iso: string) {
  return new Date(iso).toLocaleDateString(undefined, { month:"short", day:"numeric", timeZone:"UTC" });
}

const stars = (n: number | null) => n === null ? "—" : n.toFixed(2) + "★";

/** Points and bars share a time axis. An unrated week breaks the line. */
export function RatingHistory({ snapshot }: { snapshot: Snapshot }) {
  const { weekly, rating_delta: change, rating_basis: basis } = snapshot;
  const [cursor, setCursor] = useState<number | null>(null);
  if (!weekly.length) return null;
  const selected = Math.min(cursor ?? weekly.length - 1, weekly.length - 1);
  const week = weekly[selected];
  const rated = weekly.flatMap(w => w.avg_rating == null ? [] : [w.avg_rating]);
  const low = Math.max(1, Math.floor((Math.min(...rated, 5) - .1) * 2) / 2);
  const high = Math.min(5, Math.ceil((Math.max(...rated, 1) + .1) * 2) / 2);
  const maxCount = Math.max(1, ...weekly.map(w => w.count));
  const x = (i: number) => weekly.length === 1 ? 50 : i * 100 / (weekly.length - 1);
  const y = (avg: number) => 7 + 60 * (high - avg) / (high - low);
  const label = "Week of " + dateLabel(week.week_start) + " · " +
    (week.avg_rating == null ? "No rating" : stars(week.avg_rating)) + " · " + week.count.toLocaleString() + " reviews";
  return <section className="health-history" aria-label="Weekly rating movement">
    <h3>01 // Weekly rating movement <span>[ {snapshot.window_days} days ]</span></h3>
    <dl className="health-metrics">
      <div><dt>{basis === "window" ? "Period average" : "Current rating"}</dt><dd>{stars(snapshot.rating_now)}</dd></div>
      <div><dt>{basis === "window" ? "Rating change" : "Weekly change"}</dt><dd>{change != null && change > 0 ? "+" : ""}{stars(change)}</dd></div>
      <div><dt>Reviews</dt><dd>{snapshot.reviews.toLocaleString()}</dd></div>
    </dl>
    <figure className="health-plot">
      <figcaption>Average rating · review volume <strong>{label}</strong></figcaption>
      <div className="health-plot__graph">
        <div aria-hidden>
          {rated.length > 0 && [high,(high+low)/2,low].map((v,i) =>
            <span className="health-plot__rule" key={i} style={{top:y(v)+"%"}}>{v.toFixed(2)}</span>)}
          <svg width="100%" height="100%" focusable="false">
            {weekly.map((w,i) => {
              const prev = weekly[i-1]?.avg_rating, avg = w.avg_rating;
              const volume = 22*w.count/maxCount;
              return <g key={w.week_start}>
                <rect x={x(i)+"%"} y={100-volume+"%"} width="8" height={volume+"%"} transform="translate(-4,0)"
                  fill={i===selected?"var(--el-orange)":"var(--el-line)"} />
                {i===selected && <line x1={x(i)+"%"} x2={x(i)+"%"} y1="0" y2="100%" stroke="var(--el-muted)" strokeDasharray="2 4"/>}
                {avg!=null && prev!=null && <line x1={x(i-1)+"%"} y1={y(prev)+"%"} x2={x(i)+"%"} y2={y(avg)+"%"}
                  stroke="var(--el-orange)" strokeWidth="2" />}
                {avg!=null && <circle cx={x(i)+"%"} cy={y(avg)+"%"} r={i===selected?6:3.5}
                  fill="var(--el-orange)" stroke="var(--el-ink)" strokeWidth={i===selected?2:0.5}/>}
              </g>;
            })}
          </svg>
        </div>
        {weekly.length>1 && <input type="range" aria-label="Inspect a week" min={0} max={weekly.length-1}
          value={selected} aria-valuetext={label} onChange={e=>setCursor(e.currentTarget.valueAsNumber)}/>}
      </div>
      <div className="health-plot__dates">
        {weekly.map((w,i) => i===0 || i===weekly.length-1 || (i%3===0 && i < weekly.length-2) ?
          <span key={i} style={{left:x(i)+"%"}}>{dateLabel(w.week_start)}</span> : null)}
      </div>
    </figure>
  </section>;
}

export function HealthFactors({ product }: { product: PortfolioProduct }) {
  return <section className="health-factors">
    <h3>02 // Product health <span>[ {Math.round(product.health)} / 100 ]</span></h3>
    {product.reasons.length===0 ? <p>No open issues are reducing the health score.</p>
      : <><p className="today-muted">Health starts at 100. These factors lower the score, down to a minimum of zero.</p>
        {product.reasons.map((reason,i) => <div key={reason.kind+i} className="health-factor">
          <div>{plainWords(reason.text)} <strong>−{reason.weight} pts</strong></div>
          <div aria-hidden><span style={{width:Math.min(100,reason.weight)+"%"}}/></div>
        </div>)}</>}
  </section>;
}
