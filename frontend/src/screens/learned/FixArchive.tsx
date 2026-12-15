import { useState } from 'react';
import { api } from '../../api';
import { useAsync } from '../../hooks';
import { Button, ErrorState } from '../../ui';
import { EmptyState, Stamp } from '../../components/casefile';
import { patternProblemIds } from './model';

export function FixArchive({onOpen}: {onOpen:(id:number)=>void}) {
  const [query,setQuery] = useState('');
  const [topic,setTopic] = useState('');
  const [sort,setSort] = useState('recent');
  const {data,error,reload}=useAsync(async()=>{
    const [library,monitors]=await Promise.all([api.patterns(),api.fixwatch()]);
    return monitors.watches.filter(w=>w.status==='confirmed').map(w=>({
      ...w, lesson:library.patterns.find(l=>!l.cross_product && patternProblemIds(l).includes(w.investigation_id)),
    }));
  },[]);
  if(error)return <ErrorState title="Couldn't read verified fix history" onRetry={reload}/>;
  if(!data)return <p role="status">Reading verified fixes…</p>;
  const topics=[...new Set(data.flatMap(row=>row.lesson?.terms??[]))].sort();
  const results=data.filter(({lesson,investigation_id})=>
    (!topic || lesson?.terms.includes(topic)) &&
    [lesson?.cause,lesson?.fix,...(lesson?.terms??[]),'#'+investigation_id].join(' ').toLowerCase().includes(query.toLowerCase().trim())
  ).sort((a,b)=>{
    const recent=(b.fix_date??'').localeCompare(a.fix_date??'');
    if(sort==='oldest')return -recent;
    if(sort==='impact')return ((b.baseline_rate??0)-(b.post_rate??0))-((a.baseline_rate??0)-(a.post_rate??0));
    return recent;
  });
  return <section className="learned-stack fix-archive">
    <header className="learned-row">
      <input type="search" className="lesson-search" aria-label="Search verified fixes" placeholder="Search lessons…" value={query} onChange={e=>setQuery(e.target.value)}/>
      <select className="lesson-search" aria-label="Filter topic" value={topic} onChange={e=>setTopic(e.target.value)}>
        <option value="">All topics</option>{topics.map(term=><option key={term}>{term}</option>)}
      </select>
      <select className="lesson-search" aria-label="Sort fixes" value={sort} onChange={e=>setSort(e.target.value)}>
        <option value="recent">Most recent</option><option value="oldest">Oldest first</option><option value="impact">Largest rate drop</option>
      </select>
    </header>
    {!results.length && <EmptyState title={data.length?'No matching fixes':'No verified fixes yet'}
      action={data.length?<Button onClick={()=>{setTopic('');setQuery('')}}>Reset filters</Button>:undefined}>
      {data.length?'Try a different topic or search.':'Completed watches will appear here once a fix is verified.'}
    </EmptyState>}
    {results.map((row,i)=><article key={row.id} className="archived-fix">
      <header className="learned-row">
        <h3>{String(i+1).padStart(2,'0')} // {row.lesson?.cause||'Problem #'+row.investigation_id}</h3>
        <Stamp variant="fixWorked" compact/>
      </header>
      <dl>
        {row.baseline_rate!=null && row.post_rate!=null && <><dt>Complaint rate</dt>
          <dd>{row.baseline_rate.toFixed(2)}/day → {row.post_rate.toFixed(2)}/day</dd></>}
        {row.fix_date && <><dt>Watch began</dt><dd>{row.fix_date.slice(0,10)} {row.fixed_in_version && '· v'+row.fixed_in_version}</dd></>}
        {row.lesson && <><dt>Verified fix</dt><dd>{row.lesson.fix}</dd></>}
      </dl>
      <footer className="learned-row">
        <Button size="sm" onClick={()=>onOpen(row.investigation_id)}>Open problem #{row.investigation_id} →</Button>
        <span className="learned-meta">{row.window_days ? row.window_days+'-day watch' : 'Fix watch'} · Verified</span>
      </footer>
    </article>)}
    <p className="learned-meta" role="status">Showing {results.length} of {data.length} verified fixes</p>
  </section>;
}
