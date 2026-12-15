import { useEffect, useRef, useState } from "react";
import { PlanKind, PlanItem, PlanOverride, RequestPlanItem, api, canReview, isGuest } from "../api";
import { EmptyState, PillTabs, SerifHeadline, StatTile } from "../components/casefile";
import { Scale } from "../components/Scale";
import { useAsync, useMediaQuery } from "../hooks";
import { Button, ErrorState, ScreenBody, Skeleton } from "../ui";
import { PlanRow } from "./plan/PlanRow";
import { PlanExport } from "./plan/PlanExport";
import { keyOf, planHeadline, preview } from "./plan/model";
import { usePlan } from "./plan/usePlan";
import "./plan/plan.css";

type SpecModalType=typeof import("../components/SpecModal").SpecModal;
interface Props { target?: string; initialKind?: PlanKind; onOpenInvestigation:(id:number,status?:string)=>void;onGoCases:()=>void;onBack:()=>void;backLabel:string }
export function Backlog({target,initialKind,onOpenInvestigation,onGoCases,onBack,backLabel}:Props) {
  const state=usePlan(initialKind);
  const itemsRef=useRef<HTMLDivElement>(null);
  const ready=!!state.plan && !!state.draft;
  useEffect(()=>{
    if(!target || !ready || !itemsRef.current)return;
    const item=Array.from(itemsRef.current.querySelectorAll<HTMLElement>("[data-plan-key]")).find(el=>el.dataset.planKey===target);
    if(!item)return;
    item.scrollIntoView({block:"center"});
    item.tabIndex=-1;
    item.focus({preventScroll:true});
  },[target,ready]);
  const compact=useMediaQuery("(max-width: 767px)");
  const cases=useAsync(()=>api.cases(),[]);
  const [spec,setSpec]=useState<{item:RequestPlanItem;Modal:SpecModalType}|null>(null);
  const reviewer=canReview()&&!isGuest();
  if(!state.plan||!state.draft)return <div className="plan-v2"><ScreenBody>{state.error?<ErrorState title="Couldn't build your plan" detail={state.error} onRetry={state.reload}/>:<Skeleton rows={5} height={64}/>}</ScreenBody></div>;
  const draft=state.draft,plan=preview(state.plan,draft);
  const pool=[...state.plan.proposed,...state.plan.deferred];
  const requests=pool.filter(item=>item.kind==="request").length;
  const remaining=Number((draft.capacity_days-plan.committed_days).toFixed(1));
  const included=new Set(plan.proposed.map(keyOf));
  const headline=draft.kind==="all" ? "Full backlog · "+pool.length+" prioritized items"
    : draft.kind==="requests" && requests ? "Top user requests · "+plan.request_reviews+" reviews in this plan"
    : plan.projected_stars>0 ? "Fix "+(plan.proposed.length===1?"this problem":"these "+plan.proposed.length)+" this quarter — prevent ~"+plan.projected_stars.toFixed(2)+"★ of further drift"
    : planHeadline(plan);
  const hunches=(cases.data?.cases??[]).filter(c=>c.id!=null&&c.status==="needs_human");
  const setOverride=(id:number|string,patch:PlanOverride|null)=>{
    const overrides={...draft.overrides};
    if(patch==null)delete overrides[String(id)];else overrides[String(id)]={...overrides[String(id)],...patch};
    state.change({...draft,overrides});
  };
  const toggle=(item:PlanItem,inPlan:boolean)=>{
    const id=keyOf(item);
    state.change({...draft,included:inPlan?draft.included.filter(x=>x!==id):[...draft.included.filter(x=>x!==id),id],
      excluded:inPlan?[...draft.excluded.filter(x=>x!==id),id]:draft.excluded.filter(x=>x!==id)});
  };
  const open=async(item:PlanItem)=>{
    if(reviewer&&state.pending&&!await state.flush())return;
    if(item.kind === "request"){
      const {SpecModal}=await import("../components/SpecModal");setSpec({item,Modal:SpecModal});
    }else onOpenInvestigation(item.investigation_id,"resolved");
  };
  const row=(item:PlanItem,inPlan:boolean,rank?:number)=><PlanRow rank={rank} key={keyOf(item)} item={item} inPlan={inPlan} editable={reviewer}
    segments={plan.segments??[]} note={plan.notes[String(keyOf(item))]} caseRow={item.kind === "request"?undefined:cases.data?.cases.find(r=>r.id===item.investigation_id)}
    onOpen={()=>void open(item)} onToggle={()=>toggle(item,inPlan)} onOverride={p=>setOverride(keyOf(item),p)}/>;
  const exportReady=async()=>{state.change({...draft});return state.flush();};
  return <div className="plan-v2"><ScreenBody><div className="pl-page">
    <div className="pl-intro"><div className="pl-actions"><Button variant="quiet" onClick={onBack}>← {backLabel === "Cases" ? "All problems" : backLabel}</Button><span className="pl-muted">{plan.product} · this quarter</span></div>
      <SerifHeadline>{headline}</SerifHeadline>
      <p className="pl-muted">{draft.kind === "requests" ? "Ranked by demand and effort within your capacity for the quarter." : draft.kind === "all" ? "Compare demand for requests with the impact of bugs. Adjust capacity to see what fits." : "Projected impact over 30 days, based on complaint volume. Existing ratings stay until they age out."}</p>
    </div>
    <PillTabs label="What to plan" value={draft.kind} onChange={kind=>state.change({...draft,kind})} panelId="plan-items"
      tabs={[
        {id:"bugs",label:(compact?"Bugs":"Bugs to fix")+" · "+(pool.length-requests)},
        {id:"requests",label:(compact?"Requests":"Users are asking for")+" · "+requests},
        {id:"all",label:(compact?"All":"Everything")+" · "+pool.length},
      ]}/>
    <section className="pl-capacity" aria-label="Plan capacity">
      <label htmlFor="plan-capacity">Your capacity · <strong>{draft.capacity_days} developer-days</strong></label>
      <Scale id="plan-capacity" min={10} max={60} value={draft.capacity_days} unit=" days"
        onChange={capacity_days=>state.change({...draft,capacity_days})} />
      <div className="pl-stats" aria-live="polite">
        <StatTile value={plan.proposed.length+" items"} caption={plan.committed_days+" / "+draft.capacity_days+" days allocated"} />
        <StatTile value={draft.kind==="requests"?plan.request_reviews:plan.complaints} caption={draft.kind==="requests"?"Requesting reviews":"Complaint matches"} />
        <StatTile tone={plan.projected_stars>0?"good":"neutral"} value={plan.projected_stars>0?"~"+plan.projected_stars.toFixed(2)+"★":remaining+" days"}
          caption={plan.projected_stars>0?"Potential drift prevented":"Capacity remaining"} />
      </div>
      <p className="pl-muted" role="status">{!reviewer?"Preview only. A reviewer can save and send the plan.":state.saving?"Saving your plan…":state.pending?"Edits ready to save…":plan.owned?"Plan saved.":"Suggested plan — your edits will save automatically."}
        {plan.committed_days>draft.capacity_days&&" Your pinned choices exceed capacity. Move an item to Next time or raise capacity."}</p>
      {target && !pool.some(item=>String(keyOf(item))===target) && <p className="pl-muted" role="status">That item is outside the current plan. Review other candidates below.</p>}
      {state.error&&<p role="alert">{state.error} <Button variant="quiet" onClick={()=>void state.flush()}>Retry save</Button></p>}
    </section>
    <div ref={itemsRef} id="plan-items" role="tabpanel" aria-label="Planned items" tabIndex={0} className="pl-stack">
      {draft.kind === "all" && plan.ranked.length>0 ? (
        <section className="pl-table" aria-label="Prioritized backlog">
          <div className="pl-columns" aria-hidden="true"><span>Rank</span><span>Type</span><span>Item title</span><span>Signals</span><span>Effort</span><span>In plan</span></div>
          {plan.ranked.map((item,i)=>row(item,included.has(keyOf(item)),i+1))}
        </section>
      ) : <>
      <SerifHeadline as="h2" size="section">In the plan · {plan.proposed.length}</SerifHeadline>
      {plan.proposed.length?plan.proposed.map(i=>row(i,true)):<EmptyState title="Nothing fits this selection yet." action={<Button onClick={onGoCases}>See all problems</Button>}>
        {plan.deferred.length?"Raise capacity or add one of the items below. Your explicit choices stay yours.":draft.kind === "requests"?"Repeated requests from your reviews will appear here. Connect feedback or check your sources to bring more in.":hunches.length?"Only proven problems are planned. These were looked into but are still hunches — approve one and it can be planned:":"Investigate a review spike first. Problems with a finding and no checked fix become planning candidates."}
        {/* "No problems ready" with two hunches sitting one screen away gave no next step. */}
        {!plan.deferred.length&&draft.kind!=="requests"&&hunches.length>0&&<span style={{display:"flex",flexDirection:"column",gap:6,marginTop:12,alignItems:"center"}}>
          {hunches.slice(0,5).map(h=><Button key={h.id} size="sm" variant="ghost" onClick={()=>onOpenInvestigation(h.id!,h.status)}>#{h.id} · {h.title}</Button>)}
        </span>}</EmptyState>}
      <section className="pl-cut pl-stack"><SerifHeadline as="h2" size="section">Next time · {plan.deferred.length}</SerifHeadline>
        {plan.deferred.length?plan.deferred.map(i=>row(i,false)):<p className="pl-muted">Everything in this selection fits. Lower capacity to compare a smaller plan.</p>}
      </section>
      </>}
    </div>
    <div className="pl-remaining">{remaining<0 ? "Over capacity" : "Capacity remaining"} · {Math.abs(remaining)} developer-days</div>
    {reviewer&&<PlanExport kind={draft.kind} flush={exportReady} items={plan.proposed}/>}
    <details className="pl-context"><summary>How this plan is ranked · history and assumptions</summary><div className="pl-stack">
      <p className="pl-muted">Problems are ranked by impact for each developer-day. Requests use demand for each developer-day. Everything compares each item with the best of its own kind. Your pins and exclusions win over automatic choices.</p>
      <p className="pl-muted">{plan.unknown_effort} items use an estimated effort. Set effort, impact or priority group on a row to adjust it. No requesting review is counted as a promised rating improvement.</p>
      <p className="pl-muted">{Math.round(plan.resolution_rate*100)}% of resolved problems led to a checked fix.{plan.median_fix_days!=null&&` Past fixes took a median of ${plan.median_fix_days} days.`}</p>
      {plan.request_weight&&<p className="pl-muted">{plan.request_weight.why}</p>}
      <Button variant="quiet" onClick={onGoCases}>Review all problems</Button>
    </div></details>
  </div>{spec&&<spec.Modal slug={spec.item.slug} title={spec.item.summary} onClose={()=>setSpec(null)}/>}</ScreenBody></div>;
}
