// Functional checks outside the canonical screenshot count. All modified API
// responses below are scoped to one test page and named in the result.
import { strict as assert } from 'node:assert';
import { chromium } from 'playwright';
import { context, guestURL, guest, launchTour, measure, stable, themes } from './browser.mjs';
import { fixture, login, roleChecks } from './fixtures.mjs';
import { accessScreens } from './access.mjs';
import { button, visit, tab } from './scenes.mjs';

const desktop=[1440,900];
const url=p=>new URL(p.url());
const next=async p=>p.locator('.tour-card__actions .el-btn--primary').click();
const current=async (p,step)=>{
  await p.locator('.tour-layer[data-stage="'+step+'"]').waitFor();
  assert.equal(await p.locator('.tour-card [aria-current=step]').count(),1);
};
async function pageTest(browser,theme,errors,team,size,fn) {
  const ctx=await context(browser,guestURL,theme,size,errors,team);
  const page=await ctx.newPage();
  try { return await fn(page) }
  finally {
    await page.waitForLoadState('networkidle').catch(()=>{});
    await ctx.unrouteAll({behavior:'ignoreErrors'}).catch(()=>{});
    await page.unrouteAll({behavior:'ignoreErrors'}).catch(()=>{});
    await ctx.close();
  }
}

async function tourControls(p,theme,from){
  await guest(p);
  const id=Number(await p.locator('.today-focus').getAttribute('data-case-id'));
  assert.equal(id,1);
  for (const exit of ['Escape','Close','Skip','Finish']) {
    if (from==='plan')await visit(p,'/p/1/plan',['.pl-page']);
    else if (!url(p).pathname.endsWith('/today'))await visit(p,'/p/1/today',['.today-focus']);
    const opener=await launchTour(p);
    assert.deepEqual((await measure(p,1,id,theme)).errors,[]);
    await current(p,1);
    if(exit==='Escape') {
      const accepted=await p.evaluate(()=>window.dispatchEvent(new KeyboardEvent('keydown',{
        key:'ArrowRight',ctrlKey:true,cancelable:true,bubbles:true,
      })));
      assert(accepted);
      await current(p,1);
      await p.keyboard.press('ArrowRight');
      assert.deepEqual((await measure(p,2,id,theme)).errors,[]);
      await p.keyboard.press('ArrowLeft');
      assert.deepEqual((await measure(p,1,id,theme)).errors,[]);
      await p.keyboard.press('Escape');
    } else if(exit==='Finish'){
      await button(p,/go to step 4/i).click();
      await current(p,4);
      assert.deepEqual((await measure(p,4,id,theme)).errors,[]);
      await button(p,/finish tour/i).click();
    } else await button(p,exit==='Close'?/close tour/i:/skip tour/i).click();
    await p.locator('.tour-card').waitFor({state:'detached'});
    assert(await opener.evaluate(el=>el===document.activeElement),'Did not restore focus on '+exit+' from '+from);
    assert.equal(await p.locator('.el-shell > [inert]').count(),0);
  }
  return {from,exits:['Escape','Close','Skip','Finish']};
}

async function negativeProbes(p,theme){
  await guest(p);
  await launchTour(p);
  assert.deepEqual((await measure(p,1,1,theme)).errors,[]);
  const clip=await p.addStyleTag({content:'.tour-spotlight {height:10px !important}'});
  assert((await measure(p,1,1,theme)).errors.some(e=>e.startsWith('outline')),'A clipped ring passed');
  await clip.evaluate(el=>el.remove());
  p.setDefaultTimeout(650);
  const hidden=await p.addStyleTag({content:'.tour-spotlight {display:none !important}'});
  await assert.rejects(measure(p,1,1,theme),/Timeout/,'A missing spotlight passed');
  await hidden.evaluate(el=>el.remove());
  await next(p);
  p.setDefaultTimeout(8500);
  assert.deepEqual((await measure(p,2,1,theme)).errors,[]);
  p.setDefaultTimeout(650);
  await assert.rejects(measure(p,2,999999,theme),/Timeout/,'A missing record passed');
  return ['clipped ring','hidden spotlight','missing target'];
}

async function alternateCase(p,theme,scenario){
  const empty=scenario==='empty';
  const noProof=scenario==='no citation';
  // Retain case 2 (watched) and hide case 1. Place a confirmed case ahead
  // of #10 in the raw array so picking the first unfiltered row would fail.
  await p.route('**/api/cases?*',async route=>{
    const response=await route.fetch();
    const data=await response.json();
    for(const row of data.cases){
      if(empty||row.id===1)row.decision={...row.decision,hidden:true};
    }
    data.cases.sort((a,b)=>Number(b.id===6)-Number(a.id===6));
    await route.fulfill({response,json:data});
  });
  if(!empty)await p.route('**/api/investigations/10/citations*',async route=>{
    const response=await route.fetch();
    const data=await response.json();
    assert.equal(data.investigation_id,10);
    const cited=data.citations.find(c=>c.id==='ev_002' && c.claim_spans.length>0);
    assert(cited);
    data.citations=noProof?[]:[cited];
    await route.fulfill({response,json:data});
  });
  await guest(p);
  if(!empty) await p.locator('.today-intro[aria-busy=false][data-focus-id]').waitFor();
  const lead=await p.locator('.today-intro').getAttribute('data-focus-id');
  assert.equal(lead,empty?null:'10','Unexpected lead for '+scenario);
  await launchTour(p);
  for(let step=1;step<=4;step++){
    await current(p,step);
    if((empty && step<4)||(noProof && step===3)){
      const copy=empty?[/no lead investigation/i,/when problems appear/i,/after the first investigation/i][step-1]:/no cited exhibit/i;
      await p.locator('#el-tour-copy').filter({hasText:copy}).waitFor();
      await stable(p,['.tour-card','.tour-scrim']);
      assert.equal(await p.locator('.tour-spotlight,[data-tour-target]').count(),0);
      if(step===3)assert.equal(url(p).pathname,empty?'/p/1/cases':'/p/1/cases/10');
    } else {
      const result=await measure(p,step,10,theme);
      assert.deepEqual(result.errors,[]);
      if(step===3)assert.equal(await p.locator('[data-tour-target]').evaluate(e=>e.closest('.cv-exhibit-wrap').dataset.cited),'B');
    }
    await next(p);
  }
  await p.locator('.tour-card').waitFor({state:'hidden'});
  return {scenario,lead,citation:empty||noProof?null:'B'};
}

async function publicState(p,theme) {
  await visit(p,'/',['.signal-btn']);
  const wanted=theme==='light'?'dark':'light';
  await p.locator('button.el-theme-toggle:visible').first().click();
  const saved=()=>p.evaluate(()=>[document.documentElement.dataset.theme,localStorage.getItem('echolens_theme')]);
  assert.deepEqual(await saved(),[wanted,wanted]);
  await p.reload({waitUntil:'networkidle'});
  assert.deepEqual(await saved(),[wanted,wanted]);
  const cases=[[404,/unavailable/i],[410,/has expired/i],[429,/too many requests/i],[503,/couldn't load/i],[0,/couldn't reach/i]];
  for(const [code,title] of cases){
    // The backend gives 404 for unknown or revoked links. Only this first
    // check is live. Other HTTP and network errors exercise client handling.
    const pattern='**/api/share/*';
    if(code!==404)await p.route(pattern,route=>code?route.fulfill({status:code,json:{detail:'test'}}):route.abort('failed'));
    const response=code===404?p.waitForResponse(r=>r.url().includes('/api/share/')):null;
    await visit(p,'/share/expired-demo-token',['.pub-share__expired']);
    if(response)assert.equal((await response).status(),404);
    const content=await p.locator('body').innerText();
    assert.match(content,title);
    if(code)assert.match(content,new RegExp('HTTP '+code));
    if(code===404)assert.doesNotMatch(content,/HTTP 410|EXPIRED LINK|REVOKED/i);
    await p.unroute(pattern);
  }
  return {theme,wanted,persistence:true,actual:404,simulated:[410,429,503,'network']};
}

async function replyChecks(p,team) {
  await login(p,team,'admin');
  const root='/p/1/cases/5', queue=root+'/engineering?replies=1';
  const dedicated='.rp-queue.is-dedicated .rp-card';
  const ordinary='section[aria-label="The ticket and the fix"]';
  const isQueue=async(id=5)=>{
    await stable(p,[dedicated,'.rp-draft__text']);
    assert.equal(url(p).pathname,'/p/1/cases/'+id+'/engineering');
    assert.equal(url(p).searchParams.get('replies'),'1');
    assert.equal(await p.locator('.rp-queue.is-dedicated').getAttribute('data-finding-id'),String(id));
    assert.equal(await p.locator(dedicated).count(),id===5?4:22);
    assert.match(await p.locator('[role=tab][aria-selected=true]').first().innerText(),/engineering/i);
    const box=await p.evaluate(()=>{
      const r=s=>document.querySelector(s).getBoundingClientRect();
      return {top:r('.rp-head').top,bar:r('.cv-bar').bottom};
    });
    assert(box.top>=box.bar-1,'Sticky bar covers queue '+JSON.stringify(box));
    return p.locator('.rp-draft__text').first().innerText();
  };
  const isNormal=async()=>{
    await stable(p,[ordinary]);
    assert.equal(await p.locator('.rp-queue.is-dedicated').count(),0);
    assert.equal(url(p).searchParams.has('replies'),false);
  };
  const readDownload=async(trigger)=>{
    const [dl]=await Promise.all([p.waitForEvent('download'),trigger()]);
    const stream=await dl.createReadStream();
    const chunks=[];
    for await (const chunk of stream)chunks.push(Buffer.from(chunk));
    return {filename:dl.suggestedFilename(),text:Buffer.concat(chunks).toString('utf8')};
  };
  await visit(p,root,['.case-recovery.verified']);
  await button(p,/review customer replies/i).click();
  await p.waitForURL('**'+queue);
  const verified=await isQueue();
  assert.match(verified,/^Thanks for reporting the crash when opening large 4K videos\. We verified a fix/i);
  // Warm & direct is default; concise & formal switch English drafts cleanly within 350 chars.
  const warmBtn=p.locator('[data-tone-option="warm"]');
  const conciseBtn=p.locator('[data-tone-option="concise"]');
  const formalBtn=p.locator('[data-tone-option="formal"]');
  assert.equal(await warmBtn.getAttribute('aria-pressed'),'true');
  await conciseBtn.click();
  assert.equal(await conciseBtn.getAttribute('aria-pressed'),'true');
  const verifiedConcise=await p.locator('.rp-draft__text').first().innerText();
  assert.notEqual(verifiedConcise,verified);
  assert(verifiedConcise.length<=350);
  await formalBtn.click();
  assert.equal(await formalBtn.getAttribute('aria-pressed'),'true');
  const verifiedFormal=await p.locator('.rp-draft__text').first().innerText();
  assert.notEqual(verifiedFormal,verified);
  assert.notEqual(verifiedFormal,verifiedConcise);
  assert(verifiedFormal.length<=350);
  await warmBtn.click();
  assert.equal(await p.locator('.rp-draft__text').first().innerText(),verified);
  // Reversible explicit local checklist: manual only, resets when leaving queue.
  const stat=p.locator('.rp-checklist__pill');
  assert.match(await stat.innerText(),/0 OF 4 POSTED/i);
  const firstMark=p.locator('.rp-card').first().getByRole('button',{name:/mark posted/i});
  await firstMark.click();
  assert.match(await stat.innerText(),/1 OF 4 POSTED/i);
  assert.equal(await p.locator('.rp-card').first().getAttribute('data-posted'),'true');
  // CSV export reflects current local state & active tone.
  const dl5=await readDownload(()=>button(p,/export csv/i).click());
  assert.equal(dl5.filename,'echolens-case-5-replies-warm.csv');
  assert.match(dl5.text,/^review_id,ext_id,rating,version,created_at,language,tone,excerpt,draft_english,draft_translated,marked_posted_locally\r\n/);
  assert.equal(dl5.text.trim().split('\r\n').length,5);
  assert.match(dl5.text,/,yes\r\n/);
  // Undo reverts local checklist.
  await p.locator('.rp-card').first().getByRole('button',{name:/marked posted/i}).click();
  assert.match(await stat.innerText(),/0 OF 4 POSTED/i);
  assert.equal(await p.locator('.rp-card').first().getAttribute('data-posted'),'false');
  // Mark one posted and leave queue -> must reset on return (no persistence).
  await firstMark.click();
  await conciseBtn.click();
  assert.match(await stat.innerText(),/1 OF 4 POSTED/i);
  await p.reload();
  await isQueue();
  assert.match(await stat.innerText(),/0 OF 4 POSTED/i);
  assert.equal(await warmBtn.getAttribute('aria-pressed'),'true');
  await firstMark.click();
  await button(p,/view full engineering/i).click();
  await isNormal();
  await p.goBack();
  await isQueue();
  assert.match(await stat.innerText(),/0 OF 4 POSTED/i);
  await p.goForward();
  await isNormal();
  await p.reload();
  await isNormal();
  const tabs=['Discussion','History','Evidence','Trace','Finding'];
  for(const name of tabs){
    await visit(p,queue+'&view=review');
    await isQueue();
    await tab(p,new RegExp(name,'i')).click();
    const expected=name==='Finding'?root:root+'/'+name.toLowerCase();
    await p.waitForURL(u=>u.pathname===expected);
    assert.equal(url(p).searchParams.has('replies'),false);
    assert.equal(url(p).searchParams.get('view'),'review');
    assert.match(await p.locator('[role=tab][aria-selected=true]').first().innerText(),new RegExp(name,'i'));
    if(name==='Discussion')await tab(p,/history/i).click();
    await tab(p,/engineering/i).click();
    await isNormal();
    assert.equal(url(p).searchParams.get('view'),'review');
  }
  await visit(p,'/p/1/cases/1/engineering?replies=1');
  const holding=await isQueue(1);
  assert.match(holding,/^Thanks for reporting the gallery crash after uploads in v3\.2\./i);
  const copyAll=button(p,/Copy 21 English drafts/i);
  await copyAll.waitFor();
  const counts=await p.locator('.rp-counts').innerText();
  assert.match(counts,/22 SHOWN/);
  assert.match(counts,/1 TRANSLATION REQUIRED/);
  // Tone switch on #1 changes English drafts but leaves non-English original untouched.
  const nonEnCard=p.locator('.rp-card[data-language="non_english"]').first();
  const nonEnBefore=await nonEnCard.locator('.rp-draft__text').first().innerText();
  await p.locator('[data-tone-option="concise"]').click();
  const holdingConcise=await p.locator('.rp-card[data-language="en"]').first().locator('.rp-draft__text').first().innerText();
  assert.notEqual(holdingConcise,holding);
  assert.equal(await nonEnCard.locator('.rp-draft__text').first().innerText(),nonEnBefore,'Non-English draft must keep original text');
  assert((await p.locator('.rp-draft__text').allTextContents()).every(s=>s.length<=350));
  await p.locator('[data-tone-option="warm"]').click();
  assert.equal(await p.locator('.rp-card[data-language="en"]').first().locator('.rp-draft__text').first().innerText(),holding);
  assert((await p.locator('.rp-draft__text').allTextContents()).every(s=>s.length<=350));
  // No writes to the OS clipboard. Verify the denied and success paths, and that copying never marks posted.
  await p.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
    writeText:async()=>{throw new DOMException('Clipboard blocked for check','NotAllowedError')},
  }}));
  const first=button(p,/copy reply/i);
  await first.click();
  await p.locator('.el-toast').filter({hasText:/couldn't copy/i}).first().waitFor();
  assert.doesNotMatch(await first.innerText(),/copied/i);
  await p.evaluate(()=>{
    window.copied=[];
    navigator.clipboard.writeText=async s=>window.copied.push(s);
  });
  await first.click();
  await p.locator('.rp-card').first().getByText(/✓ Copied/i).waitFor();
  await copyAll.click();
  await p.locator('.rp-head').getByText(/✓ Copied 21/i).waitFor();
  assert.match(await p.locator('.rp-checklist__pill').innerText(),/0 OF 22 POSTED/i,'Copying must never infer posted');
  const [individual,all]=await p.evaluate(()=>window.copied);
  assert.equal(individual,holding);
  assert.equal(all.split('\n\n').length,21);
  // Phone widths 320 and 390 must not overflow horizontally on the reply queue.
  for(const [w,h] of [[320,700],[390,844]]){
    await p.setViewportSize({width:w,height:h});
    await stable(p,['.rp-queue.is-dedicated','.rp-toolbar']);
    const sw=await p.evaluate(()=>document.documentElement.scrollWidth);
    assert(sw<=w+1,'Reply queue overflow at '+w+'px: '+sw);
  }
  await p.setViewportSize({width:1440,height:900});
  // Scoped CSV formula neutralization, quote escaping, and newline escaping check.
  const csvPattern='**/api/findings/5/reply-drafts*';
  await p.route(csvPattern,async route=>{
    const u=new URL(route.request().url());
    const response=await route.fetch({url:team.url+u.pathname.slice(4)+u.search,maxRedirects:0});
    const data=await response.json();
    assert(Array.isArray(data.drafts)&&data.drafts.length>=4);
    data.drafts[0].excerpt='=HYPERLINK("http://bad.test"), "quoted"\nline2';
    data.drafts[1].excerpt='+SUM(A1:A2)';
    data.drafts[2].excerpt='-1+1';
    data.drafts[3].excerpt='@cmd';
    await route.fulfill({response,json:data});
  });
  try{
    await visit(p,queue);
    await isQueue(5);
    const dlSafe=await readDownload(()=>button(p,/export csv/i).click());
    assert(dlSafe.text.includes('"\'=HYPERLINK(""http://bad.test""), ""quoted""\nline2"'),'Formula + quote + newline not safely escaped');
    assert(dlSafe.text.includes(',\'+SUM(A1:A2),'),'Leading + not neutralized');
    assert(dlSafe.text.includes(',\'-1+1,'),'Leading - not neutralized');
    assert(dlSafe.text.includes(',\'@cmd,'),'Leading @ not neutralized');
  }finally{
    await p.unroute(csvPattern);
  }
  return {verified,holding,verifiedCount:4,holdingCount:22,bulk:21,needsTranslation:1,tabs,tones:['concise','warm','formal'],csvSafe:true,checklist:'manual-local-reset',clipboard:['denied','individual','bulk']};
}

const monitors=[[1440,900],[1799,1000],[1800,1000],[1920,1080],[2200,1200],[2560,1440],[2800,1500]];
async function monitorChecks(p,team) {
  const rows=[];
  await login(p,team,'admin');
  const check=async(name,sel)=>{
    for(const [width,height] of monitors) {
      await p.setViewportSize({width,height});
      await stable(p,[sel]);
      const dims=await p.locator(sel).first().evaluate(el=>{
        const {left,top,width,height,right,bottom}=el.getBoundingClientRect();
        const center=document.elementFromPoint(left+width/2,top+height/2);
        return {left,top,width,height,right,bottom,hit:el.contains(center)||el.parentElement.contains(center)};
      });
      assert(dims.left>=-1&&dims.top>=-1&&dims.right<=width+1&&dims.bottom<=height+1,
        name+' outside '+width+' '+JSON.stringify(dims));
      assert(dims.hit||name==='chart',name+' obstructed '+width);
      rows.push({name,width,height,rect:dims});
    }
    await p.setViewportSize({width:1440,height:900});
  };
  for(const [name,opener,sel] of [
    ['product',/^product:/i,'.cf-dropdown__pop'],
    ['new',/create something new/i,'.cf-dropdown__pop'],
    ['workspace',/workspace menu/i,'#el-workspace-menu'],
    ['ask',null,'.ask-drawer'],
  ]){
    if(opener)await button(p,opener).click();
    else await p.locator('[data-tour=ask]:visible').first().click();
    await check(name,sel);
    await p.keyboard.press('Escape');
    await p.locator(sel).first().waitFor({state:'hidden'});
  }
  const chart=p.locator('.today-focus .dot-chart');
  await chart.focus();
  await chart.press('Home');
  await check('chart','.today-focus .dot-chart output');
  await visit(p,'/p/1/cases/1',['.cv-screen[data-citations-ready=true]']);
  await button(p,/show exhibit A/i).click();
  await button(p,/view full details/i).click();
  await check('evidence','.el-evidence-sheet');
  await p.keyboard.press('Escape');
  await p.locator('.el-evidence-sheet').waitFor({state:'hidden'});
  await button(p,/^mark shipped/i).click();
  await check('ship','.cv-dialog');
  await p.keyboard.press('Escape');
  await visit(p,'/p/1/cases/1/engineering?replies=1',['.rp-draft__text']);
  await p.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async()=>{throw Error('local check')}}}));
  await button(p,/copy reply/i).click();
  await check('toast','.el-toast');
  assert.equal(rows.length,56);
  return rows;
}

export async function regressions(browser,selected=[],chosenThemes=themes) {
  const results={}, errors=[];
  const include=name=>!selected.length||selected.includes(name);
  const team=await fixture();
  const signup=include('access')?await fixture('signup'):null;
  async function run(name,theme,fn) {
    if(!include(name))return;
    const key=name+'-'+theme;
    try{
      results[key]=await fn();
      console.log('PASS',key,Array.isArray(results[key])?results[key].length:'');
    } catch(err) {
      errors.push(key+' '+err.message.replace(/(token=|\/share\/)[^\s"']+/g,'$1[local]').slice(0,460));
      console.error(errors.at(-1));
    }
  }
  try {
    await run('roles','local',()=>roleChecks(browser,team,errors));
    for(const theme of chosenThemes){
      const page=(fn,fixture=null,size=desktop)=>pageTest(browser,theme,errors,fixture,size,fn);
      await run('negative',theme,()=>page(p=>negativeProbes(p,theme)));
      await run('controls',theme,()=>Promise.all(['today','plan'].map((from,i)=>
        page(p=>tourControls(p,theme,from),null,i?[320,700]:desktop))));
      await run('alternates',theme,()=>Promise.all(['empty','no citation','alternate'].map(s=>page(p=>alternateCase(p,theme,s)))));
      await run('public',theme,()=>page(p=>publicState(p,theme)));
      await run('replies',theme,()=>page(p=>replyChecks(p,team),team));
      await run('monitors',theme,()=>page(p=>monitorChecks(p,team),team));
      await run('access',theme,()=>accessScreens(browser,{team,signup},theme,errors,null,
        [[1440,900],[390,844],[320,700],[700,320]]));
    }
    assert.deepEqual(errors,[],errors.join('\n'));
    return results;
  } finally { team.close();signup?.close() }
}

if(process.argv[1]?.endsWith('regression.mjs')){
  const browser=await chromium.launch();
  try{
    const opts=process.argv.slice(2);
    const only=opts.filter(a=>!a.startsWith('--'));
    const results=await regressions(browser,only,opts.includes('--trial')?['light']:themes);
    console.log(Object.keys(results).length+' browser check groups passed');
  }finally{await browser.close()}
}
