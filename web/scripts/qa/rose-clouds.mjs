// The live harbor framing, the sunward view and the opposite bank.
// Run from web/ with node --single-threaded --v8-pool-size=1 scripts/qa/rose-clouds.mjs
import assert from 'node:assert/strict';
import * as T from 'three';
import {sky,display,decode,material,look,applyPainterlySkyLook,stats,dot,rims,point} from './cloud-lighting.mjs';

const samples=192;
const probes=[
  ['harbor',[-69,16.88,-.62],0],
  ['harbor-wind',[-69,16.88,-.62],54],
  ['W06-sun',[-17,1.1,-5.3],12],
  ['W06-drift',[-17,1.1,-5.3],54],
  ['W06-away',[5.5,3.6,8],12],
];
const start=look('dusk');
applyPainterlySkyLook(material,start);
const u=decode(material.uniforms);
function sample([id,axis,travel]){
  const cam=new T.PerspectiveCamera(49,16/9,.5,1500);
  cam.lookAt(...axis);cam.updateMatrixWorld();
  const dir=(x,y)=>new T.Vector3(x*2-1,y*2-1,.5).unproject(cam).normalize().toArray();
  u.uCloudDrift=[.86*travel,.5*travel];u.uTime=travel/.9;
  const all=[];
  for(let i=1;i<=samples;i++){
    const x=.01+.98*((i*.7548776662)%1),y=.01+.98*((i*.569840291)%1);
    const ray=dir(x,y),mu=dot(ray,u.uSunDir);
    if(ray[1]<.04||mu>.997)continue;
    const X={},Y={};
    sky({...u,vDir:dir(x+1/1920,y)},'main',[],{save:X});
    sky({...u,vDir:dir(x,y+1/1080)},'main',[],{save:Y});
    const rgba=sky({...u,vDir:ray},'main',[],{x:X,y:Y,step:1});
    assert(rgba.every(Number.isFinite)&&rgba[3]>=0&&rgba[3]<=1);
    const [r,g,b]=display(rgba,x,y);
    // Green depression isolates muddy magenta without penalising deep blue
    // shadows. R-G measures scarlet excess separately from gold and pink.
    all.push({a:rgba[3],l:.2126*r+.7152*g+.0722*b,
      violet:Math.min(r,b)-g,red:r-g,rose:r-b});
  }
  const core=all.filter(p=>p.a>.68),edge=all.filter(p=>p.a>.07&&p.a<.68);
  assert(core.length>=20&&edge.length>=14,id+' lacks dense or translucent clouds');
  const luma=stats(core.map(p=>p.l)),warmth=stats(core.map(p=>p.rose));
  const purple=core.filter(p=>p.violet>13).length;
  const pink=core.filter(p=>p.rose>7&&p.red>7).length;
  const red=stats(edge.map(p=>p.red));
  assert(purple<.12*core.length,id+' persistent violet shadows');
  assert(red.p90<53&&red.hi<68,id+' red border');
  assert(luma.p90-luma.p10>19,id+' flattened cloud interior');
  assert(pink>.42*core.length&&warmth.p90-warmth.p10>20,id+' lost warm/cool modelling');

  // Use the 50% transmission contour and the same +/-18px reference as
  // cloud-lighting. Keep forward scattering without a bright outline.
  const rim=rims((x,y)=>{
    const d=dir(x,y);
    if(d[1]<.025||dot(d,u.uSunDir)>.997)return null;
    return {x,...point(sky({...u,vDir:d},'main',[]))};
  });
  assert(rim.n>=5,id+' too few rim crossings');
  assert(rim.hot<=.16&&rim.orange<=.13,id+' hard or orange rim');
  if(id==='W06-sun'||id==='W06-drift'){
    assert(rim.luma.p90>.8,id+' lost silver lining');
    assert(warmth.p10<2&&warmth.p90>18,id+' missing cool shadows or sunlit folds');
  }
  console.log(id,JSON.stringify({core:core.length,purple,pink,edgeRedP90:red.p90,
    contrast:Math.round(luma.p90-luma.p10),rimHot:rim.hot,rimOrange:rim.orange}));
  return all;
}

try {
  const [still,moved]=probes.map(sample);
  const drifting=still.filter((p,i)=>Math.abs(p.a-moved[i].a)>.05).length;
  assert(drifting>.14*still.length,'wind no longer advects the harbor clouds');
} finally {
  material.dispose();
}
