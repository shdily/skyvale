import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ARENA_RADIUS, type ActionMatch } from './actionTypes';

type Court = 'leaf'|'ember'|'silk'|'gale'|'sand'|'stone'|'frost'|'tide'|'hydra'|'titan'|'overlord';
interface Finish {
  design:number;
  stone:string;
  glaze:string;
  banner:string;
  metal:string;
  light:string;
}
// The rule identifies the district, even when two courts field the same
// opponent. Keep the floor muted so coral hazard lines have a clear edge.
const courts: Record<Court,Finish> = {
  leaf:     {design:1, stone:'#b4bf95',glaze:'#34715a',banner:'#5ead71',metal:'#d8ac5f',light:'#eff5ac'},
  ember:    {design:2, stone:'#a68c7e',glaze:'#623d38',banner:'#c0713d',metal:'#e1a260',light:'#ffdc75'},
  silk:     {design:3, stone:'#b5b3cd',glaze:'#674e82',banner:'#9567ab',metal:'#d4c3df',light:'#eee8ff'},
  gale:     {design:4, stone:'#bdc8b6',glaze:'#347985',banner:'#3baab0',metal:'#d9aa60',light:'#defdff'},
  sand:     {design:5, stone:'#d6b487',glaze:'#247479',banner:'#c87d3a',metal:'#dba452',light:'#fff0b2'},
  stone:    {design:6, stone:'#a5a29a',glaze:'#52596b',banner:'#826449',metal:'#c49760',light:'#baf4df'},
  frost:    {design:7, stone:'#adc9d9',glaze:'#456ea1',banner:'#589ec8',metal:'#bdcfe3',light:'#cbfffd'},
  tide:     {design:8, stone:'#a4b4b4',glaze:'#255578',banner:'#327999',metal:'#ce9160',light:'#ffebb6'},
  hydra:    {design:9, stone:'#aa8277',glaze:'#643945',banner:'#b55348',metal:'#e9a14f',light:'#ffdf7d'},
  titan:    {design:10,stone:'#98ae97',glaze:'#275d59',banner:'#498076',metal:'#c48b4c',light:'#dffda0'},
  overlord: {design:11,stone:'#8e8baa',glaze:'#423a73',banner:'#82549f',metal:'#ddb574',light:'#ffe5f8'},
};
function courtOf(match: ActionMatch): Court | undefined {
  const foe=match.foes[match.enemy??0];
  const rule=match.rule?.id;
  if(match.mode==='gym' && rule && Object.hasOwn(courts,rule)) return rule as Court;
  switch(foe.id) {
    case 'boss-nan-hydra': return 'hydra';
    case 'boss-blind-titan': return 'titan';
    case 'boss-entropy-overlord': return 'overlord';
  }
}

type AddPart = (g:THREE.BufferGeometry, color:string, x?:number, y?:number, z?:number)=>void;

// Sculpt only the rear arc. All details are local to a tangent at the
// parapet, then merged into its single opaque draw. No lights or instances
// are traversed during combat.
function landmarks(court:Court, part:AddPart) {
  const {stone,glaze,banner,metal,light}=courts[court];
  const wood='#694332', bronze='#915936', ink='#394353';
  const boss=court==='hydra' || court==='titan' || court==='overlord';
  const angles = court==='gale' ? [-1.22,-.91,.91,1.22]
    : boss ? [-.78,0,.78] : court==='silk' ? [-1.11,0,1.11]
    : [-1.22,-.92,0,.92,1.22];
  for(const t of angles) {
    const ox=12.69*Math.sin(t), oz=-12.69*Math.cos(t);
    const sign=t<0?-1:1, middle=t===0;
    // A phone sees the far edge through a steeper camera. Put the tallest
    // architecture at the shoulders, outside both the HUD and combat path.
    const side=Math.abs(t)>.94;
    const vertical=boss ? 1 : middle ? .6 : side ? 1.12:.81;
    const put=(g:THREE.BufferGeometry,c:string,x:number,y:number,z:number)=>{
      g.translate(x,y,z).scale(1,vertical,1).rotateY(-t);
      part(g,c,ox,0,oz);
    };
    const block=(c:string,w:number,h:number,d:number,x:number,y:number,z=0,roll=0)=>
      put(new THREE.BoxGeometry(w,h,d).rotateZ(roll),c,x,y,z);
    const shaft=(c:string,top:number,base:number,h:number,x:number,y:number,z=0,sides=8,lean=0)=>
      put(new THREE.CylinderGeometry(top,base,h,sides).rotateZ(lean),c,x,y,z);
    const jewel=(c:string,w:number,h:number,d:number,x:number,y:number,z=0,roll=0)=>
      put(new THREE.OctahedronGeometry().scale(w,h,d).rotateZ(roll),c,x,y,z);
    const hoop=(c:string,r:number,tube:number,x:number,y:number,z=0,tilt=0)=>
      put(new THREE.TorusGeometry(r,tube,5,24).rotateX(tilt),c,x,y,z);
    const crown=(c:string,x:number,y:number,z:number,w:number)=>
      put(new THREE.IcosahedronGeometry().scale(w,.58*w,.75*w),c,x,y,z);
    // Engage the underside of the drum. Adjacent co-planar edges are inset.
    block(glaze,2.08,.49,2.62,0,-.34,.24);
    block(metal,2.14,.12,2.3,0,-.13,.19);
    block(stone,1.89,.16,1.96,0,-.015);

    switch(court) {
      case 'leaf': {
        // Banyan: splayed roots, aerial rootlets and overlapping leaf fans.
        const h=side?2.1:middle?3.28:2.65;
        shaft(wood,.23,.59,h,0,h/2,0,8,.12*sign);
        for(const s of [-1,1]) {
          shaft(bronze,.14,.22,1.42,s*.52,.55,.31,6,s*.5);
          shaft(wood,.09,.18,1.52,s*.46,h-.36,0,6,-s*.87);
          shaft('#a67d44',.032,.019,1.24,s*.87,h-.68,.18,5);
          jewel(light,.08,.18,.08,s*.87,h-1.26,.18);
          crown(glaze,s*.84,h+.08,0,.97);
          crown(banner,s*.92,h+.36,.04,.83);
          jewel('#b8dd71',.28,.7,.13,s*.99,h+.42,.54,-s*1.09);
        }
        crown(banner,0,h+.6,0,1.17);
        crown('#94c95e',-.18,h+1.01,.15,.75);
        break;
      }
      case 'ember': {
        // Riveted stone forge with recessed amber firebox and paired flues.
        const h=middle?2.18:side?1.1:1.54;
        block(ink,1.54,h,1.16,0,h/2);
        block(wood,1.76,.19,1.4,0,h);
        block(metal,1.81,.065,1.45,0,h+.09);
        block(banner,1.12,.76,.08,0,.57,.596);
        block(light,.94,.54,.05,0,.58,.651);
        for(const x of [-.36,-.12,.12,.36]) block(ink,.065,.71,.07,x,.54,.69);
        for(const s of [-1,1]) {
          block(bronze,.14,h,.17,s*.76,h*.5,.55);
          shaft(glaze,.26,.34,1.07,s*.48,h+.66,0);
          shaft(metal,.33,.32,.13,s*.48,h+1.16);
          shaft(ink,.24,.24,.05,s*.48,h+1.23);
          if(!side)jewel(light,.12,.37,.12,s*.48,h+1.49,0,s*.2);
        }
        break;
      }
      case 'silk': {
        // A hanging cocoon between two bows. Hairline silver spokes radiate
        // from it, with the same scalloped web engraved in the floor.
        for(const s of [-1,1]) {
          shaft(glaze,.08,.17,3.56,s*1.21,1.66,0,6,-s*.14);
          jewel(light,.15,.32,.15,s*1.47,3.55);
          for(let i=0;i<3;i++) {
            const dy=i-1,theta=Math.atan2(dy,1.25);
            block(metal,Math.hypot(1.25,dy),.038,.04,s*.65,1.83+dy*.5,-.04,s*theta);
          }
        }
        hoop(metal,.99,.04,0,1.84);
        block(metal,2.91,.074,.1,0,3.23);
        block(light,.036,1.11,.036,0,2.68);
        jewel(banner,.56,1.03,.48,0,1.84,.1);
        jewel(light,.38,.81,.39,0,1.88,.26);
        for(let i=-1;i<=1;i++) shaft(metal,.48,.48,.043,0,1.86+.24*i,.16,8,.26);
        break;
      }
      case 'gale': {
        const h=side?1.96:2.68;
        shaft(stone,.29,.56,h,0,h/2);
        shaft(glaze,.03,.55,.63,0,h+.26);
        shaft(metal,.46,.47,.12,0,h-.22);
        for(let i=0;i<4;i++){
          const a=i*Math.PI/2+sign*.36, x=Math.sin(a),y=Math.cos(a);
          block(wood,.075,1.49,.09,.74*x,h+.74*y,.52,-a);
          // Widen blades outwards and offset their leading edges.
          jewel(i%2?light:banner,.29,.77,.083,.91*x+.12*y,h+.91*y-.12*x,.59,-a+.18);
        }
        jewel(metal,.26,.26,.24,0,h,.64);
        break;
      }
      case 'sand': {
        if(side){
          // Half-buried stepped shrine and lapis-inlaid sun gate.
          for(let j=0;j<5;j++)block(j%2?metal:stone,4.2-j*.54,.34,2.02-j*.14,0,.2+.33*j);
          block(glaze,.86,1.35,.26,0,.93,.91);
          block(ink,.52,1.15,.18,0,.83,.97);
          hoop(metal,.42,.084,0,2.08,.11);
          jewel(light,.22,.29,.14,0,2.08,.1);
        } else {
          const h=middle?3.14:2.55;
          shaft(stone,.34,.72,h,0,h/2,0,4);
          shaft(glaze,.44,.54,.29,0,h-.11,0,4);
          shaft(metal,0,.49,.94,0,h+.5,0,4);
          jewel(glaze,.17,.57,.18,0,h*.59,.49);
          jewel(light,.087,.3,.09,0,h*.61,.62);
        }
        break;
      }
      case 'stone': {
        // Uneven basalt bundles with mineral drips beneath the capstone.
        const h=side?1.7:middle?3.25:2.38;
        for(let i=-1;i<=1;i++) {
          const height=h-.48*Math.abs(i)+i*.28*sign;
          shaft(i===0?glaze:stone,.47,.54,height,i*.71,height/2,0,6);
          shaft(metal,.52,.52,.11,i*.71,height-.27,0,6);
          jewel(light,.14,.55,.21,i*.71,.53,.55,.2*i);
        }
        shaft(ink,1.2,1.42,.34,0,h+.14,0,6);
        for(const x of [-.84,-.29,.29,.84])shaft(stone,.14,0,x<0?.53:.87,x,h-.22,.79,5);
        break;
      }
      case 'frost': {
        const h=middle?3.7:side?2.35:2.63;
        for(let j=-2;j<=2;j++) {
          const k=h*(1-.19*Math.abs(j));
          const x=.51*j;
          jewel(j===0?light:j%2?banner:stone,.51,k*.73,.49,x,k*.46,0,-j*.26);
          jewel('#d9fcff',.12,k*.41,.1,x+.1,k*.58,.37,-j*.26);
        }
        for(const s of [-1,1])jewel(glaze,.38,.71,.38,s*.46,.48,.48,-s*.53);
        break;
      }
      case 'tide': {
        // The unfrozen harbour: three gabled houseboats between mooring piles.
        for(const s of [-1,1]) {
          shaft(wood,.14,.17,1.62,s*.87,.72,.64);
          shaft(metal,.18,.18,.12,s*.87,1.34,.64);
          put(new THREE.CylinderGeometry(.39,.41,1.96,10).rotateX(Math.PI/2),banner,s*1.05,-.21,0);
        }
        if(side) {
          shaft(wood,.062,.11,3.32,0,1.61);
          block(metal,1.4,.088,.094,0,2.58);
          jewel(light,.29,.54,.28,.52,2.02);
        } else {
          block(wood,2.16,.22,1.67,0,.24);
          block(stone,1.59,1.03,1.25,0,.83);
          for(const s of [-1,1]){
            block(glaze,1.43,.24,1.86,s*.55,1.55,0,-s*.55);
            block(banner,1.47,.091,1.89,s*.55,1.7,0,-s*.55);
            block(wood,.55,.67,.1,s*.37,.9,.61);
            block(light,.4,.49,.04,s*.37,.9,.682);
            block(wood,.055,.54,.035,s*.37,.9,.71);
          }
          block(metal,.2,.18,1.93,0,2.04);
        }
        break;
      }
      case 'hydra': {
        // Three fire keepers, each with an open gilded crown.
        const h=middle?2.17:1.32;
        shaft(glaze,.36,.74,h,0,h*.5);
        shaft(bronze,1.1,.37,.57,0,h+.25);
        shaft(metal,1.18,1.12,.16,0,h+.55);
        for(let j=0;j<7;j++) {
          const a=j*2*Math.PI/7;
          jewel(metal,.15,.53,.15,1.06*Math.sin(a),h+.7,1.06*Math.cos(a));
        }
        for(const j of [-1,0,1]){
          jewel(banner,.45,j?1.04:1.44,.49,j*.44,h+1.28,0,-.22*j);
          jewel(light,.23,j?.62:.9,.25,j*.4,h+1.14,.34,-.22*j);
        }
        break;
      }
      case 'titan': {
        const h=middle?2.1:1.56;
        shaft(wood,.68,.96,h,0,h*.5,0,7);
        block(glaze,1.79,1.58,1.33,0,h);
        for(const s of [-1,1]) {
          block(metal,.81,.21,.2,s*.43,h+.26,.71,.29*s);
          jewel(light,.25,.12,.094,s*.4,h+.02,.68,.22*s);
          shaft(wood,.11,.27,1.94,s*.99,h+1.13,0,6,-s*.57);
          shaft(bronze,.06,.12,.97,s*1.36,h+1.24,0,5,-s*1.24);
          crown(banner,s*1.52,h+1.87,0,.63);
        }
        jewel(metal,.22,.44,.18,0,h-.34,.78);
        crown(banner,0,h+.9,0,1.11);
        crown('#88ae62',-.33,h+1.18,.23,.78);
        break;
      }
      case 'overlord': {
        const h=middle?2.55:1.87;
        shaft(glaze,.49,.91,.71,0,.37);
        shaft(metal,.62,.58,.13,0,.74);
        hoop(metal,h-.69,.088,0,h);
        hoop(banner,h-.89,.072,0,h,.09,.96);
        hoop(light,h-1.08,.045,0,h,.2,-.87);
        crown(glaze,0,h,.1,middle?1.11:.79);
        jewel(light,.27,.61,.27,0,h,.82);
        for(let j=0;j<6;j++){
          const a=Math.PI*j/3;
          jewel(light,.14,.21,.15,Math.sin(a)*(h-.69),h+Math.cos(a)*(h-.69),0,-a);
        }
        break;
      }
    }
  }
}

/** A flight of inlaid stone above the current region, with a brass safety line
 * at the exact movement limit. All marks are measured on the XZ plane. */
const pavement = /* glsl */ `
varying vec2 vP;
uniform vec3 uRock, uGlaze;
uniform vec3 uAlloy;
uniform int uCourt;
uniform float uClock;
float hash(vec2 p){
  vec3 p3=fract(vec3(p.xyx)*vec3(.1031,.11369,.13787));
  p3+=dot(p3,p3.yzx+19.19);
  return fract((p3.x+p3.y)*p3.z);
}
float grain(vec2 p){
  vec2 q=floor(p), f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(hash(q),hash(q+vec2(1.,0.)),f.x),mix(hash(q+vec2(0.,1.)),hash(q+1.),f.x),f.y);
}
float widthM;
float line(float d,float width){return 1.-smoothstep(width,width+widthM,abs(d));}
void main(){
  vec2 p=vP;
  float r=length(p), a=atan(p.y,p.x+.00001);
  widthM=clamp(length(fwidth(p))*.45,.002,.045);
  // Long flagstones with offset joints. The inner compass is cut from one slab.
  vec2 q=mat2(.866,-.5,.5,.866)*p;
  vec2 tile=q/vec2(1.76,1.12);
  tile.x+=mod(floor(tile.y),2.)*.5;
  vec2 gap=.5-abs(fract(tile)-.5);
  float seam=min(gap.x*1.76,gap.y*1.12);
  float n=grain(p*1.4)*.55+grain(p*5.)*.25+grain(p*19.)*.2;
  vec3 c=uRock*(.88+.18*hash(floor(tile))+.21*(n-.5));
  c+=vec3(.058)*line(seam-.03,.008);
  c*=1.-.30*line(seam,.0065);
  float inner=1.-smoothstep(2.32,2.34,r);
  c=mix(c,uRock*(.94+.16*n),inner);
  vec3 metal=mix(vec3(.43,.232,.09),vec3(1.,.79,.37),.58+.27*sin(a*7.+.5));
  float diamond=abs(fract(a*12./3.14159265+.5)-.5)*1.65+abs(r-10.48)*1.36;
  float petals=cos(a*8.);
  float points=abs(fract(a*4./3.14159265+.5)-.5);
  float star=r*(1.+points*2.5);
  // District materials share the original stone grain. Court selection is
  // uniform across the draw, so switching venues needs no shader variants.
  float guide=0., trace=0., insignia=1.89;
  vec3 enamel=uGlaze;
  float span=r, path=0.;
  if(uCourt==1 || uCourt==10) {
    // Heartwood rings divide the treehouse planks and the giant's bark.
    float branch=uCourt==1 ? 5. : 3.;
    float fork=cos(a*branch);
    float bend=r+.17*sin(a*3.+r*.58)+.12*fork;
    guide=line(fract(bend*.72)-.5,.021);
    trace=line(fork-.89+.045*r,.026);
    insignia=1.35+.49*fork;
    span=bend;
  } else if(uCourt==2 || uCourt==9) {
    float count=uCourt==2 ? 6. : 3.;
    float facet=cos((fract(a*count/6.2831853+.5)-.5)*6.2831853/count);
    span=r*facet;
    guide=line(fract(span*.53)-.5,.024);
    trace=line(r*sin(a*count*.5),.045);
    insignia=uCourt==2 ? 1.68/facet : 1.36+.53*sin(3.*a+1.75*r);
  } else if(uCourt==3) {
    float spoke=cos(12.*a);
    span=r*(1.-.038*spoke);
    guide=line(fract(span*.83)-.5,.016);
    trace=line(r*sin(6.*a),.032);
    insignia=1.56+.22*spoke;
  } else if(uCourt==4) {
    float blade=fract((a-.059*r)*.63661977+.5);
    span=r+.42*(blade-.5);
    guide=line(fract(q.x*.94)-.5,.014);
    trace=line(blade-.14,.008);
    insignia=.72+blade*1.16;
  } else if(uCourt==5) {
    float crest=q.y+.44*sin(q.x*.86+.5*q.y)+.34*sin(q.x*1.44);
    guide=line(fract(crest*.76+.052*uClock)-.5,.031);
    trace=.5+.5*sin(crest*2.4+.18*uClock);
    insignia=1.29/max(abs(cos(a)),abs(sin(a)));
  } else if(uCourt==6) {
    float ramp=abs(fract(a*.95492966+.5)-.5);
    span=r*(1.-.24*ramp);
    guide=line(fract(span*.63)-.5,.028);
    trace=line(ramp-.32,.009);
    insignia=1.86-1.43*ramp;
  } else if(uCourt==7) {
    float ray=abs(fract(a*.95492966+.5)-.5)*1.047198;
    vec2 spoke=vec2(r*cos(ray),r*sin(ray));
    guide=line(spoke.y,.033);
    trace=line(fract((spoke.x-spoke.y)*.54)-.5,.022);
    insignia=1.93-1.58*ray;
    path=line(spoke.x-spoke.y-.83,.035)*step(.65,r)*step(r,1.95);
  } else if(uCourt==8) {
    float wave=q.y+.26*sin(q.x*1.62+.36*uClock);
    guide=line(fract(q.x*.82)-.5,.024);
    trace=line(fract(wave*.66)-.5,.031);
    insignia=1.58+.24*sin(4.*a-1.72*r);
  } else if(uCourt==11) {
    span=length(q*vec2(.86,1.22));
    guide=line(fract(span*.49)-.5,.016);
    trace=line(length(q*vec2(1.38,.8))-6.1,.033);
    insignia=1.19+.74*pow(abs(cos(2.*a)),6.);
    path=line(length(q-vec2(.47,.06))-.53,.033);
  }
  float center=uCourt==0 ? line(star-1.89,.032) : line(r-insignia,.037);
  float medallion=line(r-2.37,.03)+line(r-2.18,.012)+center+line(r-.54,.03)+path;
  if(uCourt==0) {
    c=mix(c,uGlaze*(.7+.48*n),.48*(1.-smoothstep(1.85,1.89,star)));
  } else {
    float plate=smoothstep(2.39,2.51,r)*(1.-smoothstep(9.68,9.83,r));
    // Leave the playable span matte. Bright brass is confined to the edge
    // and central seal, away from red ranges and projectile paths.
    c=mix(c,uRock*(.91+.2*n),plate*.74);
    c=mix(c,enamel,plate*(.12*guide+.16*trace));
    c=mix(c,enamel,.56*(1.-smoothstep(insignia-.036,insignia+.014,r)));
    c+=plate*.044*line(span-5.65,.03);
    metal=mix(uAlloy*.74,uAlloy*1.17,.5+.36*sin(a*5.+.4));
  }
  float band=smoothstep(9.99,10.03,r)*(1.-smoothstep(10.95,11.,r));
  float ridge=sin(a*24.)*.11;
  c=mix(c,uGlaze*(.64+.36*n),band);
  float inlay=medallion+line(r-10.,.045)+line(r-9.84,.014)+line(r-10.98,.065)
    +line(diamond-.39,.019)+line(r-11.19,.022)+line(r-10.5+ridge,.012)*step(.48,diamond);
  c=mix(c,metal,clamp(inlay,0.,1.));
  float moving=.62+.09*cos(a*4.-uClock*.65);
  c+=moving*vec3(.36,.72,.68)*(line(r-10.82,.026)+line(diamond,.105)+line(r-.38,.025));
  c+=vec3(.075,.064,.041)*smoothstep(.78,1.,petals)*smoothstep(2.2,5.,r)*(1.-smoothstep(8.,10.,r));
  c*=1.-.11*smoothstep(4.,11.,r);
  gl_FragColor=vec4(c,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class ActionRing {
  readonly group = new THREE.Group();
  private readonly floor:THREE.ShaderMaterial;
  private readonly flags:THREE.BufferGeometry;
  private readonly poles:number[] = [];
  private readonly resources:(THREE.Material|THREE.BufferGeometry)[]=[];
  private clock=0;
  private posed=false;
  constructor(match:ActionMatch) {
    const element=match.foes[match.enemy??0].element;
    const court=courtOf(match);
    const finish=court && courts[court];
    const [stone,glaze,banner] = finish ? [finish.stone,finish.glaze,finish.banner] :
      element==='风' ? ['#b5cbb9','#2a706d','#2b9086'] :
      element==='潮' ? ['#acc5d4','#325680','#396aa1'] : ['#d2bea3','#8f4741','#bc5651'];
    const brass=finish?.metal ?? '#dfa954', ivory=finish?.light ?? '#f0dfb6';
    this.group.name='凌风斗场';
    this.group.userData.court=court ?? 'standard';
    this.floor=new THREE.ShaderMaterial({
      uniforms:{uRock:{value:new THREE.Color(stone)},uGlaze:{value:new THREE.Color(glaze)},uClock:{value:0},
        uAlloy:{value:new THREE.Color(brass)},uCourt:{value:finish?.design ?? 0}},
      vertexShader:`varying vec2 vP;
        void main(){vP=position.xz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader:pavement,
    });
    const deck=new THREE.CircleGeometry(ARENA_RADIUS+.45,128).rotateX(-Math.PI/2);
    this.add(deck,this.floor);
    // The lip, landmarks and flagstaffs share one batch.
    const pieces:THREE.BufferGeometry[]=[];
    function part(g:THREE.BufferGeometry, color:string,x=0,y=0,z=0) {
      const p=g.index?g.toNonIndexed():g;
      p.translate(x,y,z);
      const c=new THREE.Color(color),a=new Float32Array(p.attributes.position.count*3);
      for(let i=0;i<a.length;i+=3) c.toArray(a,i);
      p.setAttribute('color',new THREE.BufferAttribute(a,3));
      p.deleteAttribute('uv');
      pieces.push(p);
      if(p!==g)g.dispose();
    }
    for (const [r1,r2,h,y,color] of [
      [11.45,11.49,.09,-.05,brass],[11.49,11.18,.28,-.23,stone],[11.24,11.18,.12,-.42,glaze],
      [11.19,11.05,.06,-.50,brass],[11.04,10.7,.55,-.8,'#677b80']
    ] as const) part(new THREE.CylinderGeometry(r1,r2,h,128,1,true),color,0,y,0);
    if(court)landmarks(court,part);
    for(const t of court ? [-1.44,1.44] : [-1.51,-1.03,-.53,.53,1.03,1.51]) {
      const x=11.38*Math.sin(t),z=-11.38*Math.cos(t);
      this.poles.push(t);
      part(new THREE.CylinderGeometry(.18,.34,.46,10),stone,x,.2,z);
      part(new THREE.CylinderGeometry(.22,.23,.07,10),brass,x,.45,z);
      part(new THREE.CylinderGeometry(.033,.068,2.6,10),'#705144',x,1.68,z);
      part(new THREE.CylinderGeometry(.075,.065,.18,10),brass,x,2.92,z);
      part(new THREE.OctahedronGeometry(.13).scale(1,1.8,1),ivory,x,3.16,z);
    }
    const trim=mergeGeometries(pieces);
    pieces.forEach(p=>p.dispose());
    this.add(trim,new THREE.MeshLambertMaterial({vertexColors:true}));
    this.flags=new THREE.BufferGeometry();
    const idx:number[]=[], colors:number[]=[];
    const gold=new THREE.Color(ivory), dye=new THREE.Color(banner);
    for(let f=0;f<this.poles.length;f++) for(let i=0;i<=14;i++) {
      const j=(f*15+i)*3;
      for(let k=0;k<3;k++) {
        const col=k===1&&i!==2&&i!==12 ? dye : gold.clone().lerp(dye,i===2||i===12?.1:.44);
        colors.push(col.r,col.g,col.b);
        if(i<14&&k<2)idx.push(j+k,j+k+3,j+k+1,j+k+1,j+k+3,j+k+4);
      }
    }
    this.flags.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
    this.flags.setAttribute('position',new THREE.BufferAttribute(new Float32Array(colors.length),3).setUsage(THREE.DynamicDrawUsage));
    this.flags.setIndex(idx);
    this.flags.boundingSphere=new THREE.Sphere(new THREE.Vector3(),13);
    this.add(this.flags,new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide}));
    this.update(0,false);
  }
  private add(g:THREE.BufferGeometry,m:THREE.Material) {
    this.resources.push(g,m);
    const mesh=new THREE.Mesh(g,m);
    mesh.layers.enable(1);
    this.group.add(mesh);
  }
  update(dt:number,reduced:boolean) {
    if(reduced || !this.resources.length || (this.posed && dt===0))return;
    this.posed=true;
    this.floor.uniforms.uClock.value=this.clock+=dt;
    const pos=this.flags.attributes.position;
    for (let f=0;f<this.poles.length;f++) {
      const t=this.poles[f],x=11.38*Math.sin(t),z=-11.38*Math.cos(t);
      for(let i=0;i<=14;i++) {
        const u=i/14, wave=t*3-this.clock*3.7+u*6.2;
        const dx=u*(1.28+.09*Math.sin(wave)),dz=u*(.18+.17*Math.cos(wave));
        for(let k=0;k<3;k++) {
          const half=(1-u*.44)*(k===1?.34:.37);
          const h=2.6+(1-k)*half-u*(.09+.065*Math.cos(wave+.7));
          pos.setXYZ((f*15+i)*3+k,x+Math.sign(t)*(Math.cos(t)*dx+Math.abs(Math.sin(t))*dz),h,z+Math.abs(Math.sin(t))*dx-Math.cos(t)*dz);
        }
      }
    }
    pos.needsUpdate=true;
  }
  dispose() {
    this.group.removeFromParent();
    this.resources.forEach(r=>r.dispose());
    this.resources.length=this.poles.length=0;
    this.group.clear();
  }
}
