import { computeLook, lerpLook, type SectorMood, type WeatherPreset, type WorldLook } from './look';

export type TimeOfDay='dawn'|'day'|'dusk'|'night';
export const CLOCKS=[
  {key:'dawn',name:'黎明',icon:'sunset'},
  {key:'day',name:'晴空',icon:'clear'},
  {key:'dusk',name:'黄昏',icon:'sunset'},
  {key:'night',name:'黑夜',icon:'moon'}
] as const;
export function readClock(value:unknown):TimeOfDay {
  // 'clear' remains the persisted daytime key in existing saves.
  return value==='night' || value==='dawn' || value==='dusk' ? value : 'day';
}
export interface LocalWeather {
  name:string;
  weather:WeatherPreset;
  /** Rounded only for updates to the look. The renderer blends each change. */
  weight:number;
}

// Coordinates in mainland metres. The short axes describe the sheltered
// side of the headland. Overlapping belts use the more local climate.
// The western core sits on the unsheltered swell plateau. The feathered
// boundary stops short of the pier and the sunset bay.
export const STORM_REEF = [-228, -71, 76, 48] as const;
const belts=[
  ['西泠雪脊','snow',-57,94,72,47,-.17],
  ['北溟冰原','snow',-26,-228,146,94,.15],
  ['银叶雨林','rain',164,121,100,76,-.27],
  ['雾泉谷','rain',262,188,76,73,.04],
  ['潮汐雷岬','storm',469,-105,98,96,-.27],
  ['熔潮外海','storm',541,-190,131,74,.25],
  ['暴风礁群','storm',...STORM_REEF,0],
  ['落日湾','sunset',-120,7,65,49,-.08],
  ['金帆海峡','sunset',-168,133,68,97,.19],
] as const;
const regions=belts.map(([name,weather,x,z,wide,deep,yaw])=>({
  name,weather,x,z,wide,deep,c:Math.cos(yaw),s:Math.sin(yaw),
}));

export function clearWeather():LocalWeather {
  return {name:'晴风地带',weather:'clear',weight:0};
}
export function weatherAt(x:number,z:number,out=clearWeather()):LocalWeather {
  let best=0;
  out.name='晴风地带';
  out.weather='clear';
  for(const area of regions){
    const dx=x-area.x,dz=z-area.z;
    if(Math.abs(dx)>area.wide+area.deep || Math.abs(dz)>area.wide+area.deep)continue;
    const u=(area.c*dx+area.s*dz)/area.wide, v=(area.c*dz-area.s*dx)/area.deep;
    const r=u*u+v*v;
    if(r>=1.) continue;
    const t=Math.min(1,(1-r)/.59), strength=t*t*(3.-2.*t);
    if(strength>best){
      out.name=area.name;
      out.weather=area.weather;
      best=strength;
    }
  }
  out.weight=Math.round(best*40)/40;
  if(!out.weight){out.name='晴风地带';out.weather='clear';}
  return out;
}

function localWeather(local:LocalWeather,time:TimeOfDay):WeatherPreset {
  if(local.weather==='rain' || local.weather==='snow' || local.weather==='storm') return local.weather;
  if(time==='dusk')return 'sunset';
  return time==='day' ? local.weather : 'clear';
}

export function regionalLook(theme:WorldLook['theme'],mood:SectorMood,local:LocalWeather,time:TimeOfDay):WorldLook {
  // The clock controls the clear-sky light. Terrain-driven weather fades in
  // over it, so walking out of a rain belt does not reset the time of day.
  const weather=localWeather(local,time);
  const sky=time==='dusk' ? 'sunset' : 'clear';
  const key=computeLook(theme,mood,sky);
  if(time==='dawn'){
    key.skyZenith.set('#426eb2');
    key.skyHorizon.set('#ffd6ac');
    key.cloudTint.set('#ffebd3');
    key.cloudShade.set('#778cb1');
    key.sunDir.set(.85,.215,-.49).normalize();
    key.sunColor.set('#ffe4bd').multiplyScalar(1.06);
    key.sunDisk=1.23;
    key.sunIntensity=Math.PI*.76;
    key.sunGlowWarmth=.84;
    key.fogDensity=.00225;
    key.fogColor.set('#b4cbea');
    key.hemiSky.set('#c1d4f9');
    key.hemiGround.set('#71637a');
    key.cloudLayers.x=.23;
    key.stars=.065;
  }
  if(weather!==sky){
    const regional=computeLook(theme,mood,weather);
    if(time==='dawn' || time==='dusk'){
      // Overcast skies attenuate the low sun without moving it to noon.
      // Keep a trace of horizon colour so lookDistance also sees the clock change.
      regional.sunDir.copy(key.sunDir);
      regional.skyHorizon.lerp(key.skyHorizon,.12);
      regional.sunIntensity += (key.sunIntensity-regional.sunIntensity)*.2;
    }
    lerpLook(key,regional,local.weight);
    key.weather=weather;
  }
  if(time==='night'){
    key.moonlight=1;
    const cloud=key.cloudLayers.y+key.cloudLayers.z+key.cloudLayers.w;
    key.skyZenith.set('#081739');
    key.skyHorizon.set('#6198c4');
    key.fogColor.set('#334d79');
    key.sunDir.set(-.38,.425,-.817).normalize();
    key.sunColor.set('#94c6ff');
    key.sunIntensity=Math.PI*.48;
    key.sunGlowWarmth=.02;
    key.sunDisk=.96;
    key.hemiSky.set('#739de8');
    key.hemiGround.set('#403e70');
    key.hemiIntensity=.56;
    key.stars=.89*(1-.94*cloud);
    key.envIntensity=.27;
  }
  return key;
}

export function windowLight(key:WorldLook) {
  const clouds=key.cloudLayers;
  return Math.min(1,.15+.81*key.moonlight+.57*clouds.x+.85*(clouds.y+clouds.z+clouds.w));
}

/** Climates are derived from the current point, never written to the save.
 * A fixed reference light is reserved for archived links and isolated QA. */
export class RegionalSky {
  readonly current=clearWeather();
  private readonly probe=clearWeather();
  constructor(public time:TimeOfDay, public reference:WeatherPreset|null=null){}
  get weather():WeatherPreset {
    if(this.reference)return this.reference;
    return localWeather(this.current,this.time);
  }
  look(theme:WorldLook['theme'],mood:SectorMood){
    return this.reference?computeLook(theme,mood,this.reference):regionalLook(theme,mood,this.current,this.time);
  }
  move(x:number,z:number){
    if(this.reference)return false;
    const p=weatherAt(x,z,this.probe),old=this.current;
    if(p.weight===old.weight && p.name===old.name)return false;
    old.weather=p.weather;
    old.name=p.name;
    old.weight=p.weight;
    return true;
  }
}
