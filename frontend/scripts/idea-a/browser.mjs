import assert from 'node:assert/strict';

export const guestURL = process.env.ECHOLENS_URL || 'http://127.0.0.1:5184';
export const screens = [[320,700],[360,800],[375,812],[390,844],[412,915],[430,932],
  [768,1024],[1024,768],[1280,800],[1440,900],[1799,1000],[1800,1000],[1920,1080],
  [2200,1200],[2560,1440],[2800,1500]];
export const themes = ['light','dark'];

export async function context(browser, baseURL, theme, [width,height], errors, fixture) {
  const origin = new URL(baseURL);
  assert(['127.0.0.1','localhost'].includes(origin.hostname), 'Use only local preview servers');
  const ctx = await browser.newContext({baseURL, viewport:{width,height}, reducedMotion:'reduce'});
  await ctx.addInitScript(t => {
    if (location.protocol==='http:' && !localStorage.getItem('echolens_theme')) localStorage.setItem('echolens_theme',t);
  }, theme);
  ctx.setDefaultTimeout(15000);
  ctx.on('page', page => {
    page.on('pageerror', err => errors.push(err.message));
    page.on('response',r=>{
      const path=new URL(r.url()).pathname;
      if (r.status()>=400 && !(r.status()===401 && path==='/api/auth/me') && !path.startsWith('/api/share/')) {
        errors.push('HTTP '+r.status()+' '+path.split('/').slice(0,4).join('/'));
      }
    });
  });
  await ctx.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url());
    const allowed = ['/api/auth/logout'];
    if (fixture) allowed.push('/api/auth/login','/api/auth/password-reset/status','/api/import/reviews/preview');
    if(url.origin !== origin.origin || (req.method() !== 'GET' && !allowed.includes(url.pathname))) {
      errors.push('Unexpected request ' + req.method() + ' ' + url.pathname.split('/').slice(0,3).join('/'));
      return route.abort();
    }
    if (fixture && url.pathname.startsWith('/api/')) {
      const response = await route.fetch({url:fixture.url+url.pathname.slice(4)+url.search,maxRedirects:0});
      return route.fulfill({response});
    }
    return route.continue();
  });
  return ctx;
}

export async function guest(page) {
  const config = page.waitForResponse(r => r.url().endsWith('/auth/config') && r.ok());
  await page.goto('/');
  assert.equal((await (await config).json()).allow_guest, true, 'Preview requires ALLOW_GUEST=true');
  const me = page.waitForResponse(r => r.url().endsWith('/auth/me') && r.ok());
  await page.locator('.signal-btn:visible').filter({hasText:/demo/i}).first().click();
  const user = await (await me).json();
  assert(user.guest && user.role === 'viewer', 'Expected a real guest');
  await page.locator('.el-demo-banner').waitFor({state:'attached'});
  await page.locator('.today-intro[aria-busy=false]').waitFor();
}

export async function launchTour(p) {
  const direct = p.locator('button[aria-label="Guided tour"]:visible');
  let opener = direct;
  if (!(await direct.count())) {
    opener=p.locator('button[aria-controls="el-workspace-menu"]:visible').first();
    await opener.click();
    await p.locator('#el-workspace-menu').getByRole('button',{name:'Guided tour'}).click();
  } else await direct.click();
  await p.locator('.tour-card').waitFor();
  return opener;
}

export async function stable(page, selectors) {
  await page.evaluate(async () => {await document.fonts.ready});
  for (const selector of selectors) await page.locator(selector).first().waitFor();
  await page.evaluate(async selectors => {
    let prev = '', ticks = 0;
    for(let i=0;i<150;i++) {
      await new Promise(requestAnimationFrame);
      const nodes = selectors.map(s=>document.querySelector(s));
      if(nodes.some(node=>!node || !node.getBoundingClientRect().height)) {ticks=0; continue}
      const key = JSON.stringify(nodes.map(el=>[el.getBoundingClientRect(),el.scrollHeight]));
      if(key===prev && nodes.every(el=>el.getAnimations().every(a=>a.playState!=='running'))) {
        if(++ticks>=5) return;
      } else ticks=0;
      prev=key;
    }
    throw Error('Unstable or absent target '+selectors.join(' / '));
  },selectors);
}

export async function measure(p, step, id, theme) {
  const selector = ['.today-focus','.problem-record[data-case-id="'+id+'"]',
    '.cv-exhibit-wrap:has(.cv-exhibit-verified)','[data-tour="ask"]'][step-1];
  const path=['/today','/cases','/cases/'+id,'/ask'][step-1];
  await p.waitForURL(url=>url.pathname.endsWith(path));
  await p.locator('.tour-card__tag').filter({hasText:'0'+step+' / 04'}).waitFor();
  await stable(p,step===3?['.cv-screen[data-citations-ready=true]',selector,'.tour-card','.tour-spotlight']:[selector,'.tour-card','.tour-spotlight']);
  return p.evaluate(({step,id,theme,selector})=>{
    const $=s=>document.querySelector(s), box=e=>e.getBoundingClientRect();
    const primary=$(selector), target=$('[data-tour-target="'+step+'"]');
    if(!target || !primary.contains(target)) throw Error('Wrong target for '+selector);
    const errors=[];
    if(document.documentElement.dataset.theme!==theme) errors.push('theme');
    if(step<=2 && Number(primary.dataset.caseId)!==id) errors.push('continuity');
    if(step===3 && (!primary.hasAttribute('data-cited') || !primary.closest('.cv-screen[data-investigation="'+id+'"]'))) errors.push('uncited');
    const spot=box($('.tour-spotlight')), card=box($('.tour-card')), actual=box(target);
    const hit=(a,b)=>Math.max(0,Math.min(Math.min(a.right,b.right)-Math.max(a.left,b.left),Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)));
    const overlap=hit(actual,card), gap=[actual.left-spot.left,actual.top-spot.top,spot.right-actual.right,spot.bottom-actual.bottom];
    if(overlap>.5 || hit(spot,card)>.5)errors.push('overlap '+Math.round(overlap));
    if(gap.some(d=>Math.abs(d-4)>1))errors.push('outline '+gap.map(Math.round));
    for(const [kind,r] of Object.entries({spot,card,actual})){
      if(r.top<-.5||r.left<-.5||r.bottom>innerHeight+.5||r.right>innerWidth+.5)errors.push(kind+' outside');
      for(const sel of ['.el-topbar__inner','.el-demo-banner','.cv-bar','.el-bottom-nav','.instrument-rail']) {
        const obstacle=$(sel);
        if(obstacle && hit(r,box(obstacle))>1 && !(kind!=='card' && obstacle.contains(target))
          && !(sel==='.cv-bar' && getComputedStyle(obstacle).position==='static'))errors.push(kind+' under '+sel);
      }
    }
    for(let node=target.parentElement;node;node=node.parentElement) {
      const style=getComputedStyle(node), r=box(node);
      if(/auto|clip|scroll|hidden/.test(style.overflowY) && (actual.top<r.top-1||actual.bottom>r.bottom+1))errors.push('clipped by '+node.className);
      if(/auto|clip|scroll|hidden/.test(style.overflowX) && (actual.left<r.left-1||actual.right>r.right+1))errors.push('clipped horizontally by '+node.className);
    }
    const tag=box($('.tour-card__tag')), dots=box($('.tour-card__dots'));
    if(hit(tag,dots)>.5 || hit(tag,box($('.tour-card__close')))>.5) errors.push('label overlaps controls');
    if($('.tour-card').scrollWidth>$('.tour-card').clientWidth+1) errors.push('card overflow');
    for(const btn of document.querySelectorAll('.tour-card button')){
      const r=box(btn);
      if(!btn.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)) || r.bottom>innerHeight || r.right>innerWidth || r.top<0 || r.left<0)errors.push('control '+(btn.ariaLabel||btn.innerText));
    }
    const dot=$('.tour-card__dots button'), dim=box(dot), disc=getComputedStyle(dot,'::after');
    if(dim.width!==24||dim.height!==24||disc.width!=='8px'||disc.height!=='8px')errors.push('dots');
    return {width:innerWidth,height:innerHeight,theme,step,id,route:location.pathname,target:target.className,
      top:actual.top,bottom:actual.bottom,cardTop:card.top,cardBottom:card.bottom,overlap,gap,errors};
  },{step,id,theme,selector});
}

async function checkFocus(p,result) {
  const at=()=>p.evaluate(()=>{
    const card=document.querySelector('.tour-card');
    const controls=[...card.querySelectorAll('button:enabled')];
    return {index:card===document.activeElement?-1:controls.indexOf(document.activeElement)===-1?-2:controls.indexOf(document.activeElement),length:controls.length};
  });
  const initial=await at();
  if(initial.index===-2) result.errors.push('initial focus');
  await p.mouse.click(2,2);
  if((await at()).index!==initial.index)result.errors.push('backdrop stole focus');
  let expected=initial.index;
  for(const key of ['Shift+Tab','Tab','Shift+Tab','Tab']){
    const reverse=key==='Shift+Tab';
    expected=expected<0?(reverse?initial.length-1:0):(expected+(reverse?-1:1)+initial.length)%initial.length;
    await p.keyboard.press(key);
    if((await at()).index!==expected)result.errors.push(key+' expected control '+expected);
  }
}
export async function tourFlow(p, theme, {rotate,reverse=false, capture, focus=true}={}) {
  const id=Number(await p.locator('.today-focus').getAttribute('data-case-id'));
  assert(id>0);
  const opener=await launchTour(p), stages=[];
  const sequence=reverse?[1,2,3,4,3,2,1]:[1,2,3,4];
  for(const [i,step] of sequence.entries()) {
    const visit=async()=>{
      const result=await measure(p,step,id,theme);
      stages.push(result);
      if(focus) await checkFocus(p,result);
    };
    await visit();
    if(rotate) {
      const old=p.viewportSize();
      await p.setViewportSize(rotate);
      await visit();
      await p.setViewportSize(old);
      await visit();
    }
    if(capture) await capture(step);
    if(reverse && i>=3) {
      if(step===1) await p.keyboard.press('Escape');
      else await p.locator('.tour-card__actions button').first().click();
    } else await p.locator('.tour-card__actions .el-btn--primary').click();
  }
  await p.locator('.tour-card').waitFor({state:'detached'});
  if(focus && !await opener.evaluate(el=>document.activeElement===el))stages.at(-1).errors.push('focus return');
  return stages;
}
