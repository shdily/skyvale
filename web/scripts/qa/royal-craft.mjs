// From web/: node --single-threaded scripts/qa/royal-craft.mjs
// This only bakes CPU geometry and intersects the resulting triangles.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';

const src = new URL('../../src/', import.meta.url);
const hooks = registerHooks({
  resolve(id, ctx, next) {
    if (id.startsWith('@/')) id = new URL(id.slice(2),src).href;
    if (id.startsWith('.') && ctx.parentURL?.startsWith(src.href)) id = new URL(id,ctx.parentURL).href;
    if (!id.startsWith(src.href)) return next(id,ctx);
    if (!/\.(ts|json)$/.test(id)) id += '.ts';
    return {url:id,format:'module',importAttributes:{},shortCircuit:true};
  },
  load(url, ctx, next) {
    if (!url.startsWith(src.href)) return next(url,ctx);
    const text = readFileSync(new URL(url),'utf8');
    const source = url.endsWith('.json') ? 'export default '+text
      : stripTypeScriptTypes(text,{mode:'transform',sourceUrl:url});
    return {source,format:'module',shortCircuit:true};
  },
});

const material = new MeshBasicMaterial({side:DoubleSide});
try {
  const { Craft, LAMP, TILE } = await import('../../src/world/render/marketCraft.ts');
  const { HOUSES, BOTH, facing } = await import('../../src/world/render/royalParcels.ts');
  const { royalClearance } = await import('../../src/world/render/royalClearance.ts');
  const { buildResidence, streets } = await import('../../src/world/render/royalHouses.ts');
  const { residence } = await import('../../src/world/render/royalJoinery.ts');
  const n = HOUSES.length;
  assert.equal(n,23);
  const styles = {};
  let gap = Infinity;
  for (const [i,m] of HOUSES.entries()) {
    styles[m.style] = (styles[m.style]??0)+1;
    for (const other of HOUSES.slice(i+1)) {
      const dx = Math.abs(m.x-other.x)-(m.w+other.w)/2-.82;
      const dz = Math.abs(m.z-other.z)-(m.d+other.d)/2-.87;
      gap = Math.min(gap,Math.hypot(Math.max(0,dx),Math.max(0,dz)));
    }
  }
  assert.deepEqual(styles,{baron:5,inn:5,attic:5,guild:5,forge:3});
  assert.ok(gap>1.6);
  assert.equal(royalClearance(33.75,60,.4,false),-Infinity,'south promenade alley');
  const a=new Vector3(),b=new Vector3(),c=new Vector3();
  const ray=new Raycaster();
  for (const compact of [true,false]) {
    const ward=()=>({body:new Craft(compact),detail:new Craft(compact),compact});
    const faces={},colours=new Set();
    let vertices=0,rays=0,triangles=0,windows=0;
    for (const [i,m] of HOUSES.entries()) {
      const {x,z,w,d,h,rise}=m,sign=facing(m),id=m.style+' '+i;
      const part=ward();
      colours.add(residence(m).glaze);
      buildResidence(part,m,i);
      const meshes = [part.body,part.detail].map(batch=>new Mesh(batch.finish(),material));
      for (const {geometry:g} of meshes) {
        const {position,normal} = g.attributes;
        vertices += position.count;
        triangles += g.index.count/3;
        faces[m.style] = (faces[m.style]??0)+g.index.count/3;
        for (let j=0;j<position.count;j++) {
          const X=position.getX(j),Y=position.getY(j),Z=position.getZ(j);
          const u=Math.abs(X-x),v=Math.abs(Z-z);
          const wall=u<=w/2+.41 && v<=d/2+.435 && Y<=h+.9;
          const roof=u<=w/2+1.075 && v<=d/2+1.09 && Y>=h-.77 && Y<=h+rise+2.4;
          const porch=u<=w*.305 && Math.abs((Z-z)*sign-d/2)<=1.88 && Y>=3.29 && Y<=5.1;
          if (!(wall||roof||porch) || royalClearance(X,Z,0,true)<Y)
            assert.fail(id+' outside existing walls, porch or roof '+[X,Y,Z]);
          assert.ok(Math.abs(a.fromBufferAttribute(normal,j).length()-1)<.011,id+' normal');
        }
        for (let j=0;j<g.index.count;j+=3) {
          a.fromBufferAttribute(position,g.index.getX(j));
          b.fromBufferAttribute(position,g.index.getX(j+1));
          c.fromBufferAttribute(position,g.index.getX(j+2));
          assert.ok(b.sub(a).cross(c.sub(a)).lengthSq()>1e-10,id+' degenerate face');
        }
      }
      function cast(X,Y,Z,dx,dy,dz,label) {
        ray.set(a.set(X,Y,Z),b.set(dx,dy,dz));
        const hit=ray.intersectObjects(meshes,false)[0];
        assert.ok(hit,id+' missing '+label);
        rays++;
        const pigment=hit.object.geometry.attributes.pigment.array;
        return {kind:pigment[4*hit.face.a+3],point:hit.point};
      }
      const front=z+sign*(d/2+3),tall=h>9.3;
      const upper=tall?h-4.27:h-3.59,y=upper+(tall?3.03:2.46)*.26;
      const leaf=m.style==='forge'?2.21:1.57;
      const jamb=Math.min(w*.288,leaf+1.54)+.14;
      const bow=(jamb+w/2-.69)*.5;
      const look=(u,v)=>cast(x+u,v,front,0,0,-sign,'front');
      function glass(hit,label) {
        assert.equal(hit.kind,LAMP,id+' '+label+' glass');
        windows++;
      }
      for (const s of BOTH) {
        glass(look(s*bow+.21,y),'front');
        if (tall) glass(look(s*bow+.21,1.98),'ground floor');
        assert.equal(look(s*(leaf+.49),3.837).kind,LAMP,id+' palace light');
        for (const v of BOTH) for (const Y of tall?[1.98,y]:[y]) {
          glass(cast(x+s*(w/2+2),Y,z+v*d*.245+.21,-s,0,0,'side'),'side');
        }
        for (const v of [.84,2.74]) {
          const pane=look(s*.78,v);
          assert.ok(Math.abs((pane.point.z-z)*sign-d/2-.231)<.002,id+' buried door leaf');
        }
      }
      if (tall) glass(look(.21,y),'balcony');
      for (const u of [-.29,0,.29]) for (const Y of tall?[1.98,y]:[y]) {
        glass(cast(x+u*w+.21,Y,z-sign*(d/2+2),0,0,sign,'rear'),'rear');
      }
      assert.equal(cast(x+w*.074,h+rise+4,z-sign*d*.385,0,-1,0,'back roof').kind,TILE,id+' roof');
      for (const mesh of meshes) mesh.geometry.dispose();
    }
    let streetTriangles=0;
    for (const side of BOTH) for (const north of [true,false]) {
      const district=ward();
      streets(district,side,north);
      for (const batch of [district.body,district.detail]) {
        const g=batch.finish();
        assert.ok(g.index.count>0);
        streetTriangles+=g.index.count/3;
        g.dispose();
      }
    }
    assert.equal(streetTriangles,triangles,'a house was omitted or emitted twice');
    assert.equal(colours.size,4);
    assert.equal(windows,327);
    console.log(JSON.stringify({ok:true,compact,houses:n,faces,triangles,vertices,rays,windows,gap:+gap.toFixed(2)}));
  }
} finally {
  material.dispose();
  hooks.deregister();
}
