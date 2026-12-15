import { api } from "../../api";
import { useAsync } from "../../hooks";

export function HonestyChecks() {
  const cfg = useAsync(() => api.guardsConfig(), []);
  const cap = Math.round((cfg.data?.single_source_cap ?? .75) * 100);
  const checks = [
    ["Citation verified", "Every Claim Cited", "A sentence without proof is removed from the answer and shown separately as a hunch."],
    ["Dual confirmed", "Two Witnesses", `A single source caps confidence at ${cap}%. Confirmation needs two independent kinds of evidence.`],
    ["Temporal valid", "Cause Came First", "A release can't be blamed for complaints that started before it shipped."],
    ["Counter-proof", "Disproof Check", "Before confirming a cause, EchoLens looks for evidence against it."],
  ];
  return <div className="guard-grid">
    {checks.map(([label, title, text], index) => <article key={title}>
      <span>[<i /> {label}]</span>
      <h3>{title}</h3>
      <p>{text}</p>
      <Diagram index={index} />
    </article>)}
  </div>;
}

function Packet({ x, y, w = 56, h = 18 }: { x: number; y: number; w?: number; h?: number }) {
  return <g transform={"translate(" + x + "," + y + ")"}>
    <rect width={w} height={h} rx={2.5} />
    <circle cx={8} cy={8} r={3} fill="var(--el-orange)" stroke="none" />
    <path d={"M15 6H" + (w-5) + " M15 11H" + (w-12)} opacity={.56} />
    {h > 22 && <path d={"M15 16H" + (w-6) + "M15 21H" + (w-20)} opacity={.56}/>}
  </g>
}

function Diagram({ index }: { index: number }) {
  return <svg aria-hidden="true" viewBox="0 0 200 66" fill="none" className="guard-art"
    stroke="currentColor" strokeWidth="1.15" strokeLinejoin="round" strokeLinecap="round">
    {index === 0 && <>
      <Packet x={25} y={25} w={61} /><Packet x={125} y={11} w={49} /><Packet x={125} y={39} w={49} />
      <path d="M90 34h5c14 0 8-14 20-14h5m-25 14c14 0 8 14 20 14h5m-4-32 4 4-4 4m0 20 4 4-4 4"/>
      <circle cx="88" cy="34" r="2" />
    </>}
    {index === 1 && <>
      <Packet x={8} y={18} w={65} h={31}/><Packet x={126} y={18} w={65} h={31} />
      <path d="M81 27h7c16 0 7 13 25 13h7m-4-4 4 4-4 4"/><circle cx="78" cy="27" r="2.5" />
    </>}
    {index === 2 && <>
      <Packet x={25} y={7} w={52}/><Packet x={106} y={41} w={52}/>
      <path strokeDasharray="1 3" d="M8 33H46M137 33h54"/><path d="M55 33h73m59-4 4 4-4 4M51 25v4m81 8v4"/>
      <circle cx="51" cy="33" r="4"/><circle cx="132" cy="33" r="4"/>
    </>}
    {index === 3 && <>
      <path d="M21 32h21m-12-6h9v12h-9zm12-15h15v44H42zm23 21h12l20-20h31m-4-4 4 4-4 4" strokeDasharray="2 2"/>
      <path d="M42 11q7-3 15 0v44q-7 3-15 0ZM36 20h27m-27 3h27M36 44h27m-27 3h27M109 32h14m-4-4 4 4-4 4M118 55h60m-52 0 10-18V10h6v27l-10 18M142 24h11l5 15h10l4 16m-30-25h7v9h-7" />
      <circle cx="99" cy="32" r="3.5" stroke="var(--el-orange)" strokeWidth={2}/>
    </>}
  </svg>
}
