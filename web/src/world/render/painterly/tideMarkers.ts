import * as THREE from 'three';
import { markerPaint } from './tideMarkerPaint';

type Level = readonly [height:number, radius:number, turn?:number];
type Point = [x:number,y:number,z:number,u:number,v:number];

// Local -X faces the arena. Each cross section is measured from the same
// 26.8 m centre as the collision disc, with its longest radius at the foot.
class Carving {
  private readonly positions:number[]=[];
  private readonly uv:number[]=[];
  private readonly indices:number[]=[];

  private face(a:Point,b:Point,c:Point,d?:Point) {
    // Separate vertices across a cut for clean facet normals. A planar
    // quadrilateral can share the diagonal, unlike the twisted crown.
    const first=this.positions.length/3;
    for(const [x,y,z,u,v] of d?[a,b,c,d]:[a,b,c]) {
      this.positions.push(x,y,z);
      this.uv.push(u,v);
    }
    this.indices.push(first,first+1,first+2);
    if(d)this.indices.push(first,first+2,first+3);
  }

  turn(sides:number,levels:readonly Level[],x=0,flute=0) {
    const lo=levels[0][0],hi=levels[levels.length-1][0];
    const ring=([y,r,turn=0]:Level):Point[]=>Array.from({length:sides+1},(_,i)=>{
      const a=(i%sides+turn)*2*Math.PI/sides;
      const radius=r*(i%3===0 ? 1-flute : 1);
      return [x-radius*Math.cos(a),y,radius*Math.sin(a),i/sides,(y-lo)/(hi-lo)];
    });
    let base=ring(levels[0]);
    for(let j=1;j<levels.length;j++) {
      const next=ring(levels[j]);
      for(let i=0;i<sides;i++) {
        const a=base[i],b=base[i+1],c=next[i+1],d=next[i];
        if(levels[j-1][1]===0)this.face(a,c,d);
        else if(levels[j][1]===0)this.face(a,b,c);
        else if(levels[j-1][2]!==levels[j][2]) {
          this.face(a,b,c);
          this.face(a,c,d);
        } else this.face(a,b,c,d);
      }
      base=next;
    }
    for(const [level,top] of [[levels[0],false],[levels[levels.length-1],true]] as const) {
      if(!level[1])continue;
      const edge=ring(level);
      const center:Point=[x,level[0],0,.5,Number(top)];
      for(let i=0;i<sides;i++) {
        if(top)this.face(center,edge[i],edge[i+1]);
        else this.face(center,edge[i+1],edge[i]);
      }
    }
  }

  geometry() {
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(this.positions,3));
    g.setAttribute('uv',new THREE.Float32BufferAttribute(this.uv,2));
    g.setIndex(this.indices);
    g.computeVertexNormals();
    return g;
  }
}

export function courtMarkers(root:THREE.Group,offset:number,stone:THREE.Material,
  bronze:THREE.Material,crystal:THREE.Material) {
  const masonry=new Carving(), metal=new Carving(), jewel=new Carving();
  masonry.turn(16,[[.12,1.54],[.49,1.49],[.59,1.44],[.64,1.35],[.71,1.38],[1.03,1.02]]);
  // Eight vertical channels divide the shaft into paired dressed faces.
  masonry.turn(24,[[1.18,1.01],[1.37,.954],[5.34,.67],[5.53,.69]],0,.066);
  masonry.turn(16,[[5.70,.85],[5.97,1.07],[6.11,1.07],[6.24,.98]]);
  // The collars seat slightly over the joins to avoid coplanar end caps.
  metal.turn(16,[[1.026,1.055],[1.074,1.08],[1.185,1.043]]);
  metal.turn(16,[[5.525,.76],[5.65,.84],[5.704,.827]]);
  metal.turn(16,[[6.236,.92],[6.32,.83],[6.55,.48]]);
  metal.turn(8,[[1.935,.091],[2.11,.19],[4.69,.19],[4.865,.091]],-.77);

  // The lower point enters the socket. Half-facet turns vary the returning
  // light above and below the girdle. The smaller lancet sits in its bezel.
  jewel.turn(8,[[6.108,0],[6.64,.335,.5],[7.09,.524],[7.2,.56],
    [7.32,.521],[7.86,.32,.5],[8.292,0]]);
  jewel.turn(6,[[2.125,0],[2.32,.08],[3.4,.08,.5],[4.48,.08],[4.675,0]],-.94);

  const transform=new THREE.Matrix4();
  for(const [finish,shape,source] of [
    ['stone',masonry,stone],['bronze',metal,bronze],['crystal',jewel,crystal],
  ] as const) {
    const mesh=new THREE.InstancedMesh(shape.geometry(),markerPaint(finish,source),6);
    mesh.name='tide-marker-'+finish;
    mesh.castShadow=mesh.receiveShadow=true;
    for(let i=0;i<6;i++) {
      const a=offset+i*Math.PI/3;
      transform.makeRotationY(-a).setPosition(26.8*Math.cos(a),0,26.8*Math.sin(a));
      mesh.setMatrixAt(i,transform);
    }
    mesh.instanceMatrix.needsUpdate=true;
    mesh.computeBoundingSphere();
    root.add(mesh);
  }
}
