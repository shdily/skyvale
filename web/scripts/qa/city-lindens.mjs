// Node 24. CPU only. Run from web with
// node --single-threaded scripts/qa/city-lindens.mjs [reference web directory]
import assert from 'node:assert/strict';
import { existsSync,readFileSync } from 'node:fs';
import { registerHooks,stripTypeScriptTypes } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as THREE from 'three';
import { verifyDistrictBudget } from './district-render-budget.mjs';

const local=new URL('../../src/',import.meta.url);
const src=process.argv[2]?pathToFileURL(resolve(process.argv[2],'src')+'/'):local;
const renderRoot=new URL('world/render/',src);
const functions=new Map([
  ['MarketTown','linden'],['townStreets','tree'],['townSpring','miniatureGarden'],
  ['royalStreets','gardenTree'],['painterly/cityLindens',null],['painterly/cityPlanters',null],
  ['painterly/cityLeafPaint',null],['painterly/cityCitrus',null],['marketCraft',null],
]);
const hooks=registerHooks({
  resolve(id,context,next){
    if(id.startsWith('@/'))id=new URL(id.slice(2),src).href;
    if(/^(\.{1,2}\/|file:)/.test(id)){
      const url=new URL(id,context.parentURL);
      if(url.href.startsWith(renderRoot.href)&&url.href.endsWith('.ts')&&functions.has(url.href.slice(renderRoot.href.length,-3)))
        return {url:url.href,shortCircuit:true};
      for(const ext of ['.ts','/index.ts']){
        const full=url.href+ext;
        if(functions.has(full.slice(renderRoot.href.length,-3))||existsSync(new URL(full)))return {url:full,shortCircuit:true};
      }
    }
    return next(id,context);
  },
  load(url,context,next){
    if(!url.endsWith('.ts'))return next(url,context);
    const key=url.startsWith(renderRoot.href)?url.slice(renderRoot.href.length,-3):'';
    const path=functions.has(key)?new URL(url.slice(src.href.length),local):new URL(url);
    let code=readFileSync(path,'utf8');
    // Expose private planting functions in memory only, without changing their bodies.
    if(functions.get(key))code+='\nexport {'+functions.get(key)+'};';
    return {format:'module',source:stripTypeScriptTypes(code,{mode:'transform'}),shortCircuit:true};
  },
});
const get=name=>import(new URL(name+'.ts',renderRoot));
const {MarketTown}=await get('MarketTown'),{HighCastle}=await get('HighCastle');
const {Branches}=await get('painterly/branches');
const {PAINTER_SUN_DIRECTION:sun}=await get('painterly/palette');
const {Craft,LEAF:BED_LEAF,WOOD,STONE,FLAG,FABRIC}=await get('marketCraft');
const {CITY_CROWN:CANOPY,CITY_LEAF:LEAF,CITY_BARK,CITY_CITRUS,CITY_LEAF_PAINT}=await get('painterly/cityLeafPaint');
assert.ok(CITY_LEAF_PAINT.includes('cityLeafPaint('));
const {linden}=await get('MarketTown'),{tree}=await get('townStreets');
const {miniatureGarden}=await get('townSpring'),{gardenTree}=await get('royalStreets');
const {LINDENS,MARKET}=await get('marketLayout');
const {BLOSSOM_PLOTS,FLOWERING_TREES,FRUIT_TREES}=await get('townPlan');
const {CITY_TREES,TREE_SHAPE}=await get('royalParcels');
const sets={linden:LINDENS,fruit:FRUIT_TREES,plum:FLOWERING_TREES,spring:BLOSSOM_PLOTS,royal:CITY_TREES};
function render(type,i,compact) {
  const base=new Craft(compact),near=new Craft(compact);
  const data=sets[type][i], [x,z,k]=data;
  switch(type) {
    case 'linden': linden(base,x,z,i); break;
    case 'royal': gardenTree({body:base,detail:near,compact},x,z,k,i); break;
    case 'spring': miniatureGarden({base,near},data,i); break;
    default: tree({base,near},x,z,k,i,type==='fruit');
  }
  return type==='linden'?[base.finish()]:[base.finish(),near.finish()];
}

const material=new THREE.MeshBasicMaterial({side:THREE.DoubleSide});
const knots=[],pads=[],fruit=[],roots=[],understory=[],fringes=[];
let shoulder;
const limb=Branches.prototype.limb, plant=Craft.prototype.plant;
Branches.prototype.limb=function(...args){
  const path=limb.apply(this,args);
  knots.push(path);
  return path;
};
Craft.prototype.plant=function(...args) {
  const [,,kind,x,y,z]=args;
  if(kind===CITY_CITRUS){
    const [w,h,d]=args.slice(6);
    fruit.push({at:new THREE.Vector3(x,y,z),scale:new THREE.Vector3(1/w,1/h,1/d)});
  }
  if(kind===CANOPY&&y>2){
    pads.push(new THREE.Vector3(x,y,z));
    shoulder=args;
  }
  if(kind===LEAF&&y>2){
    assert.deepEqual(shoulder.slice(3),args.slice(3));
    fringes.push([shoulder[0],args[0],Math.min(args[6],args[7],args[8])]);
    shoulder=null;
  }
  if(kind===WOOD&&y>0)roots.push(args);
  if(kind===BED_LEAF&&y<2)understory.push(args);
  plant.apply(this,args);
};
const fruits=new Set(['#ffc258','#ff8d27','#ffce57','#f27835','#ffce4e']);
const shapes={jewel:Craft.prototype.jewel,puff:Craft.prototype.puff};
for(const [name,shape] of Object.entries(shapes)){
  Craft.prototype[name]=function(...args){
    const [color,x,y,z,w,h=w,d=w]=args;
    if(y>2&&fruits.has(color))fruit.push({at:new THREE.Vector3(x,y,z),scale:new THREE.Vector3(1/w,1/h,1/d)});
    shape.apply(this,args);
  };
}

// The mandarin and the old orchard fruit both enclose a .79 unit sphere.
// A static canopy edge must reach inside that sphere.
function checkFruit(g) {
  const p=g.attributes.position,paint=g.attributes.pigment.array,ids=g.index.array;
  const tri=new THREE.Triangle(),out=new THREE.Vector3(),zero=new THREE.Vector3();
  for(const {at,scale} of fruit){
    let distance=Infinity;
    for(let j=0;j<ids.length;j+=3){
      if(paint[ids[j]*4+3]!==CANOPY)continue;
      tri.a.fromBufferAttribute(p,ids[j]).sub(at).multiply(scale);
      tri.b.fromBufferAttribute(p,ids[j+1]).sub(at).multiply(scale);
      tri.c.fromBufferAttribute(p,ids[j+2]).sub(at).multiply(scale);
      distance=Math.min(distance,tri.closestPointToPoint(zero,out).length());
      if(distance<.79)break;
    }
    assert.ok(distance<.79,'fruit separated from its supporting bough');
  }
}

function envelope(type,k){
  if(type==='linden')return {soil:.67,trunk:.345,split:3.12,radius:3.125,height:8.76};
  if(type==='spring')return {soil:.79,trunk:.455,split:2.67,radius:3.605*k,height:2.93+6.21*k};
  if(type==='royal'){
    const {radius,reach,crown,height}=TREE_SHAPE[k];
    return {soil:.95,trunk:radius,split:crown,radius:reach,height};
  }
  return {soil:type==='fruit'?.046:.705*k,trunk:.795*k,split:2.46,radius:3.99*k,height:2.57+6.2*k};
}

function verifyBed(parts,type,i,report) {
  const [x,z,k]=sets[type][i],{soil,trunk}=envelope(type,k);
  const edge=type==='linden'?.935:type==='spring'?1.405*k:trunk;
  const cap=type==='linden'?1:type==='spring'?1.37:1.75;
  const flowers=understory.filter(([g])=>g.attributes.position.count===16);
  const ferns=understory.filter(([g])=>g.attributes.position.count===29);
  const pollen=understory.filter(([,color])=>color==='#ffd86b');
  assert.ok(roots.length>=3&&ferns.length>=3&&flowers.length>=3);
  assert.equal(pollen.length,flowers.length);
  for(const [g,,,u,y,v] of flowers){
    assert.ok(pollen.some(([,,,,h,,w],j)=>Math.abs(y-h-.005)<1e-6&&w>0&&
      pollen[j][3]===u&&pollen[j][5]===v));
    assert.ok(g.index.count>=30);
  }
  const floor=[],levels=[];
  let gravel=0;
  const a=new THREE.Vector3(),b=new THREE.Vector3(),d=new THREE.Vector3();
  for(const part of parts){
    const {position:p,pigment}=part.attributes,ids=part.index.array;
    for(let j=0;j<ids.length;j+=3){
      const id=ids[j],kind=pigment.array[id*4+3];
      if(p.getY(id)>1.75)continue;
      a.fromBufferAttribute(p,id);b.fromBufferAttribute(p,ids[j+1]);d.fromBufferAttribute(p,ids[j+2]);
      const area=new THREE.Triangle(a,b,d).getArea();
      assert.ok(area>1e-9,'collapsed planter triangle');
      if(kind===0&&Math.hypot(a.x-x,a.z-z)<.00003&&
          Math.max(Math.abs(a.y-soil),Math.abs(b.y-soil),Math.abs(d.y-soil))<.00003) {
        floor.push(new THREE.Triangle(a.clone(),b.clone(),d.clone()));
      }
      if(kind===STONE){
        if(d.y>soil&&Math.abs(a.y-soil+.007)<.00003&&Math.abs(b.y-soil+.007)<.00003)gravel++;
        if(a.y>soil&&Math.max(Math.abs(a.y-b.y),Math.abs(a.y-d.y))<.00003)levels.push(a.y-soil);
      }
      if(kind===WOOD||kind===CITY_BARK)continue;
      for(const v of [a,b,d]){
        const r=type==='royal'?Math.hypot(v.x-x,v.z-z):Math.max(Math.abs(v.x-x),Math.abs(v.z-z));
        assert.ok(v.y<=cap&&r+(kind===BED_LEAF?.05:0)<=edge+.00003,'planter exceeds walking clearance');
      }
    }
  }
  assert.ok(gravel>=12&&gravel%3===0);
  assert.equal(floor.length,type==='linden'?12:8);
  if(type!=='fruit'){
    assert.ok(levels.length>=16&&Math.max(...levels)-Math.min(...levels)>.04,'rim needs a recessed joint');
    report.planters++;
  }
  const hit=new THREE.Vector3();
  for(const [g,,,u,y,v,w,h,d,angle] of roots){
    assert.deepEqual([u,y,v],[x,soil,z]);
    const p=g.attributes.position;
    assert.ok(p.getY(1)*h>.08&&p.getY(p.count-1)<0);
    // A cross section in the raised part of every root must actually
    // intersect the same soil triangles that cover the foot of its trunk.
    const point=new THREE.Vector3(.32*w,0,.49*d).applyAxisAngle(new THREE.Vector3(0,1,0),angle);
    point.add(new THREE.Vector3(u,y,v));
    assert.ok(floor.some(t=>t.closestPointToPoint(point,hit).distanceTo(point)<.00003),'root misses soil');
  }
  report.roots+=roots.length;
  report.gravel+=gravel/3;
  report.ferns+=ferns.length;
  report.blooms+=flowers.length;
}

// CPU counterpart of cityLeafPaint. Compare paired samples of the same
// visible green shoulder before and after applying the two scales of marks.
// Measure linear diffuse pigment only, ahead of exposure and weather.
function cityStroke(u,v,blur){
  const fract=x=>x-Math.floor(x);
  u+=.43*Math.floor(v);
  let x=fract(Math.floor(u)*.1031),y=fract(Math.floor(v)*.1030),z=fract(Math.floor(u)*.0973);
  const k=x*(y+33.33)+y*(z+33.33)+z*(x+33.33);
  x+=k;y+=k;z+=k;
  const a=fract((x+y)*z),b=fract((x+z)*y),c=fract((y+z)*x);
  const dx=fract(u)-.5+.157*(a-.5),dy=fract(v)-.5+.157*(b-.5)+dx*(c-.5)*.79;
  const edge=.366+.075*(a-.5)-1.74*Math.abs(dy)-Math.abs(dx)*(.32+1.64*Math.abs(dx));
  return THREE.MathUtils.smoothstep(edge,-blur,blur)*(b*1.68-.77);
}

function checkStreet(g,eye) {
  const camera=new THREE.PerspectiveCamera(49,16/9,.5,1500);
  camera.position.copy(eye);
  camera.lookAt(-39+.74,1.58+.20,-1.25);
  camera.updateMatrixWorld(true);
  const screen=p=>{const q=p.clone().project(camera);return [(q.x+1)*960,(1-q.y)*540];};
  const {position,normal,pigment}=g.attributes;
  const pixel=pos=>screen(new THREE.Vector3().fromBufferAttribute(position,pos));
  let ends=0,span=0;
  for(let j=0;j<g.index.count;j+=3){
    const [a,b,c]=g.index.array.subarray(j,j+3);
    if(pigment.array[4*c+3]!==FLAG)continue;
    assert.equal(pigment.array[4*a+3],FABRIC);
    assert.equal(pigment.array[4*b+3],FABRIC);
    const A=pixel(a),B=pixel(b);
    span=Math.max(span,Math.hypot(A[0]-B[0],A[1]-B[1]));
    ends++;
  }
  // Approximate one fragment footprint from the scene scale and the face
  // angle. Sample selected rays on the top and the shaded shoulders only.
  const tree=new THREE.Mesh(g,material),ray=new THREE.Raycaster();
  const [cx,cy]=screen(new THREE.Vector3(-43,7.12,-11));
  const luminance=(r,g,b)=>.2126*r+.7152*g+.0722*b;
  const smooth=(x,a,b)=>THREE.MathUtils.smoothstep(x,a,b);
  const noise=(u,v)=>{
    const ix=Math.floor(u),iy=Math.floor(v);
    const hash=(a,b)=>{
      const h=Math.sin(a*127.1+b*311.7)*43758.5453;
      return h-Math.floor(h);
    };
    const row=j=>THREE.MathUtils.lerp(hash(ix,j),hash(ix+1,j),smooth(u-ix,0,1));
    return THREE.MathUtils.lerp(row(iy),row(iy+1),smooth(v-iy,0,1));
  };
  const at=(px,py)=>{
    ray.setFromCamera(new THREE.Vector2(px/960-1,1-py/540),camera);
    const hit=ray.intersectObject(tree)[0];
    if(!hit||pigment.array[4*hit.face.a+3]!==CANOPY)return null;
    const {a,b,c}=hit.face,q=hit.barycoord;
    const n=new THREE.Vector3();
    for(const [i,t] of [[a,q.x],[b,q.y],[c,q.z]])n.addScaledVector(new THREE.Vector3().fromBufferAttribute(normal,i),t);
    n.normalize();
    const [x,y,z]=hit.point.add(new THREE.Vector3(MARKET.x,MARKET.y,MARKET.z)).toArray();
    const footprint=(hit.distance/1185)*(1+1/Math.max(.14,Math.abs(hit.face.normal.dot(ray.ray.direction))));
    const bank=cityStroke((x-.57*z+.28*y)*2.63,(y+.56*z+.19*x)*3.52,Math.min(.24,.046+1.97*footprint));
    const tip=cityStroke((.59*x+.83*z)*5.84,(y-.46*x+.32*z)*8.43,Math.min(.245,.038+4.34*footprint));
    const mass=1-smooth(footprint,.085,.224),fine=1-smooth(footprint,.035,.092);
    const wash=Math.abs(n.y)>.79?noise(x*2.1,z*2.1):noise((Math.abs(n.x)>Math.abs(n.z)?z:x)*2.1,y*2.1);
    const sunward=smooth(n.dot(sun),-.59,.76),top=smooth(n.y+.33*(wash-.5),-.67,.83);
    const ink=mass*(.43*bank+fine*.64*tip);
    const original=[.012,.156,.178].map((teal,i)=>{
      const hue=pigment.array[a*4+i]/255,lime=[.58,.801,.116][i];
      return THREE.MathUtils.lerp(THREE.MathUtils.lerp(teal,hue,top),lime,.35*top*top);
    });
    const painted=original.map((channel,i)=>{
      const light=THREE.MathUtils.lerp([.98,1.04,.91][i],[1.17,1.04,.75][i],sunward);
      const depth=[1.22,1.03,.73][i];
      const fleck=[.149,.105,.036][i]*Math.max(0,tip-.24)*fine*(.35+.65*sunward)*(.3+.7*top);
      return Math.max(channel*.28,channel*(1+Math.max(ink,0)*light+Math.min(ink,0)*depth)+fleck);
    });
    return {tone:pigment.array[a*4],light:sunward,old:luminance(...original),now:luminance(...painted)};
  };
  let pairs=0,oldFlat=0,flat=0,oldDiff=0,diff=0,lit=0,shade=0;
  for(let j=0;j<430;j++){
    const px=cx+((j*.6180339)%1-.5)*326,py=cy+((j*.41421356)%1-.5)*226;
    const first=at(px,py);
    if(!first)continue;
    const other=at(px+5,py-3);
    if(!other||first.tone!==other.tone)continue;
    const before=Math.abs(first.old-other.old),after=Math.abs(first.now-other.now);
    if(before<.009)oldFlat++;
    if(after<.009)flat++;
    if(first.light>.6)lit++;
    if(first.light<.32)shade++;
    oldDiff+=before;diff+=after;pairs++;
  }
  return {ends,span,pairs,oldFlat,flat,oldDiff:oldDiff/pairs,diff:diff/pairs,lit,shade};
}

function streetProjection(g,x,z,arms,compact) {
  const [px,pz]=[MARKET.x+x,MARKET.z+z];
  assert.deepEqual([px,pz],[-333,113]);
  const ids=[],indices=g.index.array,paint=g.attributes.pigment.array;
  for(let j=0;j<indices.length;j+=3){
    const kind=paint[4*indices[j]+3];
    if((kind===CANOPY||kind===LEAF)&&g.attributes.position.getY(indices[j])>2)ids.push(indices[j],indices[j+1],indices[j+2]);
  }
  const shell=g.clone().setIndex(ids),leaves=new THREE.Mesh(shell,material);
  const home=new THREE.Vector3(x,0,z);
  const eyes=[new THREE.Vector3(-39.8,1.28,2.8),new THREE.Vector3(-39,2.1,5.96),
    new THREE.Vector3(-39+.74,1.58+6*Math.sin(.12),6*Math.cos(.12))];
  const visible=eyes.map(eye=>{
    const clear=arms.map(path=>path.getPoints(10).filter(point=>{
      const d=point.add(home).sub(eye),end=d.length()-.02;
      return !new THREE.Raycaster(eye,d.normalize(),.015,end).intersectObject(leaves).length;
    }).length);
    // The old linden hid all 66 samples in both views and both tiers.
    assert.ok(clear.every(n=>n>=5),'a lower bough vanished behind the foliage');
    return clear.reduce((a,b)=>a+b,0);
  });

  // Count intersections on a 6.656 m square tangent to the viewing direction.
  // At this spacing the former continuous ball covered 2092/2095 rays,
  // with 2/8 internal openings. Guard against a bare or sealed crown.
  const eye=eyes[1],dir=new THREE.Vector3(x,6,z).sub(eye);
  const side=dir.clone().cross(new THREE.Vector3(0,1,0)).normalize();
  const up=side.clone().cross(dir).normalize(),ray=new THREE.Raycaster();
  let coverage=0,gaps=0,width=0;
  for(let h=0;h<64;h++){
    let n=0,lo=64,hi=-1;
    for(let u=0;u<64;u++){
      const d=dir.clone().addScaledVector(side,(u-31.5)*.104).addScaledVector(up,(h-31.5)*.104);
      ray.set(eye,d.normalize());
      if(ray.intersectObject(leaves).length){n++;lo=Math.min(lo,u);hi=Math.max(hi,u);}
    }
    if(n){coverage+=n;gaps+=hi-lo+1-n;width=Math.max(width,hi-lo+1);}
  }
  assert.ok(coverage>=1650&&width>=49&&gaps>=35&&gaps<=140);
  // Desktop follow camera at (-329,124), heading zero, pitch .12, reach 6.
  // The former hex-colour #ffc258 gems reached 35 px across at this pose.
  const shot=checkStreet(g,eyes[2]);
  assert.equal(shot.ends,compact?0:30);
  assert.ok(shot.span<3&&visible[2]>=(compact?45:46));
  assert.ok(shot.pairs>220&&shot.flat<shot.oldFlat*.75&&shot.diff>shot.oldDiff*1.7);
  assert.ok(shot.lit&&shot.shade);
  shell.dispose();
  return {visible,coverage,gaps,width,shot};
}

// Bound the distance from each moving blade's root to the static shell in
// template space. The smallest placement scale gives a conservative bound
// in metres for wind in any direction, including at the smallest planters.
const depths=new Map();
function checkFringes(report){
  assert.equal(fringes.length,pads.length);
  for(const [body,tips,scale] of fringes){
    if(!depths.has(body)){
      const mesh=new THREE.Mesh(body,material),tri=new THREE.Triangle();
      const p=body.attributes.position,ids=body.index.array,q=tips.attributes.position;
      const ray=new THREE.Raycaster(),dir=new THREE.Vector3(.31,.878,.2).normalize();
      const at=new THREE.Vector3(),out=new THREE.Vector3();
      let bound=Infinity;
      for(let j=0;j<q.count;j+=4){
        ray.set(at.fromBufferAttribute(q,j+2),dir);
        assert.equal(ray.intersectObject(mesh).length%2,0,'leaf completely buried');
        ray.set(at.fromBufferAttribute(q,j),dir);
        assert.equal(ray.intersectObject(mesh).length%2,1,'detached leaf');
        for(let k=0;k<ids.length;k+=3){
          tri.a.fromBufferAttribute(p,ids[k]);
          tri.b.fromBufferAttribute(p,ids[k+1]);
          tri.c.fromBufferAttribute(p,ids[k+2]);
          bound=Math.min(bound,tri.closestPointToPoint(at,out).distanceTo(at));
        }
      }
      depths.set(body,bound);
    }
    report.minRootDepth=Math.min(report.minRootDepth,depths.get(body)*scale);
    report.blades+=tips.attributes.position.count/4;
  }
}

// Intersect the projected edges of the real triangles with horizontal lines.
// Follow the same edge on successive lines to distinguish a long polygonal
// facet from a row of short curling leaves. No image or render target.
function silhouette(parts,x,z,report){
  const rows=96,points=[],normals=[],edges=[];
  for(const g of parts){
    const {position,pigment,normal}=g.attributes,ids=g.index.array;
    const base=points.length;
    for(let i=0;i<position.count;i++){
      const kind=pigment.array[4*i+3];
      const active=position.getY(i)>2&&(kind===CANOPY||kind===LEAF);
      points.push(active?new THREE.Vector3(position.getX(i)-x,position.getY(i),position.getZ(i)-z):null);
      normals.push(active?new THREE.Vector3().fromBufferAttribute(normal,i).normalize():null);
    }
    for(let i=0;i<ids.length;i+=3){
      const a=base+ids[i],b=base+ids[i+1],c=base+ids[i+2];
      if(points[a])edges.push(a,b,b,c,c,a);
    }
  }
  const r=Math.hypot(4,16.96),front=Math.atan2(4,16.96);
  const out=new THREE.Vector3();
  for(const angle of [front,front+Math.PI/2,front+Math.PI]){
    const eye=new THREE.Vector3(r*Math.sin(angle),2.1,r*Math.cos(angle));
    const axis=new THREE.Vector3(0,5.6,0).sub(eye).normalize();
    const side=axis.clone().cross(new THREE.Vector3(0,1,0)).normalize();
    const up=side.clone().cross(axis);
    let left=Infinity,right=-Infinity,bottom=Infinity,top=-Infinity;
    const image=points.map(p=>{
      if(!p)return null;
      const v=out.copy(p).sub(eye),d=v.dot(axis),x=r*v.dot(side)/d,y=r*v.dot(up)/d;
      left=Math.min(left,x);right=Math.max(right,x);
      bottom=Math.min(bottom,y);top=Math.max(top,y);
      return {x,y,d};
    });
    const step=(top-bottom)/rows;
    const min=new Float64Array(rows).fill(Infinity),max=new Float64Array(rows).fill(-Infinity);
    const start=new Uint32Array(rows),end=new Uint32Array(rows);
    for(let j=0;j<edges.length;j+=2){
      const u=Math.min(edges[j],edges[j+1]),v=Math.max(edges[j],edges[j+1]);
      const a=image[u],b=image[v],key=u*points.length+v;
      if(a.y===b.y)continue;
      for(let k=Math.ceil((Math.min(a.y,b.y)-bottom)/step-.5);k<rows;k++){
        const y=bottom+(k+.5)*step;
        if(y>Math.max(a.y,b.y))break;
        const x=a.x+(b.x-a.x)*(y-a.y)/(b.y-a.y);
        if(x<min[k]){min[k]=x;start[k]=key;}
        if(x>max[k]){max[k]=x;end[k]=key;}
      }
    }
    let length=0,lit=0,shade=0;
    for(const [row,id] of [[min,start],[max,end]]){
      let first=0;
      for(let k=0;k<rows;k++){
        if(!id[k])continue;
        if(id[k]!==id[first])first=k;
        length=Math.max(length,Math.hypot((k-first)*step,row[k]-row[first]));
        const u=Math.floor(id[k]/points.length),v=id[k]%points.length;
        const a=image[u],b=image[v],t=(bottom+(k+.5)*step-a.y)/(b.y-a.y);
        const f=t*a.d/((1-t)*b.d+t*a.d);
        const n=out.lerpVectors(normals[u],normals[v],f).normalize();
        const key=THREE.MathUtils.smoothstep(n.dot(sun),-.36,.74);
        if(key>.65)lit++;
        if(key<.2)shade++;
      }
    }
    assert.ok(lit>0&&shade>0,'crown lost all direct light or all shade');
    report.longestEdge=Math.max(report.longestEdge,length/(right-left));
    report.projections++;
  }
}

function verifyTree(type,i,compact,report) {
  const [x,z,k]=sets[type][i];
  if(k==='pine')return;
  fringes.length=roots.length=understory.length=knots.length=pads.length=fruit.length=0;
  const parts=render(type,i,compact),home=new THREE.Vector3(x,0,z);
  verifyBed(parts,type,i,report);
  checkFringes(report);
  silhouette(parts,x,z,report);
  checkFruit(parts[0]);
  report.fruit+=fruit.length;
  const {soil,trunk,split,radius,height}=envelope(type,k);
  const arms=knots.filter(path=>path.points.length===4);
  assert.equal(arms.length,type==='spring'||type==='royal'?5:6);
  assert.ok(pads.length>=2*arms.length+3);
  const bole=knots[0],foot=bole.getPoint(0);
  assert.ok(foot.y<soil&&foot.y>soil-.09&&bole.getPoint(.2).y>soil);
  const bend=bole.getPoint(1/3);
  assert.ok(Math.hypot(bend.x,bend.z)>.066);
  for(const path of knots) {
    const end=path.getPoint(1).add(home);
    assert.ok(pads.some(p=>p.distanceToSquared(end)<1e-10),'wood tip misses its permanent spray');
  }
  let leafCount=0;
  let silks=0;
  const tones=new Set();
  for(const g of parts){
    const {position:p,pigment:color,normal}=g.attributes;
    const paint=color.array;
    for(let j=0;j<p.count;j++){
      const id=paint[j*4+3],kind=id===CITY_BARK?WOOD:id,y=p.getY(j);
      const dx=p.getX(j)-x,dz=p.getZ(j)-z;
      const r=y<3.2&&(type==='plum'||type==='fruit')?3.2*k:radius;
      if(kind!==WOOD&&kind!==CANOPY&&kind!==LEAF){
        if(y>2){
          const distance=type==='royal'?Math.hypot(dx,dz):Math.max(Math.abs(dx),Math.abs(dz));
          // The FLAG vertex is the narrow loose end. Allow the sum of the
          // two flag harmonics at twice the nominal wind speed.
          const travel=kind===FLAG?2*(.105+.049+.018):0;
          if(kind===FLAG)silks++;
          assert.ok(y>=split&&y<=height&&distance+travel<=r+.00003,'hanging ornament outside clearance');
        }
        continue;
      }
      assert.ok(Math.abs(Math.hypot(normal.getX(j),normal.getY(j),normal.getZ(j))-1)<.009);
      if(kind!==WOOD&&y<2)continue; // low flowers around a planter
      if(kind===WOOD&&y<split){
        if(y<1.38&&type==='spring'||y<1&&type==='linden')continue;
        const distance=type==='royal'?Math.hypot(dx,dz):Math.max(Math.abs(dx),Math.abs(dz));
        assert.ok(distance<=trunk+.00003,'trunk escaped its collision volume');
        continue;
      }
      if(kind===CANOPY)tones.add(paint[j*4]*65536+paint[j*4+1]*256+paint[j*4+2]);
      if(kind===LEAF)leafCount++;
      const margin=kind===LEAF?.05:0;
      assert.ok(y>=split&&y<=height&&Math.hypot(dx,dz)+margin<=r+.00003,
        [type,i,kind,y,Math.hypot(dx,dz),r].join(' '));
    }
    report.triangles+=g.index.count/3;
  }
  assert.ok(tones.size>=3&&leafCount>=640);
  if(type==='linden'){
    assert.equal(silks,compact?0:30);
    report.silks+=silks;
    if(!i)report.street=streetProjection(parts[0],x,z,arms,compact);
  }
  report.trees++;
  report.arms+=arms.length;
  report.sprays+=pads.length;
  for(const g of parts)g.dispose();
}

for(const compact of [true,false]){
  const report={compact,trees:0,arms:0,sprays:0,fruit:0,triangles:0,planters:0,roots:0,gravel:0,ferns:0,blooms:0,
    minRootDepth:Infinity,blades:0,projections:0,longestEdge:0,silks:0};
  for(const [type,list] of Object.entries(sets))for(let i=0;i<list.length;i++)verifyTree(type,i,compact,report);
  assert.equal(report.trees,145);
  assert.equal(report.planters,137);
  assert.equal(report.fruit,compact?326:422);
  assert.equal(report.silks,compact?0:330);
  // Each spring spray uses two fewer vertices on the inner rings. Each
  // pair of mandarins gains two smooth 48-face peels in place of 20 faces.
  const delta=230*28-BLOSSOM_PLOTS.length*(compact?13:18)*4;
  assert.equal(report.triangles,(compact?308897:447740)+delta);
  assert.equal(report.blades,compact?42916:64140);
  assert.ok(report.minRootDepth>.05);
  assert.equal(report.projections,435);
  // 48 compact and 12 desktop views exceeded 17% with the lip-only fringe.
  assert.ok(report.longestEdge<=.17,'long unbroken edge across the crown');
  console.log('city lindens',JSON.stringify(report));
}
material.dispose();
Branches.prototype.limb=limb;
Craft.prototype.plant=plant;
Object.assign(Craft.prototype,shapes);

const loader={ssrLoadModule:s=>import(new URL('.'+s,src))};
for(const compact of [true,false])for(const [ctor,kind] of [[MarketTown,'town'],[HighCastle,'castle']]){
  const district=new ctor(compact);
  try {await verifyDistrictBudget(loader,district,kind,compact);}
  finally {district.dispose();}
}
hooks.deregister();
