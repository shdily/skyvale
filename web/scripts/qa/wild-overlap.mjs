// Node 24+. Exercise the production CSS-pixel solver without a browser or GL.
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';

const src=new URL('../../src/',import.meta.url);
const hook=registerHooks({
  resolve(id,context,next) {
    if(context.parentURL?.startsWith(src.href) && id.startsWith('.')) {
      if(id==='./WildMeet.css')return {shortCircuit:true,url:'data:text/javascript,export{}'};
      const url=new URL(id,context.parentURL);
      if(!/\.\w+$/.test(url.pathname))url.pathname+='.ts';
      return {shortCircuit:true,url:url.href};
    }
    return next(id,context);
  },
});
const {placeWildLabel}=await import('../../src/world/ui/WildMeetHud.ts');
hook.deregister();

const rect=(x,y,w,h)=>({left:x,top:y,right:x+w,bottom:y+h});
const gap=(a,b)=>Math.max(a.left-b.right,b.left-a.right,a.top-b.bottom,b.top-a.bottom);
const result={cases:0,previouslyBlocked:0,unchanged:0,minGap:Infinity};
function verify(width,height,bw,bh,x,y,buttons) {
  const original=placeWildLabel(width,height,x,y,bw,bh,[]);
  const box=p=>rect(p.x-bw/2,p.y-bh,bw,bh);
  const overlaps=buttons.some(b=>gap(box(original),b)<0);
  const out={x:0,y:0};
  assert.equal(placeWildLabel(width,height,x,y,bw,bh,buttons,out),out);
  const p=box(out);
  const message=()=>JSON.stringify({width,height,bw,bh,x,y,p,buttons});
  if(!(Number.isInteger(out.x) && Number.isInteger(out.y) && p.left>=8 &&
      p.top>=8 && p.right<=width-8 && p.bottom<=height-8))assert.fail(message());
  for(const button of buttons) {
    const pixels=gap(p,button);
    if(pixels<8)assert.fail(message());
    result.minGap=Math.min(result.minGap,pixels);
  }
  if(buttons.every(b=>gap(box(original),b)>=9)) {
    assert.deepEqual(out,original);
    result.unchanged++;
  }
  if(overlaps)result.previouslyBlocked++;
  result.cases++;
  return out;
}

// travel-actions uses 1280x720. Model its centred interaction pill with the
// desktop bottom inset of 180 px. The old quiet button centre sits inside it.
const approach=rect(568,500,144,40);
const old=placeWildLabel(1280,720,580,530,176,40,[]);
assert.deepEqual(old,{x:580,y:530});
assert(gap(rect(old.x+64,old.y-20,1,1),approach)<0);
const fixed=verify(1280,720,176,40,580,530,[approach]);
assert.deepEqual(fixed,{x:580,y:492});

// A top control can preclude an upward shift. Both axes must be considered.
const wall=rect(320,4,124,366);
const lateral=verify(760,375,172,44,390,192,[wall]);
assert.equal(lateral.y,192);
assert(lateral.x>wall.right);
const profiles=[[1280,720],[1920,1080],[932,430],[844,390],[667,375],[568,320],[390,844],[320,568]];
for(const [width,height] of profiles) {
  const touch=width<1200;
  const pw=touch?Math.min(210,width*.34):160;
  const prompt=touch?rect(width-14-pw,height-176,pw,44):rect(width/2-80,height-221,160,41);
  const buttons=[prompt,rect(12,10,104,42),rect(width-72,10,58,48)];
  if(touch)buttons.push(rect(12,height-120,108,108),rect(width-180,height-112,166,100));
  for(const bw of [137.5,178,238.5])for(const bh of [touch?44:40,touch?58.5:54.5]) {
    for(let y=-6;y<=height+36;y+=23)for(let x=-15;x<=width+36;x+=31) {
      verify(width,height,bw,bh,x+.25,y+.75,buttons);
    }
  }
}
assert(result.previouslyBlocked>500 && result.unchanged>500 && result.minGap>=8);
console.log(JSON.stringify({pass:true,profiles:profiles.length,...result}));
