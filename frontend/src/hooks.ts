import { useCallback, useEffect, useRef, useState } from "react";
import { api, TraceStep } from "./api";
import { isAbortError, withSignal } from "./requestState";

/** Live `window.matchMedia(query).matches`, re-rendering when it flips. */
export function useMediaQuery(query: string): boolean {
  const get = () => typeof window !== "undefined" && !!window.matchMedia?.(query).matches;
  const [matches, setMatches] = useState(get);
  useEffect(() => {
    const mq = window.matchMedia?.(query);
    if (!mq) return;
    const on = () => setMatches(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [query]);
  return matches;
}

/**
 * The rendered width of an element, kept current by a ResizeObserver, so a
 * chart can draw at its real size. 0 until measured (callers reserve height,
 * so nothing shifts when it arrives).
 */
export function useElementWidth<E extends HTMLElement>(): [(node: E | null) => void, number] {
  const [width, setWidth] = useState(0);
  const observer = useRef<ResizeObserver | null>(null);
  const ref = useCallback((node: E | null) => {
    observer.current?.disconnect();
    observer.current = null;
    if (!node) return;
    setWidth(node.getBoundingClientRect().width);
    if (typeof ResizeObserver === "undefined") return;
    observer.current = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w != null) setWidth((prev) => (Math.abs(prev - w) >= 1 ? w : prev));
    });
    observer.current.observe(node);
  }, []);
  return [ref, width];
}

// ── stale-while-revalidate cache ─────────────────────────────────────────
//
// Revisiting a screen used to start from nothing: a skeleton, then the same
// data it showed a moment ago. Each useAsync now keeps its last successful
// result in memory, keyed by WHERE it is called from plus its deps, renders it
// immediately on the next mount, and revalidates in the background. Only a
// true first load is `loading`. Writes never go through here.
//
// The key is the call site, not `fn.toString()`: minified bundles give
// different functions identical source text (`()=>t(n)`), which would have
// served one screen another screen's data. Cleared on product switch and on
// sign-out, so nothing crosses a product or a user.
const CACHE_MAX = 200;
const asyncCache = new Map<string, { value: unknown; at: number }>();
const inFlightCache = new Map<string, Promise<unknown>>();

/** Drop every cached read. Call on product switch and sign-out. */
export function clearAsyncCache(): void {
  asyncCache.clear();
  inFlightCache.clear();
}

function remember(key: string, value: unknown): void {
  asyncCache.delete(key);              // re-insert = most recent
  asyncCache.set(key, { value, at: Date.now() });
  if (asyncCache.size > CACHE_MAX) asyncCache.delete(asyncCache.keys().next().value as string);
}

/** "file:line:col" of the component that called useAsync, or "" if unknown. */
function callSite(): string {
  // Frames only: V8 prefixes the stack with an "Error" line, Firefox and
  // Safari do not. Then [0] callSite, [1] useAsync, [2] the caller. Function
  // names are mangled in production, so the frame is identified by position
  // and kept whole (url:line:col is unique per call site).
  const frames = (new Error().stack ?? "").split("\n").filter((l) => /(^\s*at\s|@)/.test(l));
  return (frames[2] ?? "").trim();
}

function depsKey(deps: unknown[]): string {
  try {
    return JSON.stringify(deps);
  } catch {
    return String(deps.length);
  }
}

// Async loader with loading/error/reload and a stale-while-revalidate cache.
//
// Every read the loader starts is cancelled when its deps change or the
// component unmounts (screen or product switched), and is timed out by the
// api layer — so `loading` always ends, in data or in an error the screen's
// ErrorState can offer a Retry for. A read cancelled by a product switch while
// this loader is still mounted (the sidebar, say) is simply asked again.
//
// `loading` is true only while there is nothing to show; `refreshing` is true
// while a cached result is being revalidated. Pass `opts.key` to share a cache
// entry between call sites deliberately.
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[] = [], opts?: { key?: string; staleTime?: number }): {
  data: T | null;
  error: string | null;
  loading: boolean;
  refreshing: boolean;
  reload: () => void;
} {
  const site = useRef<string | null>(null);
  if (site.current == null) site.current = callSite() || fn.toString();
  const key = `${opts?.key ?? site.current}|${depsKey(deps)}`;
  const cached = asyncCache.get(key);
  const hit = cached !== undefined;
  const [data, setData] = useState<T | null>(() => (hit ? (cached.value as T) : null));
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(!hit);
  const [refreshing, setRefreshing] = useState(false);
  const [tick, setTick] = useState(0);
  // Monotonic request id. `alive` alone only cancels on dep change; two reloads
  // fired close together could still resolve out of order and let the SLOWER,
  // older response overwrite the newer one.
  const seq = useRef(0);

  useEffect(() => {
    let alive = true;
    const mine = ++seq.current;
    const current = () => alive && seq.current === mine;
    const ctl = new AbortController();
    const entry = asyncCache.get(key);
    if (entry !== undefined) {
      setData(entry.value as T);
      setLoading(false);
      // Skip redundant background revalidation when within staleTime (unless explicitly reloaded).
      if (tick === 0 && opts?.staleTime && Date.now() - entry.at < opts.staleTime) {
        setRefreshing(false);
        return () => { alive = false; };
      }
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    let again = false;
    const sharedKey = opts?.key ? key : null;
    let promise: Promise<T>;
    if (sharedKey && tick === 0 && inFlightCache.has(sharedKey)) {
      promise = inFlightCache.get(sharedKey) as Promise<T>;
    } else {
      promise = Promise.resolve().then(() => withSignal(ctl.signal, fn));
      if (sharedKey) {
        inFlightCache.set(sharedKey, promise);
        promise.finally(() => { if (inFlightCache.get(sharedKey) === promise) inFlightCache.delete(sharedKey); });
      }
    }
    promise
      .then((d) => current() && (remember(key, d), setData(d), setError(null)))
      .catch((e) => {
        if (!current()) return;
        if (isAbortError(e)) {
          // Not our own cancellation (that only happens once we are stale),
          // so a product switch cut it off: ask again for the new product.
          again = !ctl.signal.aborted;
          return;
        }
        setError(e instanceof Error ? e.message : String(e));
      })
      .finally(() => {
        if (!current()) return;
        if (again) setTick((t) => t + 1);
        else { setLoading(false); setRefreshing(false); }
      });
    return () => {
      alive = false;
      // Don't abort a shared in-flight request that another subscriber still awaits.
      if (!sharedKey) ctl.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);

  // Stable identity so passing it as a prop does not defeat memoisation.
  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data, error, loading, refreshing, reload };
}

/**
 * Dialog behaviour, in one place: Escape closes, focus moves in on open and
 * returns on close, and Tab cycles inside rather than escaping behind.
 *
 * Every modal previously implemented some subset of this. `NewCaseModal` had
 * none of it, and none of the three moved focus at all — so opening a dialog
 * with the keyboard left you tabbing through the page underneath it, with no
 * visible indication of where you were.
 *
 * Returns a ref to put on the dialog element.
 */
// Nested sheets share one Escape key. Only the topmost dialog owns the keyboard.
const activeDialogs: symbol[] = [];

export function useDialog(onClose: () => void, enabled = true, dismissible = true) {
  const ref = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef(onClose);
  const dismissibleRef = useRef(dismissible);
  closeRef.current = onClose;
  dismissibleRef.current = dismissible;

  useEffect(() => {
    if (!enabled) return;
    const root = ref.current;
    const dialog = Symbol();
    activeDialogs.push(dialog);
    const previous = document.activeElement as HTMLElement | null;

    // No `offsetParent` check: it is null for any `position: fixed` element,
    // which is exactly what these dialogs are, so filtering on it discarded
    // every candidate. Hidden controls are excluded explicitly instead.
    const focusable = () =>
      Array.from(
        root?.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ) ?? [],
      ).filter((el) => !el.hasAttribute("hidden") && el.getAttribute("aria-hidden") !== "true" && (!el.getClientRects || el.getClientRects().length > 0));

    // Focus the first real control, not the dialog itself, so a screen reader
    // lands on something actionable.
    //
    // Deferred a frame: on the effect's first run the dialog's children have
    // been committed but the browser has not laid them out, so `offsetParent`
    // is still null for all of them and the focusable filter returns nothing.
    // Focus then stayed on the button that opened the dialog.
    const raf = requestAnimationFrame(() => {
      if (activeDialogs[activeDialogs.length - 1] !== dialog) return;
      const controls = focusable();
      const first = controls.find(el => el.hasAttribute("data-initial-focus")) ?? controls[0];
      (first ?? root)?.focus();
    });

    const onKey = (e: KeyboardEvent) => {
      if (activeDialogs[activeDialogs.length - 1] !== dialog) return;
      if (e.key === "Escape") {
        if (!dismissibleRef.current) return;
        e.stopPropagation();
        closeRef.current();
        return;
      }
      if (e.key !== "Tab") return;
      const items = focusable();
      if (items.length === 0) return;
      const firstEl = items[0];
      const lastEl = items[items.length - 1];
      // Wrap at both ends so Tab never reaches the page behind the dialog.
      if (e.shiftKey && document.activeElement === firstEl) {
        e.preventDefault();
        lastEl.focus();
      } else if (!e.shiftKey && document.activeElement === lastEl) {
        e.preventDefault();
        firstEl.focus();
      }
    };

    document.addEventListener("keydown", onKey, true);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("keydown", onKey, true);
      // Send focus back where it came from, so closing a dialog does not dump
      // the caret at the top of the document.
      const index = activeDialogs.indexOf(dialog);
      const wasTop = index === activeDialogs.length - 1;
      if (index >= 0) activeDialogs.splice(index, 1);
      if (wasTop) previous?.focus?.({preventScroll:true});
    };
  }, [enabled]);

  return ref;
}

/**
 * While anything is queued or running, poll for completion and fire `onSettle`
 * when the in-flight count drops.
 *
 * Queueing a case used to leave the screen frozen at "Queued": nothing polled,
 * so the list only refreshed on a manual reload, and the case appeared to have
 * been swallowed. The investigation itself is streamed on its own detail
 * screen, but the LISTS had no idea it had finished.
 *
 * Polls only while there is something to wait for, so an idle workspace makes
 * no requests at all.
 */
export function useWorkWatcher(
  productId: number | null,
  /** Bumps when the caller starts work, so the watcher wakes up. */
  wakeKey: number,
  onSettle: () => void,
  intervalMs = 4000,
  /** Called with the id of an investigation that JUST started running. */
  onStarted?: (investigationId: number) => void,
) {
  const settle = useRef(onSettle);
  settle.current = onSettle;
  const started = useRef(onStarted);
  started.current = onStarted;
  // Survives re-renders so a change is measured against the last poll, not
  // against a value reset by the render the poll itself triggered.
  const inFlight = useRef<{ busy: number; running: Set<number> } | null>(null);

  useEffect(() => {
    // Public routes and unverified deep links have no active workspace yet.
    if (productId == null) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let failures = 0;
    inFlight.current = null;

    const tick = async () => {
      if (stopped) return;
      if (typeof document !== "undefined" && document.hidden) {
        timer = setTimeout(tick, intervalMs);
        return;
      }
      let busy = 0;
      try {
        const r = await api.investigations();
        if (stopped) return;
        failures = 0;
        const live = (r.investigations ?? []).filter(
          (i) => i.status === "running" || i.status === "queued",
        );
        busy = live.length;
        // Ids, not a count: a queue that finishes one case and starts another
        // between two polls leaves the count identical, and the case that just
        // began is the one worth watching stream.
        const running = new Set(
          live.filter((i) => i.status === "running" && i.id != null)
              .map((i) => i.id as number),
        );
        const before = inFlight.current;
        inFlight.current = { busy, running };
        if (before != null) {
          const fresh = [...running].filter((id) => !before.running.has(id));
          // Refresh when something FINISHED (the count fell) OR when a queued
          // item STARTED. Watching the total alone missed the second case: the
          // count is unchanged when queued becomes running, so the row's status
          // changed on the server while every list kept showing "Queued" until
          // the user reloaded.
          if (busy < before.busy || fresh.length > 0) settle.current();
          // A queued case has id null, so its card is not clickable and there
          // is no way to watch it. Announce the id the moment it exists.
          if (fresh.length > 0) started.current?.(fresh[0]);
        }
      } catch {
        // A failed poll is not worth surfacing: the screens have their own
        // error states, and this is a background refresh. It is also not proof
        // that the work stopped: deploy restarts and free-tier wakeups are
        // transient. Retry a bounded number of times so one 503 does not kill
        // the watcher permanently.
        failures += 1;
        if (!stopped && failures < 8) timer = setTimeout(tick, intervalMs);
        return;
      }
      // Idle workspace makes no further requests. `wakeKey` restarts this
      // effect when the user queues something new.
      if (!stopped && busy > 0) timer = setTimeout(tick, intervalMs);
    };

    void tick();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    };
  }, [productId, wakeKey, intervalMs]);
}

/** Consecutive polling failures before we stop and say so. */
const MAX_POLL_FAILURES = 5;

// Tail an investigation's trace over SSE; falls back to polling if EventSource fails.
export function useTrace(investigationId: number | null): {
  steps: TraceStep[];
  status: string;
  error: string | null;
} {
  const [steps, setSteps] = useState<TraceStep[]>([]);
  const [status, setStatus] = useState("running");
  const [error, setError] = useState<string | null>(null);
  const seen = useRef(0);

  useEffect(() => {
    if (investigationId == null) return;
    setSteps([]);
    setStatus("running");
    setError(null);
    seen.current = 0;

    let es: EventSource | null = null;
    let poll: ReturnType<typeof setTimeout> | null = null;
    let polling = false;
    let failures = 0;
    let stopped = false;

    const stopPolling = () => {
      polling = false;
      if (poll) { clearTimeout(poll); poll = null; }
    };

    const push = (s: TraceStep) => {
      if (stopped || s.seq <= seen.current) return;
      seen.current = s.seq;
      setSteps((prev) => [...prev, s]);
    };

    try {
      // withCredentials: the session cookie authenticates a split-origin stream.
      es = new EventSource(api.traceStreamUrl(investigationId), { withCredentials: true });
      es.addEventListener("step", (e) => push(JSON.parse((e as MessageEvent).data)));
      es.addEventListener("done", (e) => {
        if (stopped) return;
        setStatus(JSON.parse((e as MessageEvent).data).status);
        es?.close();
        stopPolling();
      });
      es.onerror = () => {
        es?.close();
        startPolling();
      };
    } catch {
      startPolling();
    }

    function startPolling() {
      if (polling || stopped) return;
      polling = true;
      const step = async () => {
        if (stopped || !polling) return;
        try {
          const r = await api.trace(investigationId!, seen.current);
          if (stopped || !polling) return;
          failures = 0;
          setError(null);
          r.steps.forEach(push);
          setStatus(r.status);
          // Terminate on ANY settled status. This check used to sit inside the
          // try below a bare catch, so when api.trace kept rejecting (backend
          // down, case deleted) the catch swallowed it, the check never ran, and
          // the interval hammered the API forever with the UI stuck on
          // "Waiting for the first reasoning step…" and no error shown.
          if (r.status !== "running") stopPolling();
        } catch (err) {
          if (stopped || !polling) return;
          failures += 1;
          if (failures >= MAX_POLL_FAILURES) {
            stopped = true;
            stopPolling();
            setError(
              String(err).replace(/^Error:\s*/, "") ||
              "Lost contact with the investigation stream.",
            );
          }
        } finally {
          // Schedule after completion so slow requests cannot overlap and
          // deliver an older status after a newer terminal response.
          if (!stopped && polling) poll = setTimeout(step, 1200);
        }
      };
      void step();
    }

    return () => {
      stopped = true;
      es?.close();
      stopPolling();
    };
  }, [investigationId]);

  return { steps, status, error };
}
