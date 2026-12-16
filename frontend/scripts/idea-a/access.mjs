import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { context, guestURL, stable } from './browser.mjs';

const titles = {
  READY:'Sign in to EchoLens', RECOVERY:'Reset your password', INVITE:'Request workspace access',
  'INIT ADMIN':'Initialize first administrator', VERIFIED:'Choose a new password', 'TOKEN ERR':'Reset link unavailable',
};

export async function accessScreens(browser, {team,signup}, theme, errors, take, sizes=[[1440,900],[390,844],[320,700]]) {
  const checks=[];
  for (const [width,height] of sizes) {
    const ctx = await context(browser,guestURL,theme,[width,height],errors);
    const links = await context(browser,guestURL,theme,[width,height],errors,team);
    const first = await context(browser,guestURL,theme,[width,height],errors,signup);
    const paths=new Set();
    const record=async(p,n,state,flow)=>{
      await p.getByRole('heading',{name:titles[state],exact:true}).waitFor();
      await stable(p,['.access-frame[data-state="'+state+'"] .terminal-art','.terminal-led','.el-login-form-content']);
      const measured=await p.evaluate(state=>{
        const display=document.querySelector('.terminal-art'), leds=display.querySelector('.terminal-led');
        const paths=leds.getAttribute('d'), caption=document.querySelector('.terminal-readout');
        const readout=leds.getBoundingClientRect(), photo=display.getBoundingClientRect();
        const form=document.querySelector('.el-login-form');
        return {state:display.dataset.readout,caption:caption.textContent,paths,
          theme:document.documentElement.dataset.theme,
          visible:readout.width>42 && readout.height>18 && readout.top>=photo.top && readout.bottom<=photo.bottom &&
            readout.left>=photo.left && readout.right<=photo.right && photo.bottom<=innerHeight &&
            document.querySelector('.access-frame').scrollWidth<=innerWidth+1 && form.scrollWidth<=form.clientWidth+1};
      },state);
      assert.equal(measured.theme,theme);
      assert.equal(measured.state,state);
      assert.equal(measured.caption,'EL-01 // '+state);
      assert(measured.visible,'Clipped display or form '+width+' '+state);
      const hash=createHash('sha256').update(measured.paths).digest('hex');
      paths.add(hash);
      checks.push({width,height,state,theme,display:hash});
      if(take && (width===1440 || (n===2 && width===390))) await take(p,n,flow);
    };
    try {
      let p=await ctx.newPage();
      await p.goto('/?signin',{waitUntil:'networkidle'});
      await p.getByRole('button',{name:/explore read-only live demo/i}).waitFor();
      await record(p,2,'READY','Sign in · Work email and password');
      await p.getByRole('button',{name:'Forgot?',exact:true}).click();
      await record(p,3,'RECOVERY','Sign in → Forgot password');
      await p.getByRole('button',{name:/back to sign in/i}).click();
      await p.getByRole('button',{name:'Request access',exact:true}).click();
      await record(p,4,'INVITE','Sign in → Request access');
      const admin=await first.newPage();
      await admin.goto('/?signin',{waitUntil:'networkidle'});
      await admin.getByRole('button',{name:'Create the admin account'}).click();
      await record(admin,5,'INIT ADMIN','First account · Local empty workspace');
      assert(team.recovery);
      p=await links.newPage();
      let requests=0;
      p.on('request',r=>{ if (r.url().endsWith('/auth/password-reset/status')) requests++; });
      const check=p.waitForResponse(r=>r.url().endsWith('/auth/password-reset/status'));
      await p.goto('/reset-password?token='+encodeURIComponent(team.recovery)).catch(()=>{throw Error('Local recovery form did not load')});
      assert.deepEqual(await (await check).json(),{valid:true});
      await record(p,6,'VERIFIED','Valid one-use link · Local test account');
      assert.equal(requests,1,'Only one check per link');
      await p.goto('/reset-password');
      await record(p,7,'TOKEN ERR','Incomplete reset link');
      assert.equal(paths.size,6,'The LED pixels must change with the state');
      await p.getByRole('link',{name:/request a new reset link/i}).click();
      await p.locator('.terminal-art[data-readout="RECOVERY"]').waitFor();
    }finally{
      await Promise.all([ctx,first,links].map(async c=>{
        await Promise.all(c.pages().map(tab=>tab.waitForLoadState('networkidle')));
        await c.close();
      }));
    }
  }
  return checks;
}
