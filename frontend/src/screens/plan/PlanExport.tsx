import { useState } from "react";
import { PlanExportResult, PlanItem, PlanKind, TrackerId, api, canReview, getActiveProduct, getSessionGeneration, isGuest } from "../../api";
import { useAsync, useDialog } from "../../hooks";
import { formatRoute } from "../../nav";
import { Button, ErrorState } from "../../ui";

export function PlanExport({kind,flush,items}: {kind:PlanKind;flush:()=>Promise<boolean>;items:PlanItem[]}) {
  const productId=getActiveProduct();
  const [open,setOpen]=useState(false),[busy,setBusy]=useState<TrackerId|null>(null);
  const [result,setResult]=useState<PlanExportResult|null>(null),[error,setError]=useState<string|null>(null);
  const trackers=useAsync(()=>api.trackers(),[]);
  const close=()=>{if(!busy)setOpen(false)};
  const dialog=useDialog(close,open,!busy);
  const count=items.length;
  const markdown=["# Product plan","",...items.map((item,i)=>
    `${i+1}. ${item.summary.replace(/\s+/g," ")} — ${item.effort.days} developer-days`
  )].join("\n");
  const send=async(tracker:TrackerId)=>{
    const generation=getSessionGeneration();
    setBusy(tracker);setError(null);setResult(null);
    try {
      if(!await flush())throw new Error("Save the plan before sending. Your edits are still here.");
      if(generation!==getSessionGeneration() || !canReview() || isGuest())return;
      setResult(await api.exportPlan(tracker,kind,productId));
    } catch(e){setError(String(e).replace(/^Error: /,""));}
    finally{setBusy(null);}
  };
  return <section className="pl-export">
    <Button variant="primary" disabled={!count || busy!=null} aria-haspopup="dialog" aria-expanded={open}
      onClick={()=>{setOpen(true);setResult(null);setError(null)}}>Export plan to GitHub / Linear / Jira →</Button>
    {open&&<div className="inst-scrim" onClick={close}>
      <div className="inst-modal inst-modal--wide" role="dialog" aria-modal="true" aria-labelledby="plan-export-title"
        ref={dialog} onClick={e=>e.stopPropagation()}>
        <header className="inst-modal__head">
          <div><span className="inst-modal__eyebrow">[ {count} planned items · {items.reduce((sum,i)=>sum+i.effort.days,0)} developer-days ]</span>
            <h2 id="plan-export-title">Export capacity plan</h2></div>
          <Button disabled={!!busy} onClick={close} aria-label="Close export">×</Button>
        </header>
        <div className="inst-modal__body">
          <p className="inst-modal__copy">Send planned items as separate issues. EchoLens remembers which ones were already sent to avoid duplicates.</p>
          {trackers.error?<ErrorState title="Couldn't read your issue trackers" onRetry={trackers.reload}/>:trackers.loading?<p role="status">Reading connected trackers…</p>:
          <div className="pl-destinations">
            {(["github","linear","jira"] as const).map(id=>{
              const label=id==="github"?"GitHub Issues":id==="linear"?"Linear":"Jira";
              const ready=trackers.data?.trackers.some(t=>t.id===id&&t.configured);
              const url=formatRoute({screen:id==="github"?"sources":"settings",productId,params:id==="github"?{}:{section:"integrations"}});
              return <div key={id}>
                <strong>{label}</strong>
                {ready?<Button variant="primary" loading={busy===id} disabled={busy!=null} onClick={()=>void send(id)}>Send {count} items →</Button>:
                  <a href={url}>Connect in {id==="github"?"Sources":"Integrations"} ↗</a>}
              </div>;
            })}
            <div><strong>Markdown</strong>
              <a href={"data:text/markdown;charset=utf-8,"+encodeURIComponent(markdown)} download="EchoLens-plan.md">Download plan ↓</a>
            </div>
          </div>}
          <details className="pl-export-preview" open>
            <summary>Included in export · {count} items</summary>
            <ol>{items.map((item,i)=><li key={i}>{item.summary} · {item.effort.days}d</li>)}</ol>
          </details>
      {error&&<p role="alert" className="pl-muted">{error}</p>}
      {result&&<div role="status" className="pl-stack">{result.results.map(r=><div key={r.key}>
        {r.url?<a href={r.url} target="_blank" rel="noreferrer">{r.title} ↗</a>:<strong>{r.title}</strong>}
        <span> · {r.status === "created"?"Sent":r.status === "existing"?"Already sent":r.error??"Couldn't send — try again"}</span>
      </div>)}</div>}
        </div>
        <footer className="inst-modal__foot"><span className="inst-modal__hint">Only connected trackers can receive issues</span>
          <Button variant="ghost" disabled={!!busy} onClick={close}>Close</Button></footer>
      </div>
    </div>}
  </section>;
}
