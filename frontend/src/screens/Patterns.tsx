import { useEffect, useState } from 'react';
import { api } from '../api';
import { useAsync } from '../hooks';
import { EmptyState, SerifHeadline, Stamp } from '../components/casefile';
import { Button, ErrorState, Panel } from '../ui';
import { patternProblemIds, patternTrigger } from './learned/model';
import './learned/learned.css';
interface Props {
  onGoMemory: () => void;
  onGoCases: () => void;
  onOpenInvestigation?: (id: number, status?: string) => void;
  embedded?: boolean;
  onPatternCount?: (count: number) => void;
}
export function Patterns({ onGoCases, onOpenInvestigation, embedded, onPatternCount }: Props) {
  const { data, loading, error, reload } = useAsync(() => api.patterns(), []);
  const [query, setQuery] = useState('');
  const results = data?.patterns.filter(pattern => [pattern.cause, pattern.fix, patternTrigger(pattern.trigger), ...pattern.terms]
    .join(' ').toLowerCase().includes(query.trim().toLowerCase())) ?? [];
  useEffect(() => { if (data) onPatternCount?.(data.patterns.length); }, [data, onPatternCount]);
  return <section className={embedded ? 'learned-stack' : 'learned-v2'} aria-label="What fixed things before">
    {!embedded && <SerifHeadline>Every fix leaves a lesson.</SerifHeadline>}
    <div className="learned-row">
      <h2>01 // Verified fixes</h2>
      {data && data.patterns.length > 1 && <input className="lesson-search" type="search" aria-label="Search lessons"
        placeholder="Search lessons…" value={query} onChange={e=>setQuery(e.target.value)} />}
    </div>
    {loading && !data ? <p role="status">Reading verified fixes…</p> : error || !data ? <ErrorState title="We couldn’t read the fix history" onRetry={reload} /> : data.patterns.length === 0 ?
      <EmptyState title="No verified fixes yet." action={<Button onClick={onGoCases}>Open all problems</Button>}>When a fix ships, mark it on the problem. EchoLens watches what happens next and saves a lesson when the fix works.</EmptyState> :
      !results.length ? <EmptyState title="No matching lessons" action={<Button onClick={()=>setQuery('')}>Clear search</Button>}>Try a cause, a symptom or a fix.</EmptyState> :
      <div className="learned-stack">{results.map((pattern, index) => <Panel tone="inset" key={`${pattern.trigger}-${index}`}>
        <header className="learned-row"><h3>{String(index+1).padStart(2,"0")} // {pattern.terms.slice(0,2).join(" · ") || "Verified lesson"}</h3><Stamp variant="fixWorked" compact /><span className="learned-meta">Verified {pattern.verified_count} {pattern.verified_count === 1 ? 'time' : 'times'}{pattern.cross_product ? ` · From ${pattern.from_product || 'another product'}` : ` · ${data.product || 'This product'}`}</span></header>
        <dl className="learned-flow">{[['When this happens', patternTrigger(pattern.trigger)], ['Watch out for', pattern.cause], ['What fixed it', pattern.fix]].map(([label, text]) => <div key={label}><dt>{label}</dt><dd>{text || 'No detail recorded.'}</dd></div>)}</dl>
        {pattern.terms.length > 0 && <p className="learned-meta">Related to {pattern.terms.join(', ')}</p>}
        <footer className="learned-row learned-proof">
          {pattern.cross_product ? <p className="learned-meta">Problem history belongs to {pattern.from_product || 'another product'}{pattern.cases.length ? `: ${pattern.cases.map((id) => `#${id}`).join(', ')}` : '.'} It is a lead for this product, not proof.</p> : patternProblemIds(pattern).length > 0 ? <><span className="learned-meta">→ Linked to</span>{patternProblemIds(pattern).map((id) => onOpenInvestigation ? <Button key={id} size="sm" onClick={() => onOpenInvestigation(id, 'resolved')}>Problem #{id}</Button> : <span className="learned-meta" key={id}>Problem #{id}</span>)}</> : <span className="learned-meta">No linked problems were recorded.</span>}
        </footer>
      </Panel>)}</div>}
  </section>;
}
