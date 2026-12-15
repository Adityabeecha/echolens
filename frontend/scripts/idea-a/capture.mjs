import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { stable } from './browser.mjs';

export const project=fileURLToPath(new URL('../../../',import.meta.url));
export const referenceDir='EchoLens-Idea-A-UI-Reference';
export const gallery=path.join(project,'frontend','artifacts','idea-a');
export const manifest=Array.from(fs.readFileSync(path.join(project,referenceDir,'UX-Flow.md'),'utf8')
  .matchAll(/^[-] `((screens|mobile)\/(\d\d)-[\w-]+\.png)`/gm), ([,file,folder,num])=>{
    const mobile=folder==='mobile';
    assert(fs.existsSync(path.join(project,referenceDir,file)),file);
    return {key:(mobile?'M':'D')+num,file,mobile,id:Number(num)};
  });
assert.equal(manifest.length,102);
assert.equal(new Set(manifest.map(ref=>ref.file)).size,102);
assert.equal(new Set(manifest.map(ref=>ref.key)).size,102);
export const hash=data=>createHash('sha256').update(data).digest('hex');
export const keyOf=(n,width)=> (width===1440?'D':'M')+String(n).padStart(2,'0');
export const portSize=key=>key.startsWith('D')?[1440,900]:[390,844];

// All screen references have exactly one canonical viewport per theme. Also
// traverse each scrollable pane, including rails and tables inside dialogs.
async function supplements(p,save) {
  const scrollers=await p.evaluateHandle(()=>{
    const shown=e=>e.getBoundingClientRect().height>0 && getComputedStyle(e).visibility!=='hidden';
    const dialog=Array.from(document.querySelectorAll('[role=dialog]')).filter(shown).at(-1);
    const root=dialog||document;
    const list=[...root.querySelectorAll('*')].filter(e=>shown(e) && /(scroll|auto)/.test(getComputedStyle(e).overflowY)
      && e.clientHeight>=80 && e.scrollHeight-e.clientHeight>3);
    if(dialog && dialog.scrollHeight-dialog.clientHeight>3)list.unshift(dialog);
    if(!dialog && document.scrollingElement.scrollHeight>innerHeight+3)list.unshift(document.scrollingElement);
    return [...new Set(list)];
  });
  try {
    const count=await scrollers.evaluate(list=>list.length);
    for(let i=0;i<count;i++){
      const el=await scrollers.evaluateHandle((list,i)=>list[i],i);
      const position=await el.evaluate(e=>({
        start:e.scrollTop, max:e.scrollHeight-e.clientHeight, step:Math.max(60,e.clientHeight-Math.min(e.clientHeight*.38,218)),
        name:e.getAttribute('aria-label')||e.classList[0]||e.tagName.toLowerCase()
      }));
      if (position.max<=3)continue;
      const offsets=new Set([0,position.max]);
      for(let y=position.step;y<position.max-28;y+=position.step)offsets.add(Math.round(y));
      for(const top of [...offsets].sort((a,b)=>a-b)){
        if(Math.abs(top-position.start)<3)continue;
        const actual=await el.evaluate(async(e,top)=>{
          if(e!==document.scrollingElement && (e.getBoundingClientRect().bottom>innerHeight+1 || e.getBoundingClientRect().top<0)) {
            e.scrollIntoView({block:'nearest',behavior:'instant'});
          }
          e.scrollTo({top,behavior:'instant'});
          await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
          return e.scrollTop;
        },top);
        assert(Math.abs(actual-top)<3,'Scroll position drift for '+position.name+' '+actual+' vs '+top);
        await save({pane:position.name,y:Math.round(actual),end:position.max});
      }
      await el.evaluate((e,top)=>e.scrollTo({top,behavior:'instant'}),position.start);
      await el.dispose();
    }
  } finally {await scrollers.dispose()}
}

export function captureRun({only=[],full=true}={}) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'echo-gallery-'));
  const rows=[], used=new Set(), failures=[];
  console.log('Staging',dir);
  const wants=(n,width=1440)=>!only.length||only.includes(keyOf(n,width));
  const write=()=>fs.writeFileSync(path.join(dir,'captures.json'),JSON.stringify({rows,failures},null,2));
  const takeFor=theme=>async(p,n,flow,{selectors=[],expected,segments=true,source='Local workspace'}={})=>{
    const {width,height}=p.viewportSize();
    if(!wants(n,width))return;
    const key=keyOf(n,width);
    assert(manifest.some(row=>row.key===key),'Unknown reference '+key);
    assert.deepEqual([width,height],portSize(key));
    assert(!rows.find(r=>r.key===key&&r.theme===theme),'Duplicate key '+key+' '+theme);
    await p.mouse.move(1,1);
    await stable(p,['body',...selectors]);
    await p.evaluate(async()=>{
      await Promise.all([...document.images].filter(i=>i.loading!=='lazy').map(i=>i.decode()));
      await document.fonts.ready;
    });
    if(expected)assert.match(await p.locator('body').innerText(),expected,key+' content');
    const meta=await p.evaluate(()=>({
      pathname:location.pathname.startsWith('/share/')?'/share/[local]':location.pathname,
      params:['tab','section','kind','replies','example','import','signin','forgot','view'].filter(k=>new URLSearchParams(location.search).has(k))
        .map(k=>k+'='+new URLSearchParams(location.search).get(k)).join('&'),
      theme:document.documentElement.dataset.theme, width:document.documentElement.scrollWidth,
      modal:document.querySelector('[role=dialog] h2')?.textContent,
      active:document.querySelector('[role=tab][aria-selected=true]')?.textContent,
      state:document.querySelector('.terminal-art')?.getAttribute('data-readout'),
    }));
    assert.equal(meta.theme,theme,key+' theme');
    assert(meta.width<=width+1,key+' document width '+meta.width);
    const name=key+'-'+theme;
    const row={key,theme,width,height,flow,source,route:meta.pathname+(meta.params?'?'+meta.params:''),
      probes:selectors,expected:expected?.source,active:meta.active,state:meta.state,extra:[]};
    const save=async part=>{
      const buf=await p.screenshot({animations:'disabled',caret:'hide',type:'png'});
      const digest=hash(buf);
      if(part && (digest===row.hash || row.extra.some(x=>x.hash===digest)))return;
      const file=name+(part?'-'+(row.extra.length+1):'')+'.png';
      if(!part){
        assert(!used.has(digest),'Duplicate canonical image '+file);
        used.add(digest);Object.assign(row,{hash:digest,file});
      }else row.extra.push({...part,hash:digest,file});
      fs.writeFileSync(path.join(dir,file),buf);
    };
    await save();
    if(full&&segments)await supplements(p,save);
    rows.push(row);
    write();
    console.log(name,flow,row.extra.length?'+'+row.extra.length:'');
  };
  const fail=(label,err)=>{
    const message=err.message.replace(/(token=|\/share\/)[^\s"']+/g,'$1[local]').slice(0,310);
    failures.push({label,message});console.error(label,message);write();
  };
  return {dir,rows,takeFor,failures,fail,wants,only,write};
}
