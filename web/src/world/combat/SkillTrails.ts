import * as THREE from 'three';
import type { BattleBeat } from './petBattle';
import type { Status } from './statusEffects';

// Linear HDR ink. One reusable strip buffer per encounter, including impact facets.
const palettes = {
  风: [0x086057, 0x35f0c4, 0xe5ffd5],
  潮: [0x0b338b, 0x28b4fa, 0xe1fcff],
  岩: [0x763d37, 0xed984b, 0xffeab2],
  pulse: [0x42428d, 0xbda1ff, 0xfff5ff],
  foe: [0x872947, 0xff6f63, 0xffcd85],
  ward: [0x236e71, 0x75ebba, 0xffffbe],
  crit: [0x8a5a00, 0xffd76a, 0xffffff],
  heal: [0x1f6e43, 0x8ef0a8, 0xf2fff4],
};
const inks = Object.fromEntries(Object.entries(palettes).map(([key, colors]) =>
  [key, colors.map((color,i) => new THREE.Color(color).multiplyScalar(i===2 ? 1.42 : 1))])) as Record<keyof typeof palettes,THREE.Color[]>;
// Resonance's three crests cycle these inks; hoisted so draw() never allocates.
const powerInks: readonly THREE.Color[][] = [inks.风, inks.潮, inks.岩];
const whiteInk: THREE.Color[] = (() => {
  const w = new THREE.Color(0xfff6dc).multiplyScalar(1.42);
  return [w, w, w];
})();
// Status auras on hit: [aura, chip] per abnormality (statusEffects.statuses).
const statusColors: Record<Status,[number,number]> = {
  poison:    [0xb455e6, 0xe6c2ff],
  burn:      [0xff6a2a, 0xffd9a0],
  paralysis: [0xffe14d, 0xfffbe2],
  silence:   [0x8fa3bf, 0xe2ebf5],
  freeze:    [0x7fd4ff, 0xeaffff],
  badPoison: [0x9a30e0, 0xd9a6ff],
  sleep:     [0x6f86ff, 0xd2daff],
  confusion: [0xff5fa2, 0xffd4e8],
  curse:     [0x7a5cff, 0xd9d0ff],
  regen:     [0x4ded9b, 0xd9ffe9],
  charm:     [0xff8ad4, 0xffe6f5],
};
// Both strip() and chip() address shades 0, 1 and 2. A two-colour source
// still needs a separate highlight for the leading edge of the impact.
function statusPalette([aura, chip]: [number, number]): [THREE.Color, THREE.Color, THREE.Color] {
  return [new THREE.Color(aura), new THREE.Color(chip), new THREE.Color(chip).multiplyScalar(1.3)];
}
const statusInks = Object.fromEntries(Object.entries(statusColors).map(([key, colors]) =>
  [key, statusPalette(colors)])) as Record<Status, ReturnType<typeof statusPalette>>;
/** Pre-computed motion hints DuelView derives once per beat (zero per-frame allocation). */
export interface TrailHint {
  heal: boolean;
  sound: boolean;
  bullet: boolean;
}
const tau = Math.PI*2;
const clamp = (x:number) => Math.min(1,Math.max(0,x));

export class SkillTrails {
  // Resonance crests peak near 1,188 vertices; crit/status rings add ~500 more.
  private data = new THREE.InterleavedBuffer(new Float32Array(1920*8),8).setUsage(THREE.DynamicDrawUsage);
  private geometry = new THREE.BufferGeometry();
  readonly mesh = new THREE.Mesh(this.geometry, new THREE.ShaderMaterial({
    transparent:true, depthWrite:false, side:THREE.DoubleSide, forceSinglePass:true,
    vertexShader:`
      attribute vec4 ink;
      attribute float rim;
      varying vec4 vInk;
      varying float vRim;
      void main(){
        vInk = ink;
        vRim = rim;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec4 vInk;
      varying float vRim;
      void main(){
        float d=abs(vRim);
        float coverage=1.-smoothstep(1.-clamp(fwidth(vRim),.03,.9),1.,d);
        gl_FragColor=vec4(vInk.rgb,vInk.a*coverage);
      }`,
  }));
  private index=0;
  private right=new THREE.Vector3();
  private up=new THREE.Vector3();
  private front=new THREE.Vector3();
  private at=new THREE.Vector3();
  private a=new THREE.Vector3();
  private b=new THREE.Vector3();
  private c=new THREE.Vector3();
  private d=new THREE.Vector3();
  private tip=new THREE.Vector3();
  private surface=new THREE.Vector3();
  private ink=inks.风;

  constructor() {
    this.geometry.setAttribute('position',new THREE.InterleavedBufferAttribute(this.data,3,0));
    this.geometry.setAttribute('ink',new THREE.InterleavedBufferAttribute(this.data,4,3));
    this.geometry.setAttribute('rim',new THREE.InterleavedBufferAttribute(this.data,1,7));
    this.mesh.name='duel-skill-ink';
    this.mesh.visible=false;
    this.mesh.frustumCulled=false;
    this.mesh.renderOrder=8;
  }

  private vertex(point:THREE.Vector3,shade:number,alpha:number,edge=0) {
    // Overflow guard: worst observed beat ≈1752/1920 vertices; silently dropping
    // extra vertices (drawRange stays consistent) beats corrupting the buffer.
    if(this.index+8>this.data.array.length) return;
    const v=this.data.array, color=this.ink[shade], i=this.index;
    v[i]=point.x; v[i+1]=point.y; v[i+2]=point.z;
    v[i+3]=color.r; v[i+4]=color.g; v[i+5]=color.b;
    v[i+6]=alpha; v[i+7]=edge;
    this.index+=8;
  }

  private strip(step:number,opacity:number) {
    if(step>0) {
      this.vertex(this.a,0,opacity,-1);
      this.vertex(this.b,2,opacity,1);
      this.vertex(this.c,0,opacity,-1);
      this.vertex(this.c,0,opacity,-1);
      this.vertex(this.b,2,opacity,1);
      this.vertex(this.d,2,opacity,1);
    }
    this.a.copy(this.c);
    this.b.copy(this.d);
  }

  // The bevel and tips occupy different depths, so these chips turn as they travel.
  private chip(center:THREE.Vector3,x:number,y:number,angle:number,length:number,width:number,alpha:number) {
    const dx=Math.cos(angle), dy=Math.sin(angle);
    this.tip.copy(center).addScaledVector(this.right,x).addScaledVector(this.up,y);
    this.a.copy(this.tip).addScaledVector(this.right,dx*length).addScaledVector(this.up,dy*length);
    this.b.copy(this.tip).addScaledVector(this.right,-dx*length).addScaledVector(this.up,-dy*length);
    this.c.copy(this.tip).addScaledVector(this.right,-dy*width).addScaledVector(this.up,dx*width);
    this.d.copy(this.tip).addScaledVector(this.right,dy*width).addScaledVector(this.up,-dx*width);
    this.tip.addScaledVector(this.front,width*.9);
    this.vertex(this.a,2,alpha); this.vertex(this.c,1,alpha); this.vertex(this.tip,2,alpha);
    this.vertex(this.c,1,alpha); this.vertex(this.b,0,alpha); this.vertex(this.tip,2,alpha);
    this.vertex(this.b,0,alpha); this.vertex(this.d,0,alpha); this.vertex(this.tip,1,alpha);
    this.vertex(this.d,0,alpha); this.vertex(this.a,1,alpha); this.vertex(this.tip,1,alpha);
  }

  private arc(center:THREE.Vector3,r:number,width:number,phase:number,sweep:number,tilt:number,opacity:number,steps=24) {
    for(let i=0;i<=steps;i++){
      const t=i/steps, theta=phase+t*sweep;
      const x=Math.cos(theta), y=Math.sin(theta);
      const w=width*(sweep===tau ? 1 : Math.sin(Math.PI*t));
      this.c.copy(center).addScaledVector(this.right,x*(r-w)).addScaledVector(this.up,y*tilt*(r-w))
        .addScaledVector(this.front,y*r*(1-tilt));
      this.d.copy(this.c).addScaledVector(this.right,x*2*w).addScaledVector(this.up,y*tilt*2*w);
      this.strip(i,opacity);
    }
  }

  draw(beat:BattleBeat,pet:THREE.Vector3,foe:THREE.Vector3,camera:THREE.Camera,scale:number,t:number,reduced:boolean,hint?:TrailHint) {
    this.index=0;
    this.mesh.userData.progress=t;
    this.mesh.userData.source=beat.source;
    this.mesh.userData.move=beat.skill ?? beat.source;
    this.mesh.userData.reduced=reduced;
    this.mesh.visible=t<1;
    if(t>=1) return;
    this.right.setFromMatrixColumn(camera.matrixWorld,0);
    this.up.setFromMatrixColumn(camera.matrixWorld,1);
    this.front.setFromMatrixColumn(camera.matrixWorld,2);
    const healHint=hint?.heal===true, soundHint=hint?.sound===true, bulletHint=hint?.bullet===true;
    const enemy=beat.source==='foe', swap=beat.source==='swap';
    const ward=beat.skill==='shelter'||healHint;
    const from=enemy?foe:pet, to=enemy||ward||swap?pet:foe;
    const power=beat.skill==='resonance', simple=beat.skill==='pulse';
    const element=enemy ? beat.state.foe.element : beat.state.team[beat.state.active].element;
    const colors=enemy ? inks.foe : beat.skill==='shelter' ? inks.ward : healHint ? inks.heal : simple ? inks.pulse : inks[element];
    this.ink=colors;
    // The ally stands at 54% of the enemy's camera depth. Scale every cross
    // section at its own depth instead of drawing one oversized screen flash.
    const unit=scale*(to===pet ? .54 : 1);
    const size=unit*(power?1.25:1);
    // Bring the contact ring to the visible shell along the eye ray. A pure
    // camera-Z shift displaces the impact toward the edge on a wide phone.
    this.surface.lerpVectors(to,camera.position,to===pet ? .12 : .205);
    const cast=clamp(t/.49), burst=clamp((t-.49)/.51);
    const alpha=clamp((1-t)*4);
    if(reduced || ward || swap) {
      const expansion=reduced ? 1 : Math.sin(Math.min(1,t*2.3)*Math.PI*.5);
      this.at.copy(this.surface);
      this.arc(this.at,.245*unit*expansion,.025*unit,0,tau,1,alpha,healHint?14:ward?6:24);
      this.arc(this.at,.29*unit*expansion,.014*unit,.2,tau,1,alpha*.8);
      for(let j=0;j<6;j++){
        const phi=j*tau/6+(reduced||ward?0:t*2.4);
        this.chip(this.at,Math.cos(phi)*unit*.245*expansion,Math.sin(phi)*unit*.245*expansion,
          phi,.055*unit,.023*unit,alpha);
      }
    } else {
      // Taper the tail along the flight arc. Tide rolls into the crest,
      // wind splits into two blades, and rock leaves a train of cut facets.
      const strands=simple ? 1 : power ? 3 : 2;
      if(t<.70) for(let j=0;j<strands;j++){
        if(power) this.ink=powerInks[j];
        // Bullet-flagged skills fly a straight ballistic arc; everything else curves.
        const bend=(j%2?-1:1)*(bulletHint ? 0 : simple ? .07 : element==='潮' ? .24 : .14);
        for(let i=0;i<=20;i++){
          const p=i/20, u=clamp(cast-(1-p)*.47+burst*.94);
          const h=scale*(enemy ? 1-.46*u : .54+.46*u);
          const curve=Math.sin(Math.PI*u);
          const twist=power ? Math.sin(u*tau+j*tau/3)*.17 : bend;
          this.at.lerpVectors(from,this.surface,u).addScaledVector(this.up,curve*h*twist)
            .addScaledVector(this.front,h*curve*(j===0 ? .08 : -.08));
          const radius=(simple ? .043 : element==='潮' ? .064 : .034)*h*(.06+.94*p)*Math.sin(.12+2.65*p);
          this.c.copy(this.at).addScaledVector(this.up,-radius);
          this.d.copy(this.at).addScaledVector(this.up,radius);
          this.strip(i,clamp(1-burst*3)*p);
        }
        if(burst===0) {
          const h=scale*(enemy ? 1-.46*cast : .54+.46*cast);
          if(simple) this.arc(this.at,.073*h,.039*h,0,tau,1,1);
          else if(element==='岩') {
            for(let k=0;k<3;k++)this.chip(this.at,(enemy?1:-1)*k*.117*h,(j?1:-1)*k*.036*h,
              cast*3+k,.114*h/(1+.45*k),.057*h/(1+.45*k),1);
          } else if(element==='潮') {
            const angle=(enemy ? Math.PI : 0)+(j ? -.78 : .78);
            this.arc(this.at,.13*h,.046*h,angle-2.5,5.1,.95,1);
            this.arc(this.at,.085*h,.018*h,angle-1.4,3.2,.95,.95,14);
            for(let k=0;k<4;k++){
              const theta=angle+1.6+k*.31;
              const reach=(.17+.026*Math.sin(cast*9+k*3))*h;
              this.chip(this.at,reach*Math.cos(theta),reach*Math.sin(theta),theta+.6,.023*h,.014*h,.93);
            }
          } else {
            // Long asymmetric swept vanes, each with a separate leading edge.
            const angle=(enemy ? Math.PI : 0)+(j ? -.55 : .55);
            this.arc(this.at,.18*h,.024*h,angle-1.45,2.9,.78,1);
            this.arc(this.at,.134*h,.014*h,angle-1.05,2.1,.72,.8,12);
            this.chip(this.at,.135*h*Math.cos(angle),.125*h*Math.sin(angle),
              angle,.125*h,.028*h,1);
          }
        }
      }
      if(burst>0) {
        this.ink=beat.guarded ? inks.ward : colors;
        const distance=1-(1-burst)**3;
        this.at.copy(this.surface);
        this.arc(this.at,size*(.105+.225*distance),.021*size,0,tau,1,alpha,beat.guarded?6:24);
        const count=power?15:simple?6:10;
        for(let i=0;i<count;i++){
          const a=i*tau/count+.4, r=(.155+.22*distance)*size*(i%2 ? .82 : 1);
          this.chip(this.at,Math.cos(a)*r,Math.sin(a)*r-.08*size*burst*burst,
            a,size*(.11-.07*burst),size*(element==='岩' ? .041:.018),alpha);
        }
        // Sound-flagged skills radiate concentric sonic rings from the impact.
        if(soundHint) {
          this.ink=colors;
          this.arc(this.at,size*(.2+.3*distance),.011*size,.4,tau,1,alpha*.7,16);
          this.arc(this.at,size*(.3+.42*distance),.008*size,1.2,tau,1,alpha*.45,16);
        }
        // Crit: golden shockwave + white inner flash ring (会心一击).
        if(beat.crit) {
          const d2=1-(1-burst)**2;
          this.at.copy(this.surface);
          this.ink=inks.crit;
          this.arc(this.at,size*(.16+.34*d2),.03*size,0,tau,1,alpha);
          this.ink=whiteInk;
          this.arc(this.at,size*(.1+.2*d2),.014*size,.6,tau,1,alpha*.9,16);
        }
        // Status landed: aura ring in the abnormality's color + drifting chips.
        const st=beat.status;
        if(st) {
          this.at.copy(this.surface);
          this.ink=statusInks[st];
          this.arc(this.at,size*(.13+.26*distance),.017*size,0,tau,1,alpha*.95,20);
          for(let i=0;i<4;i++){
            const a=i*tau/4+.9+burst*1.7;
            this.chip(this.at,Math.cos(a)*size*.3,Math.sin(a)*size*.3-.05*size*burst,
              a+.5,size*.07,size*.03,alpha);
          }
        }
      }
    }
    this.geometry.setDrawRange(0,this.index/8);
    this.data.clearUpdateRanges();
    this.data.addUpdateRange(0,this.index);
    this.data.needsUpdate=true;
  }

  dispose() {
    this.mesh.removeFromParent();
    this.geometry.dispose();
    this.mesh.material.dispose();
  }
}
