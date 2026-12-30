import * as THREE from 'three';
import { Surface, tau } from './pinkStalls';
import { arbour, carousel, crescent, letter, mailbox, office, pivotY, pony } from './pinkPostDetails';

const staged=Symbol();
const { sin,cos,PI }=Math;
const smooth=THREE.MathUtils.smoothstep;
const flightTime=6, trailTime=.96, exitTime=.21;
const inks=[0xff477b,0x34fadc,0xbe79ff];

// Reuse the same curve for the seal and its afterglow. Sampling in seconds
// keeps the full trail smooth even when a frame is late or the camera moves.
function flight(at:THREE.Vector3,t:number,kind:number) {
  // Slide flat through the brass lip before lifting clear of its overhang.
  const rise=Math.max(0,t-exitTime);
  const u=rise/(flightTime-exitTime),out=1-Math.exp(-4*rise);
  return at.set(
    37.79-.449*smooth(t,0,exitTime)-.10*out+7.7*u*u,
    1.38+1.15*(1-Math.exp(-2.04*rise))+.73*rise+26*u**2.44,
    14+(.67+1.1*u)*sin(rise*1.57)*out+(kind-1)*3.9*u*u,
  );
}

function makeTrail(count:number) {
  const g=new THREE.BufferGeometry();
  const p=new THREE.BufferAttribute(new Float32Array(count*3),3).setUsage(THREE.DynamicDrawUsage);
  const order=new THREE.BufferAttribute(new Float32Array(count*2),2);
  for(let i=0;i<count;i++)order.setXY(i,(i+.5)/count,i%3===0?1:0);
  g.setAttribute('position',p);
  g.setAttribute('order',order);
  const mat=new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
    uniforms:{ink:{value:new THREE.Color()},elapsed:{value:0},tail:{value:trailTime},duration:{value:flightTime}},
    vertexShader:/* glsl */`
      uniform float elapsed,tail,duration;
      attribute vec2 order;
      varying vec2 shine;
      void main(){
        vec4 p=modelViewMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*p;
        float age=order.x;
        float t=elapsed-age*tail;
        float strength=(1.-age)*smoothstep(.08,.32,t)*(1.-smoothstep(duration-.53,duration,t));
        shine=vec2(strength,order.y);
        gl_PointSize=clamp((72.+115.*order.y)*(.34+.66*strength)/max(.1,-p.z),1.,27.);
      }
    `,
    fragmentShader:/* glsl */`
      uniform vec3 ink;
      varying vec2 shine;
      void main(){
        vec2 q=abs(gl_PointCoord-.5)*2.;
        float r=length(q);
        float crossLight=(1.-smoothstep(.02,.14,min(q.x,q.y)))*max(0.,1.-r);
        float alpha=(.62*exp(-5.5*r*r)+shine.y*crossLight)*shine.x;
        gl_FragColor=vec4(mix(ink,vec3(1.5,1.1,.5),shine.y),alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const tail=new THREE.Points(g,mat);
  tail.name='星邮 · 流光';
  tail.visible=false;
  tail.frustumCulled=false;
  tail.renderOrder=5;
  return tail;
}

export class PinkPost {
  readonly group=new THREE.Group();
  private readonly drum=new THREE.Group();
  private readonly seat=new THREE.Group();
  private readonly rig=new THREE.Object3D();
  private readonly scratch=new THREE.Vector3();
  private readonly porcelain=new THREE.MeshStandardMaterial({
    side:THREE.DoubleSide,vertexColors:true,roughness:.48,metalness:.09,emissive:0x160812,
  });
  private readonly gold=new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide});
  private readonly tail:ReturnType<typeof makeTrail>;
  private horses!:THREE.InstancedMesh;
  private notes!:THREE.InstancedMesh;
  private time=0;
  private elapsed=-1;
  private kind=0;
  private disposed=false;

  constructor(compact:boolean,mode?:typeof staged) {
    this.group.name='星光邮局 · 东花园';
    this.porcelain.color.setScalar(1.54);
    this.gold.color.setScalar(1.33);
    this.tail=makeTrail(compact?84:147);
    this.group.add(this.tail);
    if(mode!==staged){
      const steps=this.prepare(compact);
      while(!steps.next().done){ /* Immediate entry for preloaded scenes. */ }
    }
  }

  static *assemble(compact:boolean):Generator<void,PinkPost> {
    const post=new PinkPost(compact,staged);
    yield* post.prepare(compact);
    return post;
  }

  private station(name:string,x:number,z:number) {
    const group=new THREE.Group();
    group.name=name;
    group.position.set(x,0,z);
    group.rotation.y=-PI/2;
    this.group.add(group);
    return group;
  }

  private *panels(root:THREE.Group,m:Surface,lit:Surface) {
    const shell=new THREE.Mesh(m.finish(),this.porcelain);
    shell.name=root.name+' · 珐琅';
    shell.receiveShadow=true;
    shell.castShadow=true;
    root.add(shell);
    yield;
    const inlay=new THREE.Mesh(lit.finish(),this.gold);
    inlay.name=root.name+' · 金饰';
    root.add(inlay);
  }

  // Yield between independent carvings. Both the direct and scheduled entry
  // use the same packets, and a cancelled entrance releases partial batches.
  private *prepare(compact:boolean) {
    let built=false;
    try {
      const m=new Surface(12288),lit=new Surface(6144);
      yield* office(m,lit,compact);
      yield;
      yield* this.panels(this.station('星光邮局',48.6,14),m,lit);
      yield;
      mailbox(m,lit);
      yield* this.panels(this.station('星邮筒',38.2,14),m,lit);
      yield;
      this.drum.name='金穗旋转木马';
      this.drum.position.set(48,0,-7);
      this.group.add(this.drum);
      yield* carousel(m,lit,compact);
      yield;
      yield* this.panels(this.drum,m,lit);
      yield;
      pony(m,compact);
      this.horses=new THREE.InstancedMesh(m.finish(),this.porcelain,compact?6:8);
      this.horses.name='旋转木马';
      this.horses.receiveShadow=true;
      this.horses.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.horses.boundingSphere=new THREE.Sphere(new THREE.Vector3(0,1.92,0),4.48);
      this.drum.add(this.horses);
      yield;
      const bower=this.station('月牙秋千',49,29);
      yield* arbour(m,lit,compact);
      yield;
      yield* this.panels(bower,m,lit);
      yield;
      crescent(lit,compact);
      const moon=lit.finish();
      moon.translate(0,-pivotY,0);
      this.seat.position.y=pivotY;
      this.seat.add(new THREE.Mesh(moon,this.gold));
      bower.add(this.seat);
      yield;
      letter(lit,0,0,0,1);
      this.notes=new THREE.InstancedMesh(lit.finish(),this.gold,5);
      this.notes.name='封蜡情笺';
      this.notes.count=4;
      this.notes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.notes.boundingSphere=new THREE.Sphere(new THREE.Vector3(42,17,14),21);
      this.group.add(this.notes);
      this.update(0,false);
      built=true;
    } finally {
      if(!built)this.dispose();
    }
  }

  private ride(t:number) {
    this.drum.rotation.y=.29*t;
    this.seat.rotation.x=.066*sin(1.13*t);
    const rig=this.rig;
    for(let i=0;i<this.horses.count;i++){
      const a=tau*i/this.horses.count;
      const rise=sin(1.83*t+PI*i);
      rig.position.set(3.47*sin(a),1.91+.194*rise,3.47*cos(a));
      rig.rotation.set(0,a,.043*rise,'YXZ');
      rig.scale.setScalar(1);
      rig.updateMatrix();
      this.horses.setMatrixAt(i,rig.matrix);
    }
    this.horses.instanceMatrix.needsUpdate=true;
  }

  private drift(t:number) {
    const rig=this.rig;
    // Two pairs of sealed envelopes keep clear of the sign and the approach.
    for(let i=0;i<4;i++){
      const s=i%2?1:-1,a=.78*t+i*2.54;
      rig.position.set(42.6+.49*sin(a),(i<2?4.98:7.86)+.51*cos(1.31*a),
        14+s*((i<2?4.46:2.87)+.48*sin(1.07*a)));
      rig.rotation.set(.28+.19*sin(a),-PI/2+.55*cos(a),s*.29+.16*sin(2*a),'YXZ');
      rig.scale.setScalar(i<2?.46:.54);
      rig.updateMatrix();
      this.notes.setMatrixAt(i,rig.matrix);
    }
  }

  private launch(t:number,reduced:boolean) {
    const {rig,tail,scratch,kind}=this;
    const lift=smooth(t,exitTime,.81);
    const fade=1-smooth(t,flightTime-.75,flightTime);
    this.notes.count=t<flightTime?5:4;
    if(this.notes.count===5){
      flight(rig.position,t,kind);
      rig.rotation.set(-PI/2+1.76*lift+.65*smooth(t,1,4),-PI/2,
        reduced?0:lift*(.26*sin(t*3.1)+.11*(kind-1)),'YXZ');
      rig.scale.setScalar((.265+.474*lift+.17*Math.max(0,t-exitTime))*fade);
      rig.updateMatrix();
      this.notes.setMatrixAt(4,rig.matrix);
    }
    tail.visible=t>.01;
    tail.material.uniforms.elapsed.value=t;
    const p=tail.geometry.getAttribute('position');
    for(let i=0;i<p.count;i++){
      const q=(i+.5)/p.count,age=t-q*trailTime;
      flight(scratch,Math.max(0,Math.min(age,flightTime)),kind);
      const spread=(i%3===0 ? .38 : .073)*q*smooth(age,0,.7);
      p.setXYZ(i,scratch.x+spread*cos(4.1*i),scratch.y+spread*sin(1.47*i),scratch.z+spread*sin(3.2*i));
    }
    p.needsUpdate=true;
  }

  send(kind:number):void {
    if(this.disposed)return;
    this.kind=kind===1||kind===2?kind:0;
    this.tail.material.uniforms.ink.value.setHex(inks[this.kind]);
    this.elapsed=0;
    this.launch(0,false);
    this.notes.instanceMatrix.needsUpdate=true;
  }

  update(dt:number,reduced:boolean):void {
    if(this.disposed)return;
    if(!reduced || dt===0){
      this.time+=dt;
      this.ride(this.time);
      this.drift(this.time);
    }
    if(this.elapsed>=0){
      this.elapsed+=dt*(reduced ? .72 : 1);
      if(this.elapsed<flightTime+trailTime)this.launch(this.elapsed,reduced);
      else {
        this.elapsed=-1;
        this.tail.visible=false;
        this.notes.count=4;
      }
    } else if(reduced && dt>0)return;
    this.notes.instanceMatrix.needsUpdate=true;
  }

  dispose():void {
    if(this.disposed)return;
    this.disposed=true;
    this.group.removeFromParent();
    this.group.traverse(object=>{
      if(object instanceof THREE.InstancedMesh)object.dispose();
      if(object instanceof THREE.Mesh || object instanceof THREE.Points)object.geometry.dispose();
    });
    this.porcelain.dispose();
    this.gold.dispose();
    this.tail.material.dispose();
    this.group.clear();
  }
}
