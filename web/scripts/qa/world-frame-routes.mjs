// Keep the historical order and the first unassisted takeoff. Sprint runs
// follow, so a second visit never replaces a cold entry in the comparison.
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

const meadow = [-22.35,40.5,0];
const flight = [-53,227,0,.12,8];
const bridge = [154.5,78,-Math.PI/2,.11,10];
export const routes = [
  {name:'opening',pan:true},
  {name:'camp',coords:meadow,pan:true},
  {name:'walk',coords:meadow},
  {name:'harbor',coords:[-85,15,0],pan:true},
  {name:'market',coords:[-331,124,0],pan:true},
  {name:'castle',coords:[747,-61,0],pan:true},
  {name:'flight',coords:flight,flight:true},
  {name:'rain-bridge',coords:bridge,weather:'rain',bridge:true,minMs:5000},
  // Use the unobstructed promenade and the two main roads, instead of
  // sprinting into the exclusion circles around the stationary pan markers.
  {name:'sprint-grass',coords:meadow,weather:'clear',sprint:true},
  {name:'sprint-harbor',coords:[-91,10,Math.PI/2,.11,9],weather:'sunset',sprint:true},
  {name:'sprint-market',coords:[-235,124,Math.PI/2,.12,9],weather:'clear',sprint:true},
  {name:'sprint-castle',coords:[747,12,0,.12,9],weather:'clear',sprint:true},
  {name:'sprint-bridge',coords:bridge,weather:'rain',bridge:true,sprint:true},
  {name:'sprint-flight',coords:flight,weather:'clear',flight:true,sprint:true},
];

export function entryURL(base, build) {
  const url = new URL(base);
  assert(['http:','https:'].includes(url.protocol) && ['127.0.0.1','localhost'].includes(url.hostname)
    && !url.username && !url.password && !url.search,'Pass an unmodified loopback build URL');
  url.hash = '';
  if (build==='playtest') {
    url.searchParams.set('playtest','1');
    url.hash = '/world';
  }
  return url;
}

export function validateEntry(report) {
  const url = new URL(report.entryUrl);
  assert.equal(url.origin,new URL(report.url).origin,'Unexpected navigation origin');
  assert.equal(url.pathname,new URL(report.url).pathname,'Unexpected navigation path');
  assert.equal(report.gameMode,'adventure','Wrong game mode');
  assert.equal(report.surface,'game','World surface not active');
  assert.equal(report.playtest, report.build==='playtest','Unexpected playtest flag');
  if (report.build!=='playtest') {
    assert(!url.search && !url.hash,'Production must open the default entry');
    assert.equal(report.assetTier,report.build,'Missing or mismatched asset tier');
  }
}

export async function createInput(page,touch) {
  const cdp = touch ? await page.context().newCDPSession(page) : null;
  const send = (type,p) => cdp.send('Input.dispatchTouchEvent',{
    type,touchPoints:p ? [{x:p.x,y:p.y,id:1,force:.8,radiusX:3,radiusY:3}] : [],
  });
  const begin = async p => {
    if (touch) await send('touchStart',p);
    else { await page.mouse.move(p.x,p.y); await page.mouse.down(); }
  };
  const move = p => touch ? send('touchMove',p) : page.mouse.move(p.x,p.y);
  const end = () => touch ? send('touchEnd') : page.mouse.up();
  const sprintControl = page.locator('.adventure-controls__sprint:visible').first();
  async function sprint(active) {
    if (!touch) return active ? page.keyboard.down('Shift') : page.keyboard.up('Shift');
    if (await sprintControl.getAttribute('aria-pressed')!==String(active)) {
      await sprintControl.tap({timeout:5000});
      await page.locator('.adventure-controls__sprint[aria-pressed="'+active+'"]:visible')
        .first().waitFor({timeout:5000});
    }
  }
  // Keep the control held through a completed frame at or beyond the deadline.
  // Neither time spent starting input nor the next route can pad a short run.
  const deadline = ms=>page.evaluate(ms=>performance.now()+ms,ms);
  const throughFrame = until=>page.waitForFunction(
    until=>window.profileWorld.rows.at(-1)?.at>=until,until,{timeout:10000});
  async function hold(ms) {
    const until = await deadline(ms);
    await delay(ms);
    await throughFrame(until);
  }
  async function pan(ms) {
    // Find open scenery without disabling the HUD or changing its hit areas.
    const start = await page.evaluate(()=>{
      for (const x of [630,570,680,520,480]) for (const y of [165,208,145,235,122,260]) {
        if (document.elementFromPoint(x,y)===window.profileWorld.canvas) return {x,y};
      }
      throw Error('No unobstructed drag start');
    });
    await begin(start);
    try {
      // Browser input events for both devices. Keep the same time-parametrized
      // 405 px sweep and avoid queuing obsolete moves on a slow renderer.
      const until = await deadline(ms);
      const startMs = performance.now();
      for (let next=0; ; next++) {
        const wait = startMs + next*(1000/60) - performance.now();
        if (wait>0) await delay(wait);
        const t = Math.min(1,(performance.now()-startMs)/ms);
        await move({x:start.x-405*Math.sin(Math.PI*t),y:start.y-30*Math.sin(2*Math.PI*t)});
        if (t>=1) break;
        next = Math.max(next,Math.floor(t*ms*60/1000));
      }
      await throughFrame(until);
    } finally { await end(); }
  }
  async function forward(ms,running) {
    if (running) await sprint(true);
    try {
      if (!touch) {
        await page.keyboard.down('w');
        try { await hold(ms); } finally { await page.keyboard.up('w'); }
        return;
      }
      const stick = page.locator('.adventure-controls__stick:visible').first();
      const zone = await stick.boundingBox({timeout:5000});
      assert(zone,'Missing touch stick');
      const center = {x:zone.x+zone.width/2,y:zone.y+zone.height/2};
      await begin(center);
      try {
        await move({...center,y:center.y-Math.max(55,zone.width*.55)});
        assert.equal(await stick.getAttribute('data-active'),'true','Stick failed to capture touch');
        await hold(ms);
      } finally { await end(); }
    } finally { if (running) await sprint(false); }
  }
  return {
    pan, forward,
    fly:()=>touch ? page.locator('.world__companion-ability:visible').first().tap({timeout:5000})
      : page.keyboard.press('e'),
  };
}

export async function measure(page,input,route,duration) {
  const {name,coords,pan=false,flight=false,sprint=false,weather:requestedWeather} = route;
  const ms = Math.max(duration,route.minMs ?? 0,sprint ? 3000 : 0);
  const before = await page.evaluate(async ({name,coords,weather,flight})=>{
    const meter = window.profileWorld;
    meter.phase = name+':entry';
    if (weather) window.__worldSetWeather(weather,true);
    if (coords) window.__worldPlacePlayer(...coords);
    await new Promise(resolve=>setTimeout(resolve,coords ? 1300 : 750));
    if (flight) meter.phase = name==='flight' ? 'takeoff' : name+':takeoff';
    return {position:meter.position(),airborne:window.__worldPerf.gliding};
  },route);
  if (flight) {
    assert(!before.airborne,'Expected grounded avatar before '+name);
    await input.fly();
    await page.waitForFunction(()=>window.__worldPerf.gliding,null,{timeout:5000});
    await page.waitForTimeout(800);
  }
  const start = await page.evaluate(name=>{
    window.profileWorld.phase = name;
    return window.profileWorld.position();
  },name);
  if (pan) await input.pan(ms);
  else await input.forward(ms,sprint);
  const after = await page.evaluate(()=>({
    position:window.profileWorld.position(),weather:window.__worldPerf.weather,gliding:window.__worldPerf.gliding,
  }));
  const travel = Math.hypot(...after.position.map((v,i)=>v-start[i]));
  return {name,pan,coords,placed:before.position,before:start,after:after.position,travel,
    requestedWeather,weather:after.weather,gliding:after.gliding,sprint,flight,requestedMs:ms};
}
