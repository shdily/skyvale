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
  shot('W01','Morning meadow',[-60,-24,.5,.18,12],{
    ...staticView([-52,7.3,-16],[-70,2,-38])}),
  shot('W02','Canopy and grass',[-24,40.5,0,.1,6],{
    ...portrait([3.8,1.3,5.3],[-2.5,2.5,-5.7]),hero:false,crop:[.045,.06,.91,.91]}),
  shot('W03','Crown dome and terraces',[747,-29,0,-.15,9],{
    ...staticView([804,169,119],[741,74,-98])}),
  // Offset the low pass from the wind column at 404,78. The column imposes
  // a minimum flight altitude even while the player holds the dive control.
  shot('W04','Dune sprint and twin wakes',[395,85,Math.atan2(-3,-69),.12,8],{
    action:'flight',verticalKey:'Control',flightMs:1250,hero:true}),
  shot('W05','Ruins and rings at dusk',[120,-139,Math.atan2(-59,62),-.18,11],{
    ...staticView([114,38,-131],[152,60,-173]),clock:'dusk',weather:'sunset'}),
  shot('W06','Golden pine light',[-33,62,-2.7,.07,7],{
    clock:'dusk',weather:'sunset',...staticView([-28.5,10.4,69],[-23,14,77])}),
  shot('W07','Storm surf and lightning',[-87,10,Math.PI/2,.05,8],{
    weather:'storm',action:'lightning',...staticView([-100,8,16],[-247,22,-7])}),
  shot('W08','Climb into rose clouds',[-49,371,Math.PI,-.34,10],{
    action:'flight',verticalKey:'Space',flightMs:1150,hero:true,clock:'dusk',weather:'sunset'}),
  shot('W09','Royal city fireworks',[747,12,0,.07,10],{
    action:'fireworks',clock:'night',weather:'regional',...staticView([758,104,106],[747,131,-124])}),
  shot('D01','Traveller front',home,{...portrait([.3,1.14,-2.45],[0,.91,0])}),
  shot('D02','Back and market street',[-329,124,0,.12,6],{
    weather:'rain',...portrait([-.8,1.28,2.8],[0,.94,0])}),
  shot('D03','Gliding posture',[-53,227,.36,.09,5.2],{
    action:'flight',flightMs:1500,hero:true,crop:[.18,.21,.64,.64]}),
  shot('D04','Saddle and grounded paws',home,{
    action:'mount',...portrait([3.8,1.45,-1.65],[0,1.24,0],[.05,.08,.9,.9])}),
  shot('D05','Wild lock and hill chest',[-56,-30,1.83,.17,6.2],{
    action:'wild',hud:true,clock:'dawn',weather:'regional'}),
  shot('D06','Face, hair and cloth',home,{
    clock:'dawn',weather:'regional',...portrait([.25,1.57,-1.1],[0,1.47,0],[.1,.08,.8,.8])}),
  shot('D07','Slope contact and shadow',[-55.94,214.76,0,.17,5.2],{
    weather:'snow',...portrait([.8,.39,-1.14],[0,.16,0],[.09,.15,.82,.82])}),
  // The partner stands at local (.50, .20). A rear three-quarter view
  // perpendicular to that offset keeps both the raised paw and cape clear.
  shot('D08','Partner high five and cape',home,{
    action:'partner',gesture:'highFive',partnerId:'moss',durationMs:1080,contact:[.43,.56],
    ...portrait([-1.02,1.35,2.5],[.25,1,.1],[.045,.04,.91,.91])}),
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
