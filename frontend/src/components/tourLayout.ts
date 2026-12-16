/** Keep all measurements in viewport CSS pixels. Only move the underlying
 * scrollport. The spotlight always encloses a real, complete element. */
type Box = Pick<DOMRect, "left" | "right" | "top" | "bottom" | "width" | "height">;
type Bounds = Pick<Box, "left" | "right" | "top" | "bottom">;
const inside = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max));
const pad = 4, gap = 14;
const rect = (s: string) => document.querySelector(s)?.getBoundingClientRect();

function available() {
  const vv = window.visualViewport;
  const left = vv?.offsetLeft ?? 0, top = vv?.offsetTop ?? 0;
  const width = vv?.width ?? innerWidth, height = vv?.height ?? innerHeight;
  const nav = rect(".el-bottom-nav");
  const bar = document.querySelector(".cv-bar");
  const fixed = bar && getComputedStyle(bar).position === "sticky" ? bar.getBoundingClientRect().bottom : 0;
  return {
    left: Math.max(left, rect(".instrument-rail")?.right ?? 0) + 8,
    right: left + width - 8,
    top: Math.max(top, rect(".el-demo-banner")?.bottom ?? 0, rect(".el-topbar__inner")?.bottom ?? 0, fixed) + 8,
    bottom: Math.min(top + height, nav?.height ? nav.top : Infinity) - 8,
  };
}

function ancestors(el: HTMLElement, area: Bounds) {
  const bounds = { ...area };
  let scroll: HTMLElement | null = null;
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    const style = getComputedStyle(p);
    const b = p.getBoundingClientRect();
    if (/auto|scroll/.test(style.overflowY) && p.scrollHeight > p.clientHeight + 1) scroll ??= p;
    // A clipped badge or title moves with the enclosing card. Its parent's
    // current position is not a limit on how far the list can scroll.
    if (scroll && /auto|scroll|hidden|clip/.test(style.overflowY)) {
      bounds.top = Math.max(bounds.top, b.top);
      bounds.bottom = Math.min(bounds.bottom, b.bottom);
    }
  }
  return { bounds, scroll };
}

function place(el: HTMLElement, card: Box, area: Bounds, header: boolean) {
  const r = el.getBoundingClientRect();
  if (!r.height || !r.width || card.height > area.bottom - area.top + 0.5) return null;
  const {bounds, scroll} = header ? {bounds:{...area, top:0}, scroll:null} : ancestors(el, area);
  const low = bounds.top + pad, high = bounds.bottom - r.height - pad;
  const side = r.right + gap + card.width <= area.right ? r.right + gap
    : r.left - gap - card.width >= area.left ? r.left - gap - card.width : null;
  const center = inside(r.left + (r.width - card.width)/2, area.left, area.right - card.width);
  if (high + 0.5 < low) return null;

  // Compute reachable positions before scrolling. This avoids moving back
  // and forth when a card is close to the end of a short list.
  const from = scroll?.scrollTop ?? 0;
  const minTop = r.top - (scroll ? scroll.scrollHeight - scroll.clientHeight - from : 0);
  const maxTop = r.top + from;
  const ranges = side !== null
    ? [{ min:low, max:high, align:"side" }]
    : [{ min:low, max:Math.min(high,area.bottom-card.height-gap-r.height), align:"below" },
       { min:Math.max(low,area.top+card.height+gap), max:high, align:"above" }];
  const candidates = ranges
    .map(o=>({...o, min:Math.max(o.min,minTop), max:Math.min(o.max,maxTop)}))
    .filter(o=>o.max+0.5 >= o.min)
    .map(o=>({...o, top:inside(r.top,o.min,o.max)}))
    .sort((a,b)=>Math.abs(a.top-r.top) - Math.abs(b.top-r.top));
  const chosen = candidates[0];
  if (!chosen) return null;
  if (scroll && Math.abs(r.top-chosen.top) > 0.5) {
    scroll.scrollTo({top:from+r.top-chosen.top, behavior:"instant"});
  }
  const actual = el.getBoundingClientRect();
  const top = chosen.align === "below" ? Math.max(area.top, actual.bottom + gap)
    : chosen.align === "above" ? actual.top - card.height - gap
    : inside(actual.top,area.top,area.bottom-card.height);
  return {
    spot:{left:actual.left-pad,top:actual.top-pad,width:actual.width+2*pad,height:actual.height+2*pad},
    position:{left:side ?? center,top},
  };
}

export function positionTour(card: HTMLElement, target: HTMLElement | null, compact: string, header: boolean) {
  const area = available();
  const height = Math.max(0,area.bottom - area.top);
  card.style.maxHeight = height + "px";
  const box = card.getBoundingClientRect();
  if (target) {
    for (const candidate of [target, ...target.querySelectorAll<HTMLElement>(compact)]) {
      const placed = place(candidate, box, area, header);
      if (placed) return {...placed, target:candidate};
    }
  }
  return {spot:null, target:null, position:{left:(area.left+area.right-box.width)/2,top:area.top+(height-box.height)/2}};
}
