// Run from web/ with node --single-threaded scripts/qa/secret-games.mjs
// No canvas, browser, GPU or writes. Use the actual site list, rules and JSX.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

const src = new URL('../../src/world/', import.meta.url);
const hooks = registerHooks({
  resolve(id, context, next) {
    if (id === '@/app/useReducedMotion') return { url:'mock:motion', shortCircuit:true };
    if (id === './secretGames') id += '.ts';
    if (id.startsWith('.') && context.parentURL?.startsWith(src.href)) id = new URL(id, context.parentURL).href;
    if (!id.startsWith(src.href)) return next(id,context);
    return {url:id,format:'module',shortCircuit:true};
  },
  load(url, context, next) {
    if (url === 'mock:motion') return { format:'module',source:'export const useReducedMotion = () => false;',shortCircuit:true };
    if (!url.startsWith(src.href)) return next(url,context);
    const raw = readFileSync(new URL(url),'utf8');
    const source = url.endsWith('.css') ? '' : url.endsWith('.tsx') ?
      ts.transpileModule(raw,{fileName:url,compilerOptions:{
        target:ts.ScriptTarget.ESNext,module:ts.ModuleKind.ESNext,jsx:ts.JsxEmit.ReactJSX,
      }}).outputText : stripTypeScriptTypes(raw,{mode:'transform'});
    return {format:'module',source,shortCircuit:true};
  },
});
const { SECRET_SITES } = await import(new URL('graph/secretSites.ts',src));
const g = await import(new URL('ui/secretGames.ts',src));
const { SecretEncounter } = await import(new URL('ui/SecretEncounter.tsx',src));
hooks.deregister();

const required = {
  prism:['data-control="axis"','data-control="spread"','data-target'],
  beacon:['data-pad="2"','data-code','data-phase="watch"'],
  trail:['data-cache','data-cell="14"','data-dig'],
  garden:['data-route','data-flower="11"','data-back'],
  chime:['data-strike','data-hit="false"','data-count="0"'],
  pond:['data-pond-aim','data-solution','data-ready="false"','data-jump'],
};
const layouts = new Map(Object.keys(required).map(k=>[k,new Set()]));
const kinds = new Set(SECRET_SITES.map(s=>s.kind));
assert.deepEqual(kinds,new Set(Object.keys(required)));
assert.equal(new Set(SECRET_SITES.map(s=>s.id)).size,48);
const maxTurns = 24;
let rendered = 0, total = 0, hoops = 0, possibleClues = 0;

function check(site, variant) {
  const draw = g.randomFor(site.id,variant);
  switch (site.kind) {
    case 'prism': {
      const {start,target}=g.prismSetup(draw);
      assert.notEqual(start.axis,target.axis);
      assert.notEqual(start.spread,target.spread);
      for (let axis=0;axis<=6;axis++) for (let spread=0;spread<=4;spread++) {
        const trial = {axis,spread};
        assert.equal(g.prismAccuracy(trial,target)===1,axis===target.axis && spread===target.spread);
        assert.ok(g.rays(trial).every(y=>y>=12 && y<=156));
      }
      return {start,target};
    }
    case 'beacon': {
      const code=g.beaconCode(draw);
      assert.ok(code.length===4 || code.length===5);
      let index=0;
      for (const lamp of code) {
        assert.ok([0,1,2].includes(lamp) && lamp!==code[index-1]);
        assert.equal(g.reply(code,index,(lamp+1)%3),0);
        index=g.reply(code,index,lamp);
      }
      assert.equal(index,code.length);
      return code;
    }
    case 'trail': {
      const {den,cache}=g.cacheSite(draw);
      const from = g.possibleSites(cache,[den]);
      assert.ok(from.includes(cache) && from.length>1);
      assert.ok(g.steps(den,cache,5)>=2);
      for (const i of from) {
        const possible=g.possibleSites(cache,[den,i]);
        assert.ok(possible.includes(cache));
        assert.ok(possible.length<from.length);
        if (i===cache) assert.deepEqual(possible,[cache]);
        else assert.ok(!possible.includes(i));
        possibleClues++;
      }
      return {den,cache};
    }
    case 'garden': {
      const bed=g.flowerRoute(draw);
      assert.ok(bed.length>=8 && bed.length<=10);
      assert.equal(new Set(bed).size,bed.length);
      let path=[bed[0]];
      assert.equal(g.pollinate(bed,path,-1),path);
      for (const flower of bed.slice(1)) {
        assert.ok(flower>=0 && flower<12);
        const next=g.pollinate(bed,path,flower);
        assert.equal(next.length,path.length+1);
        assert.deepEqual(g.pollinate(bed,next,path.at(-1)),path);
        path=next;
      }
      assert.deepEqual(path,bed);
      return path;
    }
    case 'chime': {
      const beats=g.chimeBeats(draw);
      assert.equal(beats.length,4);
      for (const duration of beats) {
        assert.ok(!g.beatOpen(0) && !g.beatOpen(.98) && g.beatOpen(.7));
        for (const speed of [1,1.75]) {
          const window=Array.from({length:Math.floor(duration*speed/36)},(_,i)=>i*36/(duration*speed));
          assert.ok(window.filter(g.beatOpen).length>=8,'beat too brief');
        }
      }
      return beats;
    }
    case 'pond': {
      const sequence=g.lilyHoops(draw);
      assert.equal(sequence.length,3);
      for (const {solution,hoop} of sequence) {
        assert.notEqual(g.leapResult(g.initialAim,hoop),'穿环');
        assert.equal(g.leapResult(g.aimAt(solution.x,solution.y),hoop),'穿环');
        assert.ok(hoop.x>0 && hoop.x<343 && hoop.y>30 && hoop.y<123);
        let keyboard=false;
        for (let x=g.initialAim.x;x<=342 && !keyboard;x+=8) {
          for (let y=g.initialAim.y;y>=17;y-=8) {
            if (g.leapResult(g.aimAt(x,y),hoop)==='穿环') {keyboard=true;break;}
          }
        }
        assert.ok(keyboard,'no keyboard solution');
        hoops++;
      }
      return sequence;
    }
  }
}

for (const site of SECRET_SITES) {
  for (const cleared of [false,true]) {
    const fail=()=>assert.fail(site.id+' completed without input');
    const html=renderToStaticMarkup(createElement(SecretEncounter,{
      site,cleared,partner:'苍岚灵狐',onComplete:fail,onClose:fail,onPulse:fail,
    }));
    for (const token of [site.name,'data-entry','data-leave','data-reroll','data-progress="0"',
      'data-site="'+site.id+'"','data-secret="'+site.kind+'"',...required[site.kind]]) {
      assert.ok(html.includes(token),site.id+' missing '+token);
    }
    assert.ok(!/NaN|Infinity|undefined/.test(html),site.id+' invalid values');
    rendered++;
  }
  for (let i=0;i<maxTurns;i++) {
    const result=check(site,i);
    if (i<2) layouts.get(site.kind).add(i+'-'+JSON.stringify(result));
    total++;
  }
}
for (const [kind,items] of layouts) assert.equal(items.size,16,kind+' must vary by region on first visits and replays');
console.log('secret-games OK', { sites:SECRET_SITES.length, rendered, total, possibleClues, hoops });
