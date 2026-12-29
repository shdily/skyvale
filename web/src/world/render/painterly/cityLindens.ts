import * as THREE from 'three';
import { FABRIC, WOOD, type Craft, type Point } from '../marketCraft';
import { Branches } from './branches';
import { CITY_BARK, CITY_CROWN, CITY_LEAF } from './cityLeafPaint';

const tau=Math.PI*2;
const forms=new Map<number,{body:THREE.BufferGeometry; tips:THREE.BufferGeometry; sides:number; shoulder:number}>();

// Wind-blown blades turn both up and down. Orient the whole fold toward
// its painted shoulder, keeping the same midrib and the same two triangles.
function fold(p:number[],n:number[],index:number[],start:number) {
  const at=(data:number[],j:number)=>new THREE.Vector3().fromArray(data,3*(start+j));
  const base=at(p,0), rib=at(p,2).sub(base);
  const left=at(p,1).sub(base).cross(rib).normalize();
  const right=rib.cross(at(p,3).sub(base)).normalize();
  const normals=[at(n,0),at(n,1),at(n,2),at(n,3)];
  const outward=normals.reduce((sum,current)=>sum.add(current),new THREE.Vector3());
  if(left.dot(outward)+right.dot(outward)<0) {
    left.negate(); right.negate();
    index.push(start,start+2,start+1,start,start+3,start+2);
  } else index.push(start,start+1,start+2,start,start+2,start+3);

  // Both geometric and painted normals are inverse-scaled by Craft.
  // Their dot product before normalization is linear in 1/scale². Test
  // the four extremes of the spray aspect ratios (h/w .40–1.06, d/w
  // .71–.95) once per template. Retain the original gradients away from
  // grazing angles and leave room for wind and signed-byte packing.
  const axis=new THREE.Vector3();
  for(const face of [left,right])for(const h of [1.1,.38])for(const d of [1,.68]){
    axis.set(face.x,face.y/(h*h),face.z/(d*d)).normalize();
    for(const normal of normals)normal.addScaledVector(axis,Math.max(0,.21-axis.dot(normal)));
  }
  normals.forEach((normal,j)=>normal.normalize().toArray(n,3*(start+j)));
}

/** A bank of leaves grows out along local +Z. Its shoulder is cupped and the
 * lip breaks up into overlapping fans. Shade by the smooth shoulder normal
 * even on the folded leaves, so the lobes do not light as separate facets. */
function spray(compact:boolean,small:boolean,shape:number,spring:boolean) {
  const key=shape+(small?4:0)+(compact?8:0)+(spring?16:0);
  const cached=forms.get(key);
  if(cached)return cached;
  const phase=shape*1.79;
  const sides=(compact?10:13)-(small?2:0);
  const p:number[]=[], n:number[]=[], index:number[]=[];
  function vertex(x:number,y:number,z:number,nx:number,ny:number,nz:number) {
    p.push(x,y,z);
    const len=Math.hypot(nx,ny,nz);
    n.push(nx/len,ny/len,nz/len);
  }
  function pack(){
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));
    g.setAttribute('normal',new THREE.Float32BufferAttribute(n,3));
    g.setIndex(index);
    p.length=n.length=index.length=0;
    return g;
  }
  const hem=(a:number)=>spring ? .942+.049*Math.cos(3*a+phase)+.036*Math.sin(5*a-phase)
    : .89+.089*Math.cos(3*a+phase)+.069*Math.sin(5*a-phase);
  const curl=(a:number)=>(spring?.53:1)*(.13*Math.sin(a+phase)+.14*Math.cos(3*a-phase));
  vertex(.09*Math.cos(phase),.96,-.11,0,1,0);
  // The shoulder and underside have shorter perimeters than the lip. Join
  // their half-density rings by angle; every tip keeps its own hem vertex.
  let prior=0,last=1;
  // Spring sprays have a softer outline, so their two inner rings can share
  // one more corner. Keep every vertex and wind-blown blade along the lip.
  const shoulder=Math.ceil(sides/2)-(spring?1:0);
  for(let j=0;j<3;j++){
    const count=j===1?sides:shoulder,row=p.length/3;
    for(let i=0;i<count;i++){
      const a=tau*i/count,x=Math.cos(a),z=Math.sin(a);
      const r=hem(a)*(j===1?1:j===0?(spring?.808:.769):.72);
      const y=(j===0?(spring?.59:.659):j===1?.024:-.52)+curl(a)*(j===1?1:.67);
      vertex(x*r,y,z*r,x,y*(spring?1.68:1.24),z);
      if(j===0)index.push(0,row+(i+1)%count,row+i);
      if(j===2)index.push(row+i,row+(i+1)%count,row+count);
    }
    if(j){
      let a=0,b=0;
      while(a<last || b<count){
        const u=prior+a%last,v=row+b%count;
        if((a+1)*count<=(b+1)*last)index.push(u,prior+(++a)%last,v);
        else index.push(u,row+(++b)%count,v);
      }
    }
    prior=row;last=count;
  }
  vertex(.04,-.74,.18,0,-1,0);
  const body=pack();
  // Keep one outward-facing leaf at each lip vertex. Its partner curls over
  // the high shoulder or drapes across the lower silhouette. Each root stays
  // inside the cupped face even through the full LEAF displacement.
  for(let i=0;i<sides;i++){
    const a=tau*i/sides, x=Math.cos(a),z=Math.sin(a),w=hem(a),y=curl(a);
    for(let j=0;j<2;j++){
      const sign=j?-1:1, tilt=sign*(.15+.12*Math.cos(7*a+phase));
      const start=p.length/3;
      // Turn the midrib and its light together. Interpolate the same normal
      // through both triangles, allowing neighbouring blades to catch the sun
      // at different angles without a hard highlight across the shared edge.
      const twist=.23*Math.sin(5*a+phase+sign);
      const point=(r:number,u:number,v:number)=>{
        const t=u+(r-.27)*twist;
        vertex(x*r-z*u,v,z*r+x*u,x-z*t,v*(.93+twist)+.18*u,z+x*t);
      };
      if(spring) {
        // Broad paired leaves form short rounded lobes. Their shoulders
        // nearly meet at the rim, with a few smaller fans on either face.
        const sweep=tilt*.58, arc=.041*Math.sin(3*a+phase);
        if(!j&&!(i%2)){
          point(.25,0,.43);
          point(.68,sweep*.42-.208,.71+arc);
          point(.747,sweep,.814+arc);
          point(.702,sweep*.51+.194,.744+arc);
        }else if(j&&i%2){
          point(.255,0,-.32);
          point(.473,sweep*.5-.19,-.659+arc);
          point(.564,sweep,-.739+arc);
          point(.504,sweep*.49+.196,-.628+arc);
        }else{
          const h=y+sign*(.252+arc);
          point(w*.477,0,y*.74);
          point(w*.983,sweep*.48-.193,h-.071);
          point(w+.099,sweep,h+.113*sign);
          point(w*.979,sweep*.44+.192,h+.061);
        }
      }else if(j===0&&i%2===0){
        point(.256,0,.53);
        point(.61,tilt*.56-.129,.752);
        point(.612,tilt,.98+.06*Math.cos(3*a+phase));
        point(.658,tilt*.47+.147,.791);
      }else if(j===1&&i%2===1){
        point(.274,0,-.37);
        point(.43,tilt*.4-.115,-.687);
        point(.501,tilt,-.86+.071*Math.sin(4*a+phase));
        point(.47,tilt*.66+.159,-.64);
      }else{
        const h=y+(j?-.24:.325),length=w+(j?.084:.135);
        point(w*.456,0,y*.84);
        point(w*.941,tilt*.42-.15,h-.088);
        point(length,tilt,h+.12*sign);
        point(w*.921,tilt*.46+.151,h+.064);
      }
      fold(p,n,index,start);
    }
  }
  const result={body,tips:pack(),sides,shoulder};
  forms.set(key,result);
  return result;
}

type Tree={
  x:number; z:number; seed:number; soil:number; split:number; height:number;
  reach:number; radius:number; colors:string[]; bark:string;
  form:'market'|'spring'|'orchard'|'royal';
};
type Bough={angle:number; x:number; y:number; z:number; edge:(offset:number,drop:number)=>Point};

const silk=['#c27638','#ffd279','#df6a3e','#f5aa52','#e48e49'];

/** The old street ornament used twenty triangles. Spend nine of them on
 * a tapering shoot growing out of the parent arm, six on the cord and
 * knot, and five on separate silk ends driven by the existing flag wind. */
function tassel(c:Craft,start:THREE.Vector3,edge:Point,split:number,bend:number) {
  const [x,y,z]=edge;
  const pin=new THREE.Vector3(x,Math.max(split+.654,y-.224),z);
  const run=pin.clone().sub(start).normalize();
  const side=new THREE.Vector3(run.z,0,-run.x).normalize();
  const up=side.clone().cross(run);
  const elbow=start.clone().lerp(pin,.56).addScaledVector(side,.101*bend);
  elbow.y+=.099;
  const ring=(at:THREE.Vector3,r:number)=>[0,1,2].map(i=>{
    const a=i*tau/3;
    return at.clone().addScaledVector(side,r*Math.cos(a)).addScaledVector(up,r*Math.sin(a)).toArray() as Point;
  });
  const base=ring(start,.042),mid=ring(elbow,.024);
  for(let i=0;i<3;i++){
    const j=(i+1)%3;
    c.panel('#854c34',WOOD,base[i],base[j],mid[j],mid[i]);
    c.panel('#995a32',WOOD,mid[i],mid[j],pin.toArray() as Point);
  }
  const pt=(u:number,h:number,v=0):Point=>[x+side.x*u+run.x*v,pin.y-h,z+side.z*u+run.z*v];
  c.panel('#af6839',FABRIC,pt(-.011,0),pt(.011,0),pt(.009,.129),pt(-.009,.129));
  c.panel('#e78644',FABRIC,pt(0,.091),pt(.043,.143),pt(0,.187),pt(-.043,.143));
  c.panel('#ffba63',FABRIC,pt(0,.091),pt(0,.143,.042),pt(0,.187),pt(0,.143,-.042));
  for(let j=0;j<5;j++){
    const u=(j-2)*.011,v=.009*Math.sin(2.4*j);
    c.pennant(silk[j],pt(u-.013,.146,v),pt(u+.013,.146,v),
      pt(u*3.67+.014*bend,.358+.096*Math.sin(j*2.1+bend),v*6));
  }
}

/** The fork is placed above the existing flight clearance. Plant into the
 * district's Craft directly, preserving plot culling, wind and shadow passes.
 * The returned branch tips also carry the fruit, tassels and lanterns. */
export function cityLinden(c:Craft,near:Craft,t:Tree) {
  const {x,z,soil,split,height,reach,radius,colors,bark,form,seed}=t;
  const {compact}=c, depth=height-split;
  const spring=form==='spring', royal=form==='royal', market=form==='market';
  const arms=spring||royal?5:6;
  const phase=seed*2.39996+.72*Math.sin(x*.71+z*.48);
  const lean=phase+.96;
  const local=(a:number,r:number,y:number)=>new THREE.Vector3(r*Math.sin(a),y,r*Math.cos(a));
  let order=0;
  const pad=(batch:Craft,at:THREE.Vector3,angle:number,w:number,h:number,d:number,tone:number,small=false)=>{
    const form=spray(compact,small,(order++ + seed)%4,spring);
    const {body,tips}=form;
    const u=x+at.x,v=z+at.z;
    batch.plant(body,colors[tone],CITY_CROWN,u,at.y,v,w,h,d,angle);
    // Keep a permanent silhouette, wind and shade on the main shoulders.
    // The fine desktop highlights use the street's existing detail buffer.
    const fringe=!compact&&(small||tone===2)?near:batch;
    fringe.plant(tips,colors[spring?tone:Math.min(tone+1,3)],CITY_LEAF,u,at.y,v,w,h,d,angle);
    return form;
  };
  const wood=new Branches(new THREE.Color(bark));
  const run=split-soil;
  const crotch=local(lean,radius*.38,split+.11);
  const head=local(lean+.55,.133*reach,split+.748*depth);
  const bole=wood.limb([
    local(lean,0,soil-.073),local(lean,-radius*.24,soil+.22*run),
    local(lean+.53,radius*.49,soil+.54*run),local(lean-.96,radius*.18,soil+.82*run),
    crotch,local(lean+1.36,.131*reach,split+.303*depth),head,
  ],radius,radius*.18,compact?9:12,compact?8:10,.43);
  const anchors:Bough[]=[];
  for(let i=0;i<arms;i++){
    const a=phase+i*tau/arms+.139*Math.sin(4.1*i+phase);
    const upper=i%2===1, side=i%3===1?-1:1;
    const lift=(upper?.54:.349)+.054*Math.cos(i*2.59+phase);
    const y=split+depth*lift;
    const tip=local(a,reach*((upper?.527:.559)+.02*Math.sin(phase+i*3.7)),y);
    const shoulder=local(a+side*(market?.308:.235),.209*reach,split+(y-split)*.31);
    const elbow=local(a-side*(market?.113:.077),.399*reach,split+(y-split)*(market?.458:.52));
    const start=upper?bole.getPoint(.766):crotch;
    const arm=wood.limb([start,shoulder,elbow,tip],radius*(upper?.41:.56),radius*(market?.052:.094),
      compact?4:5,compact?5:6);
    const w=reach*(upper?.49:.442), d=.348*reach, h=depth*.256;
    const {body,sides,shoulder:row}=pad(c,tip,a,w,h,d,upper?1:0);
    const turn=a+side*(.387+.084*Math.sin(phase-i));
    const spur=local(turn,(upper?.393:.502)*reach,y+depth*(upper?.113:.094));
    if(!spring||i%2===0) {
      wood.limb([arm.getPoint(.6),local(a+side*.247,.423*reach,y-.026*depth),spur],
        radius*.219,radius*.061,compact?2:3,4);
    }
    pad(c,spur,turn,reach*.425,depth*.213,reach*.364,upper?2:1,true);
    if(!compact||!spring) {
      const end=local(a-side*.214,(upper?.632:.658)*reach,y+depth*(upper?.089:-.025));
      pad(near,end,a-.23*side,.289*reach,.166*depth,.243*reach,upper?2:1,true);
    }
    // Pick a real edge of the indexed shell, from its lip towards the lower
    // ring. A fixed radial offset would leave fruit floating in the notches.
    const edge=(offset:number,drop:number):Point=>{
      const j=Math.round(sides/4+offset);
      const lip=1+row+j, under=1+row+sides+Math.floor(j*row/sides);
      const p=body.attributes.position, sn=Math.sin(a), cs=Math.cos(a);
      const dx=w*THREE.MathUtils.lerp(p.getX(lip),p.getX(under),drop);
      const dy=h*THREE.MathUtils.lerp(p.getY(lip),p.getY(under),drop);
      const dz=d*THREE.MathUtils.lerp(p.getZ(lip),p.getZ(under),drop);
      return [x+tip.x+dx*cs+dz*sn,y+dy,z+tip.z+dz*cs-dx*sn];
    };
    anchors.push({angle:a,x:x+tip.x,y,z:z+tip.z,edge});
    if(market&&!compact){
      const start=arm.getPoint(.664);
      start.x+=x;start.z+=z;
      tassel(c,start,edge(0,.84),split,side);
    }
  }
  // Interleave shelves of increasing lightness. Keep the underside open all
  // the way to the fork instead of filling it with a single opaque centre.
  pad(c,local(lean+1.36,.114*reach,split+depth*.534),lean,.569*reach,.208*depth,.539*reach,1);
  pad(c,head,lean,.555*reach,.232*depth,.499*reach,2);
  pad(c,local(lean-2.31,.157*reach,split+depth*.847),lean-2.31,.447*reach,.142*depth,.416*reach,2,true);
  const trunk=wood.build();
  c.plant(trunk,bark,spring?CITY_BARK:WOOD,x,0,z,1,1,1);
  trunk.dispose();
  return anchors;
}
