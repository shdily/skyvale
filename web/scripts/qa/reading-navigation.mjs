// Exercise the actual directories in clean browser contexts. Selection uses
// clicks, taps, search, and browser history rather than component state.
import {chromium} from 'playwright';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const [url,out,mode='all']=process.argv.slice(2);
assert(['localhost','127.0.0.1'].includes(new URL(url).hostname));
await mkdir(out,{recursive:true});
const chapters=(await Promise.all([1,2,3].map(async n=>
  JSON.parse(await readFile('content/knowledge/stage'+n+'.json','utf8')).chapters))).flat();
const report={passed:false,pages:[],errors:[]};
const browser=await chromium.launch({channel:'chrome'});
try{
  for(const [width,height,mobile] of [[1280,860,false],[390,844,true],[844,390,true],[1024,670,false],[960,630,false],[320,640,true]]){
    if(mode==='quick'&&![1280,390,844].includes(width))continue;
    const viewport={width,height};
    const page=await browser.newPage({viewport,screen:viewport,hasTouch:mobile,isMobile:mobile,
      reducedMotion:mobile?'reduce':'no-preference'});
    page.setDefaultTimeout(7500);
    const row={width,height,chapters:[],files:[],shots:[]};
    report.pages.push(row);
    const press=async el=>mobile?await el.tap():await el.click();
    page.on('pageerror',e=>report.errors.push([width,e.message]));
    page.on('console',m=>{if(m.type()==='error')report.errors.push([width,m.text().slice(0,290)])});
    const nav=page.locator('.reading-nav');
    const reveal=nav.locator('.reading-nav__disclose');
    const compact=nav.locator('.reading-nav__resize');
    const show=async()=>{
      if(await reveal.isVisible()&&await reveal.getAttribute('aria-expanded')==='false')await press(reveal);
      await nav.locator('.reading-nav__items').waitFor();
    };
    const shot=async suffix=>{
      const file=width+'-'+suffix+'.png';
      await page.waitForTimeout(210);
      await page.screenshot({path:join(out,file),animations:'disabled'});
      const check=await nav.evaluate((host,touch)=>{
        const bad=[];
        const base=host.getBoundingClientRect();
        const text=document.querySelector('.code-explain');
        if(text){
          const other=text.getBoundingClientRect();
          if(Math.min(base.right,other.right)-Math.max(base.left,other.left)>1 &&
             Math.min(base.bottom,other.bottom)-Math.max(base.top,other.top)>1)bad.push('file list overlaps article');
        }
        if(base.left<-.5||base.right>innerWidth+.5||document.documentElement.scrollWidth>innerWidth+1)bad.push('overflow');
        for(const el of host.querySelectorAll('button,input,.dtree__leaf-label,.reading-nav__items,.code-tree__item span')){
          const r=el.getBoundingClientRect();
          if(!r.width||!r.height)continue;
          if(r.left<base.left-1||r.right>base.right+1||el.scrollWidth>el.clientWidth+1)bad.push(el.className+' clipped');
          if(touch&&el.tagName==='BUTTON'&&r.height<41)bad.push(el.className+' touch '+r.height);
        }
        return {bad,rect:[base.x,base.y,base.width,base.height],theme:document.documentElement.dataset.theme};
      },mobile);
      row.shots.push({file,...check});
      if(check.bad.length)report.errors.push([file,check.bad]);
    };
    async function toggle(kind){
      if(await reveal.isVisible()){
        await shot(kind+'-folded');
        await show();
        await page.keyboard.press('Escape');
        assert.equal(await reveal.getAttribute('aria-expanded'),'false');
        assert(await reveal.evaluate(el=>el===document.activeElement));
        await show();
      }else{
        await page.waitForFunction(()=>document.querySelector('.reading-nav')?.getBoundingClientRect().width>=180);
        const before=await nav.boundingBox();
        await press(compact);
        assert.equal(await compact.getAttribute('aria-expanded'),'false');
        await page.waitForFunction(w=>document.querySelector('.reading-nav')?.getBoundingClientRect().width<w*.5,before.width);
        const after=await nav.boundingBox();
        assert(after.width<before.width*.5,'menu sizes '+before.width+' / '+after.width);
        await shot(kind+'-mini');
        await press(compact);
      }
    }
    const pick=async id=>{
      await show();
      const group=nav.locator('[data-stage="'+id.split('.')[0]+'"]');
      const head=group.locator('.dtree__folder-head');
      if(await head.getAttribute('aria-expanded')==='false')await press(head);
      const leaf=group.locator('.dtree__leaf').filter({has:page.getByText(id,{exact:true})});
      await press(leaf);
      await page.waitForFunction(i=>document.querySelector('h1')?.textContent.startsWith(i+'：'),id);
      assert.equal(await nav.locator('.dtree__leaf[aria-current=page]').count(),1);
      assert.equal(await leaf.getAttribute('aria-current'),'page');
      if(await reveal.isVisible())assert.equal(await reveal.getAttribute('aria-expanded'),'false');
      row.chapters.push(id);
    };
    try{
      await page.goto(new URL('#/atlas/1.4',url).href);
      await page.locator('.dtree').waitFor();
      await toggle('reader');
      await shot('reader');
      const all=nav.getByRole('button',{name:'全部展开'});
      await press(all);
      assert.equal(await nav.locator('.dtree__leaf:visible').count(),chapters.length);
      await shot('all');
      const filter=nav.locator('input[type=search]');
      await filter.fill('3.5');
      await shot('find');
      await filter.fill('不存在的课程__');
      await nav.locator('.dtree__empty').waitFor();
      await press(nav.getByRole('button',{name:'查看全部章节'}));
      assert.equal(await nav.locator('.dtree__leaf:visible').count(),chapters.length);
      await press(nav.getByRole('button',{name:'全部收起'}));
      assert.equal(await nav.locator('.dtree__leaf:visible').count(),0);
      await filter.fill('3.5');
      await pick('3.5');
      await pick('3.4');
      await page.goBack();
      await page.waitForFunction(()=>document.querySelector('h1')?.textContent.startsWith('3.5：'));
      await show();
      assert.equal(await nav.locator('.dtree__leaf[aria-current=page] .dtree__number').innerText(),'3.5');
      if(mode==='all'&&(width===1280||width===390)){
        for(const ch of chapters)await pick(ch.id);
      }else await pick('3.9');
      await show();
      await shot('last');
      if(width===1280||width===390) {
        await press(page.locator('.topbar__trigger[aria-label="显示设置"]'));
        await press(page.getByRole('button',{name:'深色',exact:true}));
        await page.keyboard.press('Escape');
        await page.waitForFunction(()=>document.documentElement.dataset.theme==='dark');
        await shot('dark');
        await press(page.locator('.topbar__trigger[aria-label="显示设置"]'));
        await press(page.getByRole('button',{name:'浅色',exact:true}));
        await page.keyboard.press('Escape');
      }
      await page.goto(new URL('#/code',url).href);
      await page.locator('.code-tree').waitFor();
      await toggle('code');
      await shot('code');
      for(const item of await nav.locator('.code-tree__item').all()){
        await show();
        const file=await item.getAttribute('title');
        await press(item);
        await page.waitForFunction(f=>document.querySelector('.code-source__file')?.textContent===f,file);
        assert.equal(await item.getAttribute('aria-current'),'page');
        const seg=page.locator('.code-seg').last();
        await press(seg);
        await page.locator('.code-line.is-hot').first().waitFor({state:'attached'});
        row.files.push(file);
      }
      assert(row.files.length>=4);
    }catch(e){
      report.errors.push([width,e.message.slice(0,1077)]);
      await page.screenshot({path:join(out,width+'-error.png')}).catch(()=>{});
    }
    await page.close();
    console.log(width,row.chapters.length,row.files.length,report.errors.length);
    await writeFile(join(out,'navigation.json'),JSON.stringify(report,null,2));
  }
  assert.deepEqual(report.errors,[]);
  report.passed=true;
}finally{
  await writeFile(join(out,'navigation.json'),JSON.stringify(report,null,2));
  await browser.close();
}
