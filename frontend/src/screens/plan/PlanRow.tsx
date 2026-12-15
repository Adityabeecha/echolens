import { CaseRow, PlanItem, PlanOverride, PlanSegment } from "../../api";
import { Dropdown, ListRow, stampFor } from "../../components/casefile";
import { Button } from "../../ui";
import { keyOf } from "./model";

export function PlanRow({item,rank,inPlan,editable,segments,note,caseRow,onOpen,onToggle,onOverride}: {
  item:PlanItem; rank?:number; inPlan:boolean; editable:boolean; segments:PlanSegment[]; note?:string; caseRow?:CaseRow;
  onOpen:()=>void; onToggle:()=>void; onOverride:(patch:PlanOverride|null)=>void;
}) {
  const request=item.kind === "request";
  const detail=request ? `${item.count} requesting reviews · ${item.happy_count} rated 4–5★`
    : `${item.volume} complaint matches · ${item.projected.confident?`could prevent ${item.projected.stars.toFixed(2)}★ more drift`:"rating effect not measured"}`;
  return <article className="pl-row" data-plan-key={String(keyOf(item))}>
    {rank!=null ? <div className="pl-columns">
      <span>{String(rank).padStart(2,"0")}</span>
      <span className={request?"pl-type request":"pl-type"}>{request?"Request":"Bug"}</span>
      <button type="button" onClick={onOpen}>{item.summary}</button>
      <span>{request ? item.count+" requests" : item.volume+" matches"}</span>
      <span>{item.effort.days}d</span>
      {editable ? <button type="button" className="pl-switch" role="switch" aria-checked={inPlan}
        aria-label={"Include "+item.summary} onClick={onToggle} /> : <span>{inPlan?"Yes":"No"}</span>}
    </div> : <ListRow variant={request?"request":stampFor(caseRow ?? item)} title={item.summary} detail={detail} onClick={onOpen}/>}
    <div className="pl-row-controls">
      {rank==null && <span className="pl-effort">{editable && <Button size="sm" aria-label={`Decrease effort for ${item.summary}`} disabled={item.effort.days<=.5}
        onClick={()=>onOverride({effort_days:Math.max(.5,item.effort.days-(item.effort.days<=2?.5:1))})}>−</Button>}
        <span>{item.effort.days} developer-days{!item.effort.known && !item.effort.overridden?" · estimate":""}</span>
        {editable && <Button size="sm" aria-label={`Increase effort for ${item.summary}`} disabled={item.effort.days>=365}
          onClick={()=>onOverride({effort_days:Math.min(365,item.effort.days+(item.effort.days<2?.5:1))})}>+</Button>}</span>}
      {editable && rank==null && <Button size="sm" variant="ghost" onClick={onToggle}>{inPlan?"Next time":"Add to plan"}</Button>}
      <details className="pl-row-detail"><summary>{rank==null?"Why this is here · estimates":"View estimates"}</summary>
        <div className="pl-stack">
          <p className="pl-muted">{request?"Requests are ranked by demand for each developer-day. A request has no measured rating loss.":item.projected.basis}</p>
          <p className="pl-muted">{request
            ? `${item.avg_rating == null ? "Average rating not recorded" : `${item.avg_rating.toFixed(1)}★ average rating among requesting reviews`}. ${item.happy_count} reviews rated 4–5★ contribute extra weight to demand.`
            : <span title={`Severity score ${item.severity.score.toFixed(2)}; higher means worse`}>{item.severity.band} impact · open for {item.persistence_days} days</span>}</p>
          <p className="pl-muted">Effort: {item.effort.basis}. {item.effort.overridden&&"Set by you."}</p>
          {item.impact?.overridden&&<p className="pl-muted">Your impact choice weights planning value by {item.impact.factor}×.</p>}
          {item.segment&&<p className="pl-muted">{item.segment.label} weights planning value by {item.segment.factor}×. {item.segment.why}</p>}
          {note&&<p>{note}</p>}
          {request ? item.verbatims.map((quote,i)=><blockquote key={i} className="pl-quote">“{quote}”</blockquote>)
            : <p className="pl-muted">{item.evidence_count} cited proof items · <span title={item.evidence_refs.join(" · ")}>Open the problem to read the sources.</span></p>}
          {editable && <div className="pl-actions">
            {rank!=null&&<label>Developer-days
              <input type="number" className="pl-input" min=".5" max="365" step=".5" key={item.effort.days}
                defaultValue={item.effort.days} onBlur={e=>{
                  const days=e.currentTarget.valueAsNumber;
                  if (e.currentTarget.validity.valid && days>=.5) onOverride({effort_days:days});
                  else e.currentTarget.value=String(item.effort.days);
                }} />
            </label>}
            {item.impact&&<label>Impact <Dropdown label={`Impact for ${item.summary}`} value={String(item.impact.level)}
              options={[1,2,3,4,5].map(n=>({value:String(n),label:`${n} · ${["","Minimal","Low","Medium","High","Critical"][n]}`}))}
              onChange={v=>onOverride({impact:Number(v)})}/></label>}
            <label>Priority group <Dropdown label={`Priority group for ${item.summary}`} value={item.segment?.key??""}
              options={[{value:"",label:"None"},...segments.map(s=>({value:s.key,label:s.label}))]}
              onChange={v=>onOverride({segment:v||null})}/></label>
            <Button variant="quiet" onClick={()=>onOverride(null)}>Reset estimates</Button>
          </div>}
        </div>
      </details>
    </div>
  </article>;
}
