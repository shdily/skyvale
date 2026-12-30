// Shared CPU evidence for harbor-assembly and harbor-ranges. A terrain
// packet drives horizon culling. It never selects a landmark revision.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {replayDenseDeck} from './harbor-beams.mjs';

// Each row is runtime, compact, review. The original and bevelled rows
// have the same non-arch bytes. Grading seats the volcanic sheet. Only the
// two non-compact decks have straight stock, so no compact alias is valid.
const modes=['runtime','compact','review'];
const totals={
  original:[
    'd9d02fc17ac5ecbd11cddc9bee97651f045563d0941273333bc9d4f57c2f1775',
    'd1d2b82c331ad6d58a7d88e4dafdc60a796f43f25ed79ac74a88168648b7a620',
    '131e1c68f2a105e09fa278364d4cc4259e0a697df620966147ce6081a2796276',
  ],
  bevelled:[
    '36b206398efeb14ee11c28627ad1da3a7015c0622022261b1e00dbe307f9e417',
    'c3b0e8882adfe074e7e128a4f0f4b6bc32c85b44df7097307c7f37081312cdfa',
    '0fa7aaf08e7bc9176da3909dcace18398d6f7b25a9bab20f1519c9b449d35e60',
  ],
  graded:[
    '81d023b7cdc2100a96f52218182fd7ac4cf081a7a0e85180bcc1af2f6df030c2',
    '18c26820871d13c2e06ad8b09c397318ded1672d550d17c9ec8e96b41053a89c',
    '3cadaa3f82e4779f00cc9aae9e2d7856c31904151c1e93f1b5370796d96c71bd',
  ],
  straight:[
    'b9492ee258272d0cc57439121bbf0854f293f305cd8073d0e920dc0cdf573cce',
    null,
    '3bada765941cc902b7d7297bc1d458a82a1596873bdbc2945cab4561917ed03d',
  ],
};
const fixed=[
  'a9b182179149888e0a08373e1eaf96eb169e83ca52e4418a4c7934ba5f595591',
  '9674a3477fdf643eef7f7d99e89f77c5fe1d3cce4032e31004dd1e15a2c6deba',
  '1383335b3b8c9ec60114af7e314216e2b8d0ecc6327825b2d201c8ee2407037e',
];
const fixedGraded=[
  '1ad8ae8deef7c4aec85fd31c95838a2e82960196e50c264a3cfa84dadc4bf23c',
  '53bd7b14e11eb98146fe06ccc6d61b9e9bc02ffd27fdb48f921f5021ea90663d',
  'b3f6109048b605eb98b20e17e73690fcd0f047a964b0ef727fef684263926ad2',
];
const fixedStraight=[
  '05597f5ae3e3b3bcc549ce6b9a5f6d54b282bc4c2c9c7486f0f29982f5c1bc03',
  null,
  '378cfef9ec49c59dfdb3263f0be26ba0712ad0ec1a05896dfb86c229e737c80b',
];

// Three sector batches follow the independent gate. Before bevelling each
// wedge used 36 non-shared vertices. The gate alone had no index buffer.
const blocks=[13,120,150,135];
function topology(cuts,graded){
  const bevelled=cuts[0]?.[2]===1092;
  assert.deepEqual(cuts,blocks.map((n,i)=>[
    i?'landmark-voussoir':'round-voussoir-arch',
    n*(bevelled?40:36),bevelled?n*84:i?n*36:0,
  ]),'unexpected arch sequence or mixed stone topology');
  assert.ok(!graded||bevelled,'graded court with historical arch topology');
  return graded?'graded':bevelled?'bevelled':'original';
}

function digest(stage,audit=false,reference){
  const hash=createHash('sha256');
  const rest=audit?createHash('sha256'):null;
  const stone=audit?createHash('sha256'):null;
  const cuts=[];
  stage.group.traverse(o=>{
    const g=reference?.get(o)??o.geometry;
    const metadata=JSON.stringify([o.type,o.name,o.children.length,o.visible,o.castShadow,o.receiveShadow,
      o.matrixWorld.elements,g?.drawRange,o.count,o.material?.customProgramCacheKey()]);
    hash.update(metadata);
    rest?.update(metadata);
    const arch=o.name==='round-voussoir-arch'||o.name==='landmark-voussoir';
    if(arch&&audit)cuts.push([o.name,g.attributes.position.count,g.index?.count??0]);
    if(g)for(const a of [g.index,...Object.values(g.attributes),o.instanceMatrix,o.instanceColor]){
      if(!a)continue;
      hash.update(a.array);
      (arch?stone:rest)?.update(a.array);
    }
  });
  return {signature:hash.digest('hex'),rest:rest?.digest('hex'),stone:stone?.digest('hex'),cuts};
}
export const bytesOfStage=stage=>digest(stage).signature;

function verifyDigest(record,revision,i){
  const other=revision==='straight'?fixedStraight:revision==='graded'?fixedGraded:fixed;
  assert.equal(record.rest,other[i],'non-arch landmark data');
  assert.equal(record.stone,revision==='original'?
    'e1172d4f81fc36b3a47d0c3226368eeb625f72048afbc50ca34e3187bfec6201':
    'd9930d41488e4420661fdb1ce41051d066113f3f445c2ef8e4664d421a7014de',
    'unexpected voussoir buffers');
  assert.equal(record.signature,totals[revision][i],'combined landmark stage');
}

// Reference K43 directly, using the pre-court mountain profile on the same
// grid. Replaying its geometry must recover the full earlier scene, including
// draws and material state. The live mesh is never swapped or mutated.
async function checkCourt(stage,load,i,onReference,deck){
  const {createMountainRidge}=await load('mountainRidge');
  const {sampleContinentHeight}=await load('macroTerrain');
  const {clipRidge}=await load('harborRanges');
  const compact=i===1;
  const surfaces=stage.sectors[2].group.children.filter(o=>o.geometry?.type==='PlaneGeometry');
  assert.equal(surfaces.length,1);
  const [mesh]=surfaces;
  const before=createMountainRidge([
    [416,-124,24,34],[448,-148,28,42],[488,-142,26,38],
    [522,-126,24,34],[468,-166,32,46],
  ],sampleContinentHeight,compact);
  try{
    for(const step of clipRidge(before))assert.equal(step,undefined);
    const a=before.geometry,b=mesh.geometry;
    assert.deepEqual(a.index.array,b.index.array);
    assert.deepEqual(Object.keys(a.attributes),Object.keys(b.attributes));
    for(const key of ['tint','uv','kind'])assert.deepEqual(a.attributes[key].array,b.attributes[key].array);
    const p=a.attributes.position,q=b.attributes.position;
    assert.equal(p.count,compact?1320:9558);
    assert.equal(q.count,p.count);
    const moved=new Set(),neighbours=new Set();
    for(let k=0;k<p.count;k++){
      const x=p.getX(k),z=p.getZ(k),y=p.getY(k),h=q.getY(k);
      assert.equal(q.getX(k),x);
      assert.equal(q.getZ(k),z);
      // Frozen storm court footprint. Seven metres of falloff outside.
      const dx=Math.max(0,442-x,x-494),dz=Math.max(0,-118.7-z,z+91.5);
      const t=Math.min(1,(dx*dx+dz*dz)/49);
      const excess=Math.max(0,y-19.55);
      const expected=y-(1-t*t*(3-2*t))*excess*excess/(excess+.22);
      assert.ok(Math.abs(h-expected)<1e-5,'court grade departed from the historical profile');
      if(h===y)continue;
      assert.ok(t<1&&h<y&&excess>0,'volcanic sheet changed outside the court');
      moved.add(k);
    }
    assert.equal(moved.size,compact?20:132);
    const ids=a.index.array;
    for(let k=0;k<ids.length;k+=3){
      if(!moved.has(ids[k])&&!moved.has(ids[k+1])&&!moved.has(ids[k+2]))continue;
      for(let j=0;j<3;j++)neighbours.add(ids[k+j]);
    }
    let normals=0;
    const na=a.attributes.normal.array,nb=b.attributes.normal.array;
    for(let k=0;k<na.length;k+=3){
      if(na[k]===nb[k]&&na[k+1]===nb[k+1]&&na[k+2]===nb[k+2])continue;
      assert.ok(neighbours.has(k/3),'normal changed outside the graded triangles');
      normals++;
    }
    assert.equal(normals,compact?48:198);
    const reference=new Map(deck);
    reference.set(mesh,a);
    verifyDigest(digest(stage,true,reference),'bevelled',i);
    onReference?.(reference,'bevelled');
    console.log('replayed pre-grade landmarks',modes[i],{heights:moved.size,normals});
  }finally{
    before.geometry.dispose();
    before.material.dispose();
  }
}

export async function inspectStone(stage,mode,load,onReference){
  const i=modes.indexOf(mode);
  assert.ok(i>=0);
  stage.group.updateMatrixWorld(true);
  const record=digest(stage,true);
  const graded=typeof stage.ridgeHeightAt==='function';
  const stone=topology(record.cuts,graded);
  const request=process.argv.find(s=>s.startsWith('--expect-landmarks='));
  if(request)assert.equal(stone,request.split('=')[1],'wrong landmark revision');
  const revision=graded&&mode!=='compact'?'straight':stone;
  verifyDigest(record,revision,i);

  // Negative controls on independent copies. No topology, material or
  // historical checksum mismatch can silently fall back to another row.
  const mixed=record.cuts.map(row=>row.slice());
  mixed[2][1]^=1;
  assert.throws(()=>topology(mixed,graded),/mixed stone topology/);
  assert.throws(()=>verifyDigest({...record,rest:''},revision,i),/non-arch landmark data/);
  assert.throws(()=>verifyDigest({...record,stone:''},revision,i),/voussoir buffers/);
  assert.throws(()=>verifyDigest({...record,signature:''},revision,i),/combined landmark stage/);
  const count=blocks.reduce((sum,n)=>sum+n,0);
  let vertices=count*4,triangles=count*16;
  if(revision==='straight'){
    // Galleons also carry deck material. The fixed pier is a direct child.
    const deck=stage.sectors[0].group.children.find(o=>o.name==='landmark-harborDeck');
    const before=await replayDenseDeck(load,deck.material);
    try{
      const reference=new Map([[deck,before]]);
      const historical=digest(stage,true,reference);
      verifyDigest(historical,'graded',i);
      assert.throws(()=>verifyDigest(record,'graded',i),/non-arch landmark data/);
      assert.throws(()=>verifyDigest(historical,'straight',i),/non-arch landmark data/);
      onReference?.(reference,'graded');
      vertices-=before.attributes.position.count-deck.geometry.attributes.position.count;
      triangles-=(before.index.count-deck.geometry.index.count)/3;
      await checkCourt(stage,load,i,onReference,reference);
    }finally{before.dispose();}
  }else if(graded)await checkCourt(stage,load,i,onReference);
  console.log('verified landmarks',mode,revision,record.signature);
  return {revision,signature:record.signature,vertices,triangles};
}
