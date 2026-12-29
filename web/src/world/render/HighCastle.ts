import * as THREE from 'three';
import { RoyalCity } from './RoyalCity';
import { crownDrum, glazedCupola } from './crownArchitecture';
import { gardenBeds } from './royalGarden';
import { archivolt, compass, glassTracery, roofRibs, throneScreen } from './castleTrim';
import { MasonryBatch, createPieceMaterial } from './painterly/masonry';
import { CourtBuilder, windStone } from './painterly/windStone';
import {
  CASTLE, PAVING, SIDES, BAYS, GATES, TOWERS, WALLS, GARDEN, TREES, LAMPS,
  NAVE, THRONE, DAIS, STAIR, archHeight, type Tower,
} from './highCastleLayout';

const pi=Math.PI;
const ivory='#fff2d1', limestone='#f6dbbd', buff='#c68d77', grey='#7a6b76', chalk='#fff4d2';
const gold='#ffc453', brass='#c87a31', ink='#302a4c', indigo='#263e8d', slate='#24629d';
const garnet='#cb2035', ruby='#f33d27', aqua='#3faebd', amber='#ffbf5d';
const peacock='#06767e', amethyst='#71358d', scarlet='#da261b', wine='#ab1c3c';
const glass=[aqua,'#6cafef',amber,'#ff6480'];
type Point = readonly [number,number,number];
type Gate = typeof GATES[number];

/** 云冠王城. The crowns, vaults, windows and cloth are a handful of indexed
 * surfaces. The rectangular courses share a second, instanced paint pass. */
export class HighCastle {
  readonly group=new THREE.Group();
  private readonly ceramics=windStone();
  private readonly masonry=createPieceMaterial();
  private city?:RoyalCity;
  readonly assembly: Generator<void, void>;

  constructor(private readonly compact:boolean, staged=false) {
    this.assembly=this.assemble(compact);
    if(!staged) while(!this.assembly.next().done) { /* synchronous entry */ }
  }

  private *assemble(compact:boolean) {
    this.group.position.set(CASTLE.x,CASTLE.y,CASTLE.z);
    this.group.name='云冠王城';
    // Keep the original batches and instance IDs. Only yield between
    // construction steps, never attach a partially built structure.
    const finish=(name:string,work:CastleWorks)=>{
      const mesh=work.stone.mesh(this.ceramics,name);
      mesh.castShadow=!compact;
      this.group.add(mesh);
      work.tiles.build(this.group,this.masonry,!compact);
    };
    let work=new CastleWorks(compact);
    for(const wall of WALLS) work.wall(wall);
    yield;
    work.portal(GATES[0]);
    yield;
    for(const tower of TOWERS) if(tower.ledge<30) {
      work.tower(tower);
      yield;
    }
    finish('王城·外郭',work);
    yield;
    work=new CastleWorks(compact);
    work.portal(GATES[1]);
    yield;
    work.keep();
    yield;
    const drum=new CourtBuilder();
    crownDrum(drum,compact);
    const clerestory=drum.mesh(this.ceramics,'王城·穹顶采光亭');
    clerestory.castShadow=!compact;
    this.group.add(clerestory);
    yield;
    const dome=new THREE.Mesh(glazedCupola(compact),this.ceramics);
    dome.name='王城·绛霞穹顶';
    dome.castShadow=!compact;
    dome.receiveShadow=true;
    this.group.add(dome);
    yield;
    for(const tower of TOWERS) if(tower.ledge>=30) {
      work.tower(tower);
      yield;
    }
    finish('王城·云冠',work);
    yield;
    work=new CastleWorks(compact);
    work.hall();
    finish('王城·星穹殿',work);
    yield;
    work=new CastleWorks(compact);
    work.garden();
    finish('王城·双泉庭',work);
    yield;
    this.city=new RoyalCity(compact);
    yield* this.city.assemble(this.group,compact);
  }

  // Worker packets carry numeric child slots. Use the existing material
  // factories on the render thread to share live weather and terrain uniforms.
  streamMaterials() {
    this.city ??= new RoyalCity(this.compact);
    return [this.ceramics,this.masonry,this.city.streamPaint];
  }

  streamBinding() { return this.city!.streamBinding(this.group); }

  bindStream(data: ReturnType<HighCastle['streamBinding']>) {
    this.city!.bindStream(this.group,data);
  }

  update(dt:number,feet?:THREE.Vector3){
    this.city?.update(dt,feet);
  }

  dispose() {
    this.assembly.return();
    this.group.traverse(object=>{
      if(object instanceof THREE.InstancedMesh) object.dispose();
      if(object instanceof THREE.Mesh) object.geometry.dispose();
    });
    this.city?.dispose();
    this.ceramics.dispose();
    this.masonry.dispose();
    this.group.clear();
    this.group.removeFromParent();
  }
}

class CastleWorks {
  readonly stone=new CourtBuilder();
  readonly tiles=new MasonryBatch('cut');
  constructor(private readonly compact:boolean) {}

  // Large walls use continuous UV courses. An individual stone block texture
  // stretched across the whole facade would lose the mortar and the joints.
  private masonry(x:number,z:number,w:number,d:number,top:number,color=limestone) {
    const a=this.stone;
    const l=x-w/2,r=x+w/2,b=z-d/2,f=z+d/2;
    for(const side of SIDES) {
      const p=x-w/2*side,q=x+w/2*side,u=z+d/2*side,v=z-d/2*side;
      a.quad([p,-.6,u],[q,-.6,u],[q,top,u],[p,top,u],color,0,0,0,w,top+.6);
      a.quad([q,-.6,u],[q,-.6,v],[q,top,v],[q,top,u],color,0,0,0,d,top+.6);
    }
    a.quad([l,top,f],[r,top,f],[r,top,b],[l,top,b],color,1);
  }

  /** A hanging pennant. Keep the heading fixed and share the project's
   * uNow-driven wind, so that distant banners require no JS animation. */
  private standard(x:number,y:number,z:number,w:number,h:number,color:string,yaw=0) {
    const point=(u:number,v:number):Point=>{
      const along=w*(u-.5);
      const billow=.11*Math.sin(5*pi*u)*v;
      return [x+along*Math.cos(yaw)+billow*Math.sin(yaw),
        y-h*v*(1-.13*Math.abs(u-.5)*2),z-along*Math.sin(yaw)+billow*Math.cos(yaw)];
    };
    this.tiles.inlay(x,y,z,w+.52,.13,.17,yaw,gold);
    const n=this.compact ? 2 : 6;
    for(let k=0;k<n;k++){
      const a=k/n,b=(k+1)/n;
      const tl=point(a,0),tr=point(b,0),bl=point(a,1),br=point(b,1);
      this.stone.quad(bl,br,tr,tl,color,8,a,1,b-a,-1);
      this.stone.quad(br,bl,tl,tr,color,8,b,1,a-b,-1);
    }
  }

  /** Leaded radial petals, with the gilded spokes left as visible gaps. */
  private rose(x:number,y:number,z:number,r:number,face=1) {
    const n=this.compact?12:16;
    const point=(radius:number,turn:number,offset:number):Point=>{
      const a=turn*2*pi/n;
      return [x+face*radius*Math.cos(a)*r,y+radius*Math.sin(a)*r,z+face*offset];
    };
    const ring=(inner:number,outer:number,offset:number,color:string)=>{
      for(let i=0;i<n;i++) this.stone.quad(point(inner,i,offset),point(outer,i,offset),
        point(outer,i+1,offset),point(inner,i+1,offset),color,2);
    };
    ring(.001,.99,.02,brass);
    ring(.93,1,.07,ivory);
    ring(.87,.93,.09,ink);
    ring(.84,.87,.11,gold);
    for(let i=0;i<n;i++) {
      const a=point(.22,i+.5,.08),b=point(.52,i+.04,.08);
      const c=point(.84,i+.5,.08),d=point(.52,i+.96,.08);
      this.stone.quad(a,b,c,d,glass[i%4],6);
      this.stone.quad(point(.8,i-.43,.06),point(.84,i,.06),point(.8,i+.43,.06),
        point(.54,i,.06),i%2===0?amber:aqua,6);
      this.stone.quad(point(.001,i,.12),point(.18,i,.12),point(.18,i+1,.12),
        point(.001,i+1,.12),amber,6);
    }
    ring(.18,.22,.1,ink);
  }

  /** A rib built along the same two arcs as the portal collider. The optional
   * infill closes the haunches and soffit of a real, walk-through opening. */
  private vault(z:number,spring:number,r:number,rise:number,depth:number,
                width:number,trim:string,lintel?:number) {
    const n=this.compact?12:20;
    const front=z+depth/2,back=z-depth/2;
    const arc=(i:number,f:number,d:number):Point=>{
      const t=(2*i/n)-1;
      const u=Math.sign(t)*(1-(1-Math.abs(t))**2);
      return [u*(r+f),spring+(rise+f)*archHeight(u),d];
    };
    for(let i=0;i<n;i++){
      const a=arc(i,0,front),b=arc(i+1,0,front),c=arc(i+1,0,back),d=arc(i,0,back);
      const tint=i%2===0?ivory:limestone;
      const e=arc(i,width,front),f=arc(i+1,width,front),g=arc(i+1,width,back),h=arc(i,width,back);
      this.stone.quad(a,d,c,b,trim,0,0,0,depth,b[0]-a[0]);
      this.stone.quad(a,b,f,e,tint,2);
      this.stone.quad(c,d,h,g,tint,2);
      this.stone.quad(e,f,g,h,trim,2);
      if(lintel!==undefined) {
        const left:Point=[a[0],lintel,front-.16],right:Point=[b[0],lintel,front-.16];
        const l:Point=[d[0],lintel,back+.16],rr:Point=[c[0],lintel,back+.16];
        const u=a[0]+r,w=b[0]-a[0],height=lintel-a[1];
        this.stone.quad([a[0],a[1],front-.16],[b[0],b[1],front-.16],right,left,limestone,0,u,a[1],w,height);
        this.stone.quad([c[0],c[1],back+.16],[d[0],d[1],back+.16],l,rr,limestone,0,u,b[1],w,height);
      }
    }
  }

  portal(g:Gate) {
    const b=this.tiles;
    const isKeep=g.z<0, wallWidth=g.half-g.radius;
    const front=g.z+g.depth/2;
    for(const sign of SIDES){
      const x=sign*(g.radius+wallWidth/2);
      this.masonry(x,g.z,wallWidth,g.depth,g.top);
      this.masonry(sign*(g.radius+.52),g.z,1.04,g.depth+.72,g.spring,ivory);
      b.inlay(sign*(g.radius+.23),g.spring*.5,g.z,.28,g.spring,g.depth+.79,0,brass);
      b.inlay(sign*(g.radius+.75),g.spring-.13,g.z,1.5,.52,g.depth+1.12,0,gold);
      if(isKeep) {
        this.masonry(sign*11.8,g.z,1.4,4.4,30,ivory);
        this.standard(sign*9.35,23,front+.7,3.37,15.5,scarlet);
        // Enamelled pilasters and diamond keystones frame the processional door.
        b.inlay(sign*11.8,15,front+.76,.8,29,.18,0,wine);
        for(const level of [2.86,6.16,22.73,28.4]) {
          b.inlay(sign*11.8,level,front+.82,1.39,1.39,.18,0,gold,0,pi/4);
          b.inlay(sign*11.8,level,front+.99,.79,.79,.18,0,indigo,0,pi/4);
          b.pane(sign*11.8,level,front+1.08,.36,.36,.11,0,amber);
        }
        for(const height of [4.39,5.69,20.91]) {
          b.inlay(sign*14.88,height,front+.31,4.84,.49,.58,0,indigo);
          b.inlay(sign*14.88,height+.36,front+.39,4.88,.18,.61,0,gold);
        }
        for(const face of SIDES) this.window(sign*14.55,7,g.z+face*g.depth*.5,face>0?0:pi,3.15,12,glass[face+1]);
      }
    }
    this.vault(g.z,g.spring,g.radius,g.rise,g.depth+.32,.9,buff,g.top);
    archivolt(this.stone,g,this.compact?12:20);
    b.box(0,g.top-.16,g.z,g.half*2,.48,g.depth+.76,0,ivory);
    b.inlay(0,g.top-.71,g.z,g.half*2,.29,g.depth+.68,0,gold);
    if(isKeep) {
      for(const face of SIDES) this.rose(0,25.35,g.z+face*(g.depth/2+.08),4.68,face);
      for(const sign of SIDES) {
        for(let j=0;j<3;j++) {
          const x=sign*(5.66+j*1.73);
          this.window(x,24.14,front,0,.97,4.91-j*.48,[amber,aqua,amber][j]);
        }
        b.inlay(8.43*sign,29.83,front+.2,7.43,.43,.48,0,indigo);
      }
    } else {
      for(let i=-4;i<=4;i++) b.box(1.86*i,g.top+.77,g.z,1.1,1.55,g.depth+.28,0,limestone);
      b.inlay(0,g.top-1.48,front+.18,1.62,1.62,.45,0,gold,0,pi/4);
      b.inlay(0,g.top-1.48,front+.43,1.06,1.06,.16,0,indigo,0,pi/4);
    }
  }

  /** A pointed lancet with a recessed reveal. yaw is the outward normal. */
  private window(x:number,y:number,z:number,yaw:number,w:number,h:number,color:string) {
    const point=(u:number,v:number,offset:number):Point=>[
      x+u*Math.cos(yaw)+offset*Math.sin(yaw),y+v,z-u*Math.sin(yaw)+offset*Math.cos(yaw),
    ];
    const arc=(width:number,high:number,offset:number,tint:string,finish:number)=>{
      const n=this.compact?4:8;
      for(let i=0;i<n;i++){
        const a=2*i/n-1,b=2*(i+1)/n-1;
        const bottom=h*.68;
        const bl=point(a*width,bottom,offset),br=point(b*width,bottom,offset);
        const tl=point(a*width,bottom+high*archHeight(a),offset);
        const tr=point(b*width,bottom+high*archHeight(b),offset);
        // At the left spring the bottom and top coincide. Duplicating the
        // third vertex keeps the normal of that triangle well defined.
        this.stone.quad(bl,br,tr,i===0?tr:tl,tint,finish,i/n,0,1/n,1);
      }
    };
    const half=w/2;
    const surround=point(0,h*.34,.04),pane=point(0,h*.34,.18);
    this.tiles.box(...surround,w+.46,h*.68+.46,.28,yaw,ink);
    this.tiles.pane(...pane,w,h*.68,.11,yaw,color);
    arc(half+.23,h*.32+.34,.17,ink,2);
    arc(half,h*.32,.22,color,6);
    this.tiles.inlay(...point(0,-.18,.21),w+.95,.33,.59,yaw,ivory);
    if(h>12) glassTracery(this.stone,point,h,half);
    if(h>8){
      this.tiles.inlay(...point(0,h*.41,.27),Math.min(.2,w*.055),h*.86,.14,yaw,gold);
      this.tiles.inlay(...point(0,h*.43,.28),w,.15,.16,yaw,brass);
      this.tiles.inlay(...point(0,h*.675,.28),w,.09,.16,yaw,gold);
    }
  }

  private spire(x:number,y:number,z:number,r:number,rise:number,tint:string,n:number) {
    const a=this.stone;
    a.lathe(x,y,z,[[r*.74,-.4],[r*1.02,-.16],[r*1.02,.14],[r,.23]],gold,2,n);
    // Bell eaves, a concave slate skirt, and a narrower second cap.
    a.lathe(x,y,z,[[r,.18],[r*.76,rise*.17],[r*.40,rise*.48],[r*.29,rise*.65],
      [r*.39,rise*.63],[r*.17,rise*.84],[.08,rise]],tint,3,n);
    a.lathe(x,y,z,[[r*.39,rise*.615],[r*.41,rise*.63],[r*.355,rise*.666]],gold,2,n);
    a.lathe(x,y+rise,z,[[.08,-.8],[.45,0],[.12,.49],[.08,1.6],[.001,1.9]],gold,2,r<3?5:8);
  }

  tower(tower:Tower) {
    const {x,z,r,ledge,top,crown}=tower;
    const a=this.stone;
    const n=this.compact?(ledge>=30?12:8):ledge>=35?16:12;
    const y=ledge-(crown?12:7.8);
    const belt=crown?indigo:z===46?garnet:z===-6?amethyst:z===-56?peacock:z===-43?amethyst:peacock;
    const cap=crown?'#20499d':z===46?'#a82b46':z===-6?'#26569a':z===-56?'#8a2445':z===-43?'#243e88':'#b7394b';
    const stone=crown?ivory:z===-6?'#f3d8e5':z===-56?'#d2e6da':z===-43?'#ecdaf3':limestone;
    const course=(level:number,radius:number,color:string,h:number)=>{
      a.lathe(x,level,z,[[radius-.69,-.18],[radius,0],[radius,h],[radius-.69,h+.08]],color,2,n);
    };
    a.lathe(x,0,z,[[r+.9,-.82],[r+.9,1.3],[r+.08,3.4],[r,y-.4],[r+.72,y+.32],
      [r+.72,ledge-1],[r+1,ledge-.48],[r+1,ledge+.1]],stone,0,n);
    a.lathe(x,y,z,[[r+.74,.95],[r+.74,ledge-y-1]],belt,2,n);
    course(1.23,r+.97,grey,.26);
    course(3.38,r+.3,ivory,.34);
    course(y-1.12,r+.38,belt,.71);
    course(y-1.34,r+.41,gold,.18);
    a.lathe(x,y,z,[[r+.25,.08],[r+.94,.26],[r+.94,.64]],ivory,2,n);
    a.lathe(x,y,z,[[r+.94,.64],[r+.97,.88],[r+.64,.94]],gold,2,n);
    course(ledge-1.34,r+.94,gold,.31);
    if(ledge>=30){
      a.lathe(x,3.62,z,[[r+.19,0],[r+.19,1.19],[r+.05,1.29]],belt,2,n);
      course(4.81,r+.31,gold,.23);
    }
    const faceCount=n/2;
    const outer=(r+.755)*Math.cos(pi/n);
    for(let i=0;i<faceCount;i++){
      const angle=2*pi*i/faceCount+pi/n;
      const at=(rad:number,h:number):Point=>[x+rad*Math.sin(angle),h,z+rad*Math.cos(angle)];
      const color=glass[(i+Math.abs(Math.round(x)))%glass.length];
      this.window(...at(outer,y+1.65),angle,crown?2.5:1.32,crown?8.4:4.2,color);
      if(!this.compact||crown) {
        this.tiles.box(...at(outer+.08,y-.24),.63,2.12,1.05,angle,ivory);
      }
      if(y>16 && i%2===0){
        const radius=r*Math.cos(pi/n);
        this.window(...at(radius,y-11.4),angle,1.69,7.95,i%4===0?amber:aqua);
      }
    }
    if(ledge>=35) {
      const gallery=y-13.1;
      a.lathe(x,gallery,z,[[r-.1,-.18],[r+.57,0],[r+.57,.58]],grey,2,n);
      a.lathe(x,gallery,z,[[r+.57,.58],[r+.61,.82]],gold,2,n);
      a.lathe(x,gallery,z,[[r+.61,.82],[r+.5,1.31],[r-.2,1.39]],ivory,2,n);
      if(crown) {
        for(const sign of SIDES) {
          this.standard(x+sign*5.64,gallery-2,z-r-.47,3.12,20.19,garnet,pi);
          this.window(x+sign*12,7,-48,pi,3.85,16.86,amber);
        }
        this.rose(x,36.53,z-r-.62,5.29,-1);
        for(const t of [-pi/2,pi/2]) {
          const px=x+Math.sin(t)*r;
          this.window(px,18,z,t,2.92,18.57,'#8be5e9');
          this.standard(px+Math.sin(t)*.39,45.07,z,4.12,7.61,garnet,t);
        }
      }
    }
    if(x!==0&&z===46) {
      this.standard(x,y-1.5,z+r+.52,3.51,Math.min(y-3,10.73),Math.abs(x)>40?wine:scarlet);
    }
    if(ledge>=35){
      // Satellite pinnacles project on corbels around the upper drum.
      const count=crown?6:(this.compact?2:4);
      for(let i=0;i<count;i++){
        const angle=2*pi*(i+.5)/count;
        const dx=x+Math.sin(angle)*(r+.32),dz=z+Math.cos(angle)*(r+.32);
        const radius=crown?1.86:1.22;
        a.lathe(dx,ledge,dz,[[.05,-10],[radius,-6.5],[radius,1.4]],ivory,0,8);
        this.spire(dx,ledge+1.32,dz,radius+.43,crown?10.4:6.7,crown?indigo:i%2?peacock:amethyst,8);
      }
    }
    this.spire(x,ledge,z,r+1.16,top-ledge,cap,n);
    roofRibs(a,tower,n);
    if(crown||z===46||z===-43) {
      this.tiles.inlay(x,top+1.2,z,.12,3.9,.12,0,gold);
      this.standard(x+1.7,top+2.86,z,3.3,2.34,crown?ruby:garnet);
    }
  }

  wall({x,z,w,d,h}:typeof WALLS[number]) {
    const b=this.tiles,long=d>w;
    const length=long?d:w;
    const at=(u:number,y:number,side=0):Point=>long?[x+side,y,z+u]:[x+u,y,z+side];
    const yaw=long?pi/2:0;
    this.masonry(x,z,w,d,h);
    b.box(x,1,z,w+.64,2.5,d+.64,0,buff);
    const belt=long?peacock:z===46?wine:indigo;
    b.box(x,h-1.17,z,w+.55,.98,d+.55,0,belt);
    b.box(x,h-1.73,z,w+.6,.15,d+.6,0,gold);
    b.box(x,h-.28,z,w+.94,.57,d+.94,0,ivory);
    const bays=Math.floor(length/(this.compact?3.25:2.5));
    const step=length/bays;
    for(let i=1;i<bays;i++) {
      const u=-length/2+step*i;
      b.box(...at(u,h+.67),1.32,1.38,3.42,yaw,limestone);
      if(i%5===2&&Math.abs(u)<length*.5-5.39) {
        const facing=long?Math.sign(x):Math.sign(z);
        this.standard(...at(u,h-.8,1.85*facing),2.69,6.34,garnet,long?pi*.5*facing:facing<0?pi:0);
      }
      if(i%(this.compact?3:2)!==0) continue;
      for(const s of SIDES) {
        b.inlay(...at(u,h-3.36,1.52*s),.39,2.29,.16,yaw,ink);
        if(!this.compact) b.box(...at(u,h-4.57,1.61*s),.94,.22,.51,yaw,ivory);
      }
    }
    if(long){
      for(const v of [-38.5,-14.5,6.5,30]){
        if(Math.abs(v-z)>d/2)continue;
        const sx=Math.sign(x);
        this.masonry(x-sx*2.3,v,2,2,h*.95,buff);
        b.box(x-sx*2.3,h*.94,v,2.1,.4,2.1,0,ivory);
        this.standard(x-sx*3.48,h-.44,v,2.45,6.8,garnet,-sx*pi/2);
      }
    }
  }

  keep() {
    const b=this.tiles, a=this.stone;
    this.masonry(0,-46.5,44,3,31);
    b.box(0,NAVE/2-.3,-24,44,NAVE+.6,45,0,buff);
    for(const sign of SIDES) {
      const x=sign*21.5;
      this.masonry(x,-24.75,3,40.5,31);
      for(const z of BAYS) {
        this.masonry(sign*23.85,z,2.1,2.3,19.26,buff);
        b.box(sign*23.85,19.34,z,2.28,.61,2.49,0,ivory);
        b.box(sign*23.52,22,z,1.47,5,1.86,0,ivory);
        this.spire(sign*23.52,24.46,z,1.5,4.7,slate,8);
      }
      for(let i=0;i<3;i++) {
        const z=BAYS[i]-4.5;
        this.window(sign*23,7,z,sign*pi/2,4.12,15.65,glass[i]);
        this.window(sign*20,7,z,-sign*pi/2,4.12,15.65,glass[i]);
      }
      b.inlay(x,25.79,-24.75,3.63,1.64,40.5,0,indigo);
      b.inlay(x,24.81,-24.75,3.69,.25,40.5,0,gold);
      b.box(x,27,-24.75,3.72,.61,40.5,0,ivory);
      b.inlay(x,27.52,-24.75,3.75,.18,40.5,0,gold);
      b.box(x,30.61,-24.75,4.26,.83,40.5,0,buff);
      // A continuous ridge running north to south and two deep, tiled pitches.
      const slope=Math.atan2(24,13),span=Math.hypot(24,13);
      b.box(sign*12,37.36,-24.9,48,span,.91,sign*pi/2,indigo,true,-slope);
      for(const z of [-48.82,-.91]){
        b.inlay(sign*12,37.6,z,span,.72,.75,0,gold,0,-sign*(pi/2-slope));
      }
      const front=sign>0?-1.52:-47.92;
      const peak:Point=[0,44,front];
      a.quad([-23*sign,30.85,front],[23*sign,30.85,front],peak,peak,ivory,0,0,0,46,13);
      for(let i=0;i<6;i++){
        const ht=9.3-i*1.26;
        const u=sign*(1.3+2.3*i);
        b.box(u,31.35+ht/2,-1.46,1.31,ht,.58,0,i%3===2?peacock:indigo);
        b.pane(u,31.33+ht/2,-1.1,.57,ht*.79,.24,0,i%2?amber:aqua);
        b.inlay(u,31.53,-.98,.94,.52,.26,0,gold);
      }
    }
    b.inlay(0,44.06,-24.9,1.17,.8,48.26,0,brass);
    // The crest repeats the lozenge of the guardhouse, framed by wings
    // carved in relief in the triangular pediment.
    b.inlay(0,35.93,-1,4.82,4.82,.49,0,gold,0,pi/4);
    b.inlay(0,35.93,-.68,4.06,4.06,.34,0,indigo,0,pi/4);
    b.inlay(0,35.93,-.45,2.73,2.73,.34,0,gold,0,pi/4);
    b.pane(0,35.93,-.22,1.27,1.27,.33,0,amber);
    for(const sign of SIDES) for(let i=0;i<3;i++) {
      b.inlay(sign*(4.39-i*.46),36.67-i*1.14,-.73,4.38-i*.53,.62,.41,0,gold,0,sign*.45);
    }
    this.spire(0,43.76,-3.35,2.14,6.78,slate,8);
  }

  private stairs(stair:typeof STAIR,base:number,end:number) {
    for(let i=0;i<stair.count;i++){
      const width=(stair.half-stair.tread*i)*2;
      const front=stair.start-stair.tread*i;
      const y=base+(i+.5)*stair.rise;
      const mid=(end+front)/2;
      this.tiles.stair(0,y,mid,width,stair.rise,front-end,i%2===0?ivory:limestone);
      if(base===PAVING){
        this.tiles.stair(0,y+.007,mid,4.73,stair.rise+.018,front-end+.013,garnet,true);
        for(const s of SIDES) this.tiles.inlay(s*2.16,y+.018,mid,.094,stair.rise+.022,front-end+.017,0,gold);
      }
      if(base===NAVE) {
        this.tiles.stair(0,y+.008,mid,4.84,stair.rise+.02,front-end+.015,garnet,true);
        for(const sign of SIDES) this.tiles.inlay(2.23*sign,y+.02,mid,.12,stair.rise+.02,front-end+.038,0,gold);
      }
    }
  }

  // Each bay spans the space between a pair of vault ribs. Walk outwards
  // from a glass boss to the star, folded gold edge and square timber bed.
  // Keep every face inside the existing ceiling volume (y >= 29).
  private coffers() {
    const a=this.stone;
    for(let bay=0;bay<BAYS.length-1;bay++) {
      const z=(BAYS[bay]+BAYS[bay+1])*.5;
      for(const lane of [-1,0,1]){
        const center=bay===1 && lane===0;
        const x=lane*7.6,n=center?16:8;
        const cool=lane?bay!==1:bay===2;
        const glass=cool?'#7ee1ee':center?'#ffe7ac':'#ffad58';
        const enamel=cool?['#138492','#3b588d']:['#bc3958','#8c2953'];
        const section=(i:number):Point[]=>{
          const angle=i*2*pi/n,dx=Math.sin(angle),dz=Math.cos(angle);
          const reach=3.68/Math.max(Math.abs(dx),Math.abs(dz));
          const star=i%2?1.24:center?2.71:lane && (i===2 || i===6)?2.8:2.38;
          const at=(r:number,y:number):Point=>[x+dx*r,y,z+dz*r];
          return [at(.026,29.19),at(.58,29.48),at(star,29.29),at(star+.16,29.18),
            at(reach-.54,29.59),at(reach-.28,29.08),at(reach,29.68)];
        };
        let left=section(0);
        for(let i=0;i<n;i++){
          const right=section(i+1);
          const band=(j:number,tone:string,finish=2)=>
            a.quad(left[j],right[j],right[j+1],left[j+1],tone,finish);
          band(0,glass,6);
          band(1,center?(i%2?'#ffac41':'#ffda72'):enamel[i%2],center?2:3);
          band(2,i%2?brass:gold);
          band(3,i%2?'#253b73':'#302d5b',3);
          band(4,i%2?'#72402e':'#965232');
          band(5,gold);
          left=right;
        }
        // The two remaining sockets receive the actual suspension rods.
        if(lane || center) a.quad([x-.13,29.22,z],[x,29.22,z-.13],
          [x+.13,29.22,z],[x,29.22,z+.13],gold,2);
      }
    }
  }

  // The entry sun carries upright flames. The smaller moon near the throne
  // suspends alternating drops below its ring, framing the rose behind it.
  private chandelier(z:number,moon:boolean) {
    const a=this.stone,n=moon?(this.compact?6:8):(this.compact?8:10);
    const rim=moon?16.87:15.97,radius=moon?2.45:2.93,arm=radius-.19;
    const hub=moon?19.87:19.54;
    a.lathe(0,0,z,[[.064,14.33],[moon ? .67 : .43,15.29],[moon ? .78 : .91,16.21],
      [.52,17.37],[.16,18.06]],moon?'#7cddff':'#ffcc66',6,n);
    a.lathe(0,0,z,[[.54,17.28],[.75,17.52],[.19,18.19],[.15,hub+.19]],
      moon?peacock:brass,2,n);
    a.lathe(0,0,z,[[.105,hub],[.085,28.79],[.49,29.13],[.48,29.54]],gold,2,8);
    // The spindle seals the hub and the gold lip seals the rim.
    a.lathe(0,hub-.17,z,[[.13,0],[.42,0],[.42,.29],[.13,.29]],gold,2,6);
    a.lathe(0,rim,z,[[radius-.43,.31],[radius-.43,0],[radius,0],[radius,.31]],
      moon?indigo:brass,2,n);
    a.band(0,rim+.31,z,radius+.065,.51,.11,gold,n);
    for(let i=0;i<n;i++){
      const yaw=i*2*pi/n;
      const pos=(r:number,h:number):Point=>[r*Math.sin(yaw),h,z+r*Math.cos(yaw)];
      const drop=hub-rim-.25;
      this.tiles.inlay(...pos(arm/2,hub-drop/2),.1,Math.hypot(arm,drop)+.06,.1,yaw,gold,-Math.atan2(arm,drop));
      if(moon){
        a.lathe(...pos(arm,rim),[[.041,i%2?-1.25:-1.88],[.31,-.57],[.13,.14]],
          i%2?'#82b5ff':'#8bf1f5',6,6);
      }else{
        a.lathe(...pos(arm,rim+.36),[[.11,0],[.26,.38],[.036,i%2?1.11:1.58]],
          i%2?amber:'#ffebaf',6,6);
      }
    }
  }

  hall() {
    const a=this.stone,b=this.tiles;
    b.box(0,30.22,-24.75,40,1.14,40.5,0,ink);
    this.pave(0,-23.27,40,43.48,NAVE+.018,'#d8cab9');
    b.inlay(0,NAVE+.028,-16.76,4.85,.024,30.52,0,garnet);
    for(const sign of SIDES){
      b.inlay(2.23*sign,NAVE+.047,-16.76,.12,.015,30.52,0,gold);
      for(const x of [7,13.5,18.5]) {
        b.inlay(sign*x,NAVE+.03,-24.75,.34,.021,40.5,0,indigo);
        b.inlay(sign*(x-.26),NAVE+.03,-24.75,.11,.021,40.5,0,brass);
      }
      b.inlay(sign*19.93,5,-24.75,.37,.45,40.5,0,indigo);
      b.inlay(sign*19.93,5.37,-24.75,.39,.22,40.5,0,gold);
      b.inlay(sign*12.5,17.46,-24.75,1.46,.6,40.5,0,brass);
      b.inlay(sign*12.5,28.8,-24.75,1.6,1.8,40.5,0,indigo);
      for(const z of BAYS) {
        const x=sign*12.5;
        a.lathe(x,0,z,[[1.21,2.54],[1.21,3.27],[.84,3.56],[.69,15.8],
          [1.18,16.62],[1.18,17.62],[.72,17.88],[.72,29.84]],ivory,0,10);
        for(const level of [3.45,4.06,15.74,16.84]) {
          const radius=level<16?.93:1.27;
          a.lathe(x,level,z,[[radius-.32,0],[radius,0],[radius,.24],[radius-.32,.24]],gold,2,10);
        }
        b.box(sign*16.16,22.59,z,.56,13.59,.58,0,brass,false,0,-sign*.57);
        this.standard(x,16.39,z+1.04,2.74,9.52,(z===-29||z===-11)?garnet:indigo);
      }
      this.window(sign*13.88,6.3,-44.98,0,4.7,15.84,'#d96786');
      this.standard(sign*8.55,24.8,-44.46,3.65,15.3,garnet);
    }
    for(const z of BAYS) {
      this.vault(z,17.52,11.85,10.65,.94,1.17,brass);
      b.inlay(0,29.52,z,40,.48,1.52,0,gold);
    }
    this.coffers();
    this.chandelier(-15.5,false);
    this.chandelier(-33.5,true);
    this.rose(0,18.65,-44.91,8);
    throneScreen(a,THRONE);
    for(const side of SIDES) compass(a,side*8.97,NAVE+.029,-15.5,1.78);
    this.stairs(DAIS,NAVE,-45);
    // The sun throne is scaled to a seated traveller. Its carved back fans
    // up into the low edge of the great rose window behind the dais.
    b.inlay(0,THRONE+1.92,-42.96,3.46,4.0,.61,0,brass);
    b.inlay(0,THRONE+1.75,-42.58,2.44,3.45,.41,0,garnet);
    b.inlay(0,THRONE+.38,-41.69,3.38,.73,2.61,0,gold);
    b.inlay(0,THRONE+.83,-41.73,2.45,.25,2.57,0,ruby);
    for(let i=-4;i<=4;i++){
      const h=7.82-Math.abs(i)*.68;
      a.lathe(i*.47,THRONE,-43.45,[[.32,0],[.27,h-.82],[.04,h]],i%2===0?gold:brass,2,6);
    }
    for(const sign of SIDES) {
      b.inlay(sign*1.44,THRONE+1.04,-41.7,.46,.9,2.57,0,brass);
      a.lathe(sign*1.43,THRONE,-40.6,[[.12,1.41],[.29,1.8],[.01,2.33]],aqua,6,6);
    }
  }

  private pave(x:number,z:number,w:number,d:number,y:number,color:string){
    this.stone.quad([x-w/2,y,z+d/2],[x+w/2,y,z+d/2],[x+w/2,y,z-d/2],[x-w/2,y,z-d/2],color,1);
  }

  private fountain(x:number,z:number) {
    const a=this.stone, r=GARDEN.r, n=this.compact?12:20;
    a.lathe(x,0,z,[[r,.11],[r,.43],[r-.36,.48],[r-.46,.86],[r-.72,1.03],[r-.89,.72]],ivory,0,n);
    a.band(x,.52,z,r-.21,.38,.14,gold,n);
    a.lathe(x,0,z,[[r-.8,.81],[.1,.81]],aqua,6,n);
    a.lathe(x,0,z,[[1.66,.75],[1.18,1.23],[.65,1.46],[.39,2.49],[1.86,3],
      [2.02,3.24],[1.73,3.36],[.57,3.28],[.43,4.21],[.82,4.64]],chalk,2,n);
    a.band(x,2.98,z,1.94,.25,.14,gold,n);
    a.lathe(x,4.6,z,[[.16,0],[.83,.94],[.001,2.03]],'#72dbe3',6,6);
    // Eight curved streams, two ribbons apiece so they read from both sides.
    for(let i=0;i<8;i++) {
      const angle=i*pi/4;
      const at=(t:number,s:number):Point=>{
        const radius=1.75+1.41*t;
        return [x+radius*Math.sin(angle)+s*Math.cos(angle),3.35+.28*t-2.85*t*t,
          z+radius*Math.cos(angle)-s*Math.sin(angle)];
      };
      const tx=x+3.16*Math.sin(angle),tz=z+3.16*Math.cos(angle);
      a.lathe(tx,.825,tz,[[.417,0],[.281,.08],[.031,.126]],'#cefcf7',6,6,i,.23);
      const segments=this.compact?3:6;
      for(let k=0;k<segments;k++){
        const u=k/segments,v=(k+1)/segments;
        const left=at(u,-.1),right=at(u,.1),l=at(v,-.1),rr=at(v,.1);
        a.quad(left,right,rr,l,'#82ccda',6);
        a.quad(l,rr,right,left,'#82ccda',6);
        const foam=(t:number,s:number):Point=>{
          const [dx,y,dz]=at(t,s);
          return [dx+.017*Math.sin(angle),y+.018,dz+.017*Math.cos(angle)];
        };
        a.quad(foam(v,-.064),foam(v,-.014),foam(u,-.014),foam(u,-.064),'#bffcf7',9,0,v,1,u-v);
      }
    }
  }

  garden() {
    const a=this.stone,b=this.tiles;
    this.pave(0,-4.3,97.2,100.6,PAVING,'#c7b49e');
    this.pave(0,56,13,20,PAVING,limestone);
    this.pave(0,29.5,11,33,PAVING+.013,ivory);
    this.stairs(STAIR,PAVING,-1.5);
    compass(a,0,PAVING+.022,27,4.37);
    gardenBeds(a,this.compact);
    for(const sign of SIDES){
      b.inlay(sign*5.36,PAVING+.016,39.5,.36,.028,53,0,indigo);
      b.inlay(sign*5.08,PAVING+.018,39.5,.11,.028,53,0,gold);
      this.fountain(sign*GARDEN.x,GARDEN.z);
      for(const z of LAMPS) {
        const x=sign*7.8;
        a.lathe(x,0,z,[[.61,-.2],[.61,.58],[.27,.9],[.15,2.57],[.56,2.92]],grey,2,8);
        a.lathe(x,0,z,[[.4,2.88],[.32,3.76]],amber,6,8);
        a.lathe(x,0,z,[[.62,3.65],[.36,3.88],[.03,4.35]],gold,2,8);
      }
      for(let i=0;i<TREES.length;i++) {
        const [u,z]=TREES[i],x=sign*u;
        a.lathe(x,0,z,[[1.21,.09],[1.39,.83],[1.12,.97],[.02,.94]],buff,0,8);
        a.band(x,.78,z,1.42,.38,.15,ivory,8);
      }
    }
  }
}
