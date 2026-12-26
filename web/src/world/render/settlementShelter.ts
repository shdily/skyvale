import { CASTLE, GATES } from './highCastleLayout';
import { MARKET, SHOPS, STALLS } from './marketLayout';

// Clip precipitation below the actual coverings, leaving courtyards and
// open streets exposed. Group tests by district in both particle shaders.
export function settlementShelterShader() {
  const num=(n:number)=>n.toFixed(3);
  const pair=(a:number,b:number)=>`vec2(${num(a)},${num(b)})`;
  const roof=(x:number,z:number,w:number,d:number,height:number)=>
    `if (p.y < ${num(height)} && all(lessThan(abs(q-${pair(x,z)}),${pair(w/2,d/2)}))) return true;`;
  const market=[
    ...SHOPS.map(s=>roof(s.x,s.z,s.w+.45,s.d+.7,MARKET.y+s.h)),
    ...STALLS.map(s=>roof(s.x,s.z,6.7,5.24,MARKET.y+3.55)),
    roof(43,0,4.2,14,MARKET.y+7.5),
    `if (length(q-vec2(3.,22.))<6.76 && p.y<${num(MARKET.y+6)}) return true;`,
  ];
  const castle=[
    roof(0,-24,44,44,CASTLE.y+29),
    ...GATES.map(g=>roof(0,g.z,2*g.radius,g.depth,CASTLE.y+g.spring+g.rise)),
  ];
  return `
    bool underSettlement(vec3 p) {
      vec2 q=p.xz-${pair(MARKET.x,MARKET.z)};
      if (all(lessThan(abs(q),${pair(MARKET.halfX,MARKET.halfZ)}))) {
        ${market.join('\n')}
      }
      q=p.xz-${pair(CASTLE.x,CASTLE.z)};
      if (abs(q.x)<24. && abs(q.y)<52.) {
        ${castle.join('\n')}
      }
      return false;
    }
  `;
}
