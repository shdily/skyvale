// Node 24: node --single-threaded scripts/qa/daily-quests.mjs
// Real quest selection, completion and JSON save migration. No persistent storage.
import assert from 'node:assert/strict';
import {
  advanceDaily, dailyQuestById, dailyQuestOverview, emptyDaily,
  normalizeDaily, pickDailyQuests, todayKey,
} from '../../src/world/state/dailyQuests.ts';

const battle='dq-battle-1', streak='dq-battle-2', feed='dq-feed-1', ruin='dq-knowledge-1';
const first='2026-12-01', second='2026-12-04';
const reload=(state,day=state.day)=>normalizeDaily(JSON.parse(JSON.stringify(state)),day);
const prize=result=>result.completed.reduce((sum,q)=>sum+q.reward,0);
const board=(day,quests)=>({day,quests,counts:{},claimed:{}});
const originalKeys=['claimed','counts','day','quests'];
for (const day of [first,second]) assert(pickDailyQuests(day).includes(feed));

const duplicate=board(first,[battle,battle,battle]);
const frozen=structuredClone(duplicate);
const win=advanceDaily(duplicate,'battle');
assert.deepEqual(duplicate,frozen,'settlement mutated the original save');
assert.deepEqual(win.completed.map(q=>q.id),[battle]);
assert.equal(prize(win),8);
assert.equal(prize(advanceDaily(reload(duplicate),'battle')),8);
assert.equal(prize(advanceDaily(reload(win.state),'battle')),0);
assert.equal(new Set(win.state.quests).size,win.state.quests.length);
assert.equal(dailyQuestOverview(duplicate).length,1);
assert.deepEqual(Object.keys(win.state).sort(),originalKeys,'one day should not need an archive');

// A partial or unrecognised list must not erase a known claim during the redraw.
for (const quests of [undefined,[],['removed'],[battle,streak],[battle,streak,battle],['removed',42,battle]]) {
  const partial={...board(first,quests),counts:{feed:1,knowledge:9},claimed:{[feed]:true,[ruin]:true,removed:true}};
  const fixed=reload(partial);
  assert.deepEqual(fixed.claimed,{[feed]:true,[ruin]:true});
  assert.equal(fixed.counts.knowledge,9);
  assert.equal(fixed.counts.ruin,1);
  assert(fixed.quests.length>=3 && fixed.quests.length<=5 && new Set(fixed.quests).size===fixed.quests.length);
  assert(fixed.quests.includes(feed) && fixed.quests.includes(ruin));
  assert.equal(prize(advanceDaily(fixed,'feed')),0);
  assert.equal(prize(advanceDaily(fixed,'ruin')),0);
  assert.deepEqual(reload(fixed),fixed);
}

const stable=board(first,[streak,battle,ruin]);
assert.deepEqual(reload(stable),stable,'legal custom board changed');
for (const n of [3,4,5]) {
  const normal=emptyDaily(first,n);
  assert.deepEqual(reload(normal),normal);
  assert.deepEqual(reload({...normal,quests:[...normal.quests,...normal.quests]}),normal);
}
const two=advanceDaily(stable,'battle',2);
assert.equal(prize(two),22,'distinct quests sharing an event should both complete');
assert.equal(prize(advanceDaily(reload(two.state),'battle')),0);
assert.equal(prize(advanceDaily(stable,'battle',0)),0);
const exhausted={...stable,claimed:{[feed]:true}};
assert(reload(exhausted).claimed[feed],'receipt lost because its old quest was absent');
assert.deepEqual(reload(exhausted).quests,stable.quests);
assert.deepEqual(reload(emptyDaily(first),second),emptyDaily(second),'empty days created an archive');

// Switch UTC+8 dates via real reloads. Neither direction may pay a previously claimed event.
let rolling=emptyDaily(first);
const feedAwards=[];
for(const day of [first,second,first,second]) {
  const step=advanceDaily(reload(rolling,day),'feed');
  feedAwards.push(prize(step));
  rolling=reload(step.state);
  assert.deepEqual(rolling.quests,pickDailyQuests(day));
  assert(rolling.claimed[feed]);
}
assert.deepEqual(feedAwards,[8,8,0,0]);
const future={...board('2099-01-01',[battle,feed,ruin]),counts:{feed:1},claimed:{[feed]:true}};
const corrected=advanceDaily(reload(future,first),'feed');
assert.equal(prize(corrected),8,'a future receipt locked an unrelated day');
assert.equal(prize(advanceDaily(reload(corrected.state,future.day),'feed')),0);

const dates=[
  todayKey(Date.parse('2026-12-31T15:59:59.999Z')),
  todayKey(Date.parse('2026-12-31T16:00:00Z')),
  todayKey(Date.parse('2028-02-29T00:00:00+08:00')),
  todayKey(Date.parse('2028-02-29T16:00:00Z')),
];
assert.deepEqual(dates,['2026-12-31','2027-01-01','2028-02-29','2028-03-01']);
let book=emptyDaily(dates[0]);
const totals=[];
for(const [index,day] of [...dates,...dates.slice().reverse()].entries()) {
  book=reload(book,day);
  const offered=pickDailyQuests(day);
  assert.deepEqual(book.quests,offered);
  const expected=index<dates.length?offered.reduce((n,id)=>n+dailyQuestById(id).reward,0):0;
  let total=0;
  for(const kind of ['capture','train','battle','feed','ruin']) {
    const result=advanceDaily(book,kind,2);
    total+=prize(result);
    book=reload(result.state);
  }
  assert.equal(total,expected,'wrong payout on '+day);
  assert(dailyQuestOverview(book).every(q=>q.done && q.current===q.target));
  if(index===0) assert.deepEqual(Object.keys(book).sort(),originalKeys);
  totals.push(total);
}

// Thirty-one fully paid days use one positive mask for this quest. Incomplete
// counters, whole boards and active-day receipts stay out of the archive.
let month;
for(let d=1;d<=31;d++) {
  const day='2026-01-'+String(d).padStart(2,'0');
  const next=month?reload(month,day):emptyDaily(day);
  next.quests=[battle,feed,ruin];
  month=advanceDaily(next,'feed').state;
}
const after=reload(month,'2026-02-01');
assert.deepEqual(after.counts,{});
assert.deepEqual(after.claimed,{});
assert.deepEqual(after.pastPaid,{[feed]:{'2026-01':0x7fffffff}});
for(const d of ['01','15','31']) {
  const old=reload(after,'2026-01-'+d);
  assert.equal(prize(advanceDaily(old,'feed')),0);
}
assert.equal(prize(advanceDaily(reload(after,'2025-01-31'),'feed')),
  pickDailyQuests('2025-01-31').includes(feed)?8:0);
console.log(JSON.stringify({ok:true,duplicateBattle:prize(win),feedAwards,dates,totals,
  sameDayKeys:originalKeys.length,archivedFeedJanuary:after.pastPaid[feed]['2026-01']}));
