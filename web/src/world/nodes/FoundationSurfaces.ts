import * as THREE from 'three';

function surface(p: number[], uv: number[], triangles: number[]) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(p,3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geometry.setIndex(triangles);
  geometry.computeVertexNormals();
  return geometry;
}

// Rings run from rump to chest. Keep the shoulder and hip volumes over
// the leg pivots, and leave the top of the back clear of the rider.
export function starterTorso(compact: boolean) {
  const sections = [
    [-.96,.70,0,0],[-.87,.70,.21,.18],[-.68,.72,.37,.323],
    [-.51,.73,.394,.34],[-.26,.745,.37,.31],[.02,.73,.375,.322],
    [.31,.713,.412,.354],[.55,.72,.426,.386],[.69,.77,.377,.39],
    [.81,.84,.258,.30],[.9,.9,.13,.17],[.94,.92,0,0],
  ];
  const rings = new THREE.CatmullRomCurve3(sections.map(([z,y])=>new THREE.Vector3(z,y,0)));
  const radii = new THREE.CatmullRomCurve3(sections.map(([, ,w,h],i)=>new THREE.Vector3(w,h,i)));
  const p:number[]=[], uv:number[]=[], triangles:number[]=[];
  const sides=compact ? 14 : 26, rows=compact ? 15 : 32;
  for(let j=0;j<=rows;j++) {
    const t=j/rows;
    const {x:z,y}=rings.getPoint(t), r=radii.getPoint(t);
    for(let i=0;i<sides;i++) {
      const a=2*Math.PI*i/sides, v=Math.sin(a);
      p.push(Math.cos(a)*r.x,y+v*r.y,z);
      uv.push(t,.5+.5*v);
      if (!j) continue;
      const k=(j-1)*sides+i, next=(j-1)*sides+(i+1)%sides;
      if(j>1) triangles.push(k,next,k+sides);
      if(j<rows) triangles.push(next,next+sides,k+sides);
    }
  }
  return surface(p,uv,triangles);
}

// One mesh per moving wing. Offset vanes vertically at the shoulder and
// open the fan toward the tips. Each blade has its own curved central ridge.
export function starterRemiges(side: number,compact: boolean) {
  const p:number[]=[], uv:number[]=[], triangles:number[]=[];
  const rows=compact ? 10 : 19;
  const edges=[-1,-.51,-.09,0,.09,.51,1];
  const tips=[[1.27,.56],[1.68,.28],[1.99,-.13],[1.93,-.57],[1.58,-.98],[1.17,-1.12]];
  for(const [index,[reach,sweep]] of tips.entries()) {
    const rootZ=.115-.085*index;
    for(let j=0;j<=rows;j++) {
      const t=j/rows, bow=Math.sin(Math.PI*t);
      const radius=.205*Math.pow(Math.max(0,Math.sin(Math.PI*(.12+.88*t))),.68);
      const z=rootZ+(sweep-rootZ)*t + .13*bow;
      const y=.12*bow + .025*(2-index)*(1 - .6*t) + .12*t*t;
      for(const u of edges) {
        const v=u*radius;
        const k=p.length/3, a=k-edges.length;
        p.push(side*(.05+(reach-.05)*t+v*.23),y+.058*(1 - u*u)*bow+.14*v,z+v);
        uv.push(.5+.5*u,t);
        if (j && u!==-1) {
          if(side>0) triangles.push(a-1,a,k-1,a,k,k-1);
          else triangles.push(a-1,k-1,a,a,k-1,k);
        }
      }
    }
  }
  return surface(p,uv,triangles);
}

/** The rear hock bends toward the tail, the front wrist toward the hoof. */
export function starterLeg(front: number, compact: boolean) {
  const radius = [[.079,-.56],[.081,-.47],[.069,-.39],[.095,-.30],
    [.105,-.22],[.137,-.11],[.153,.045],[.117,.158],[0,.205]];
  const g=new THREE.LatheGeometry(radius.map(([r,y])=>new THREE.Vector2(r,y)),compact ? 9 : 16);
  const p=g.attributes.position;
  for(let i=0;i<p.count;i++) {
    const y=p.getY(i);
    const joint=Math.exp(-((y+.295)**2)/.018);
    p.setZ(i,p.getZ(i)*1.13+front*.065*joint+.05*(1 - THREE.MathUtils.smoothstep(y,-.53,-.26)));
  }
  g.computeVertexNormals();
  return g;
}
