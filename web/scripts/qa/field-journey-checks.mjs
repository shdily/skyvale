import assert from 'node:assert/strict';

// Public identities and independent rewards. Locations come from the running world.
export const harbor = [
  ['verge', '杉径旧匣', 6, 12, 'heal-low'],
  ['chart', '潮痕木箱', 6, 12, 'bell-resonance'],
  ['glyph', '牧风碑', 10, 20],
  ['silver', '麦芒银匣', 12, 24, 'bell-strong'],
  ['view', '风吹千穗', 5, 10],
  ['vault', '金浪尽头', 25, 48, 'skill-shard'],
].map(([key,name,cores,xp,item])=>({key,id:key+'-harbor',name,cores,xp,item}));
export const lane={x:-71,z:-13,yaw:Math.atan2(117,1),count:3,id:'harbor',cores:15,xp:30,item:'dust-exp'};
export const region={id:'harbor',cores:40,xp:60,item:'pattern-wind'};
// petIV.ts uses a percentile for each of the six stats. The obsolete
// 31-point scale could display a label such as 248/186 and truncate the dex.
const traits=['hp','atk','def','spa','spd','spe'];
export const aptitudeCap=traits.length*100;
export function aptitudeBadge(text) {
  const match=text?.normalize('NFKC').trim().match(/^[^\d+\/-]*(\d+)\s*\/\s*(\d+)$/);
  assert(match,'Missing aptitude sum and limit in '+JSON.stringify(text));
  const total=Number(match[1]),limit=Number(match[2]);
  assert(Number.isInteger(total) && total>=0 && total<=aptitudeCap,'Aptitude outside 0..600: '+text);
  assert.equal(limit,aptitudeCap,'Wrong aptitude limit in '+text);
  return total;
}

// Derive moves from the visible controls alone. Verify each intermediate board as well.
export function toggle(board,index) {
  assert.match(board,/^[01]{9}$/);
  assert(Number.isInteger(index) && index>=0 && index<9);
  return [...board].map((value,j)=>{
    const distance=Math.abs(index%3-j%3)+Math.abs(Math.floor(index/3)-Math.floor(j/3));
    return distance<=1 ? (value==='1'?'0':'1') : value;
  }).join('');
}
export const lit='111111111';
export function solve(board) {
  // Choose the three top buttons, then chase every unlit cell down one row.
  for (let top=0;top<8;top++) {
    const moves=[];
    let state=board;
    for (let i=0;i<9;i++) {
      if (i<3 ? top&(1<<i) : state[i-3]==='0') {
        moves.push(i);
        state=toggle(state,i);
      }
    }
    if (state===lit) return moves;
  }
  throw Error('No solution for visible rune state '+board);
}

export function checkRings(rows) {
  assert.equal(rows.length,lane.count,'Missing or extra ring pass');
  for (const [i,row] of rows.entries()) {
    assert(row.gliding && !row.landing && row.pathId===lane.id,'Pass outside harbor flight');
    assert.equal(row.total,lane.count);
    assert.equal(row.index,i,'Ring skipped or out of order');
    assert(Number.isSafeInteger(row.flight) && row.flight>0 && row.flight===rows[0].flight);
    assert(Number.isSafeInteger(row.serial) && row.serial>0 && row.serial===rows[0].serial+i);
    // Independent geometric cross-check at the first observed frame of the pass.
    const dx=-Math.sin(lane.yaw),dz=-Math.cos(lane.yaw),x=row.x-lane.x,z=row.z-lane.z;
    const plane=(Math.hypot(117,1)-10)*(i+1)/lane.count;
    assert(Math.abs(dx*x+dz*z-plane)<5,'Pass sampled far from its ring');
    assert(Math.hypot(x*dz-z*dx,row.y+1.4-14.1)<4.65,'Pass outside the ring');
  }
}
export function checkReward(before,after,kind,entry) {
  assert(after.revision>before.revision,'No new save revision');
  const expected=structuredClone(before.treasure);
  assert.equal(expected[kind][entry.id],undefined,'Receipt already paid');
  expected[kind][entry.id]=true;
  assert.deepEqual(after.treasure,expected,'Unexpected change in treasure receipts');
  const gain={cores:after.cores-before.cores,xp:after.xp-before.xp};
  // Daily and level rewards may add currency. Each treasure item is paid exactly once.
  assert(gain.cores>=entry.cores && gain.xp===entry.xp,'Wrong reward '+JSON.stringify(gain));
  if (entry.item) {
    gain.item=entry.item;
    assert.equal((after.inventory[entry.item]??0)-(before.inventory[entry.item]??0),1,entry.item);
  }
  return gain;
}
export function checkCaught(before,after,individual) {
  const added=after.pets.filter(p=>!before.pets.some(q=>q.uid===p.uid));
  assert.equal(after.pets.length,before.pets.length+1,'Capture must add exactly one pet');
  assert.equal(added.length,1);
  const pet=added[0];
  assert(pet.uid && pet.skills && pet.source==='wild','Missing wild instance or skill registration');
  assert.equal(pet.speciesId,individual.species);
  assert.equal(pet.level,individual.level);
  assert.deepEqual(Object.keys(pet.ivs).sort(),[...traits].sort(),'Expected the six aptitude traits');
  for(const key of traits) {
    const value=pet.ivs[key];
    assert(Number.isInteger(value) && value>=0 && value<=100,'Invalid '+key+' aptitude');
  }
  assert.equal(traits.reduce((sum,key)=>sum+pet.ivs[key],0),pet.ivTotal);
  assert.equal(pet.ivTotal,individual.ivTotal);
  const priorBest=Math.max(0,...before.pets.filter(p=>p.speciesId===pet.speciesId).map(p=>p.bestIvTotal));
  assert.equal(pet.bestIvTotal,Math.max(priorBest,pet.ivTotal),'Dex truncated the registered aptitude');
  assert.equal(pet.captures,(before.captures[pet.speciesId]??0)+1,'Dex count did not advance');
  assert.equal(pet.caught,true);
  assert(after.revision>before.revision);
  return pet;
}
export function checkReload(before,after) {
  for (const field of ['treasure','pets','captures','inventory','cores','xp','weather']) {
    assert.deepEqual(after[field],before[field],'Reload changed '+field);
  }
  assert(after.revision>=before.revision,'Reload rolled back the save');
}
