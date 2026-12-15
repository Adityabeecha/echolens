// Run against the dedicated, synthetic preview documented in scripts/idea-a/README.md.
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { context, guestURL, guest, screens, themes, tourFlow } from './idea-a/browser.mjs';

const browser = await chromium.launch();
const out = fs.mkdtempSync(path.join(os.tmpdir(),'echolens-geometry-'));
const errors = [], measurements = [];
const quick = process.argv.includes('--quick');
const jobs = [];
const queue = (size,theme,opts={})=>jobs.push({size,theme,opts});
for(const theme of quick ? ['light'] : themes) {
  for(const size of quick ? [[320,700],[1280,800],[1440,900]] : screens)queue(size,theme);
  if(!quick){
    for(const [width,height] of [[320,700],[390,844]])queue([width,height],theme,{rotate:{width:height,height:width}});
    for(const size of [[320,700],[390,844],[768,1024],[1280,800],[1440,900],[1920,1080]])queue(size,theme,{reverse:true});
  }
}
async function worker(){
  while(jobs.length){
    const {size,theme,opts}=jobs.shift();
    const label=[size.join('x'),theme,opts.reverse?'reverse':opts.rotate?'rotate':'forward'].join('-');
    const ctx=await context(browser,guestURL,theme,size,errors);
    try{
      const p=await ctx.newPage();
      await guest(p);
      const rows=await tourFlow(p,theme,opts);
      measurements.push(...rows.map(r=>({...r,label})));
      for(const row of rows)if(row.errors.length)errors.push(label+' '+row.width+' step '+row.step+' '+row.errors.join(', '));
    }catch(err){errors.push(label+' '+err.message.slice(0,400))}finally{await ctx.close()}
  }
}
try {
  await Promise.all([worker(),worker(),worker()]);
  fs.writeFileSync(path.join(out,'tour.json'),JSON.stringify({measurements,errors},null,2));
  console.log(measurements.length+' tour stages checked. Results in '+out);
  assert.equal(errors.length,0,errors.join('\n'));
} finally { await browser.close() }
