import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { manifest,captureRun,portSize,keyOf } from './capture.mjs';
import { context,guestURL,themes } from './browser.mjs';
import { login,fixture } from './fixtures.mjs';
import { menuScreens,onboardingScreens,viewerScreens } from './overlays.mjs';
import { accessScreens } from './access.mjs';
import { demoPages,workPages,publicPages } from './scenes.mjs';

const argv=process.argv.slice(2);
const selected=argv.find(x=>x.startsWith('--only='))?.slice(7).split(',')||[];
const quick=argv.includes('--trial');
export async function review(browser,run,errors,theme,team,signup) {
  const take=run.takeFor(theme);
  const scenes=(p,role)=>async(n,fn)=>{
    if(!run.wants(n,p.viewportSize().width))return;
    const key=keyOf(n,p.viewportSize().width);
    if(!manifest.find(m=>m.key===key))return;
    try{
      await fn(p,(flow,opts,id=n)=>take(p,id,flow,{source:role,...opts}));
    } catch(e){run.fail(theme+' '+key,e)}
  };
  const isWanted=(begin,end=begin)=>manifest.some(x=>x.id>=begin&&x.id<=end&&run.wants(x.id,portSize(x.key)[0]));
  if(isWanted(2,7)){
    try {
      await accessScreens(browser,{team,signup},theme,errors,(p,n,flow)=>take(p,n,flow,{source:'Isolated local account',selectors:['.access-frame','.terminal-art']}));
    }catch(err){run.fail(theme+' Access',err)}
  }
  async function pages(kind,fn) {
    const ctx=await context(browser,guestURL,theme,[1440,900],errors,kind==='guest'?null:team);
    const p=await ctx.newPage();
    try {
      if(kind==='admin'||kind==='viewer')await login(p,team,kind);
      for(const device of ['D','M']){
        if(run.only.length&&!run.only.some(k=>k.startsWith(device)))continue;
        const [width,height]=portSize(device);
        await p.setViewportSize({width,height});
        await fn(scenes(p,kind==='guest'?'Read-only demo · Local sample':kind==='public'?'Public':'Signed in · '+kind),p,theme,team);
      }
    } finally {
      await p.waitForLoadState('networkidle');
      await ctx.close();
    }
  }
  if(isWanted(1)||isWanted(8,10)||isWanted(70,71)||isWanted(82,85))await pages('public',(s)=>publicPages(s,team));
  if(isWanted(11)||isWanted(29)||isWanted(40)||isWanted(63)||isWanted(74,77))await pages('guest',demoPages);
  if(isWanted(12,38)||isWanted(41,69)||isWanted(72,73)||isWanted(78,81)||isWanted(86))await pages('admin',async(scene,p)=>{
    await workPages(scene);
    await menuScreens(scene);
    await onboardingScreens(scene);
  });
  if(isWanted(88,89))await pages('viewer',viewerScreens);
}

export async function runGallery(browser,opts){
  const run=captureRun(opts);
  const errors=[];
  const team=await fixture();
  const signup=await fixture('signup');
  try{
    for(const theme of opts.themes){
      await review(browser,run,errors,theme,team,signup);
    }
    const missing=manifest.filter(r=>run.wants(r.id,portSize(r.key)[0])&&opts.themes.some(t=>!run.rows.find(i=>i.key===r.key&&i.theme===t)));
    run.write();
    console.log(run.dir,'captures',run.rows.length,'supplements',run.rows.reduce((sum,r)=>sum+r.extra.length,0),'failed',run.failures.length);
    if(errors.length)console.error(errors);
    if(missing.length)console.error('Missing',missing.map(x=>x.key).join(' '));
    assert(!errors.length&&!run.failures.length&&!missing.length,'Incomplete gallery run');
    return run;
  }finally{team.close();signup.close()}
}

if(process.argv[1]?.endsWith('review.mjs')){
  const browser=await chromium.launch();
  try{await runGallery(browser,{only:selected,full:!argv.includes('--flat'),themes:quick?['light']:themes})}
  finally{await browser.close()}
}
