import assert from 'node:assert/strict';
import { guest, stable, tourFlow } from './browser.mjs';

export const button=(p,name)=>p.getByRole('button',{name}).first();
export const tab=(p,name)=>p.getByRole('tab',{name}).first();
export const visit=async(p,url,selectors=[])=>{
  await p.goto(url,{waitUntil:'networkidle'});
  const actual=new URL(p.url()), target=new URL(url,actual.origin);
  assert.equal(actual.pathname,target.pathname);
  target.searchParams.forEach((v,k)=>assert.equal(actual.searchParams.get(k),v));
  await stable(p,selectors);
};
export const settle=async (p)=>{await p.waitForLoadState('networkidle');await p.evaluate(()=>document.fonts.ready)};

export async function publicPages(scene,team) {
  await scene(1,async(p,take)=>{
    await visit(p,'/',['.instrument-hero','.pub-steps']);
    await take('Landing · Hero to footer',{selectors:['.instrument-art','.pub-panel'],expected:/find the root/i});
  });
  for(const [id,url,heading] of [[8,'privacy',/Privacy policy/i],[9,'terms',/Terms of service/i],[10,'security',/Security & Contact/i]]){
    await scene(id,async(p,take)=>{
      await visit(p,'/'+url,['.pub-legal']);
      await p.getByRole('heading',{level:1,name:heading}).waitFor();
      await take('Public · '+url,{selectors:[id===10?'.contact-panel':'.pub-legal__section'],expected:heading});
    });
  }
  for(const [id,title,readout] of [[82,'Notice',/15 of 74/i],[83,'Investigate',/89%/],[84,'Decide',/Fix now/i],[85,'Confirm',/0.27.*0.00/]]){
    await scene(id,async(p,take)=>{
      await visit(p,'/',['.pub-steps']);
      await tab(p,new RegExp(title,'i')).click();
      const selected=p.locator('.pub-step[aria-selected=true]');
      assert.match(await selected.innerText(),new RegExp(title,'i'));
      await p.locator('#how').evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
      assert.match(await p.locator('.workflow-meter').innerText(),readout);
      await take('How it works → '+title,{selectors:['#how','.workflow-meter'],expected:readout,segments:false,source:'Public walkthrough · Lumo sample'});
    });
  }
  await scene(70,async(p,take)=>{
    const data=p.waitForResponse(r=>r.url().includes('/api/share')&&r.ok());
    await p.goto('/share/'+team.share).catch(()=>{throw Error('Local shared brief unavailable')});
    await data;
    await take('Public · Shared finding',{selectors:['.pub-share__metrics','.pub-share__band'],expected:/executive summary/i,source:'Local read-only share'});
  });
  await scene(71,async(p,take)=>{
    const response=p.waitForResponse(r=>r.url().includes('/api/share')&&r.status()===404);
    await visit(p,'/share/expired-demo-token');
    await response;
    await take('Public · Unavailable link (HTTP 404)',{selectors:['.pub-share__expired'],expected:/unavailable/i});
  });
}

export async function demoPages(scene,p,theme) {
  await guest(p);
  await scene(11,async(p,take)=>{
    await take('Explore live demo → Today',{selectors:['.el-demo-banner','.today-focus[data-case-id="1"]'],expected:/guest demo mode/i});
  });
  await scene(29,async(p,take)=>{
    await visit(p,'/p/1/cases');
    await button(p,/example case/i).click();
    await stable(p,['.guided-example[data-sample-case="1"]','.sample-sources']);
    assert.equal(new URL(p.url()).searchParams.get('example'),'1');
    await take('Problems → Example case',{selectors:['.sample-signal','.sample-actions'],expected:/ruled out/i});
  });
  for(const [n,drawer] of [[40,false],[63,true]]){
    await scene(n,async(p,take)=>{
      await visit(p,drawer?'/p/1/today':'/p/1/ask');
      if(drawer) await p.locator('[data-tour=ask]:visible').first().click();
      const prefix=drawer?'.ask-drawer ':'.ask-page ';
      await stable(p,[prefix+'.ask-example[data-sample-case="1"]']);
      const ids=await p.locator(prefix+'[data-evidence-id]').evaluateAll(nodes=>nodes.map(el=>el.dataset.evidenceId));
      assert.deepEqual(ids,['ev_001','ev_002','ev_003']);
      await take(drawer?'Today → Open Ask drawer':'Ask → Cited demo answer',{selectors:[prefix+'.sample-sources',prefix+'.sample-followup',prefix+'.ask-compose'],expected:/example answer/i});
      await button(p,/open case #1/i).click();
      await p.locator('.cv-screen[data-investigation="1"]').waitFor();
    });
  }
  let run;
  for(let step=1;step<=4;step++){
    await scene(73+step,async(p,take)=>{
      if(!run){
        await visit(p,'/p/1/today',['.today-focus']);
        run=await tourFlow(p,theme,{capture:async stage=>{
          if(stage===4)await stable(p,['.ask-example']);
          await take('Guided tour · '+stage+' of 4',{selectors:['.tour-card','.tour-spotlight'],segments:false},73+stage);
        }});
        for(const stage of run)assert.deepEqual(stage.errors,[]);
      }
    });
  }
}

const tabs=['all','confirmed','hunches','requests','watching','fixed'];

export async function checkComposer(p) {
  const trigger=p.locator('.disc-reply-btn').first(), field=p.locator('.disc-composer textarea');
  const send=button(p,/post comment/i);
  assert(await send.isDisabled());
  await trigger.click();
  await stable(p,['.disc-replying','.disc-composer','.disc-composer__bar']);
  assert(await field.evaluate(el=>el===document.activeElement));
  await field.fill('Local unsent reply');
  assert(await send.isEnabled());
  const inView=await send.evaluate(el=>{
    const r=el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
  });
  assert(inView,'Cannot reach the post action');
  await field.clear();
  await button(p.locator('.disc-replying'),/cancel/i).click();
  assert(await trigger.evaluate(el=>el===document.activeElement));
}
const cases={
  30:[1,'finding','.cv-section',/root-cause narrative/i],
  31:[1,'trace','.cv-trace-frame',/trace.*problem #1/i],
  32:[1,'evidence','.evidence-panel',/exhibits/i],
  33:[1,'engineering','.cv-more__stack',/engineering.*problem #1/i],
  34:[1,'discussion','.disc-composer',/4 comments.*2 reviewers/i],
  35:[5,'history','.case-history',/total events/i],
  36:[13,'finding','.cv-missing',/not enough evidence/i],
  37:[2,'finding','[data-watch=watching]',/observation window/i],
  38:[5,'finding','[data-watch=confirmed]',/customer (reply queue|drafts)/i],
};
export async function workPages(scene) {
  await scene(12,async(p,take)=>{
    await visit(p,'/p/1/today',['.today-intro[aria-busy=false]']);
    await take('Today · Priority and proof',{selectors:['.today-focus[data-case-id="1"]'],expected:/sync regression/i});
  });
  await scene(13,async(p,take)=>{
    await visit(p,'/portfolio',['.ps-products .ps-product']);
    assert.equal(await p.locator('.ps-product').count(),3);
    await take('All products · Three-product portfolio',{selectors:['.ps-products'],expected:/Tempo Studio/i});
  });
  for(const [i,label] of tabs.entries()){
    await scene(20+i,async(p,take)=>{
      await visit(p,'/p/1/cases'+(i?'?tab='+label:''),['.pr-screen[aria-busy=false]']);
      const active=p.locator('[role=tab][aria-selected=true]').first();
      assert.match(await active.innerText(),new RegExp(label,'i'));
      await take('Problems → '+label,{selectors:['#pr-problems'],expected:[/awaiting a decision/i,/corroborated/i,/early hunches/i,/feature requests/i,/under watch/i,/verified fixes/i][i]});
    });
  }
  for(const [n,[id,name,sel,expected]] of Object.entries(cases)){
    await scene(Number(n),async(p,take)=>{
      await visit(p,'/p/1/cases/'+id+(name==='finding'?'':'/'+name),['.cv-screen[data-investigation="'+id+'"]',sel]);
      assert.match(await p.locator('[role=tab][aria-selected=true]').first().innerText(),new RegExp(name,'i'));
      if(id===5&&name==='finding')assert.equal(await p.locator('.rp-card').count(),4);
      if(name==='discussion')assert.match(await p.locator('.disc-wrap').innerText(),/decision.*fix now/i);
      await take('Case #'+id+' → '+name,{selectors:[sel,'#case-panel'],expected});
      if(name==='discussion')await checkComposer(p);
    });
  }
  await scene(79,async(p,take)=>{
    await visit(p,'/p/1/cases/5',['.case-recovery.verified']);
    await button(p,/review customer replies/i).click();
    await p.waitForURL('**/p/1/cases/5/engineering?replies=1');
    await stable(p,['.rp-queue.is-dedicated .rp-card']);
    assert.equal(await p.locator('.rp-card').count(),4);
    await take('Case #5 → Review customer replies',{selectors:['.rp-queue.is-dedicated'],expected:/4 affected reviews/i});
  });
  for(const [id,url,section,sel,expected] of [
    [41,'plan','bugs','.pl-stats',/in the plan/i],[45,'plan?kind=requests','requests','.pl-page',/requests/i],
    [46,'plan','everything','.pl-page',/everything/i],
    [42,'intelligence','verified fixes','.learned-stack',/verified fix/i],
    [47,'intelligence?section=rules','team rules','.learned-panel',/5 active rules/i],
    [48,'intelligence?section=accuracy','accuracy','.learned-panel',/calibration/i],
    [49,'intelligence?section=honesty','honesty checks','.learned-panel',/interventions/i],
    [44,'sources','feedback sources','.ps-display',/connected sources/i],
  ])await scene(id,async(p,take)=>{
    await visit(p,'/p/1/'+url,[sel]);
    if(id===46) {
      await tab(p,/everything/i).click();
      await p.locator('[role=tab][aria-selected=true]').filter({hasText:/everything/i}).waitFor();
    }
    if(id===47){
      assert.equal(await p.locator('.learned-rule[data-state=active]').count(),5);
      assert.equal(await p.locator('.learned-rule[data-state=retired]').count(),1);
      const retired=p.getByRole('checkbox',{name:/show retired rules/i});
      await retired.uncheck();
      assert.equal(await p.locator('.learned-rule').count(),5);
      await retired.check();
    }
    await take((url.startsWith('plan')?'Plan':id===44?'Sources':'Learned')+' → '+section,{selectors:[sel],expected});
  });
  await scene(43,async(p,take)=>{
    await visit(p,'/p/1/intelligence');
    await button(p,/verified fix history/i).click();
    await stable(p,['.fix-archive .archived-fix']);
    assert.equal(new URL(p.url()).searchParams.get('view'),'fixes');
    assert.equal(await p.locator('.archived-fix').count(),2);
    await take('Learned → Verified fix history',{selectors:['.fix-archive'],expected:/complaint rate/i});
    await p.getByRole('searchbox',{name:'Search verified fixes'}).fill('HEIC');
    assert.equal(await p.locator('.archived-fix').count(),1);
  });
  for(const [i,label] of ['general','costs','sensitivity','honesty','integrations','calibration','account','team'].entries()){
    await scene(50+i,async(p,take)=>{
      await visit(p,'/p/1/settings'+(i?'?section='+label:''),['.ps-settings']);
      if(label==='calibration'){
        assert.deepEqual(await p.getByRole('meter').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('aria-valuenow'))),['80','50']);
      }
      const active=p.locator('[role=tab][aria-selected=true]').first();
      assert.match(await active.innerText(),new RegExp(label,'i'));
      await take('Settings → '+label,{selectors:['.ps-settings h1'],expected:[/daily investigation limits/i,/monthly budget/i,/spike detection/i,/evidence requirements/i,/alerts/i,/confidence calibration/i,/operator profile/i,/6 members/i][i]});
      if(label==='team'){
        assert.equal(await p.locator('.ps-member[data-role]').count(),6);
        assert.equal(await p.locator('.ps-access.is-pending').count(),1);
        await button(p,/filter team by role/i).click();
        await p.getByRole('option',{name:'Viewer',exact:true}).click();
        assert.equal(await p.locator('.ps-member').count(),3);
        assert.equal(await p.locator('.ps-member[data-role=viewer]').count(),2);
        await p.getByRole('searchbox',{name:/search members/i}).fill('hana');
        assert.equal(await p.locator('.ps-member[data-role]').count(),1);
      }
    });
  }
}
