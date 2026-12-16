import { useState } from 'react';
import { useMediaQuery } from '../hooks';
import { LearnedView } from '../nav';
import { SerifHeadline, PillTabs } from '../components/casefile';
import { Patterns } from './Patterns';
import { FixArchive } from './learned/FixArchive';
import { Brain } from './Brain';
import { Calibration } from './Calibration';
import { TeamRules } from './learned/TeamRules';
import { HonestyChecks } from './learned/HonestyChecks';
import { LEARNED_SECTIONS, LearnedSection, learnedSection } from './learned/model';
import './learned/learned.css';
export interface IntelligenceProps {
  sectionParam?: string;
  onSection: (section: LearnedSection) => void;
  productName: string | null;
  view: LearnedView;
  onView: (view: LearnedView) => void;
  onOpenInvestigation: (id: number, status?: string) => void;
  onGoCases: () => void;
}
export function Intelligence({ productName, sectionParam, onSection, view, onView, onOpenInvestigation, onGoCases }: IntelligenceProps) {
  const [verifiedCount, setVerifiedCount] = useState<number | null>(null);
  const [brainOpen, setBrainOpen] = useState(false);
  const compact = useMediaQuery('(max-width: 940px)');
  const section = learnedSection('?section=' + (sectionParam || ''), view);
  const shortLabels = { fixes: 'Fixes', rules: 'Rules', accuracy: 'Accuracy', honesty: 'Checks' };
  const tabs = LEARNED_SECTIONS.map(tab => ({ ...tab, label: compact ? shortLabels[tab.id] : tab.label }));
  const fixHeadline = verifiedCount == null ? 'Verified fixes guide the next investigation.'
    : verifiedCount === 0 ? 'Your next verified fix starts the history.'
    : `${verifiedCount} verified fix ${verifiedCount === 1 ? 'lesson' : 'lessons'} to build on`;
  const headline = {
    fixes: view==='fixes' ? 'Verified fix history' : fixHeadline, rules: 'Rules you’ve taught EchoLens', accuracy: 'Confidence vs. reviewer verdicts', honesty: 'Honesty checks at work',
  };
  return <div className="learned-v2">
    <header className="learned-heading">
      <SerifHeadline>{headline[section]}</SerifHeadline>
      <p className="learned-eyebrow">0{tabs.findIndex(t => t.id === section) + 1} // {LEARNED_SECTIONS.find(t => t.id === section)?.label} · {productName}</p>
    </header>
    <PillTabs tabs={tabs} value={section} onChange={onSection} label="What we’ve learned sections" panelId="learned-panel" />
    <div id="learned-panel" role="tabpanel" aria-label={LEARNED_SECTIONS.find((tab) => tab.id === section)?.label} className="learned-panel">
      {section === 'fixes' && <>
        <div className="learned-row">
          <button type="button" className="el-btn" onClick={()=>onView(view==='fixes'?'map':'fixes')}>
            {view==='fixes'?'← Back to lessons':'Verified fix history →'}
          </button>
        </div>
        {view==='fixes' ? <FixArchive onOpen={id=>onOpenInvestigation(id,'resolved')}/> :
        <Patterns embedded onPatternCount={setVerifiedCount} onOpenInvestigation={onOpenInvestigation} onGoMemory={() => onView('map')} onGoCases={onGoCases} />}
        <details className="learned-history" onToggle={e => { if (e.currentTarget.open) setBrainOpen(true); }}>
          <summary>Explore this product’s history & check a change</summary>
          {brainOpen && <Brain embedded onOpenInvestigation={onOpenInvestigation} onGoCases={onGoCases} onGoPatterns={() => onView('fixes')} onBack={() => onView('map')} backLabel="" />}
        </details>
      </>}
      {section === 'rules' && <TeamRules productName={productName} onOpenInvestigation={onOpenInvestigation} />}
      {section === 'accuracy' && <Calibration embedded onGoCases={onGoCases} />}
      {section === 'honesty' && <HonestyChecks onGoCases={onGoCases} />}
    </div>
  </div>;
}
