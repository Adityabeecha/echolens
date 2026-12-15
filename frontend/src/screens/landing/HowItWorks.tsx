import { KeyboardEvent, useId, useState } from "react";
import { DotChart } from "../../components/charts/DotChart";

// The loop in five steps. Each sentence describes what the product does today
// (collection every 6 hours, the refutation pass, the 14-day fix watch); the
// "In the demo" line points at something a visitor can actually open there.
const STEPS = [
  { title: "Notice",
    body: "Every 6 hours EchoLens reads your new reviews and issues, and flags anything that changed: a spike in 1★ reviews, a rating drop, a new complaint.",
    demo: "Upload and sync complaints rose after version 3.2 shipped." },
  { title: "Investigate",
    body: "An agent tests competing explanations, step by step, the way an analyst would — and you can watch every step it takes.",
    demo: "It compared versions, read the release notes and searched GitHub." },
  { title: "Prove",
    body: "Each claim points to an exhibit you can open: a review, an issue, a release note. No exhibit, no claim.",
    demo: "Open any problem and tap a letter to see the review or issue behind that sentence." },
  { title: "Decide",
    body: "Choose what to fix, challenge the explanation or park it. Check the issue preview before sending it to a connected tracker.",
    demo: "Prevent the upload callback from accessing a closed gallery view." },
  { title: "Confirm",
    body: "After release, EchoLens compares complaint rates over a 14-day window. A fix needs enough observed reviews before it can be verified.",
    demo: "The 4K-video crash fix is stamped FIX WORKED, with the before-and-after chart." },
];

// A walkthrough of the bundled sample. Never read a visitor's workspace
// or contact a tracker from this public panel.
function ExampleReadout({ stage }: { stage: number }) {
  switch (stage) {
    case 0: return <div className="workflow-meter">
      <div><strong>20.3% of 1★</strong><span>15 of 74 reviews</span></div>
      <DotChart compact values={[0,0,1,0,0,0,0,0,0,0,0,3,3,2,4,5,4,0]} label="Example negative review counts" />
    </div>;
    case 1: return <div className="workflow-meter">
      <div><span>Confidence</span><strong>89%</strong></div>
      <div><span>Cited exhibits</span><strong>03</strong></div>
      <div><span>Rating impact</span><strong>−0.23★</strong></div>
    </div>;
    case 2: return <div className="workflow-meter">
      {["A · Review","B · Release","C · Issue"].map(label=><div key={label}>[ {label} ]</div>)}
    </div>;
    case 3: return <div className="workflow-meter">
      <div><span>Issue preview</span><strong>v3.2 sync crash</strong></div>
      <div><span>Decision</span><strong>Fix now</strong></div>
    </div>;
    default: return <div className="workflow-meter is-verified">
      <div><span>✓ Fix worked · 4K video</span><strong>0.27 → 0.00/day</strong></div>
      <DotChart compact values={[0,0,1,0,1,0,0,0,0,1,1,0,0,0,0,...Array(15).fill(0)]} label="Example complaint comparison" />
    </div>;
  }
}

/** Tabs at the canvas's size: arrow keys, Home and End move and select. */
export function HowItWorks() {
  const [step, setStep] = useState(1);
  const uid = useId();
  const current = STEPS[step];

  const onKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    const last = STEPS.length - 1;
    const next = event.key === "ArrowRight" || event.key === "ArrowDown" ? (step + 1) % STEPS.length
      : event.key === "ArrowLeft" || event.key === "ArrowUp" ? (step - 1 + STEPS.length) % STEPS.length
      : event.key === "Home" ? 0 : event.key === "End" ? last : -1;
    if (next < 0) return;
    event.preventDefault();
    setStep(next);
    document.getElementById(`${uid}-tab-${next}`)?.focus();
  };

  return (
    <>
      <div role="tablist" aria-label="How it works" className="pub-steps">
        {STEPS.map((s, i) => (
          <button key={s.title} type="button" role="tab" id={`${uid}-tab-${i}`} className="pub-step"
            aria-selected={step === i} aria-controls={`${uid}-panel`} tabIndex={step === i ? 0 : -1}
            onClick={() => setStep(i)} onKeyDown={onKey}>
            <span className="pub-step__n" aria-hidden>{String(i + 1).padStart(2, "0")}</span>
            <span className="pub-step__title">{s.title}</span>
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`${uid}-panel`} aria-labelledby={`${uid}-tab-${step}`} className="pub-panel">
        <h3>Stage 0{step + 1} // {current.title}</h3>
        <p>{current.body}</p>
        <div className="pub-panel__demo"><b>Lumo // Example</b> {current.demo}<ExampleReadout stage={step} /></div>
      </div>
    </>
  );
}
