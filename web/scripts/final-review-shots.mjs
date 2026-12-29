// The 18 original frames. All crop coordinates are fractions of the native
// frame. Relative cameras use the traveller's measured feet as their origin.
import assert from 'node:assert/strict';
const full=[0,0,1,1];
const staticView=(eye,look)=>({eye,look});
const portrait=(eye,look,crop=full)=>({eye,look,relative:true,crop,hero:true});
const home=[-22.35,40.5,0,.14,7];
const shore=[-53,227,.36,.12,8];
const shot=(id,title,anchor,opts={})=>({id,title,anchor,group:id[0]==='W'?'world':'detail',
  crop:full,clock:'day',weather:'clear',action:'still',hud:false,profile:'desktop',...opts});
export const shots=[
  shot('W01','Morning meadow',[-50,-21,1.94,.1,8],{
    ...staticView([-52.4,8.1,-18.5],[-79,5.1,-8.1])}),
  shot('W02','Canopy and grass',[-30.5,6.5,.16,.1,6],{
    ...staticView([-31,7,3.8],[-33.5,9.35,-11.8])}),
  shot('W03','Crown dome and terraces',[747,-29,0,-.15,9],{
    ...staticView([804,169,119],[741,74,-98])}),
  // Offset the low pass from the wind column at 404,78. The column imposes
  // a minimum flight altitude even while the player holds the dive control.
  shot('W04','Dune sprint and twin wakes',[355,86,-Math.PI/2,-.15,10.5],{
    action:'flight',verticalKey:'Control',flightMs:1480,hero:true,
    flightWindow:{minX:378,maxX:398,z:86,tolerance:.3,maxHeight:2.2}}),
  shot('W05','Ruins and rings at dusk',[120,-139,Math.atan2(-59,62),-.18,11],{
    ...staticView([114,38,-131],[152,60,-173]),clock:'dusk',weather:'sunset'}),
  shot('W06','Golden pine light',[-33,62,-2.7,.07,7],{
    clock:'dusk',weather:'sunset',...staticView([-5,8.4,84.1],[-22,9.5,78.8]),sunUv:[.63989,.70682]}),
  shot('W07','Storm surf and lightning',[-178,-83,1.57,.12,7],{
    weather:'storm',action:'lightning',...staticView([-194,5.8,-71],[-276,5.8,-15])}),
  shot('W08','Climb into rose clouds',[-49,371,Math.PI,-.34,10],{
    action:'flight',verticalKey:'Space',flightMs:1150,hero:true,clock:'dusk',weather:'sunset'}),
  shot('W09','Royal city fireworks',[747,12,0,.07,10],{
    action:'fireworks',clock:'night',weather:'regional',...staticView([758,104,106],[747,131,-124])}),
  shot('D01','Traveller front',home,{...portrait([.3,1.14,-2.45],[0,.91,0])}),
  shot('D02','Back and market street',[-329,124,0,.12,6],{
    weather:'rain',...portrait([-.8,1.28,2.8],[0,.94,0])}),
  shot('D03','Gliding posture',[-53,227,.36,.09,5.2],{
    action:'flight',flightMs:1500,hero:true,crop:[.18,.21,.64,.64]}),
  shot('D04','Saddle and grounded paws',[-24,46.2,0,.14,7],{
    action:'mount',...portrait([-4.30,1.72,-1.50],[0,1.42,0],[.05,.05,.9,.9])}),
  shot('D05','Wild lock and hill chest',[-56,-30,1.83,.17,6.2],{
    action:'wild',hud:true,clock:'dawn',weather:'regional'}),
  shot('D06','Face, hair and cloth',home,{
    clock:'dawn',weather:'regional',...portrait([.25,2.00,-1.65],[-.015,1.945,.015],[.08,.015,.84,.84])}),
  shot('D07','Slope contact and shadow',[-55.94,214.76,0,.17,5.2],{
    weather:'snow',...portrait([.8,.39,-1.14],[0,.16,0],[.09,.15,.82,.82])}),
  // The left palm and paw meet in front of the traveller. Keep the
  // shoulders out of the sightline at the middle of the real gesture.
  shot('D08','Partner high five and cape',home,{
    action:'partner',gesture:'highFive',partnerId:'moss',durationMs:1080,contact:[.43,.56],
    ...portrait([-1.28,1.13,-4.18],[-.15,1.13,0],[.06,.06,.88,.88])}),
  shot('D09','Touch controls and travel menu',shore,{action:'menu',hud:true,profile:'touch'}),
];
export function selectShots(only) {
  assert.equal(shots.length,18);
  assert.equal(new Set(shots.map(s=>s.id)).size,18);
  for (const group of ['world','detail']) assert.equal(shots.filter(s=>s.group===group).length,9);
  for (const s of shots) {
    assert(s.anchor.length===5 && s.anchor.every(Number.isFinite),s.id);
    assert(!!s.eye===!!s.look,s.id);
    if(s.eye) for (const vec of [s.eye,s.look]) assert(vec.length===3 && vec.every(Number.isFinite),s.id);
    if(s.id==='D08') {
      assert.equal(s.action,'partner');
      assert.equal(s.durationMs,{highFive:1080,pet:1420}[s.gesture]);
      assert(s.partnerId && s.hero && s.contact[0]<.48 && s.contact[1]>.48);
    }
    const [x,y,w,h]=s.crop;
    assert(x>=0 && y>=0 && w>0 && h>0 && x+w<=1 && y+h<=1,s.id);
  }
  if (only===undefined) return shots;
  const ids=only.split(',').map(id=>id.trim().toUpperCase());
  const selected=shots.filter(s=>ids.includes(s.id));
  assert(selected.length && selected.length===ids.length,'Use distinct existing IDs, e.g. W02,D06');
  return selected;
}
