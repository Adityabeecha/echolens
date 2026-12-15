import type { CostsSummary } from "../api";
import { money } from "../format";
import { EmptyState } from "../ui";

const costOf = (value: string) => Number(value.replace(/[^0-9.]/g, ""));

/** Costs are returned per investigation, without a timestamp. Preserve that
 * granularity in the chart and the detailed ledger. */
export function Costs({ data }: { data: CostsSummary }) {
  const st = data.stats;
  const rows = data.rows;
  const chart = rows.slice(0, 14);
  const maximum = Math.max(0.0001, ...chart.map(row => costOf(String(row.cost))));
  return <>
    <section className="ps-section">
      <h2>Investigation costs</h2>
      <div className="settings-stats">
        <div>Spent today<strong>{money(st.spent_today)}</strong></div>
        <div>Avg. per resolved case<strong>{money(st.avg_per_resolved)}</strong></div>
        <div>Unresolved spend<strong>{money(st.dead_end_spend)}</strong></div>
        <div title="Estimate based on about three hours per resolved case.">Est. analyst time saved
          <strong>{Math.round(st.analyst_hours_saved * 10) / 10}h</strong>
          <small>~3h per resolved case</small></div>
      </div>
      {chart.length > 0 && <figure className="cost-bars">
        {chart.map(row => <div key={row.id} title={row.id + " · " + money(costOf(String(row.cost)))}>
          <i style={{height: (100 * costOf(String(row.cost)) / maximum) + "%"}} />
          <span>{row.id}</span>
        </div>)}
        <figcaption>Cost by problem · first {chart.length} in the ledger</figcaption>
      </figure>}
    </section>
    <section className="ps-section">
      <h2>Cost per case</h2>
      {!rows.length ? <EmptyState
        title={"No investigations yet for " + (data.product || "this product")}
        body="Each investigation records its tokens, queries, elapsed time and cost here."
      /> : <div className="ps-table-wrap">
        <table className="ps-table cost-table">
          <thead><tr><th>Case</th><th>Outcome</th><th>Tokens</th><th>Queries</th><th>Time</th><th>Cost</th></tr></thead>
          <tbody>{rows.map(row => <tr key={row.id}>
            <td>{row.id}</td>
            <td data-status={row.status} title={row.outcome}>{row.outcome}</td>
            <td>{row.tokens}</td><td>{row.queries}</td><td>{row.time}</td>
            <td>{money(costOf(String(row.cost)))}</td>
          </tr>)}</tbody>
        </table>
      </div>}
    </section>
  </>;
}
