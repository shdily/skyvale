import { CASTLE, GATES, CASTLE_COVERS } from './highCastleLayout';
import { MARKET, SHOPS, STALLS, TOWN_COVERINGS, TOWN_BOUNDS } from './marketLayout';

// Clip precipitation below the actual coverings, leaving courtyards and
// open streets exposed. Group tests by district in both particle shaders.
export function settlementShelterShader() {
  const num=(n:number)=>n.toFixed(3);
  const pair=(a:number,b:number)=>`vec2(${num(a)},${num(b)})`;
  const roof=(x:number,z:number,w:number,d:number,height:number)=>
    `(p.y < ${num(height)} && all(lessThan(abs(q-${pair(x,z)}),${pair(w/2,d/2)})))`;
  const market=[
    ...TOWN_COVERINGS.map(s=>roof(s.x,s.z,s.w,s.d,MARKET.y+s.h)),
    ...SHOPS.map(s=>roof(s.x,s.z,s.w+.45,s.d+.7,MARKET.y+s.h)),
    ...STALLS.map(s=>roof(s.x,s.z,6.7,5.24,MARKET.y+3.55)),
    roof(43,0,4.2,14,MARKET.y+7.5),
    `(length(q-vec2(3.,22.))<6.76 && p.y<${num(MARKET.y+6)})`,
  ];
  const castle=[
    roof(0,-24,44,44,CASTLE.y+29),
    ...CASTLE_COVERS.map(s=>roof(s.x,s.z,s.w,s.d,CASTLE.y+s.h)),
    ...GATES.map(g=>roof(0,g.z,2*g.radius,g.depth,CASTLE.y+g.spring+g.rise)),
  ];
  return `
    bool underSettlement(vec3 p) {
      bool sheltered = false;
      vec2 q=p.xz-${pair(MARKET.x,MARKET.z)};
      if (all(greaterThan(q,${pair(TOWN_BOUNDS.minX,TOWN_BOUNDS.minZ)})) &&
          all(lessThan(q,${pair(TOWN_BOUNDS.maxX,TOWN_BOUNDS.maxZ)}))) {
        sheltered = ${market.join(' ||\n          ')};
      }
      q=p.xz-${pair(CASTLE.x,CASTLE.z)};
      if (!sheltered && abs(q.x)<141. && abs(q.y)<135.) {
        sheltered = ${castle.join(' ||\n          ')};
      }
      return sheltered;
    }
  `;
}
