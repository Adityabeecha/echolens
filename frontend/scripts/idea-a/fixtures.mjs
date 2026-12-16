import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { context,guestURL } from './browser.mjs';

const root = fileURLToPath(new URL('../../../',import.meta.url));
const python = process.env.ECHOLENS_PYTHON || path.join(root,'backend/.venv',process.platform==='win32'?'Scripts/python.exe':'bin/python');

// Only the child created by this test is stopped. No credentials leave memory.
export async function fixture(mode='team') {
  const password=randomBytes(28).toString('hex'), share=randomBytes(20).toString('hex');
  const child=spawn(python,['-B',path.join(root,'frontend/scripts/idea-a/preview.py'),mode,'--port','0','--browser-tests'],{
    windowsHide:true,env:{...process.env,IDEA_A_PASSWORD:password,IDEA_A_SHARE:share},stdio:['ignore','pipe','inherit']
  });
  const close=()=>{if(child.exitCode==null)child.kill()};
  process.once('exit',close);
  try {
    let recovery;
    const url=await new Promise((resolve,reject)=>{
      let buffer='';
      child.on('error',reject);
      child.on('exit',code=>reject(Error('Preview exited '+code)));
      child.stdout.on('data',buf=>{
        buffer+=buf;
        const port=/preview on (\d+)/.exec(buffer)?.[1];
        if(port)recovery=/Recovery fixture (\S+)/.exec(buffer)?.[1];
        if(port)resolve('http://127.0.0.1:'+port);
      });
    });
    for(let attempt=0;attempt<100;attempt++){
      const cfg=await fetch(url+'/auth/config').then(r=>r.json()).catch(()=>null);
      if(cfg){
        assert.equal(cfg.auth_required,mode!=='signup');
        assert.equal(cfg.signup_open,mode==='signup');
        return {url,share,password,close,recovery};
      }
      await delay(100);
    }
    throw Error('Preview did not start');
  } catch(err){close();throw err}
}

export async function login(page,team,role) {
  await page.goto('/?signin=1');
  await page.locator('.pub-form input[type=email]').fill(role+'@example.test');
  await page.locator('.pub-form input[type=password]').fill(team.password);
  const who=page.waitForResponse(r=>r.url().endsWith('/auth/me')&&r.ok());
  await page.locator('.pub-form button[type=submit]').click();
  const user=await (await who).json();
  assert.equal(user.role,role);
  assert(user.id && !user.guest);
  await page.locator('.today-focus').waitFor();
  return user.role;
}

export async function roleChecks(browser,team,errors) {
  const results=[];
  for(const role of ['viewer','reviewer','admin']){
    const ctx=await context(browser,guestURL,'light',[1440,900],errors,team);
    try{
      const p=await ctx.newPage();
      const actual=await login(p,team,role);
      await p.locator('[aria-label="Workspace menu"]').click();
      const menu=p.locator('#el-workspace-menu');
      const count=async (where,name)=>(await where.getByRole('button',{name}).count())>0;
      const investigation=await count(menu,/run investigation/i);
      const csv=await count(menu,/import csv/i);
      const product=await count(menu,/add a product/i);
      await p.keyboard.press('Escape');
      await p.goto('/p/1/sources?import=1');
      await p.locator('.ps-display').waitFor();
      const connect=await count(p,/connect a source/i);
      const upload=await count(p,/import csv or excel/i);
      if(role==='admin')await p.locator('#import-title').waitFor();
      const deepLink=await p.locator('#import-title').count()>0;
      const result={role:actual,investigation,csv,product,connect,upload,deepLink};
      results.push(result);
      assert.equal(investigation,role!=='viewer',JSON.stringify(result));
      for(const permitted of [csv,product,connect,upload,deepLink])assert.equal(permitted,role==='admin',JSON.stringify(result));
      await p.goto('/onboarding');
      await p.locator('.el-onboarding-dialog').waitFor();
      assert.equal(await p.getByText(/only an admin can add a product/i).count()>0,role!=='admin');
    }finally{
      await Promise.all(ctx.pages().map(tab=>tab.waitForLoadState('networkidle')));
      await ctx.close();
    }
  }
  return results;
}
