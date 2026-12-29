import * as THREE from 'three';
import { SECRET_POND_WATER, type SecretSite } from '../graph/secretSites';

const { sin, cos, PI, sqrt } = Math;
const TAU = 2*PI;
const GRAVITY = 9.81;
const { smoothstep } = THREE.MathUtils;
const lengthS = { prism:4.8, beacon:5.5, trail:5.6, garden:5.3, chime:4.8, pond:5.98 };
const [ruby, mandarin, gold, lime, aqua, blue, violet, orchid, pearl, cream, coral,
  teal, fern, indigo, ink, cedar, clay, honey, blush, snow, amber] =
  [0xff4365,0xff7e26,0xffd93a,0xa9f456,0x35eee1,0x49adff,0x9864ff,0xff66cc,
   0xfffae2,0xffe7a1,0xff836f,0x189d9d,0x40c271,0x49316b,0x241533,0x833346,
   0xbc6332,0xeb9532,0xffb6d6,0xd1faff,0xffac31].map(hex=>new THREE.Color(hex));
const spectrum = [ruby,mandarin,gold,lime,aqua,blue,violet];
const lights = [coral,gold,aqua,orchid,lime,mandarin,blue];
const jewels = [gold,aqua,coral,gold,orchid];
const flowers = [orchid,amber,coral,violet,blush];
const fract = (x:number)=>x-Math.floor(x);
const pulse = (p:number,inEnd=.12,outStart=.78) =>
  smoothstep(p,0,inEnd)*(1-smoothstep(p,outStart,1));

// Both pools are allocated with their final materials at scene warmup. Only the
// live prefix changes. No shader variant, geometry or timer is created on a win.
function stream(data:Float32Array | Uint16Array,width:number) {
  const attribute = new THREE.BufferAttribute(data,width).setUsage(THREE.DynamicDrawUsage);
  const range = {start:0,count:0};
  return {
    attribute,
    commit(count:number) {
      range.count = count*width;
      attribute.updateRanges[0] = range;
      attribute.needsUpdate = true;
    },
  };
}

class Batch {
  private readonly positions;
  private readonly colors;
  private readonly indices;
  private readonly surface;
  private readonly translucent;
  vertices = 0;
  private used = 0;

  constructor(parent:THREE.Group,count:number,translucent:boolean) {
    this.translucent = translucent;
    this.positions = stream(new Float32Array(count*3),3);
    this.colors = stream(new Float32Array(count*(translucent?4:3)),translucent?4:3);
    this.indices = stream(new Uint16Array(count*6),1);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position',this.positions.attribute);
    geometry.setAttribute('color',this.colors.attribute);
    geometry.setIndex(this.indices.attribute);
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0,1.8,0),3);
    const material = new THREE.MeshBasicMaterial({
      vertexColors:true, side:THREE.DoubleSide, transparent:translucent, depthWrite:!translucent,
    });
    material.forceSinglePass = true;
    const mesh = this.surface = new THREE.Mesh(geometry,material);
    mesh.name = translucent?'secret-silk':'secret-figures';
    mesh.layers.enable(1);
    mesh.renderOrder = translucent?4:0;
    mesh.raycast = ()=>{};
    mesh.matrixAutoUpdate = false;
    parent.add(mesh);
  }

  reset() {
    this.vertices = this.used = 0;
    this.surface.visible = false;
    this.surface.geometry.setDrawRange(0,0);
  }

  commit() {
    if (!this.used) return;
    this.surface.geometry.setDrawRange(0,this.used);
    this.surface.visible = true;
    this.positions.commit(this.vertices);
    this.colors.commit(this.vertices);
    this.indices.commit(this.used);
  }

  point(x:number,y:number,z:number,c:THREE.Color,light=1,alpha=1) {
    const i = this.vertices++;
    this.positions.attribute.setXYZ(i,x,y,z);
    const colors = this.colors.attribute;
    if (this.translucent) colors.setXYZW(i,c.r*light,c.g*light,c.b*light,alpha);
    else colors.setXYZ(i,c.r*light,c.g*light,c.b*light);
    return i;
  }

  tri(a:number,b:number,c:number) {
    const {attribute} = this.indices;
    attribute.setX(this.used++,a);
    attribute.setX(this.used++,b);
    attribute.setX(this.used++,c);
  }

  quad(a:number,b:number,c:number,d:number) {
    this.tri(a,b,c);
    this.tri(a,c,d);
  }

  join(start:number,count:number) {
    for (let i=0;i<count;i++) {
      const a = start+i, b = start+(i+1)%count;
      this.quad(a,b,b+count,a+count);
    }
  }

  // Ellipsoids with distinct poles and warm overhead light.
  oval(x:number,y:number,z:number,w:number,h:number,d:number,c:THREE.Color) {
    const bottom = this.point(x,y-h,z,c,.52);
    for (let j=-1;j<=1;j++) {
      const r = j===0?1:.74;
      for (let i=0;i<8;i++) {
        const a = i*PI/4;
        this.point(x+w*cos(a)*r,y+h*j*.69,z+d*sin(a)*r,c,.87+.2*j-.09*cos(a));
      }
    }
    const top = this.point(x,y+h,z,c,1.24);
    const first = bottom+1;
    this.join(first,8);
    this.join(first+8,8);
    for (let i=0;i<8;i++) {
      const a = first+i, b = first+(i+1)%8;
      this.tri(bottom,b,a);
      this.tri(top,a+16,b+16);
    }
  }

  gem(x:number,y:number,z:number,r:number,h:number,c:THREE.Color,spin:number,alpha=1) {
    const low = this.point(x,y-h,z,c,.62,alpha);
    const high = this.point(x,y+h,z,c,1.72,alpha);
    for (let i=0;i<5;i++) {
      const a = spin+i*TAU/5;
      this.point(x+r*cos(a),y,z+r*sin(a),c,1+.35*sin(a),alpha);
    }
    for (let i=0;i<5;i++) {
      const a = high+1+i,b = high+1+(i+1)%5;
      this.tri(low,a,b);
      this.tri(high,b,a);
    }
  }

  // Curved blade with a raised midrib, used for leaves, petals and wings.
  blade(x:number,y:number,z:number,a:number,len:number,lift:number,w:number,bend:number,c:THREE.Color) {
    const dx = cos(a),dz = sin(a);
    const base = this.point(x,y,z,c,.54);
    const mx = x+dx*len*.57, mz = z+dz*len*.57, my = y+lift*.57+bend;
    this.point(mx-dz*w,my,mz+dx*w,c,.92);
    this.point(mx,my+w*.3,mz,c,1.32);
    this.point(mx+dz*w,my,mz-dx*w,c,.84);
    this.point(x+dx*len,y+lift,z+dz*len,c,1.25);
    this.quad(base,base+1,base+4,base+2);
    this.quad(base,base+2,base+4,base+3);
  }

  dispose() {
    this.surface.geometry.dispose();
    this.surface.material.dispose();
  }
}

export class SecretCelebration {
  readonly group = new THREE.Group();
  private readonly figures;
  private readonly silk;
  private readonly compact;
  private kind:SecretSite['kind'] = 'prism';
  private time = 0;
  private reduced = false;
  private jumpHeight = 2.2;
  private disposed = false;

  private readonly soil = new Float32Array(11);
  private readonly sampleFeet?: (x:number,z:number)=>number;

  constructor(compact:boolean,sampleFeet?:(x:number,z:number)=>number) {
    this.sampleFeet = sampleFeet;
    this.compact = compact;
    this.group.name = 'secret-celebration';
    this.figures = new Batch(this.group,compact?1024:1536,false);
    this.silk = new Batch(this.group,compact?896:1280,true);
    this.clear();
  }

  play(site:SecretSite,y:number,reduced:boolean):void {
    if (this.disposed) return;
    this.kind = site.kind;
    this.reduced = reduced;
    this.time = 0;
    if (site.kind==='pond') {
      const water = SECRET_POND_WATER[site.region];
      this.group.position.set(water.x,water.y,water.z);
      // The measured strip in the water is longer along the shore-to-spring axis.
      this.group.rotation.y = Math.atan2(site.z-water.z,water.x-site.x);
      this.jumpHeight = site.region==='sky'?2.95:2.2;
    } else {
      this.group.position.set(site.x,y,site.z);
      this.group.rotation.y = 0;
    }
    // Use the same walkable surface as the marker. Upper islands always use
    // their authored deck height, even if bare terrain exists far below it.
    this.soil.fill(0);
    if (site.y===undefined && this.sampleFeet) {
      if (site.kind==='garden') {
        for (let i=0;i<this.soil.length;i++) {
          const a = i*2.4, r = .67+.72*fract(i*.43);
          this.soil[i] = this.sampleFeet(site.x+r*cos(a),site.z+r*sin(a))-y;
        }
      } else if (site.kind==='trail') {
        this.soil[0] = this.sampleFeet(site.x-.4,site.z+.85)-y;
        this.soil[1] = this.sampleFeet(site.x+.224,site.z+.86)-y;
      }
    }
    this.group.visible = true;
    this.draw();
  }

  update(dt:number):void {
    if (!this.group.visible || !(dt>0) || this.disposed) return;
    this.time += dt;
    if (this.time>=lengthS[this.kind]) this.clear();
    else this.draw();
  }

  private draw() {
    this.figures.reset();
    this.silk.reset();
    const p = this.time/lengthS[this.kind];
    switch (this.kind) {
      case 'prism': this.prism(p); break;
      case 'beacon': this.beacon(p); break;
      case 'trail': this.trail(p); break;
      case 'garden': this.garden(p); break;
      case 'chime': this.chime(p); break;
      case 'pond': this.pond(); break;
    }
    this.figures.commit();
    this.silk.commit();
  }

  private clear() {
    this.group.visible = false;
    this.figures.reset();
    this.silk.reset();
  }

  dispose():void {
    if (this.disposed) return;
    this.clear();
    this.disposed = true;
    this.figures.dispose();
    this.silk.dispose();
    this.group.clear();
    this.group.removeFromParent();
  }

  private star(x:number,y:number,z:number,r:number,a:number,c:THREE.Color,alpha:number) {
    if (r<.001 || alpha<=0) return;
    const b = this.silk;
    const center = b.point(x,y,z,pearl,1.8,alpha);
    for (let j=0;j<2;j++) {
      const dx = r*cos(a+j*PI/2),dz = r*sin(a+j*PI/2);
      const first = b.vertices;
      for (let i=0;i<8;i++) {
        const s = i%2?.27:1;
        const h = cos(i*PI/4)*s;
        b.point(x+dx*h,y+sin(i*PI/4)*r*s*1.45,z+dz*h,c,1.45,alpha*(i%2?.8:.18));
      }
      for (let i=0;i<8;i++) b.tri(center,first+i,first+(i+1)%8);
    }
  }

  private prism(p:number) {
    const b = this.silk;
    const light = pulse(p,.14,.72);
    const span = this.reduced?1:smoothstep(p,0,.32);
    const n = this.compact?24:38;
    const twist = .36+(this.reduced?0:.32*sin(p*PI));
    for (let k=0;k<spectrum.length;k++) {
      for (let i=0;i<=n;i++) {
        const u = i/n, a = PI*u*span;
        const alpha = light*smoothstep(u,0,.06)*(1-smoothstep(u,.92,1));
        const depth = .38*sin(2*a+twist);
        const start = b.vertices;
        for (let j=0;j<2;j++) {
          const r = 1.98-(k+j)*.068;
          b.point(cos(a)*r,.62+sin(a)*r,depth,spectrum[k],1.28,alpha*(j?.68:.92));
        }
        if (i>0) b.quad(start-2,start-1,start+1,start);
      }
    }
    const count = this.reduced?8:this.compact?16:29;
    for (let i=0;i<count;i++) {
      const u = fract(.618*i+(this.reduced?0:p*.35)),a = PI*u*span;
      const r = 1.43+.81*fract(i*.42),x = cos(a)*r,z = .38*sin(2*a+twist)+cos(i*1.74)*.28;
      const y = .68+sin(a)*r;
      const size = light*(this.reduced?.066:.08+.038*sin(i*3.8+20*p));
      this.star(x,y,z,size,a,lights[i%7],light);
      if (i%3===0 && size>.002)
        this.figures.gem(x,y,z,size*.42,size*.81,lights[i%7],a*2);
    }
  }

  private beacon(p:number) {
    const b = this.figures;
    const count = this.reduced?3:this.compact?5:7;
    for (let i=0;i<count;i++) {
      const delay = i*.38/(count-1);
      const u = (p-delay)/(1-delay);
      if (u<=0 || u>=1) continue;
      const glow = pulse(u,.13,.76);
      const a = i*2.4+(this.reduced?0:u*.69);
      const range = .46+(.46+.48*fract(i*.31))*(this.reduced?.56:u);
      const x = range*cos(a),z = range*sin(a);
      const y = 1.05+(this.reduced?.38+fract(i*.44):u*(2.23+.49*sin(i*1.53)));
      const r = (.146+.054*fract(i*.79))*glow;
      const hue = lights[i];
      // Ribbed lanterns, with a narrow golden lip, translucent aura and tassel.
      const base = b.vertices;
      for (let j=0;j<=6;j++) {
        const cap = j===0 || j===6;
        const band = j===1 || j===5;
        const radius = r*(cap?.38:band?.48:j===3?1:.88);
        const dy = r*(j-3)*(cap?.39:band?.53:.63);
        for (let k=0;k<10;k++) {
          const q = a+k*TAU/10;
          b.point(x+cos(q)*radius,y+dy,z+sin(q)*radius,cap?gold:band?cedar:hue,
            (k%2?.83:1.17)*(j===3?1.56:1));
        }
        if (j) b.join(base+10*(j-1),10);
      }
      for (let k=1;k<9;k++) {
        b.tri(base,base+k,base+k+1);
        b.tri(base+60,base+61+k,base+60+k);
      }
      b.gem(x,y-r*1.85,z,r*.23,r*.64,amber,a);
      b.gem(x,y+r*1.44,z,r*.3,r*.32,cream,a);
      this.star(x,y-r*1.2,z,r*.92,a,hue,glow*.75);
      if (!this.reduced) {
        for (let j=0;j<4;j++) {
          const t = fract(j*.25+u*2.65), dx = sin(a+3*t)*.065;
          this.silk.gem(x+dx,y-r*(2.2+3*t),z+dx*.73,r*.11,r*.19,cream,a,(1-t)*glow);
        }
      }
    }
  }

  // Local z=0 is the rear hinge. Positive pitch raises the front lip.
  private plank(x:number,y:number,z:number,halfW:number,h:number,d:number,c:THREE.Color,pitch=0) {
    const b = this.figures, start = b.vertices;
    for (let i=0;i<2;i++) {
      for (let j=0;j<4;j++) {
        const v = i*h, w = j>1?d:0;
        b.point(x+(j===0 || j===3?-halfW:halfW),y+v*cos(pitch)+w*sin(pitch),
          z+w*cos(pitch)-v*sin(pitch),c,.62+i*.41+.1*(j>1?1:0));
      }
    }
    b.join(start,4);
    b.quad(start,start+1,start+2,start+3);
    b.quad(start+4,start+5,start+6,start+7);
  }

  private trail(p:number) {
    const b = this.figures;
    const buddy = pulse(p,.08,.8);
    // A little burrower braces on one paw while the other kicks out soil.
    const work = this.reduced?0:1-smoothstep(p,.31,.46);
    const swing = work*sin(p*TAU*10);
    const floor = this.soil[0];
    const x = -.4+.049*swing, y = floor+buddy*(.37+.038*work*cos(p*TAU*20)), z = .85;
    const s = buddy*.207;
    b.oval(x,floor+(y-floor)*.46,z,s*.89,(y-floor)*.58,s*.72,indigo);
    b.oval(x,y,z,s,s*.93,s,teal);
    for (let side=-1;side<=1;side+=2) {
      b.oval(x+s*.67*side,y+s*.66,z-.24*s,s*.28,s*.34,s*.26,indigo);
      b.oval(x+s*.39*side,y+.18*s,z+.84*s,s*.16,s*.21,s*.15,ink);
      b.oval(x+s*(.39*side+.04),y+.26*s,z+.97*s,s*.054,s*.054,s*.036,pearl);
      const px = x+s*(.76*side+.42);
      const py = y-s*(.68+.4*side*swing), pz = z+s*(.86+.17*side*swing);
      b.oval(px,py,pz,s*.38,s*.4,s*.37,honey);
      for (let k=-1;k<=1;k++)
        b.gem(px+s*.17*k,py-.23*s,pz+.25*s,.072*s,.17*s,cream,.3);
    }
    b.oval(x,y-.26*s,z+.92*s,s*.51,s*.32,s*.24,cream);
    b.oval(x,y-.15*s,z+1.12*s,s*.2,s*.14,s*.12,cedar);
    b.blade(x,y+.81*s,z,1.2,s*.83,s*.48,s*.22,s*.25,lime);
    if (!this.reduced) {
      const n = this.compact?8:16;
      for (let i=0;i<n;i++) {
        const u = (p-.055-i*.29/n)/.102;
        if (u<=0 || u>=1) continue;
        const r = .036*pulse(u);
        const a = i*2.4;
        b.gem(-.13+cos(a)*.5*u,floor+.13*(1-u)+.16*GRAVITY*u*(1-u),1+.42*sin(a)*u,r,r*.9,clay,a);
      }
    }

    const scale = pulse(p,.32,.82)*smoothstep(p,.19,.32);
    if (scale<.002) return;
    const bx = .224,bz = .65, lift = this.soil[1]-.023*scale;
    const open = smoothstep(p,.34,.47);
    const pitch = open*1.8;
    const hinge = lift+.323*scale;
    this.plank(bx,lift,bz,.344*scale,.314*scale,.423*scale,cedar);
    this.plank(bx,lift+.074*scale,bz-.007,.347*scale,.169*scale,.438*scale,clay);
    this.plank(bx,hinge-.027*scale,bz-.014,.356*scale,.037*scale,.452*scale,gold);
    this.plank(bx,hinge,bz,.338*scale,.124*scale,.432*scale,cedar,pitch);
    for (let side=-1;side<=1;side+=2) {
      const dx = bx+side*.244*scale;
      this.plank(dx,lift,bz-.018,.035*scale,.307*scale,.46*scale,amber);
      this.plank(dx,hinge,bz,.034*scale,.136*scale,.451*scale,gold,pitch);
    }
    b.gem(bx,hinge-.078*scale,bz+.461*scale,.085*scale,.087*scale,aqua,.66);
    for (let i=0;i<7;i++) {
      b.gem(bx+sin(i*2.4)*.184*scale,hinge,bz+(.22+cos(i*2.4)*.085)*scale,
        .078*scale,.085*scale*open,jewels[i%5],i);
    }
    const count = this.reduced?5:this.compact?10:17;
    for (let i=0;i<count;i++) {
      const u = (p-.391-i*.308/count)/.301;
      if (u<=0 || u>=1) continue;
      const a = i*2.4;
      const spread = (this.reduced?.42:.6+.41*sin(i*1.35))*smoothstep(u,0,.73);
      const tx = bx+spread*cos(a),tz = bz+.21+spread*.61*sin(a);
      const ty = hinge+(this.reduced?.32+.33*fract(i*.41):4*u*(1-u)*(1.2+.46*sin(i*1.36)));
      const r = (.063+.037*fract(i*.55))*pulse(u,.17,.63);
      if (i%3===0) b.oval(tx,ty,tz,r,r*.31,r,gold);
      else b.gem(tx,ty,tz,r*.7,r,jewels[i%5],a+(this.reduced?0:u*8));
      this.star(tx,ty,tz,r*1.6,a,cream,.74*pulse(u));
    }
  }

  private garden(p:number) {
    const b = this.figures;
    const count = this.compact?7:11;
    for (let i=0;i<count;i++) {
      const a = i*2.4, dist = .67+.72*fract(i*.43);
      const x = dist*cos(a),z = dist*sin(a);
      const growth = pulse((p-i*.014)/(1-i*.014),.19,.78);
      if (growth<=0) continue;
      const ground = this.soil[i];
      const h = (.48+.55*fract(i*.61))*growth;
      const y = ground+h;
      const size = (.22+.12*fract(i*.38))*growth;
      const bloom = smoothstep(p,.07+i*.014,.31+i*.014);
      b.gem(x,ground+h*.48,z,.037*growth,h*.6,fern,a);
      b.blade(x,y-h*.55,z,a-.8,.24*growth,.146*growth,.091*growth,-.035*growth,lime);
      b.blade(x,y-h*.38,z,a+2.1,.214*growth,.122*growth,.089*growth,.038*growth,fern);
      const hue = flowers[i%5];
      for (let j=0;j<7;j++) {
        const len = size*(j%2?.82:1);
        b.blade(x,y,z,a+j*TAU/7,len*(.24+bloom*.76),len*(1-bloom*.69),
          .41*len,-.096*len,hue);
      }
      b.oval(x,y+size*.09,z,size*.36,size*.24,size*.36,gold);
    }

    const number = this.reduced?3:this.compact?5:9;
    for (let i=0;i<number;i++) {
      const u = (p-.16-i*.019)/(.84-i*.019);
      if (u<=0 || u>=1) continue;
      const a = i*2.4+(this.reduced?.4:4.1)*u;
      const r = .84+.38*sin(i*1.72+u*2);
      const x = r*cos(a), z = r*sin(a);
      const y = .89+.39*fract(i*.47)+(this.reduced?.26:1.32*u+.13*sin(u*21+i));
      const s = .192*pulse(u,.18,.75);
      const tilt = this.reduced?.43:.58+.57*sin(i+u*TAU*12);
      b.oval(x,y,z,s*.164,s*.4,s*.164,ink);
      for (let side=-1;side<=1;side+=2) {
        const wing = a+(side===1?0:PI);
        const len = s*cos(tilt), lift = s*sin(tilt);
        const fore = wing+side*.47;
        b.blade(x,y,z,fore,len,lift+s*.34,s*.44,.05*s,lights[i%7]);
        b.blade(x,y-.2*s,z,wing-side*.39,len*.76,lift*.79,s*.37,.03*s,flowers[i%5]);
        b.gem(x+.64*len*cos(fore),y+.72*(lift+s*.34),z+.64*len*sin(fore),
          .115*s,.123*s,cream,fore);
      }
      this.star(x,y-.19,z,s*.43,a,gold,.72);
    }
  }

  private chime(p:number) {
    const b = this.silk;
    const waves = this.reduced?2:4;
    const n = this.compact?24:40;
    for (let i=0;i<waves;i++) {
      const delay = .147*i;
      const u = (p-delay)/(1-delay);
      if (u<=0 || u>=1) continue;
      const strength = pulse(u,.12,.61);
      const radius = this.reduced?.6+i*.42:.21+1.53*u;
      const hue = i%2===0?aqua:cream;
      for (let j=0;j<=n;j++) {
        const t = j/n;
        const a = TAU*t+i*1.6+(this.reduced?0:u*3);
        const w = sin(PI*t);
        const r = radius*(.49+.61*t);
        const h = 1.01+.68*t+i*.095+.135*sin(a*2);
        const x = r*cos(a),z = r*sin(a);
        const k = b.vertices;
        b.point(x,h,z,hue,1.4,strength*w*.9);
        b.point(x+.054*w*cos(a),h-.069*w,z+.054*w*sin(a),hue,1.2,.025*strength*w);
        if (j) b.quad(k-2,k-1,k+1,k);
        if (j===n) this.star(x,h,z,.111*strength,a,hue,strength);
      }
    }
    const count = this.reduced?9:this.compact?17:31;
    const speed = this.reduced?.19:1;
    for (let i=0;i<count;i++) {
      const u = (p-i*.011)/(1-i*.011);
      if (u<=0 || u>=1) continue;
      const a = 2.4*i+u*7*speed;
      const r = this.reduced?.62+.67*fract(i*.61):.26+u*(1.19+.78*fract(i*.61));
      const x = r*cos(a),z = r*sin(a);
      const y = 1.1+sin(PI*u)*(.54+.66*fract(i*.35))-.53*u*speed;
      const s = (.105+.079*fract(i*.53))*pulse(u,.13,.68);
      const twist = i+u*speed*16;
      this.figures.blade(x,y,z,a+.92,s*cos(twist),s*sin(twist),s*.38,s*.15,flowers[i%5]);
      if (i%3===0) b.gem(x,y+.08,z,.18*s,.44*s,gold,a,.83);
    }
  }

  private pond() {
    // Strikes sit inside the 1.4 m by .98 m water strip checked at each site.
    const count = this.reduced?1:3;
    for (let i=0;i<count;i++) {
      const h = this.jumpHeight*(i===1?.81:1);
      const flight = sqrt(8*h/GRAVITY)*(this.reduced?1.78:1);
      const fullJump = sqrt(8*this.jumpHeight/GRAVITY);
      const rest = (4.51-fullJump*2.9)*.5;
      const start = this.reduced?1.12:.46+rest*i+fullJump*(i===2?1.9:i);
      const t = this.time-start;
      const dir = i===1?-1:1;
      this.splash(t,-.48*dir,1);
      this.splash(t-flight,.48*dir,1.12);
      if (t>0 && t<flight) this.koi(t/flight,h,dir,i);
    }
  }

  private splash(t:number,x:number,strength:number) {
    const b = this.silk;
    const n = this.compact?18:28;
    const lifetime = this.reduced?2.05:1.011;
    for (let i=0;i<3;i++) {
      const u = (t+.46-.211*i)/lifetime;
      if (u<=0 || u>=1) continue;
      const alpha = .91*pulse(u,.28,.62);
      for (let j=0;j<=n;j++) {
        const a = TAU*j/n;
        const k = b.vertices;
        for (let edge=0;edge<2;edge++) {
          const r = .27+.62*u+.095*edge;
          b.point(x*.87+.274*r*cos(a),.021+.009*edge,.463*r*sin(a),
            i%2?snow:aqua,1.38,edge?alpha:.04*alpha);
        }
        if (j) b.quad(k-2,k-1,k+1,k);
      }
    }
    if (this.reduced || t<0 || t>.96) return;
    const count = this.compact?11:19;
    for (let i=0;i<count;i++) {
      const age = t-.014*(i%7);
      const speed = (2.17+1.28*fract(i*.43))*strength;
      const y = age*(speed-GRAVITY*.5*age);
      if (y<=0) continue;
      const u = age*GRAVITY/(2*speed);
      const a = i*2.4, w = .027+.013*sin(i);
      b.gem(x*.936+.19*u*cos(a),.029+y,.396*u*sin(a),w,w*(1+Math.abs(1.7-3.4*u)),
        i%2?snow:blue,a,.92*pulse(u,.08,.76));
    }
  }

  private koi(u:number,h:number,dir:number,index:number) {
    const b = this.figures;
    const base = b.vertices;
    const x = dir*(u-.5)*.915,y = 4*h*u*(1-u);
    // Track the ballistic tangent. Ease the pitch through the crest so that
    // the head rolls over before the tail, without a rigid mid-air snap.
    const slope = 4*h*(1-2*u)*(1+.8*(1-2*u)**2);
    const dx = 3.8/sqrt(3.8*3.8+slope*slope),dy = dx*slope/3.8;
    const s = pulse(u,.084,.916)*(index===1?.87:1);
    const spread = .35+.65*pulse(u,.25,.75);
    const wave = sin(u*TAU*(this.reduced?.56:1.28));
    const accent = index===1?teal:index===2?mandarin:ruby;
    const dorsal = index===1?aqua:amber;
    // Nose to caudal peduncle. z offsets flow through the loose end of the tail.
    for (let i=0;i<9;i++) {
      const f = i/8, along = .33-.68*f;
      const radius = .012+.162*sqrt(f*(1-f))*2*(1.26-.76*f);
      for (let j=0;j<10;j++) {
        const a = TAU*j/10;
        const back = radius*cos(a)-.082*f*f;
        const lateral = .79*radius*sin(a)+.074*wave*f*f;
        const red = (i===1 && cos(a)>-.31) || (i===4 && cos(a-.73)>-.47)
          || (i===6 && cos(a+.78)>.33);
        const hue = red?accent:cos(a)>.53?cream:pearl;
        b.point(x+s*dir*(dx*along-dy*back),y+s*(dy*along+dx*back),s*lateral,
          hue,.87+.24*cos(a)+.062*sin(a));
      }
      if (i) b.join(base+(i-1)*10,10);
    }
    for (let i=1;i<9;i++) {
      b.tri(base,base+i,base+1+i);
      b.tri(base+80,base+81+i,base+80+i);
    }
    for (let side=-1;side<=1;side+=2) {
      const eyeX = x+s*dir*(dx*.209-dy*.029), eyeY = y+s*(dy*.209+dx*.029);
      b.oval(eyeX,eyeY,side*.112*s,.033*s,.033*s,.032*s,gold);
      b.oval(eyeX+.009*dir*s,eyeY,side*.13*s,.022*s,.024*s,.019*s,ink);
      b.oval(eyeX+.011*dir*s,eyeY+.011*s,side*.146*s,.008*s,.008*s,.007*s,pearl);
      // Forked silk tail and the two translucent pectorals keep their spread
      // even at the top of the jump, when the body is broadside to the shore.
      this.fin(x,y,dir,dx,dy,s,-.316,-.073,.07*wave,-.69,(.193*side-.087)*spread,.186*wave+.051*side,
        .094*side*spread,dorsal);
      this.fin(x,y,dir,dx,dy,s,.092,-.041,.096*side,-.168,-.11,.307*side,
        .086,accent);
      this.fin(x,y,dir,dx,dy,s,.302,-.012,.039*side,.164,-.164,.186*side,
        .018,cream);
    }
    this.fin(x,y,dir,dx,dy,s,.11,.128,0,-.265,.11,.051*wave,.154,dorsal);
    this.star(x,y+.28*s,0,.082*s,u*4,cream,.7*s);
  }

  private fin(x:number,y:number,dir:number,dx:number,dy:number,s:number,
    a0:number,b0:number,z0:number,a1:number,b1:number,z1:number,bend:number,hue:THREE.Color) {
    const b = this.silk, first = b.vertices;
    for (let j=0;j<=5;j++) {
      const u = j/5;
      for (let edge=0;edge<2;edge++) {
        const along = a0+(a1-a0)*u-.082*edge*(1-u);
        const back = b0+(b1-b0)*u+(edge?1:-.31)*bend*sin(PI*u);
        b.point(x+s*dir*(dx*along-dy*back),y+s*(dy*along+dx*back),s*(z0+(z1-z0)*u),
          edge?hue:pearl,1.18,1-u*.53);
      }
      const k = first+j*2;
      if (j) b.quad(k-2,k-1,k+1,k);
    }
  }
}
