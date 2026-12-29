import * as THREE from 'three';
import { FORAGE_REACH, FORAGE_SITES, type ForageItemId, type ForageSite } from '../graph/forageSites';
import { Craft, LAMP, WOOD, marketPaint, type Point } from './marketCraft';
import { worldUniforms } from './painterly/worldUniforms';
import type { HeightAt } from './renderedGround';

type Feet = { readonly x:number; readonly y:number; readonly z:number };
const tau=Math.PI*2;
const mint='#5ec8a1', lime='#b2d961', jade='#25876b', grass='#72af44';
const dew='#a4fff4', gold='#ffcc51', peach='#ff8851', violet='#9355db';
const glow:Record<ForageItemId,string>={
  mistleaf:dew, sunberry:'#ffdf72', tidesalt:'#9aeaff',
  frostbud:'#d8e0ff', emberroot:'#ffa653', starcap:'#eab2ff',
};

// A short, keeled blade. The sides catch light separately, the tip curls
// towards the ground or upwards around the bud. All dimensions are metres.
function leaf(c:Craft,base:Point,a:number,length:number,lift:number,width:number,
              color:string,edge:string) {
  const s=Math.sin(a),v=Math.cos(a);
  const p=(r:number,t:number,h:number):Point=>[base[0]+s*r+v*t,base[1]+h,base[2]+v*r-s*t];
  const tip=p(length,0,lift), bend=lift*.68+length*.224;
  const fold=p(length*.49,0,bend+.056);
  const left=p(length*.47,-width,bend),right=p(length*.51,width,bend-.009);
  c.panel(edge,0,base,left,fold);
  c.panel(edge,0,left,tip,fold);
  c.panel(color,0,base,fold,right);
  c.panel(color,0,right,fold,tip);
  if(!c.compact) {
    const line=p(length*.49,.017,bend+.055);
    c.panel('#d5e590',0,base,fold,line);
    c.panel('#d5e590',0,line,fold,tip);
  }
}

function crystal(c:Craft,x:number,z:number,h:number,r:number,lean:number) {
  const n=c.compact?5:6;
  const point=(i:number,t:number,radius:number):Point=>[
    x+lean*t+radius*Math.sin(i*tau/n),-.036+h*t,z+radius*Math.cos(i*tau/n)];
  for(let i=0;i<n;i++) {
    const top=point(i,.74,r*.9),next=point(i+1,.74,r*.9);
    c.panel(['#52afc8','#89e6e1','#a8efff'][i%3],0,point(i,0,r),point(i+1,0,r),next,top);
    c.panel(i%2?'#c1faff':'#f3ffed',i%2?0:LAMP,top,next,point(0,1,0));
  }
}

function mushroom(root:Craft,c:Craft,x:number,z:number,h:number,r:number) {
  root.column('#c49982',x,.113,z,r*.286,.334,WOOD);
  c.taper('#ffe4ab',x,h*.449,z,r*.324,h*.902);
  const n=c.compact?7:10;
  const ring=(i:number,t:number,k:number):Point=>{
    const a=tau*i/n;
    return [x+r*k*Math.sin(a),h+t*r+.041*k*Math.sin(3*a),z+r*k*Math.cos(a)];
  };
  for(let i=0;i<n;i++) {
    const a=ring(i,-.174,1),b=ring(i+1,-.174,1);
    const u=ring(i,.351,.624),v=ring(i+1,.351,.624);
    c.panel(i%2?'#df86a8':'#ffca73',i%2?0:LAMP,[x,h-.252*r,z],b,a);
    c.panel(i%3?violet:'#6942ab',0,a,b,v,u);
    c.panel('#cd78da',0,u,v,[x,h+.50*r,z]);
    if(i%3===0)c.puff('#ffea9f',...u,.059,.049,.061,LAMP);
  }
}

function specimens(id:ForageItemId,compact:boolean) {
  const root=new Craft(compact), crop=new Craft(compact);
  // A short rooted part is permanent, including after harvest. Every
  // luminous part lives in the removable half of the same indexed mesh.
  const rock=id==='tidesalt', fungi=id==='starcap', hot=id==='emberroot';
  root.puff(rock?'#4a7582':fungi?'#648641':'#6d5741',0,.033,0,.324,.126,.277);
  if(rock) {
    for(const s of [-1,1]) {
      root.puff('#809eb2',s*.291,.092,s*.045,.235,.166,.189,0,s*.23);
      root.puff('#b2d9d3',s*.133,.111,-s*.254,.177,.097,.144);
      crystal(crop,s*.205,s*.044,.717,.139,s*.199);
    }
    crystal(crop,0,0,1.122,.204,-.086);
    if(!compact)crystal(crop,.073,-.26,.473,.113,.14);
  } else {
    const blades=compact?6:8;
    for(let i=0;i<blades;i++)leaf(root,[0,.031,0],2.4*i,.39+.08*Math.sin(3*i),
      .124+.075*(i%3),.093,hot?'#994e34':jade,hot?'#cc703b':grass);
    if(fungi) {
      mushroom(root,crop,-.128,.018,.865,.422);
      mushroom(root,crop,.237,-.208,.564,.269);
    } else if(id==='mistleaf') {
      root.taper(jade,0,.169,0,.053,.407,WOOD);
      crop.taper(jade,0,.526,0,.048,.902,WOOD);
      for(let i=0;i<6;i++) {
        const a=i*2.39,y=.169+i*.103;
        leaf(crop,[0,y,0],a,.488-.035*i,.215+.018*i,.151,mint,i%2?jade:lime);
        if(!i || i===3 || !compact && i===5) {
          const r=(.488-.035*i)*.49;
          const h=y+(.215+.018*i)*.68+(.488-.035*i)*.224+.082;
          crop.puff(dew,r*Math.sin(a),h,r*Math.cos(a),.061,.082,.061,LAMP);
        }
      }
      crop.puff(dew,0,.994,0,.099,.141,.099,LAMP);
    } else if(id==='sunberry') {
      root.beam('#724629',[0,-.046,0],[0,.53,0],.067);
      const n=compact?4:5;
      for(let i=0;i<n;i++) {
        const a=i*2.39;
        const tip:Point=[.274*Math.sin(a),.603+i*.063,.274*Math.cos(a)];
        root.beam('#936334',[0,.292,0],tip,.036);
        leaf(root,tip,a+.633,.278,.085,.103,jade,lime);
        crop.puff(i%2?'#ec5536':'#ff7c2c',...tip,.169,.18,.158);
        crop.puff(gold,tip[0]-.028,tip[1]+.093,tip[2]+.025,.138,.112,.127,LAMP);
        leaf(crop,[tip[0],tip[1]+.174,tip[2]],a-.38,.137,.052,.076,jade,grass);
      }
    } else if(id==='frostbud') {
      root.taper('#48728a',0,.15,0,.066,.393,WOOD);
      crop.taper('#6598aa',0,.459,0,.064,.674,WOOD);
      for(let i=0;i<7;i++) {
        const a=i*tau/7;
        leaf(crop,[0,.117,0],a,.44,.359,.129,'#43889f','#91dfe8');
        leaf(crop,[0,.43,0],a,.327,.461,.126,'#529cc4','#c6faff');
        if(!compact)leaf(crop,[0,.611,0],a+.48,.221,.372,.121,'#a4caf4','#f9fbff');
      }
      crop.puff('#b8eeff',0,.828,0,.184,.316,.187,LAMP);
    } else {
      for(const s of [-1,1]) {
        root.beam('#864431',[s*.351,-.008,.04],[s*.079,.153,0],.099);
        crop.puff('#d54a22',s*.144,.322,0,.17,.359,.162,0,-s*.49);
        crop.puff(peach,s*.224,.479,0,.114,.188,.11,LAMP,-s*.49);
      }
      for(let i=0;i<7;i++)leaf(crop,[0,.356,0],i*2.39,.246+.113*(i%2),.525+.105*Math.sin(i),
        .113,'#be3c33',i%2?'#eb6027':gold);
      crop.puff(gold,0,.579,0,.114,.225,.112,LAMP);
    }
  }
  return {root:root.finish(),crop:crop.finish()};
}

interface Patch {
  readonly site: ForageSite;
  readonly y: number;
  readonly first: number;
  readonly cut: number;
  readonly last: number;
  state: 'off' | 'cut' | 'ripe';
}

// One immutable set of vertices. On entering a patch or taking its crop,
// only the element list changes. No object, texture or material per pickup.
function bake(ground:HeightAt,compact:boolean) {
  const templates=new Map<ForageItemId,ReturnType<typeof specimens>>();
  try {
    let count=0,total=0;
    for(const {itemId} of FORAGE_SITES) {
      let sample=templates.get(itemId);
      if(!sample)templates.set(itemId,sample=specimens(itemId,compact));
      count+=sample.root.attributes.position.count+sample.crop.attributes.position.count;
      total+=sample.root.index!.count+sample.crop.index!.count;
    }
    const position=new THREE.BufferAttribute(new Float32Array(3*count),3);
    const normal=new THREE.BufferAttribute(new Int8Array(3*count),3,true);
    const pigment=new THREE.BufferAttribute(new Uint8Array(4*count),4,true);
    const indices=count<65536?new Uint16Array(total):new Uint32Array(total);
    const patches:Patch[]=[];
    let base=0,cursor=0;
    for(const [i,site] of FORAGE_SITES.entries()) {
      const {x,z}=site,y=ground(x,z),angle=i*2.39996;
      const {root,crop}=templates.get(site.itemId)!;
      const c=Math.cos(angle),s=Math.sin(angle),scale=1+.077*Math.sin(i*5.74);
      // A small local gradient keeps empty stems and crystal beds seated
      // on sloping ground. Upright branches keep their original length.
      const dx=(ground(x+.48,z)-ground(x-.48,z))/.96;
      const dz=(ground(x,z+.48)-ground(x,z-.48))/.96;
      function copy(g:THREE.BufferGeometry) {
        const p=g.attributes.position,n=g.attributes.normal;
        for(let j=0;j<p.count;j++) {
          const u=(p.getX(j)*c+p.getZ(j)*s)*scale,v=(p.getZ(j)*c-p.getX(j)*s)*scale;
          const h=p.getY(j)*scale;
          const fit=1-THREE.MathUtils.smoothstep(h,.075,.351);
          position.setXYZ(base+j,x+u,y+h+(dx*u+dz*v)*fit,z+v);
          normal.setXYZ(base+j,n.getX(j)*c+n.getZ(j)*s,n.getY(j),n.getZ(j)*c-n.getX(j)*s);
        }
        pigment.array.set(g.attributes.pigment.array,base*4);
        for(const index of g.index!.array)indices[cursor++]=index+base;
        base+=p.count;
      }
      const first=cursor;
      copy(root);
      const cut=cursor;
      copy(crop);
      patches.push({site,y,first,cut,last:cursor,state:'off'});
    }
    const geometry=new THREE.BufferGeometry();
    geometry.setAttribute('position',position);
    geometry.setAttribute('normal',normal);
    geometry.setAttribute('pigment',pigment);
    geometry.setIndex(new THREE.BufferAttribute(indices.slice(),1).setUsage(THREE.DynamicDrawUsage));
    geometry.setDrawRange(0,0);
    geometry.computeBoundingSphere();
    return {geometry,patches,indices};
  } finally {
    for(const pair of templates.values()) {pair.root.dispose();pair.crop.dispose();}
  }
}

// One soft, depth-tested seed of light per unpicked patch. Its height
// clears the tallest leaves. Reduced motion keeps a steady pearl instead.
function wisps(patches:readonly Patch[]) {
  const geometry=new THREE.BufferGeometry();
  const position:number[]=[], tint:number[]=[], phase:number[]=[];
  for (const {site,y} of patches) {
    position.push(site.x,y+1.493,site.z);
    const color=new THREE.Color(glow[site.itemId]);
    tint.push(color.r,color.g,color.b);
    phase.push(phase.length*2.39996);
  }
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(position,3));
  geometry.setAttribute('tint',new THREE.Float32BufferAttribute(tint,3));
  geometry.setAttribute('phase',new THREE.Float32BufferAttribute(phase,1));
  geometry.setIndex(new THREE.BufferAttribute(new Uint16Array(patches.length),1).setUsage(THREE.DynamicDrawUsage));
  geometry.setDrawRange(0,0);
  geometry.computeBoundingSphere();
  geometry.boundingSphere!.radius+=.28;
  const {uAirK,uNight,uHighland}=worldUniforms();
  const material=new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
    uniforms:{uTime:{value:0},uMotion:{value:1},uAirK,uNight,uHighland},
    vertexShader:`
      attribute vec3 tint;
      attribute float phase;
      uniform float uTime, uMotion, uAirK, uNight, uHighland;
      varying vec3 vGlow;
      void main(){
        float t=uTime+phase;
        vec3 p=position+uMotion*vec3(.115*sin(t),.109*sin(t*2.),.082*cos(t));
        vec4 eye=modelViewMatrix*vec4(p,1.);
        float d=length(eye.xyz);
        float pulse=.86+uMotion*(.163*cos(t*2.17)-.027);
        vGlow=mix(tint,vec3(1.),.23)*pulse*(1.+.27*uNight)*exp(-d*uAirK)*uHighland*(1.-smoothstep(42.,63.,d));
        gl_Position=projectionMatrix*eye;
        gl_PointSize=clamp(290./max(1.,d),11.,32.);
      }`,
    fragmentShader:`
      varying vec3 vGlow;
      void main(){
        vec2 q=abs(gl_PointCoord-.5)*2.;
        float r=dot(q,q);
        if(r>1.)discard;
        float heart=exp(-19.*r);
        float star=pow(max(0.,1.-min(q.x,q.y)*8.),3.)*(1.-r);
        gl_FragColor=vec4(vGlow*(heart+.54*star+.32*exp(-5.*r)),1.);
      }`,
  });
  return new THREE.Points(geometry,material);
}

export class ForageWorld {
  readonly group=new THREE.Group();
  private readonly patches:Patch[];
  private readonly indices:Uint16Array|Uint32Array;
  private readonly body:THREE.Mesh<THREE.BufferGeometry,ReturnType<typeof marketPaint>>;
  private readonly lights:ReturnType<typeof wisps>;
  private readonly radius:number;
  private disposed=false;

  constructor(ground:HeightAt, compact:boolean) {
    const {geometry,patches,indices}=bake(ground,compact);
    this.group.name='forage-world';
    this.radius=compact?75:104;
    this.patches=patches;
    this.indices=indices;
    this.body=new THREE.Mesh(geometry,marketPaint());
    this.body.name='forage-beds';
    this.body.receiveShadow=!compact;
    this.lights=wisps(patches);
    this.lights.name='forage-wisps';
    this.body.visible=this.lights.visible=false;
    this.group.add(this.body,this.lights);
  }

  update(dt:number,feet:Feet,reduced:boolean,harvested:readonly string[]) {
    if(this.disposed)return;
    const uniforms=this.lights.material.uniforms;
    if(!reduced && Number.isFinite(dt))uniforms.uTime.value+=Math.min(.1,Math.max(0,dt));
    uniforms.uMotion.value=reduced?0:1;
    let changed=false;
    for(const patch of this.patches) {
      const {site,y}=patch;
      const d2=(feet.x-site.x)**2+(feet.z-site.z)**2+(feet.y-y)**2;
      const reach=this.radius+(patch.state==='off'?0:7);
      const next=!Number.isFinite(d2) || d2>reach*reach ? 'off' : harvested.includes(site.id) ? 'cut' : 'ripe';
      if(patch.state!==next) {patch.state=next;changed=true;}
    }
    if(!changed)return;
    const body=this.body.geometry, lights=this.lights.geometry;
    const elements=body.index!, marks=lights.index!;
    let count=0,shown=0;
    for(let i=0;i<this.patches.length;i++) {
      const {first,cut,last,state}=this.patches[i];
      if(state==='off')continue;
      const end=state==='cut'?cut:last;
      elements.array.set(this.indices.subarray(first,end),count);
      count+=end-first;
      if(state==='ripe') marks.array[shown++]=i;
    }
    this.body.visible=count>0;
    this.lights.visible=shown>0;
    body.setDrawRange(0,count);
    lights.setDrawRange(0,shown);
    if(count) {
      elements.clearUpdateRanges();
      elements.addUpdateRange(0,count);
      elements.needsUpdate=true;
    }
    if(shown)marks.needsUpdate=true;
  }

  nearby(feet:Feet):ForageSite|undefined {
    if(this.disposed || !this.group.visible || !Number.isFinite(feet.y))return;
    for(const {site,y,state} of this.patches) {
      if(state==='ripe' && Math.abs(feet.y-y)<=1.42 &&
        (feet.x-site.x)**2+(feet.z-site.z)**2<=FORAGE_REACH**2)return site;
    }
  }

  dispose() {
    if(this.disposed)return;
    this.disposed=true;
    this.group.clear();
    this.body.geometry.dispose();
    this.body.material.dispose();
    this.lights.geometry.dispose();
    this.lights.material.dispose();
  }
}
