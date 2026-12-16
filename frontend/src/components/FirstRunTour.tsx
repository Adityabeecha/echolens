import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Screen } from "../nav";
import { Button } from "../ui";
import { Icon } from "./Icon";
import { positionTour } from "./tourLayout";

const STEPS = [
  {
    section: "Today", title: "Start with the biggest issue", next: "Problems",
    body: "Open the top problem to see the reviews behind its estimated rating impact.",
    short: "This is the problem to review first.",
    detail: "h2, .today-measures, .el-btn--primary",
  },
  {
    section: "Problems", title: "Compare the evidence", next: "Finding",
    body: "Look for the same problem here. Its verdict describes the strength of the evidence. Use the filters to compare it with other reports.",
    short: "Find the same issue and check its verdict.",
    detail: ".record-body strong, .record-meta, .record-foot",
  },
  {
    section: "Finding", title: "Check the original source", next: "Ask",
    body: "Select a citation in the finding to read the original evidence. Check what it supports before deciding on a fix.",
    short: "This exhibit supports a claim in the finding.",
    detail: ".cf-exhibit__quote, .cf-exhibit__meta, .cv-exhibit-verified",
  },
  {
    section: "Ask", title: "Follow up with a question", next: "",
    body: "Use Ask from any page to investigate a release, a crash or a feature request. Follow the source links to check the answer.",
    short: "Open Ask from any page to follow up.",
    detail: "kbd",
  },
];

interface Props {
  onClose: () => void;
  onNavigate: (screen: Screen) => void;
  onOpenCase: (id: number) => void;
}

function launcher() {
  return Array.from(document.querySelectorAll<HTMLElement>('button[aria-label="Guided tour"], button[aria-controls="el-workspace-menu"]'))
    .filter(node=>node.getBoundingClientRect().width>0 && !node.closest("#el-workspace-menu"))
    .sort((a,b)=>Number(b.getAttribute("aria-label") === "Guided tour") - Number(a.getAttribute("aria-label") === "Guided tour"))[0];
}

/** Today is the only authority on the lead case. Never select a different
 * investigation when the underlying list is loading, filtered or empty. */
export function FirstRunTour({ onClose, onNavigate, onOpenCase }: Props) {
  const [index, setIndex] = useState(0);
  const [caseId, setCaseId] = useState<number | null | undefined>(undefined);
  const [fallback, setFallback] = useState("");
  const [compact, setCompact] = useState(false);
  const [layout, setLayout] = useState<ReturnType<typeof positionTour> | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const step = STEPS[index];
  const last = index === STEPS.length - 1;
  const go = useCallback((n: number) => {
    if (n === index || (caseId === undefined && n !== 0)) return;
    setLayout(null);
    setFallback("");
    setIndex(n);
  }, [index, caseId]);

  useLayoutEffect(() => {
    const card = cardRef.current!;
    const shell = card.closest(".el-shell")!;
    const opener = document.activeElement;
    const behind = Array.from(shell.children).filter((el): el is HTMLElement =>
      el instanceof HTMLElement && !el.contains(card) && !el.inert);
    behind.forEach(el=>{el.inert=true});
    return () => {
      behind.forEach(el=>{el.inert=false});
      const restore = opener instanceof HTMLElement && opener.isConnected && opener.matches("button") && opener.offsetWidth
        ? opener : launcher();
      restore?.focus({preventScroll:true});
    };
  }, []);

  useEffect(() => {
    if(index === 0) onNavigate("today");
    if(index === 1 || (index === 2 && !caseId)) onNavigate("cases");
    if(index === 2 && caseId) onOpenCase(caseId);
    if(index === 3) onNavigate("ask");
    cardRef.current?.focus({preventScroll:true});
    // Changing routes changes the callbacks. Only a new step should navigate.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);

  useLayoutEffect(() => {
    const card = cardRef.current!;
    const main = document.querySelector<HTMLElement>("#main-content")!;
    let raf = 0;
    let active: HTMLElement | null = null;
    let watched: HTMLElement | null = null;
    const schedule = () => { if (!raf) raf = requestAnimationFrame(sync); };
    const resize = new ResizeObserver(schedule);
    const observer = new MutationObserver(schedule);
    const sync = () => {
      raf = 0;
      setCompact(window.innerWidth < 768 || window.innerHeight <= 650);
      let target: HTMLElement | null = null;
      let note = "";
      if (index === 0) {
        const intro = main.querySelector<HTMLElement>('.today-intro[aria-busy="false"]');
        if (intro) {
          const id = Number(intro.dataset.focusId) || null;
          setCaseId(id);
          target = main.querySelector(".today-focus");
          if (!id) note = "There is no lead investigation to show. Today will surface a problem when there is enough feedback.";
        }
      } else if (index === 1) {
        target = main.querySelector('.problem-record[data-case-id="'+caseId+'"]');
        if(!target && main.querySelector('.pr-screen[aria-busy="false"]')) note = caseId
          ? "This problem has left the active list. You can still inspect its finding in the next step."
          : "When problems appear, filter them by verdict or source to compare the evidence.";
      } else if (index === 2) {
        const screen = main.querySelector('.cv-screen[data-investigation="'+caseId+'"]');
        target = screen?.querySelector<HTMLElement>(".cv-exhibit-wrap[data-cited]") ?? null;
        if (!caseId) note = "After the first investigation, open its finding to inspect the evidence.";
        else if (!target && (screen?.getAttribute("data-citations-ready")==="true" || main.querySelector('[role="alert"]')))
          note = "No cited exhibit is available for this finding. Review the evidence gaps before acting.";
      } else {
        target = document.querySelector('.el-ask-field[data-tour="ask"]');
      }
      if (watched !== target) {
        if(watched) resize.unobserve(watched);
        watched = target;
        if(target) resize.observe(target);
      }
      const next = positionTour(card,target,step.detail,index===3);
      if(active!==next.target){
        active?.removeAttribute("data-tour-target");
        active=next.target;
        active?.setAttribute("data-tour-target",String(index+1));
      }
      setFallback(note);
      setLayout(next);
    };
    resize.observe(card);
    resize.observe(main);
    observer.observe(main,{subtree:true,childList:true,attributes:true,attributeFilter:["aria-busy","data-citations-ready","data-focus-id","data-cited"]});
    sync();
    schedule();
    window.addEventListener("resize", schedule);
    window.addEventListener("scroll",schedule,true);
    window.visualViewport?.addEventListener("resize",schedule);
    return () => {
      cancelAnimationFrame(raf);
      resize.disconnect();
      observer.disconnect();
      active?.removeAttribute("data-tour-target");
      window.removeEventListener("resize",schedule);
      window.removeEventListener("scroll",schedule,true);
      window.visualViewport?.removeEventListener("resize",schedule);
    };
  }, [index,step,caseId,compact]);

  useEffect(() => {
    const key = (e:KeyboardEvent) => {
      const card=cardRef.current;
      if(!card || e.altKey || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase()!=="k")) return;
      if(e.key==="Escape") onClose();
      else if(e.key==="ArrowRight" && !last) go(index+1);
      else if(e.key==="ArrowLeft" && index) go(index-1);
      else if(e.key==="Tab"){
        const controls=Array.from(card.querySelectorAll<HTMLElement>('button:not(:disabled)'));
        const at=controls.indexOf(document.activeElement as HTMLElement);
        const next=at<0 ? (e.shiftKey?controls.length-1:0) : (at+(e.shiftKey?-1:1)+controls.length)%controls.length;
        controls[next]?.focus();
      } else if(!((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="k")) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener("keydown",key,true);
    return ()=>window.removeEventListener("keydown",key,true);
  },[go,index,last,onClose]);

  const ready = caseId !== undefined;
  return <div className="tour-layer" data-stage={index+1}>
    <div className="tour-blocker" aria-hidden onMouseDown={e=>e.preventDefault()} />
    {layout?.spot ? <div className="tour-spotlight" aria-hidden style={layout.spot}/> : <div className="tour-scrim" aria-hidden onMouseDown={e=>e.preventDefault()}/>}
    <div ref={cardRef} className="tour-card" role="dialog" aria-modal="true" aria-labelledby="el-tour-title"
      aria-describedby="el-tour-copy" tabIndex={-1} style={layout?.position}>
      <div className="tour-card__head">
        <span className="tour-card__tag">[ Tour 0{index+1} / 04 · {step.section} ]</span>
        <button type="button" className="tour-card__close" onClick={onClose} aria-label="Close tour"><Icon name="close" size={14}/></button>
      </div>
      <h2 id="el-tour-title" className="tour-card__title">{step.title}</h2>
      <p className="tour-card__body" id="el-tour-copy" aria-live="polite">{fallback || (compact?step.short:step.body)}</p>
      <div className="tour-card__dots" aria-label={`Step ${index+1} of 4`}>
        {STEPS.map((s,n)=><button type="button" key={s.section} aria-current={n===index?"step":undefined}
          aria-label={`Go to step ${n+1}: ${s.section}`} disabled={!ready&&n!==0} className={n===index?"is-active":""} onClick={()=>go(n)}/>)}
      </div>
      <div className="tour-card__actions">
        <Button variant="ghost" size="sm" onClick={index?()=>go(index-1):onClose}>{index?"← Back":"Skip tour"}</Button>
        <Button variant="primary" size="sm" disabled={!ready} onClick={last?onClose:()=>go(index+1)}>{last?"Finish tour →":`Next: ${step.next} →`}</Button>
      </div>
    </div>
  </div>;
}
