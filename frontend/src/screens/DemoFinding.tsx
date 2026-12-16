import { api } from "../api";
import { DotChart } from "../components/charts/DotChart";
import { useAsync } from "../hooks";
import { buildExhibits } from "./case/caseFile";
import { openProblems } from "./today/model";
import "./demo-finding.css";

// Read the guest workspace's own evidence. A preview must never start a chat,
// borrow citations from another workspace or turn an uncited guess into proof.
async function readExample(productId: number) {
  const [cases, fixes] = await Promise.all([api.cases(), api.fixwatch()]);
  if (cases.product_id !== productId) return null;
  const id = openProblems(cases.cases, fixes.watches)[0]?.id;
  if (id == null) return null;
  const [inv, citations, timeline, overview] = await Promise.all([
    api.investigation(id), api.citations(id), api.timeline(30, id), api.overview(id),
  ]);
  const { exhibits } = buildExhibits(inv, citations);
  const proof = exhibits.filter(x => x.cited && !x.evidence.rejected && x.citation?.claim_spans.length);
  if (!inv.finding || !proof.length || citations.investigation_id !== id || inv.id !== id) return null;
  return {
    id, finding: inv.finding, proof, days: timeline.theme?.series ?? [],
    focus: overview.focus?.investigation_id === id ? overview.focus : null,
    rejected: inv.hypotheses.find(h => h.status === "rejected"),
    action: inv.recommendations[0],
  };
}

interface DemoProps {
  productId: number;
  onOpen: (id: number) => void;
  guided?: boolean;
  onSignIn?: () => void;
}

export function DemoFinding({ productId, onOpen, guided, onSignIn }: DemoProps) {
  const { data, loading, error, reload } = useAsync(() => readExample(productId), [productId], { key:"guest-example" });
  if (loading) return <p role="status" className="sample-strip">Reading the example case…</p>;
  if (!data) return guided ? <p className="sample-strip">No cited example is available.
    {error && <button className="el-btn" onClick={reload}>Try again</button>}</p> : null;
  const { id, finding, proof, days, focus, rejected, action } = data;
  const share = focus?.one_star_share;
  const signal = days.length > 0 && <figure className="sample-signal">
    <figcaption>Matching reviews · {days.length} days <span>{days.reduce((sum, d) => sum + d.total, 0)} total</span></figcaption>
    <DotChart values={days.map(d => d.total)} labels={days.map(d => d.date)} label="Matching reviews by day" unit="reviews" />
    <div><time>{days[0].date}</time><time>{days.at(-1)?.date}</time></div>
  </figure>;
  const metrics = <div className="sample-metrics">
    {share && share.total > 0 && <span>{share.matching} of {share.total} one-star reviews match this case over {share.days} days.</span>}
    {focus?.rating_drag != null && focus.rating_drag > 0 && <strong>Estimated impact −{focus.rating_drag.toFixed(2)} ★</strong>}
  </div>;
  const sources = <div className="sample-sources">{proof.map(ex => <blockquote key={ex.id} data-evidence-id={ex.id}>
    <cite><b>[{ex.letter}]</b> {ex.kind} · {ex.date}</cite>
    <p>“{ex.citation?.quote || ex.quote}”</p>
  </blockquote>)}</div>;
  const link = <button type="button" className="el-btn el-btn--primary" onClick={() => onOpen(id)}>Open case #{id} →</button>;
  if (!guided) return <section className="ask-example" aria-label="Example from demo data" data-sample-case={id}>
    <article className="ask-message from-user">
      <header>[ Sample question · Demo data ]</header>
      <div className="ask-text">Which open problem should we investigate first?</div>
    </article>
    <article className="ask-message from-lens">
      <header><span>● Example answer · Case #{id}</span><span>{proof.length} cited {proof.length === 1 ? "source" : "exhibits"}</span></header>
      <h2>{finding.summary}</h2>
      {metrics}
      <div className="sample-reading">{sources}{signal}</div>
      {link}
    </article>
    {(rejected || action) && <article className="ask-message sample-followup">
      <header>[ Sample follow-up · Case #{id} ]</header>
      <div className="ask-text">{rejected ? "Which explanation was ruled out?" : "What should the team check next?"}</div>
      <p>{rejected?.statement ?? action?.action}</p>
      <button type="button" onClick={() => onOpen(id)}>Check the original finding →</button>
    </article>}
  </section>;
  return <article className="guided-example" data-sample-case={id}>
    <div className="sample-strip"><span>● Guided example · From customer reports to a recommendation</span>
      {onSignIn && <button className="el-btn" onClick={onSignIn}>Connect your own app →</button>}</div>
    <h1>{finding.summary}</h1>
    <div className="sample-strip">[ Sample case #{id} ] · {Math.round(finding.confidence * 100)}% confidence</div>
    <section><h2>01 // Signal detected</h2>{metrics}{signal}</section>
    <section><h2>02 // Cross-check the evidence</h2>{sources}</section>
    <section><h2>03 // Test alternatives and act</h2>
      <div className="sample-actions">
        {rejected && <div><b>Ruled out</b><p>{rejected.statement}</p></div>}
        {action && <div><b>Recommended action</b><p>{action.action}</p></div>}
      </div>{link}
    </section>
  </article>;
}
