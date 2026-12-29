// Silhouette-independent CPU probe. Run from web/ with
// node --single-threaded scripts/qa/dusk-palette.mjs [--palette region-palette.json]
// Repeat --palette to test additional recorded poses. No framebuffer access.
// Projects the top third onto the production sky. Terrain, bloom and sun
// shafts affect the live region-palette test but are absent from this probe.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as T from 'three';
import {applyPainterlySkyLook,decode,display,look,material,sky,stats} from './cloud-lighting.mjs';

// Recorded full-boom positions for the standard harbor and shore stops.
const poses=[
  ['dusk-harbor',[-65,-18,1.51,-.15,9.7],[-65,2.760994,-18],[-55.381679,6.188465,-18.15589],[-55.403552,6.094099,-17.796555]],
  ['sunset-tower',[-49,553,3.14,-.12,15],[-49,7,553],[-49.716281,8.05,538.106711],[-49.356282,8.05,538.107284]],
];
const inputs=process.argv.flatMap((arg,i)=>arg==='--palette'?[process.argv[i+1]]:[]);
const reports=inputs.length ? inputs.map(file=>JSON.parse(readFileSync(file,'utf8'))) :
  ['desktop','touch'].map((profile,i)=>({profile,views:poses.map(([id,pose,position,desk,phone])=>({
    id,pose,position,weather:'sunset',eye:i?phone:desk,buffer:i?[2120,978]:[1920,1080],fov:i?46.069093:49,
  }))}));

// Same sRGB, Rec.709 and OKLab thresholds as region-palette.mjs.
const linear=Array.from({length:256},(_,i)=>{
  const v=i/255;
  return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;
});
function colour(rgb){
  const [r,g,b]=rgb.map(v=>linear[v]);
  const l=Math.cbrt(.4122214708*r+.5363325363*g+.0514459929*b);
  const m=Math.cbrt(.2119034982*r+.6806995451*g+.1073969566*b);
  const s=Math.cbrt(.0883024619*r+.2817188376*g+.6299787005*b);
  const L=.2104542553*l+.793617785*m-.0040720468*s;
  const a=1.9779984951*l-2.428592205*m+.4505937099*s;
  const z=.0259040371*l+.7827717662*m-.808675766*s;
  const C=Math.hypot(a,z),hue=(Math.atan2(z,a)*180/Math.PI+360)%360;
  const purple=hue>=285&&hue<340&&C>=.02;
  return {Y:.2126*r+.7152*g+.0722*b,C,purple,muted:purple&&C<=.105&&L>=.28&&L<=.78,
    peach:hue>=5&&hue<67&&C>=.02&&L>.5,blue:hue>210&&hue<285&&C>=.02};
}

function sightline({pose,position,eye,fov,buffer:[width,height]}){
  // GroundTravelController cancels shoulder displacement in look and eye.
  const [,,yaw,tilt,zoom]=pose, [x,y,z]=position, s=Math.sin(yaw), c=Math.cos(yaw);
  const arm=(eye[0]-x)*s+(eye[2]-z)*c;
  const aim=y+1.58+.2+Math.max(0,-Math.sin(tilt)*(zoom*.88+1.25));
  const camera=new T.PerspectiveCamera(fov,width/height,.5,1500);
  camera.position.fromArray(eye);
  camera.lookAt(eye[0]-s*(arm+1.25),aim,eye[2]-c*(arm+1.25));
  camera.updateMatrixWorld();
  return (x,y)=>new T.Vector3(x*2-1,y*2-1,.5).unproject(camera).sub(camera.position).normalize().toArray();
}

const fraction=(rows,key)=>stats(rows.map(p=>Number(p[key]))).mean;
function audit(view){
  const dir=sightline(view), [width,height]=view.buffer, rows=[], movement=[];
  const uniforms=decode(material.uniforms);
  for(let k=1;k<=192;k++){
    const x=(k*.7548776662)%1, y=2/3+((k*.569840291)%1)/3;
    const d=dir(x,y),dx=dir(x+1/width,y),dy=dir(x,y+1/height);
    if(d[1]<.025)continue;
    let first;
    for(const metres of [0,12,54]){
      uniforms.uCloudDrift=[.86*metres,.5*metres];
      uniforms.uTime=metres/.9;
      const X={},Y={};
      sky({...uniforms,vDir:dx},'main',[],{save:X});
      sky({...uniforms,vDir:dy},'main',[],{save:Y});
      const rgba=sky({...uniforms,vDir:d},'main',[],{x:X,y:Y,step:1});
      assert(rgba.every(Number.isFinite)&&rgba[3]>=0&&rgba[3]<=1);
      rows.push({...colour(display(rgba,x,y)),alpha:rgba[3]});
      if(metres===0)first=rgba[3];
      else movement.push(Math.abs(first-rgba[3]));
    }
  }
  const core=rows.filter(p=>p.alpha>.70);
  assert(rows.length>=128&&core.length>=18,view.id+' insufficient sky or cloud coverage');
  const light=stats(core.map(p=>p.Y));
  const result={n:rows.length,mutedPurple:fraction(rows,'muted'),purple:fraction(rows,'purple'),
    corePeach:fraction(core,'peach'),blue:fraction(rows,'blue'),coreChroma:stats(core.map(p=>p.C)).mean,
    coreY:[light.p10,light.p90],motion:stats(movement).mean};
  console.log(view.id,JSON.stringify(result));
  assert(result.mutedPurple<.06&&result.purple<.09,view.id+' widespread purple haze');
  assert(result.corePeach>.16&&result.coreChroma>.017,view.id+' lost peach light or desaturated clouds');
  assert(light.p90-light.p10>.10&&result.motion>.018,view.id+' flat or static cloud bank');
  return result;
}
try{
  applyPainterlySkyLook(material,look('dusk'));
  for(const report of reports){
    const views=report.views.filter(v=>v.weather==='sunset');
    assert(views.length,report.profile+' missing dusk cameras');
    console.log(report.profile);
    const rows=views.map(audit);
    assert(rows.some(p=>p.blue>.12),'lost cool skylight');
  }
}finally{
  material.dispose();
}
