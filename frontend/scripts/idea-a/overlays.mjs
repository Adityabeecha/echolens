import assert from 'node:assert/strict';
import { button,visit,tab } from './scenes.mjs';
import { stable } from './browser.mjs';

const menu=async p=>{
  await p.locator('button[aria-controls=el-workspace-menu]:visible').first().click();
  await stable(p,['#el-workspace-menu']);
};
const overlays=[
  [26,'cases',/filters/i,'.problem-modal',/filter problems/i],
  [27,'cases?tab=confirmed',/save view/i,'.problem-modal',/save filtered view/i],
  [28,'cases',/new investigation/i,'.el-new-case-modal',/investigation/i],
  [61,'today',/^product:/i,'.cf-dropdown__pop [role=listbox]',/Atlas Notes/i],
  [62,'today',/create something new/i,'.cf-dropdown__pop [role=menu]',/new problem/i],
  [64,'cases/1',/^mark shipped/i,'.cv-dialog .shipment-fields',/mark fix shipped/i],
  [65,'cases/1',/^send to github/i,'.handoff-panel textarea',/engineering handoff/i],
  [66,'cases/1/trace',/^challenge$/i,'.cv-dialog',/challenge this finding/i],
  [67,'cases/1/trace',/^disagree$/i,'.correction-sources',/disagree & record correction/i],
  [68,'settings',/^delete lumo/i,'.el-delete-product-modal',/delete.*lumo/i],
  [69,'plan',/export plan to/i,'.pl-destinations',/export capacity plan/i],
];
export async function menuScreens(scene){
  await scene(60,async(p,take)=>{
    await visit(p,'/p/1/today',['.today-focus']);
    await menu(p);
    await take('Today → Workspace menu',{selectors:['#el-workspace-menu'],expected:/run investigation/i});
    await p.keyboard.press('Escape');
    await p.locator('#el-workspace-menu').waitFor({state:'detached'});
  });
  for(const [n,start,opener,selector,title] of overlays)await scene(n,async(p,take)=>{
    await visit(p,'/p/1/'+start);
    await button(p,opener).click();
    await stable(p,[selector]);
    const panel=p.locator('[role=dialog]:visible,.cf-dropdown__pop:visible').last();
    await panel.waitFor();
    const body=await panel.innerText();
    assert.match(body,title);
    if(n===27)await panel.locator('input').first().fill('Confirmed this week');
    if(n===61)assert.equal(await panel.getByRole('option',{selected:true}).count(),1);
    if(n===65) {
      assert((await panel.locator('textarea').first().inputValue()).length>50);
      assert(await button(panel,/create GitHub issue/i).isDisabled());
    }
    if(n===66||n===67) {
      await panel.locator('.cv-chip-btn').first().click();
      await panel.locator('textarea').first().fill(n===66?'Could the failure also occur before the upload completes?':'Check the timing against the release note and the upload callback.');
      if(n===67)await panel.locator('input[type=checkbox]').nth(1).check();
    }
    if(n===68)assert(await panel.locator('button:disabled').count());
    if(n===69)assert.equal(await panel.locator('.pl-export-preview li').count(),3);
    await take(start+' → '+body.split('\n')[0].slice(0,60),{selectors:[selector],expected:title});
    await p.keyboard.press('Escape');
    await p.locator(selector).first().waitFor({state:'hidden'});
  });
  await scene(78,async(p,take)=>{
    await visit(p,'/p/1/cases?tab=requests',['.pr-demand']);
    await button(p,/request details & quotes/i).click();
    await stable(p,['.pr-request-detail .request-channels','.pr-panel-quote blockquote']);
    await take('Problems → Requests → Demand and quotes',{selectors:['.pr-request-detail'],expected:/verbatim feedback/i});
  });
  await scene(80,async(p,take)=>{
    await visit(p,'/p/1/cases/1',['.cv-screen[data-citations-ready=true]']);
    await button(p,/show exhibit C/i).click();
    await stable(p,['.cv-sheet','.cv-related-reviews .dot-chart','.cv-sheet [data-cited="C"]']);
    assert.match(await p.locator('.cv-sheet figcaption').innerText(),/negative reviews\s*\[\s*22/i);
    assert.match(await p.locator('.cv-sheet').innerText(),/sync crashes/i);
    await take('Case #1 → Cited crash issue',{selectors:['.cv-sheet','.cv-related-reviews .dot-chart'],expected:/copy quote/i});
  });
  await scene(81,async(p,take)=>{
    await visit(p,'/p/1/today',['.today-focus']);
    const summary=p.locator('summary').filter({hasText:/why health/i});
    await summary.click();
    await stable(p,['.today-health','.health-plot','.health-factor']);
    await summary.evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
    const end=await p.locator('.today-focus').evaluate(el=>el.getBoundingClientRect().bottom);
    assert(end<=await summary.evaluate(el=>el.getBoundingClientRect().top),'Problem covers health');
    await take('Today → Why health',{selectors:['.today-health','.health-plot'],expected:/average rating/i});
    const slider=p.getByRole('slider',{name:'Inspect a week'});
    const last=await slider.getAttribute('aria-valuetext');
    await slider.press('Home');
    assert.notEqual(await slider.getAttribute('aria-valuetext'),last);
  });
}

export async function viewerScreens(scene) {
  await scene(88,async(p,take)=>{
    await visit(p,'/p/1/today',['.today-focus']);
    assert.equal(await p.getByRole('button',{name:/new investigation/i}).count(),0);
    assert.match(await p.locator('button[aria-label="Workspace menu"]').innerText(),/viewer/i);
    await take('Viewer → Today',{selectors:['.today-focus','.today-intro'],expected:/viewer/i});
  });
  await scene(89,async(p,take)=>{
    await visit(p,'/onboarding',['.el-onboarding-dialog']);
    await take('Viewer → Add a product',{selectors:['.el-onboarding-dialog'],expected:/only an admin can add a product/i});
  });
}

export async function onboardingScreens(scene){
  for(const n of [14,15,16,19])await scene(n,async(p,take)=>{
    await visit(p,'/p/1/today',['.today-focus']);
    await menu(p);
    await button(p.locator('#el-workspace-menu'),/add a product/i).click();
    const dlg=p.locator('.el-onboarding-dialog');
    await dlg.waitFor();
    if(n!==14)await button(dlg,/continue to github/i).click();
    if(n===16||n===19)await button(dlg,/skip github/i).click();
    if(n===19)await button(dlg,/start reading/i).click();
    const match={14:/connect your app/i,15:/connect your GitHub/i,16:/other sources/i,19:/add at least one place/i}[n];
    assert.match(await dlg.innerText(),match);
    await take('Add a product → '+({14:'Stores',15:'GitHub',16:'Other sources',19:'Validate missing sources'}[n]),
      {selectors:['.el-onboarding-dialog',n===19?'.pub-error':'.pub-run__nav'],expected:match});
  });
  for (const n of [72,73])await scene(n,async(p,take)=>{
    await visit(p,'/onboarding',['.el-onboarding-dialog']);
    const [state,feed]=await p.evaluate(async()=>Promise.all(
      ['/api/onboard/status?product='+encodeURIComponent('Lumo (demo)'),'/api/sources?product_id=1']
        .map(url=>fetch(url).then(r=>r.json()))
    ));
    assert(state.snapshot.reviews>0 && state.product_id===1);
    const inProgress=n===72;
    const sources=feed.connected.map((channel,i)=>({
      source:i?'github':'play_store',identifier:'Local simulation · '+channel.detail,product:state.product,
      status:i&&inProgress?'running':'healthy',
      items_last_run:i&&inProgress?0:Number(channel.volume.replace(/[^0-9]/g,'')),
      last_run_at:i&&inProgress?null:new Date().toISOString(),last_error:null,
      stale:false,stale_since:null,never_collected:!!i&&inProgress
    }));
    assert(sources.length===2 && sources[0].items_last_run>0);
    const payload={...state,backfilling:inProgress,sources,progress:{...state.progress,
      checked_sources:inProgress?1:2,total_sources:2,started_at:new Date(Date.now()-41000).toISOString()}};
    // Intercept only the onboarding fixture. No call starts a real collection.
    const fixture='**/api/onboard**';
    const activateFixture='**/api/products/*/activate';
    await p.route(activateFixture,route=>route.fulfill({json:{ok:true,product_id:state.product_id}}));
    await p.route(fixture,route=>{
      const path=new URL(route.request().url()).pathname;
      if(path==='/api/onboard/status')return route.fulfill({json:payload});
      if(path==='/api/onboard/preview')return route.fulfill({json:{play_store:{ok:true,title:state.product}}});
      if(path==='/api/onboard' && route.request().method()==='POST')
        return route.fulfill({json:{status:'started',product:state.product,product_id:state.product_id}});
      return route.abort();
    });
    try{
      const dlg=p.locator('.el-onboarding-dialog');
      await dlg.locator('input[placeholder*="com.example.app"]').fill('test.example.lumo');
      await button(dlg,/continue to github/i).click();
      await button(dlg,/skip github/i).click();
      await dlg.locator('.pub-question input').last().fill(state.product);
      await button(dlg,/start reading/i).click();
      await stable(p,['.el-onboarding-backfill',inProgress?'.el-onboarding-progress__track':'.ob-next']);
      if(inProgress)assert.equal(await dlg.locator('[role=progressbar]').getAttribute('aria-valuenow'),'1');
      else {
        await dlg.locator('.ob-findings[aria-busy=true]').waitFor({state:'hidden'});
        assert((await dlg.innerText()).replace(/,/g,'').includes(String(state.snapshot.reviews)));
      }
      await take('First read → '+(inProgress?'Checking sources':'Results ready'),{
        source:'Simulated setup progress · Actual local sample counts',selectors:['.el-onboarding-backfill'],
        expected:inProgress?/reading initial feedback/i:/first results ready/i});
    }finally{
      await p.goto('about:blank');
      await p.unroute(fixture);
      await p.unroute(activateFixture);
    }
  });
  for(const n of [17,18,86])await scene(n,async(p,take)=>{
    await visit(p,'/p/1/sources',['.ps-display']);
    await button(p,n===17?/connect a source/i:/import CSV or Excel/i).click();
    const dialog=p.locator('[role=dialog]:visible').last();
    await dialog.waitFor();
    const match=n===17?/connect a new source/i:/import csv/i;
    if(n===17) {
      await dialog.getByText(/reading available sources/i).waitFor({state:'hidden'});
      await dialog.getByText(/GitHub|Google Play|Play Store/i).first().waitFor();
    }
    assert.match(await dialog.innerText(),match);
    if(n===86) {
      const csv='date,stars,text,version\n2026-12-01,2,The album freezes after uploading.,3.2.0\n2026-12-02,5,Love the new gallery layout.,3.2.0\n2026-12-03,1,Sync stopped on the last photo.,3.2.1';
      const preview=p.waitForResponse(r=>r.url().includes('/api/import/reviews/preview'));
      await dialog.locator('input[type=file]').setInputFiles({name:'Lumo-sample.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
      assert((await preview).ok());
      await dialog.getByText(/album freezes/i).first().waitFor();
    }
    await take('Sources → '+({17:'Connect',18:'File upload',86:'Preview and map three local rows'}[n]),
      {selectors:[n===17?'[role=dialog]':n===86?'.ps-import table':'#import-title'],expected:match});
  });
}
