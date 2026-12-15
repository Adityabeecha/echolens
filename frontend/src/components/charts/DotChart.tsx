import { useState } from "react";

/** Scale counts to the available rows while keeping zero distinct from one.
 * Dates and exact counts remain available by touch, mouse and arrow keys. */
export function DotChart({ values, labels, label, compact = false, unit = "" }: {
  values: number[]; labels?: string[]; label: string; compact?: boolean; unit?: string;
}) {
  const [cursor, setCursor] = useState<number | null>(null);
  const max = Math.max(0, ...values);
  if (!values.length) return null;
  const rows = compact ? 10 : 13;
  const selected = cursor == null ? null : Math.min(cursor, values.length - 1);
  const describe = (i: number) => (labels?.[i] ?? "Week " + (i + 1)) + " · " + values[i] + (unit ? " " + unit : "");
  return <div className={compact ? "dot-chart is-small" : "dot-chart"}
    role={compact ? "img" : "slider"} aria-label={compact ? label + " " + values.join(", ") : label}
    tabIndex={compact ? undefined : 0} aria-valuemin={compact ? undefined : 1}
    aria-valuemax={compact ? undefined : values.length} aria-valuenow={compact ? undefined : (selected ?? values.length - 1) + 1}
    aria-valuetext={compact ? undefined : describe(selected ?? values.length - 1)}
    onPointerLeave={() => setCursor(null)} onBlur={() => setCursor(null)}
    onFocus={compact ? undefined : () => setCursor(i => i ?? values.length - 1)}
    onPointerMove={compact ? undefined : event => {
      if (event.pointerType === "mouse") return;
      const { left, width } = event.currentTarget.getBoundingClientRect();
      const index = Math.floor(((event.clientX - left) / width) * values.length);
      setCursor(Math.max(0, Math.min(values.length - 1, index)));
    }}
    onKeyDown={e => {
      if (compact) return;
      const i = selected ?? values.length - 1;
      const next = e.key === "ArrowLeft" || e.key === "ArrowDown" ? i - 1 :
        e.key === "ArrowRight" || e.key === "ArrowUp" ? i + 1 :
        e.key === "Home" ? 0 : e.key === "End" ? values.length - 1 : null;
      if (next == null) return;
      e.preventDefault();
      setCursor(Math.max(0, Math.min(next, values.length - 1)));
    }}>
    {values.map((v, i) => {
      const count = v > 0 && max > 0 ? Math.max(1, Math.round(rows * v / max)) : 0;
      const isPeak = v > 0 && max > 0 && v / max >= 0.45;
      return <span key={i} aria-hidden className={[selected === i ? "is-selected" : "", count === 0 ? "is-zero" : "", isPeak ? "is-peak" : ""].filter(Boolean).join(" ")}
        onPointerEnter={compact ? undefined : () => setCursor(i)}
        onPointerDown={compact ? undefined : () => setCursor(i)}>
        {count > 0
          ? Array.from({length:count}, (_, j) => <i key={j} />)
          : <i className="is-base" />}
      </span>;
    })}
    {selected != null && <output className={selected < values.length / 2 ? "on-right" : undefined}>{describe(selected)}</output>}
  </div>;
}
