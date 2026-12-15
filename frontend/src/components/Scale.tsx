import type { CSSProperties } from "react";

interface Props {
  id: string;
  min: number;
  max: number;
  step?: number;
  value: number;
  divisions?: number;
  unit?: string;
  disabled?: boolean;
  onChange: (value: number) => void;
}

/** The native range handles input and keyboard steps. The labels follow its thumb. */
export function Scale({ id, min, max, step = 1, divisions = 5, value, unit = "", disabled, onChange }: Props) {
  const position = 100 * (value - min) / (max - min);
  const stepCount = Math.round((max - min) / step);
  return <div className="instrument-scale" style={{
    "--position": position + "%",
    "--step-size": 100 / stepCount + "%",
    "--major-size": 100 / divisions + "%",
  } as CSSProperties}>
    <input type="range" id={id} min={min} max={max} step={step} value={value}
      aria-valuetext={value + unit} disabled={disabled} onChange={e => onChange(e.currentTarget.valueAsNumber)} />
    <div aria-hidden className="scale-markings">
      <strong>{value}{unit}</strong>
      <div>{Array.from({ length: divisions + 1 }, (_, i) =>
        <span key={i}>{Number((min + i * (max - min) / divisions).toFixed(2))}</span>)}</div>
    </div>
  </div>;
}
