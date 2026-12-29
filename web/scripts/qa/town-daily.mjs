// Node 24. Run with node --single-threaded scripts/qa/town-daily.mjs.
// Exercise real commission, race and UTC+8 day rules. Only JSON in memory.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';

const src = new URL('../../src/', import.meta.url);
const hooks = registerHooks({
  resolve(id, context, next) {
    if (id.startsWith('@/')) id = new URL(id.slice(2),src).href;
    if (id.startsWith('.') && context.parentURL?.startsWith(src.href)) id = new URL(id,context.parentURL).href;
    if (!id.startsWith(src.href)) return next(id,context);
    if (id.endsWith('.json')) return {...next(id,context),importAttributes:{type:'json'}};
    return next(id.endsWith('.ts')?id:id+'.ts',context);
  },
  load(url,context,next) {
    if(!url.startsWith(src.href) || !url.endsWith('.ts'))return next(url,context);
    const source=stripTypeScriptTypes(readFileSync(new URL(url),'utf8'),{mode:'transform',sourceUrl:url});
    return {format:'module',source,shortCircuit:true};
  },
});
try {
  const { ALL_SEALS, PAID_ONCE, readTownLife, completeCommission, dayPaid } = await import('../../src/world/rpg/townLife.ts');
  const { todayKey } = await import('../../src/world/state/dailyQuests.ts');
  const { CITY_STOPS, COURSE_SECONDS } = await import('../../src/world/graph/cityGuide.ts');
  const { TownRun } = await import('../../src/world/rpg/townRun.ts');
  const record = {wins:1,catchCount:1};
  const fresh = () => readTownLife({sightings:['mist-fox','fluff-sparrow']});
  const reload = book => {
    const saved = readTownLife(JSON.parse(JSON.stringify(book)));
    assert.deepEqual(saved,book,'date receipts must survive a save round trip');
    return saved;
  };
  const claim = (book,job,day,score=9) => completeCommission(book,{job,score},day,record);
  const utc8 = instant => todayKey(Date.parse(instant));
  const daily = ALL_SEALS.filter(job=>!PAID_ONCE.has(job));
  assert.equal(daily.length,6);
  function journey(days,expected) {
    let book=fresh(),cores=0,xp=0;
    const awards=[];
    const paid=new Set();
    for (const day of days) {
      let n=0;
      for (const job of ALL_SEALS) {
        const key=PAID_ONCE.has(job)?job:job+'@'+day;
        assert.equal(dayPaid(book,job,day),paid.has(key),'manual disagrees with settlement '+key);
        const result=claim(book,job,day);
        assert.equal(!!result.reward,!paid.has(key),key);
        if(result.reward) {
          n++;
          cores+=result.reward.cores;
          xp+=result.reward.xp;
          paid.add(key);
        }
        assert(dayPaid(book,job,day));
        assert.equal(claim(book,job,day).reward,undefined,'duplicate tap '+key);
      }
      book=reload(book);
      awards.push(n);
    }
    assert.deepEqual(awards,expected);
    const extra=new Set(days).size-1;
    assert.deepEqual([Object.keys(book.seals).length,book.tickets,cores,xp],[12,41+6*extra,414+54*extra,820+90*extra]);
    assert.deepEqual([book.pears,book.tarts,book.ribbons],[3+3*extra,1+3*extra,1+2*extra]);
    return {awards,tickets:book.tickets,cores,xp};
  }

  const a='2026-12-28',b='2026-12-29';
  const rollback=journey([a,b,a,b],[12,6,0,0]);
  const yearEnd=utc8('2026-12-31T15:59:59.999Z');
  const newYear=utc8('2026-12-31T16:00:00.000Z');
  assert.deepEqual([yearEnd,newYear],['2026-12-31','2027-01-01']);
  for(const stamp of ['2027-01-01T00:00:00+08:00','2026-12-31T11:00:00-05:00','2027-01-01T06:00:00+14:00'])
    assert.equal(utc8(stamp),newYear);
  const year=journey([yearEnd,newYear,yearEnd,newYear],[12,6,0,0]);
  const leap=['2028-02-28','2028-02-29','2028-03-01'];
  const month=journey([...leap,...leap.slice().reverse()],[12,6,6,0,0,0]);

  // Old saves hold only a single date. Preserve that payout without locking
  // unrelated dates for years after clock correction or a time-zone change.
  for (const future of [b,'2099-01-01']) {
    let book=readTownLife({seals:{orchard:true},paid:{orchard:future}});
    for (const [day,reward] of [[a,true],[future,false],[a,false],['2026-12-30',true],[future,false]]) {
      assert.equal(!!claim(book,'orchard',day).reward,reward,day);
      book=reload(book);
    }
    assert.deepEqual([book.tickets,book.pears],[2,10]);
  }
  // Non-consecutive old dates must keep their individual bits, including day 31.
  let sparse=fresh();
  for (const d of ['01','31','12','02']) {
    assert.ok(claim(sparse,'orchard','2026-01-'+d).reward);
    sparse=reload(sparse);
  }
  for (const d of ['01','31','12','02']) {
    const day='2026-01-'+d;
    assert.equal(claim(sparse,'orchard',day,10).reward,undefined);
    assert.ok(!dayPaid(sparse,'loom',day),'one job consumed another allowance');
  }
  assert.deepEqual([sparse.pears,sparse.tickets,sparse.best.orchard],[20,6,10]);
  assert.ok(claim(sparse,'loom','2026-01-12').reward);
  const empty=fresh();
  assert.equal(claim(empty,'oven',a).ok,false);
  assert.equal(claim(empty,'orchard',a,5).ok,false);
  assert.deepEqual(empty,fresh(),'failed attempts must not reserve the day');
  for (const day of ['','2026-02-29','2100-02-29','2026-04-31','2026-00-10','2026-03-00','2026-12-32']) {
    assert.equal(claim(empty,'orchard',day).ok,false);
    assert.equal(readTownLife({seals:{orchard:true},paid:{orchard:day}}).paid.orchard,undefined);
  }
  assert.deepEqual(empty,fresh());
  const corrupt=readTownLife({seals:{orchard:true,nursery:true},
    pastPaid:{orchard:{'2026-13':1,'2026-02':2**28,'2026-12':-1,bad:'31'},loom:{'2026-12':1},nursery:{'2026-12':1}}});
  assert.equal(corrupt.pastPaid,undefined);

  const races={};
  for (const [job,seconds] of Object.entries(COURSE_SECONDS)) {
    const start=CITY_STOPS[job],timer=new TownRun(job,start);
    assert.equal(timer.advance(0,start,true),undefined);
    assert.equal(timer.seconds,seconds);
    const expiry=timer.advance(seconds,start,true);
    assert(expiry.message && !expiry.score,'timeout must not yield a score');
    assert.equal(timer.advance(0,start,true),undefined);
    const book=fresh();
    assert.equal(claim(book,job,a,0).ok,false);
    assert.equal(claim(book,job,a,seconds*1000+1).ok,false);
    assert.deepEqual(book,fresh(),'invalid time created a receipt');
    // TownRun rejects elapsed >= limit before rounding. A valid final frame
    // 0.25 ms before the limit can still round to precisely limit * 1000.
    const race=new TownRun(job,start);
    let p={x:start.x,z:start.z},elapsed=0,score;
    for (const gate of race.gates) {
      while (Math.hypot(gate.x-p.x,gate.z-p.z)>2.45) {
        const dx=gate.x-p.x,dz=gate.z-p.z,d=Math.hypot(dx,dz),dt=1/32;
        if(gate===race.gates.at(-1) && d<=2.45+.7) {
          const wait=seconds-elapsed-dt-.00025;
          assert(wait>0);
          race.advance(wait,p,true);
        }
        p={x:p.x+.7*dx/d,z:p.z+.7*dz/d};
        const status=race.advance(dt,p,true);
        assert(!status?.message,'route aborted');
        elapsed+=dt;
        score=status?.score;
      }
    }
    assert.equal(score,seconds*1000);
    assert.ok(claim(book,job,a,score).reward);
    assert.ok(claim(book,job,b,score-1).reward);
    const replay=claim(reload(book),job,a,score-2);
    assert.ok(replay.ok && !replay.reward,'practice after rollback paid twice');
    races[job]=score;
  }
  console.log(JSON.stringify({ok:true,rollback,year,month,races}));
} finally {
  hooks.deregister();
}
