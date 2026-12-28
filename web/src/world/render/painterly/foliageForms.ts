import * as THREE from 'three';

/** Smooth polar mesh without a duplicated meridian or degenerate pole faces.
 * The callback can paint or deform a lobe while retaining its unit-sphere normal. */
export function polarSurface(sides: number, rows: number,
  sample: (x:number, y:number, z:number, a:number) => void, indices: number[], base = 0) {
  sample(0,1,0,0);
  for (let j=1; j<rows; j++) {
    const arc = Math.PI*j/rows, y = Math.cos(arc), w = Math.sin(arc);
    for (let i=0; i<sides; i++) {
      const a = 2*Math.PI*i/sides;
      sample(Math.cos(a)*w, y, Math.sin(a)*w, a);
      const ring = base + 1 + (j-1)*sides;
      const b = ring+i, c = ring+(i+1)%sides;
      if (j===1) indices.push(base,c,b);
      else indices.push(b-sides,c-sides,b,b,c-sides,c);
      if (j===rows-1) indices.push(b,c,ring+sides);
    }
  }
  sample(0,-1,0,0);
}

/** The silhouette follows several joined cushions. Lighting still comes
 * from the larger sphere so each indentation does not turn into a dark pit. */
export function foliageForm(sides:number, rows:number, phase:number) {
  const p:number[] = [], n:number[] = [], idx:number[] = [];
  const sample = (x:number,y:number,z:number,a:number) => {
    const r = 1 - y*y;
    const lip = r * (.063*Math.sin(4*a+phase+1.8*y) + .035*Math.cos(3*a-2.6*y-phase));
    p.push(x*(.968+lip),y*(.956+.39*lip)+.05*r*Math.sin(a*3+phase),z*(.976+lip));
    n.push(x,y,z);
  };
  // Maintain the equator's arc length as each parallel shrinks. Merge the
  // two runs in angular order so unequal rings share their full boundary.
  sample(0,1,0,0);
  let previous=0, last=1;
  for(let j=1;j<=rows;j++){
    const arc=Math.PI*j/rows, w=Math.sin(arc), y=Math.cos(arc);
    const count=j===rows ? 1 : Math.max(7,Math.ceil(sides*w));
    const ring=n.length/3;
    for(let i=0;i<count;i++){
      const angle=i*2*Math.PI/count;
      sample(w*Math.cos(angle),y,w*Math.sin(angle),angle);
    }
    if(last===1){
      for(let i=0;i<count;i++)idx.push(0,ring+(i+1)%count,ring+i);
    } else if(count===1){
      for(let i=0;i<last;i++)idx.push(previous+i,previous+(i+1)%last,ring);
    } else {
      let a=0,b=0;
      while(a<last || b<count) {
        const u=previous+a%last,v=ring+b%count;
        if((a+1)*count<=(b+1)*last)idx.push(u,previous+(++a)%last,v);
        else idx.push(u,ring+(++b)%count,v);
      }
    }
    previous=ring;
    last=count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));
  g.setAttribute('normal',new THREE.Float32BufferAttribute(n,3));
  g.setIndex(idx);
  return g;
}
