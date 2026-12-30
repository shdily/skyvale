import { BufferGeometry, Float32BufferAttribute } from 'three';

type Point = readonly [number, number, number];

// Front elevation in metres, relative to the existing paper pane. +Z faces
// the garden. Keep each timber's grain axes when the camp merges the pieces.
function timber() {
  const p:number[] = [], color:number[] = [], uv:number[] = [];
  const corner = (point:Point, tone:Point) => {
    p.push(...point);
    uv.push(point[0]+.5, point[1]+.54);
    color.push(...tone);
  };
  return {
    strip(a:Point, b:Point, c:Point, d:Point, low:Point, high:Point) {
      corner(a,low); corner(b,low); corner(c,high);
      corner(a,low); corner(c,high); corner(d,high);
    },
    facet(a:Point, b:Point, tip:Point) {
      corner(a,[1.4,.88,.48]); corner(b,[1.4,.88,.48]); corner(tip,[2.95,2.67,1.46]);
    },
    finish() {
      const g = new BufferGeometry();
      g.setAttribute('position',new Float32BufferAttribute(p,3));
      g.setAttribute('uv',new Float32BufferAttribute(uv,2));
      g.setAttribute('color',new Float32BufferAttribute(color,3));
      g.computeVertexNormals();
      return g;
    },
  };
}

// The nursery's two front lights use the same 36 triangles as the old
// backing and crossed boxes. The wall closes the back. The paper remains
// at z=.2075 and closes the aperture, including both clipped shoulders.
export function nurseryWindow() {
  const frame=timber(), post=timber(), rail=timber();
  function ring(x:number, bottom:number, shoulder:number, crown:number, top:number, z:number): Point[] {
    return [[-x,bottom,z],[x,bottom,z],[x,shoulder,z],[crown,top,z],[-crown,top,z],[-x,shoulder,z]];
  }
  const foot=ring(.490,-.54,.319,.296,.50,-.012);
  const rim=ring(.448,-.49,.290,.275,.46,.286);
  const seat=ring(.322,-.366,.218,.178,.361,.2075);
  for (let i=0;i<6;i++) {
    const j=(i+1)%6;
    frame.strip(foot[i],foot[j],rim[j],rim[i],[.42,.32,.31],[.99,.80,.62]);
    frame.strip(rim[i],rim[j],seat[j],seat[i],[1.65,1.43,1.12],[.58,.46,.42]);
  }

  // The two ridges terminate inside the sloping reveal. Their buried
  // ends and backs pay for the four facets of the diamond-shaped peg.
  function bar(piece:ReturnType<typeof timber>, upright:boolean, half:number, width:number, ridge:number) {
    const at = (s:number,t:number):Point =>
      [upright?-t*width:s*half, upright?s*half:t*width, t===0?ridge:.204];
    const dark:Point=[.61,.47,.38], light:Point=[1.49,1.31,1.03];
    piece.strip(at(-1,-1),at(1,-1),at(1,0),at(-1,0),dark,light);
    piece.strip(at(-1,0),at(1,0),at(1,1),at(-1,1),light,dark);
  }
  bar(post,true,.440,.048,.245);
  bar(rail,false,.414,.038,.255);
  const peg:Point[]=[[0,-.136,.205],[.116,0,.205],[0,.136,.205],[-.116,0,.205]];
  for (let i=0;i<4;i++) rail.facet(peg[i],peg[(i+1)%4],[0,0,.320]);
  return [frame.finish(),post.finish(),rail.finish()];
}
