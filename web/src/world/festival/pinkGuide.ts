import * as THREE from 'three';
import { DANCE, FOUNTAIN, GATE, HALL_GATE, PALACE, PRINCE, nearestSite, sites } from './pinkRules';
import { pinkTravel } from './pinkTravel';

type Point = { x:number; z:number };
const { sin, cos, hypot, PI } = Math;
const { bounds, exclusions } = pinkTravel;
const signs=[-1,1];
const minLead=2.56;

function clips(a:number,b:number,dx:number,dz:number,length2:number,r:number) {
  const t=length2?Math.max(0,Math.min(1,(a*dx+b*dz)/length2)):0;
  return (a-t*dx)**2+(b-t*dz)**2<r*r;
}

// Test the entire walking segment, including the player's shoulder. The
// rectangle test uses projections on both axes and the segment normal.
function clear(x:number,z:number,u:number,v:number,pad=.45) {
  if(u<bounds.minX+pad || u>bounds.maxX-pad || v<bounds.minZ+pad || v>bounds.maxZ-pad)return false;
  const dx=u-x, dz=v-z, length2=dx*dx+dz*dz;
  const mx=dx*.5,mz=dz*.5,rx=Math.abs(mx)+pad,rz=Math.abs(mz)+pad;
  for(const o of exclusions) {
    const a=o.x-x,b=o.z-z;
    if(Math.abs(a-mx)>o.radius+rx || Math.abs(b-mz)>o.radius+rz)continue;
    if(o.footing) {
      const w=o.footing.halfX, h=o.footing.halfZ;
      const gx=Math.abs(a-dx*.5)-Math.abs(dx)*.5-w, gz=Math.abs(b-dz*.5)-Math.abs(dz)*.5-h;
      if(gx>=pad || gz>=pad)continue;
      // The walker's swept disc leaves rounded corners. A single padded
      // box would incorrectly trap a player standing just off the corner.
      const gap=Math.abs(a*dz-b*dx)-w*Math.abs(dz)-h*Math.abs(dx);
      if((gx<=0 && gap<=pad*Math.abs(dx)) || (gz<=0 && gap<=pad*Math.abs(dz)))return false;
      for(const s of signs)for(const t of signs)if(clips(a+w*s,b+h*t,dx,dz,length2,pad))return false;
    } else if(clips(a,b,dx,dz,length2,o.radius+pad))return false;
  }
  return true;
}

type Turn = Point & { links:number[]; cost:number; seen:boolean };

// Only the corners and curved approaches need waypoints. The shortest-path
// tree is rooted at the goal and reused while the player moves.
function turns() {
  const list:Turn[]=[];
  function add(x:number,z:number) {
    if(clear(x,z,x,z,.65))list.push({x,z,links:[],cost:Infinity,seen:false});
  }
  for(const {x,z,radius,footing} of exclusions) {
    if(footing) {
      for(const a of signs)for(const b of signs)
        add(x+a*(footing.halfX+1.09),z+b*(footing.halfZ+1.09));
    } else {
      // Test lamp posts and the outer boundary on every segment, but
      // don't build a ring of detour nodes around every small fixture.
      if(radius<1 || x<bounds.minX || x>bounds.maxX)continue;
      const n=radius>3.5?10:radius>1.8?8:4;
      for(let i=0;i<n;i++)add(x+(radius+1.22)*sin(i*2*PI/n),z+(radius+1.22)*cos(i*2*PI/n));
    }
  }
  for(let i=0;i<list.length;i++)for(let j=0;j<i;j++) {
    const a=list[i],b=list[j];
    // The cross streets span at most 24 m. Long unobstructed approaches
    // are already covered by direct(), including on the arrival boulevard.
    const d2=(b.x-a.x)**2+(b.z-a.z)**2;
    if(d2>24*24 || !clear(a.x,a.z,b.x,b.z,.68))continue;
    const length=Math.sqrt(d2);
    a.links.push(j,length);
    b.links.push(i,length);
  }
  return list;
}

// The fountain's interaction point is in the basin. Stop a direct ray at
// the walkable lip instead of treating the centre as a walkable waypoint.
function direct(x:number,z:number,id:number,pad:number) {
  const p=sites[id];
  // The dance prompt is .54 m from the drum's rim. Use the actual body
  // clearance there instead of rejecting it with the extra planning margin.
  if(id===DANCE || id===2)return clear(x,z,p.x,p.z,.48);
  if(id!==FOUNTAIN)return clear(x,z,p.x,p.z,pad);
  const t=Math.min(1,(3.84+pad)/hypot(x-p.x,z-p.z));
  return clear(x,z,p.x+(x-p.x)*t,p.z+(z-p.z)*t,pad);
}

function plan(nodes:Turn[],goal:number) {
  const target=sites[goal];
  for(const a of nodes) {
    a.seen=false;
    a.cost=direct(a.x,a.z,goal,.65)?hypot(a.x-target.x,a.z-target.z):Infinity;
  }
  for(;;) {
    let next:Turn|undefined;
    for(const a of nodes)if(!a.seen && a.cost<(next?.cost??Infinity))next=a;
    if(!next)return;
    next.seen=true;
    const edges=next.links;
    for(let i=0;i<edges.length;i+=2) {
      const b=nodes[edges[i]];
      b.cost=Math.min(b.cost,next.cost+edges[i+1]);
    }
  }
}

type Vertex = [number,number,number];

// Gold-leaf folds over a pink and ivory ground. Each wing is a curved fan
// with scalloped borders and raised veins, hinged along the paper body.
function butterfly() {
  const pos:number[]=[], tint:number[]=[], hinge:number[]=[], ids:number[]=[];
  const colour=new THREE.Color();
  const honey=0xf8ad48, ivory=0xfff2ca, rose=0xf68c89, copper=0xb96338, gold=0xffda74;
  let hand=0;
  function vertex(p:Vertex,hue:number) {
    colour.setHex(hue);
    pos.push(...p);
    tint.push(colour.r,colour.g,colour.b);
    return hinge.push(hand)-1;
  }
  function band(a:Vertex,b:Vertex,w:number,hue:number) {
    const dx=a[0]-b[0],dz=b[2]-a[2], k=w/(hypot(dx,dz)||1);
    const edge=(p:Vertex,s:number):Vertex=>[p[0]+s*dz*k,p[1]+.003,p[2]+s*dx*k];
    const i=vertex(edge(a,-1),hue);
    vertex(edge(b,-1),hue);vertex(edge(b,1),hue);vertex(edge(a,1),hue);
    ids.push(i,i+1,i+2,i,i+2,i+3);
  }
  for(const s of signs) {
    hand=s;
    for(const front of [true,false]) {
      const n=24;
      // Curved leading edge, scalloped outer fan, shorter hindwing.
      const p=(i:number,r:number):Vertex=>{
        const t=i/n, angle=front?-.73+1.013*t:.219+1.04*t;
        const len=(front?.441:.314)*(.585+.415*sin(PI*t)**.62)*(1-.048*sin(PI*4*t)**2);
        return [s*(.014+len*r*cos(angle)),.036*sin(PI*r)+.028*r*sin(PI*t)+.012*r*cos(8*PI*t),
          (front?.052:-.028)-len*r*sin(angle)];
      };
      const root=vertex(p(0,0),gold);
      const edge:number[][]=[];
      for(let i=0;i<=n;i++) {
        const ring=[root];
        for(const [r,hue] of [[.42,honey],[.795,front?ivory:rose],[.891,front?rose:ivory],[.965,gold],[1,copper]]) {
          ring.push(vertex(p(i,r),hue));
        }
        if(i) {
          const prior=edge[i-1];
          ids.push(root,prior[1],ring[1]);
          for(let j=1;j<5;j++)ids.push(prior[j],prior[j+1],ring[j+1],prior[j],ring[j+1],ring[j]);
        }
        edge.push(ring);
      }
      for(let i=0;i<=n;i+=6) {
        for(const [a,b] of [[.05,.42],[.42,.795],[.795,.965]])band(p(i,a),p(i,b),.0037,gold);
        if(i<n) {
          const k=i+3;
          const a=vertex(p(k,.59),rose), b=vertex(p(k-1,.71),ivory);
          const c=vertex(p(k,.773),ivory), d=vertex(p(k+1,.71),ivory);
          ids.push(a,b,c,a,c,d);
        }
      }
    }
    hand=0;
    const antenna=(t:number):Vertex=>[s*.076*t*t,.023+.041*sin(PI*t),.094+t*.124];
    for(let i=0;i<6;i++)band(antenna(i/6),antenna((i+1)/6),.004,honey);
  }
  const rings=[[-.162,.003],[-.076,.017],[.037,.026],[.088,.022],[.126,.003]];
  const start=pos.length/3;
  for(const [z,r] of rings)for(let i=0;i<8;i++) {
    const a=PI*i/4;
    vertex([r*cos(a),.008+r*sin(a),z],i<4?ivory:copper);
    const j=pos.length/3-1;
    if(j>=start+8) {
      const b=i===7?j-7:j+1;
      ids.push(j-8,b-8,j,b-8,b,j);
    }
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  g.setAttribute('tint',new THREE.Float32BufferAttribute(tint,3));
  g.setAttribute('hinge',new THREE.Float32BufferAttribute(hinge,1));
  g.setIndex(ids);
  g.boundingSphere=new THREE.Sphere(new THREE.Vector3(),.54);
  const m=new THREE.ShaderMaterial({
    side:THREE.DoubleSide,uniforms:{clock:{value:0},motion:{value:0}},
    vertexShader: /* glsl */ `
      attribute vec3 tint;
      attribute float hinge;
      uniform float clock,motion;
      varying vec3 paint;
      void main(){
        vec3 p=position;
        float beat=clock*16.8+.57*sin(clock*2.3)-1.16*p.z;
        float a=.39+motion*(.56*sin(beat)+.092*sin(2.*beat)-.18*abs(p.x)*cos(beat));
        if(hinge!=0.) {
          vec2 q=vec2(p.x*hinge-.014,p.y);
          p.xy=vec2((q.x*cos(a)-q.y*sin(a)+.014)*hinge,q.x*sin(a)+q.y*cos(a));
        }
        paint=tint*(1.12+.18*cos(a)+.14*position.z);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 paint;
      void main(){
        gl_FragColor=vec4(paint,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  return new THREE.Mesh(g,m);
}

function flecks() {
  const g=new THREE.BufferGeometry(), pos:number[]=[];
  for(let i=0;i<9;i++)pos.push(.092*sin(4*i),-.034*i,-.11-.171*i);
  g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  g.computeBoundingSphere();
  g.boundingSphere!.radius+=.25;
  const m=new THREE.ShaderMaterial({
    depthWrite:false,transparent:true,blending:THREE.AdditiveBlending,
    uniforms:{clock:{value:0},motion:{value:0}},
    vertexShader: /* glsl */ `
      uniform float clock,motion;
      varying float glow;
      void main(){
        float phase=clock*3.+position.z*5.;
        vec3 p=position+motion*vec3(.09*sin(phase),.047*cos(phase),.059*sin(phase));
        vec4 eye=modelViewMatrix*vec4(p,1.);
        glow=(.64+.28*position.z)*(.81+motion*.18*sin(phase));
        gl_Position=projectionMatrix*eye;
        gl_PointSize=clamp(165./max(1.,length(eye.xyz)),5.,23.);
      }`,
    fragmentShader: /* glsl */ `
      varying float glow;
      void main(){
        vec2 q=gl_PointCoord*2.-1.;
        float r=dot(q,q);
        gl_FragColor=vec4(vec3(1.,.62,.22)*glow*(exp(-16.*r)+.28*exp(-4.*r)),1.);
      }`,
  });
  return new THREE.Points(g,m);
}

export class PinkGuide {
  readonly group=new THREE.Group();
  private readonly wings=butterfly();
  private readonly trail=flecks();
  private nodes?:Turn[];
  private goal=-1;
  private planned=-1;
  private turn?:Turn;
  private lastX=0;
  private lastZ=0;
  private heading=NaN;
  private lead=0;
  private time=0;
  private disposed=false;

  constructor() {
    this.group.name='festival-paper-butterfly';
    this.group.add(this.wings,this.trail);
    this.group.visible=false;
  }

  private steer(x:number,z:number,goal:number,distance:number) {
    const target=sites[goal];
    if(direct(x,z,goal,goal===FOUNTAIN?.45:.56)) {
      this.turn=undefined;
      // The sugar stall and ribbon game have intersecting prompt radii.
      // Approach from the open square if a straight line would leave the
      // other prompt in focus when the butterfly disappears.
      if(goal===2 || goal===DANCE) {
        const other=sites[goal===2?DANCE:2], k=4.3/distance;
        const x1=target.x+(x-target.x)*k, z1=target.z+(z-target.z)*k;
        const approachZ=target.z+4.22;
        if(hypot(other.x-x1,other.z-z1)<4.64 && clear(x,z,target.x,approachZ)) {
          return Math.atan2(target.x-x,approachZ-z);
        }
      }
      return Math.atan2(target.x-x,target.z-z);
    }
    // All routes from the arrival boulevard pass through the same arch.
    // Keep the general detour graph cold throughout the opening walk.
    const entrance=sites[GATE];
    if(z>entrance.z+4.5 && target.z<entrance.z && clear(x,z,entrance.x,entrance.z,.66)) {
      this.turn=undefined;
      return Math.atan2(entrance.x-x,entrance.z-z);
    }
    const nodes=this.nodes??=turns();
    if(this.planned!==goal) {
      plan(nodes,goal);
      this.planned=goal;
    }
    let score=Infinity, best:Turn|undefined;
    for(const p of nodes) {
      if(p.cost>=score)continue;
      const dx=p.x-x,dz=p.z-z,d=Math.sqrt(dx*dx+dz*dz);
      const cost=p.cost+d-(this.turn===p ? .29 : 0);
      if(d<.34 || cost>=score || !clear(x,z,p.x,p.z))continue;
      // Close turns between the hedge and a lamp still work at a shorter
      // lead. Requiring the full four metres here would cause a U-turn.
      if(d<minLead && !clear(x,z,x+dx*minLead/d,z+dz*minLead/d))continue;
      score=cost;
      best=p;
    }
    this.turn=best;
    return best?Math.atan2(best.x-x,best.z-z):NaN;
  }

  update(dt:number,feet:THREE.Vector3,goal:number,reduced:boolean):void {
    const {group}=this, target=sites[goal];
    if(this.disposed || !target || goal>=HALL_GATE || !Number.isFinite(feet.x+feet.z)) {
      group.visible=false;
      return;
    }
    const {x,z}=feet, distance=hypot(target.x-x,target.z-z);
    // The prince stands in front of the smaller palace entrance. Crossing
    // the usual handover radius can still leave the other prompt selected.
    if(distance<4.3 && ((goal!==PALACE && goal!==PRINCE) || nearestSite(x,z)===goal)) {
      group.visible=false;
      return;
    }
    const reset=!group.visible || goal!==this.goal;
    if(reset)this.turn=undefined;
    this.goal=goal;
    const delta=Number.isFinite(dt)?THREE.MathUtils.clamp(dt,0,.1):0;
    if(!reduced)this.time+=delta;
    const t=this.time, motion=reduced?0:1;
    let range=Math.max(minLead,Math.min(3.98+motion*.24*sin(t*2),distance-(goal===FOUNTAIN?4.56:1.3)));
    // Let the wings move while the player rests. Reconsider the turn only
    // after a short step, or if the next arc would clip a corner.
    let yaw=this.heading;
    if(reset || (x-this.lastX)**2+(z-this.lastZ)**2>.4**2 ||
      !clear(x,z,x+minLead*sin(yaw),z+minLead*cos(yaw))) {
      this.lastX=x;
      this.lastZ=z;
      this.heading=yaw=this.steer(x,z,goal,distance);
    }
    if(!Number.isFinite(yaw)) {
      group.visible=false;
      return;
    }
    if(this.turn)range=Math.min(range,Math.max(minLead,hypot(x-this.turn.x,z-this.turn.z)));
    if(!reset)range=Math.min(range,this.lead+delta*3.5);
    // Close to the basin the forward arc must skim the lip, not cross it.
    if(goal===FOUNTAIN && !this.turn && distance<range+4.74) {
      const bend=Math.acos(THREE.MathUtils.clamp((distance**2+range**2-4.74**2)/(2*distance*range),-1,1));
      yaw+=bend;
    }
    const old=group.rotation.y, desired=yaw+motion*.067*sin(1.59*t);
    const change=Math.atan2(sin(desired-old),cos(desired-old));
    const drifting=reset||reduced?desired:old+change*(1-Math.exp(-11*delta));
    // Interpolation must never cut through a corner that the path avoided.
    if(clear(x,z,x+range*sin(drifting),z+range*cos(drifting)))yaw=drifting;
    else if(!clear(x,z,x+range*sin(yaw),z+range*cos(yaw))) {
      range=minLead;
      if(!clear(x,z,x+range*sin(yaw),z+range*cos(yaw))) {
        group.visible=false;
        return;
      }
    }
    this.lead=range;
    group.visible=true;
    group.position.set(x+range*sin(yaw),1.68+motion*(.136*sin(2.84*t)+.044*sin(5.6*t)),z+range*cos(yaw));
    group.rotation.y=yaw;
    this.wings.rotation.set(.136+motion*.083*cos(2.84*t),0,motion*.164*sin(t*2));
    this.wings.material.uniforms.clock.value=this.trail.material.uniforms.clock.value=t;
    this.wings.material.uniforms.motion.value=this.trail.material.uniforms.motion.value=motion;
  }

  dispose():void {
    if(this.disposed)return;
    this.disposed=true;
    this.nodes=undefined;
    this.turn=undefined;
    this.group.visible=false;
    this.group.clear();
    this.wings.geometry.dispose();
    this.wings.material.dispose();
    this.trail.geometry.dispose();
    this.trail.material.dispose();
  }
}
