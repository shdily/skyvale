import { memo, useEffect, useRef, type CSSProperties } from 'react';
import { fieldBrush, prepareAtlasBrushes, releaseAtlasBrushes } from './atlasBrush';
import { deskMarks, MenuIcon, VoyageIcon } from './VoyageIcon';

export type AtlasKind = 'sky'|'hall'|'camp'|'gate'|'grotto'|'view'|'wild'|'trial'|'ruin';
type MarkProps = {kind: AtlasKind; id: string; chapter?: string | number};

// One set of gold and enamel settings for the entire chart. Keep these
// inside the same document as the pins, including the one on the detail card.
const rose = 'M32 4 36 7A25.3 25.3 0 0 1 57 28L60 32 57 36A25.3 25.3 0 0 1 36 57L32 60 28 57A25.3 25.3 0 0 1 7 36L4 32 7 28A25.3 25.3 0 0 1 28 7Z';
const settings = {
  view: [rose, '#41b3b0', '#157579', '#084458'],
  sky: ['M32 4 43 11 58 14 55 33 47 43 45 50 32 60 19 50 17 43 9 33 6 14 21 11Z', '#7fbee6', '#3b689c', '#203964'],
  cloud: ['M32 4 40 10 52 12 54 24 60 32 54 40 52 52 40 54 32 60 24 54 12 52 10 40 4 32 10 24 12 12 24 10Z', '#beb8f5', '#6556a0', '#382b64'],
  hall: ['M32 4 40 7H48L57 16V48L48 57H40L32 60 24 57H16L7 48V16L16 7H24Z', '#e7a256', '#ad5633', '#752e24'],
  camp: ['M32 4Q41 11 57 11V32Q57 49 32 60 7 49 7 32V11Q23 11 32 4Z', '#62b98b', '#167763', '#084942'],
  gate: ['M32 4Q57 12 57 32V48L48 55 32 59 16 55 7 48V32Q7 12 32 4Z', '#58c1ce', '#1a74a0', '#143761'],
  grotto: ['M32 4 51 13 60 32 51 51 32 60 13 51 4 32 13 13Z', '#bc96de', '#79539b', '#422d71'],
  ruin: ['M32 4 57 16V48L32 60 7 48V16Z', '#6598b8', '#235572', '#132c51'],
  wild: ['M32 4Q63 6 56 36 52 56 32 59 12 56 8 36 1 6 32 4Z', '#92be78', '#388459', '#144c48'],
  trial: ['M32 8 52 6 58 24 53 43 32 59 11 43 6 24 12 6Z', '#ed8e5b', '#b33f42', '#6d2644'],
} satisfies Record<AtlasKind|'cloud',[string,string,string,string]>;

type Enamel = keyof typeof settings;

export function atlasLabelStyle(): CSSProperties | undefined {
  const label=fieldBrush('label'), highlight=fieldBrush('highlight');
  if(!label || !highlight) return;
  return {
    '--atlas-label': 'url("'+label.image.src+'")',
    '--atlas-highlight': 'url("'+highlight.image.src+'")',
  } as CSSProperties;
}


function Rim({tint}:{tint:Enamel}) {
  const [rim,,enamel]=settings[tint];
  return <g data-rim={tint} fill="#fffbee" fillRule="evenodd">
    <path d={rim} stroke="#fffbee" strokeWidth="6" strokeLinejoin="round"/>
    <path d={rim} stroke="url(#atlas-brass) #f5c680" strokeWidth="4" strokeLinejoin="round" fill="url(#atlas-brass) #f5c680"/>
    <path d={rim} fill={'url(#atlas-tint-'+tint+') '+enamel} stroke="#624328" strokeWidth="1.1" strokeLinejoin="round"/>
  </g>;
}

export const AtlasSettings = memo(function AtlasSettings({mobile,preview}:{mobile:boolean;preview:boolean}) {
  const source=useRef<SVGSVGElement>(null);
  useEffect(()=>{
    const svg=source.current;
    if(!mobile || !svg) return;
    const stop=new AbortController();
    void prepareAtlasBrushes(svg,stop.signal)
      .catch(()=>{ /* The original SVG remains available on every engine. */ });
    return ()=>{
      stop.abort();
      releaseAtlasBrushes();
    };
  },[mobile,preview]);
  return <svg ref={source} width="0" height="0" aria-hidden="true" focusable="false"
    style={{position:'absolute',overflow:'hidden',pointerEvents:'none'}}>
    <defs>
      <linearGradient id="atlas-brass" x2=".3" y2="1">
        <stop stopColor="#fffada"/><stop offset=".29" stopColor="#f7ce89"/>
        <stop offset=".46" stopColor="#be8640"/><stop offset=".7" stopColor="#ffedb7"/>
        <stop offset="1" stopColor="#af7337"/>
      </linearGradient>
      {Object.entries(settings).map(([kind,[,light,body,shade]])=>
        <radialGradient key={kind} id={'atlas-tint-'+kind} cx=".5" cy=".5" fx=".34" fy=".065" r=".55">
          <stop stopColor={light}/><stop offset=".46" stopColor={body}/><stop offset=".87" stopColor={shade}/>
          <stop offset="1" stopColor={light}/>
        </radialGradient>)}
    </defs>
    {mobile && <g data-rim="strike" transform="scale(2)"><VoyageIcon name="call"/></g>}
    {mobile && <g data-rim="habitat" transform={`scale(${64/24})`}><MenuIcon name="call"/></g>}
    {mobile && (Object.keys(settings) as Enamel[]).map(tint=><Rim key={tint} tint={tint}/>)}
    {mobile && preview && deskMarks.map(name=><g key={name} data-rim={'desk-'+name} transform="scale(2)">
      <VoyageIcon name={name}/>
    </g>)}
  </svg>;
});

// Cutouts in the ivory silhouettes expose the local enamel. Keep the ochre
// inlays separate so they survive the smallest phone size without outlines.
type Inlay = readonly [ivory: string, gold?: string];
const mountain: Inlay = [
  'M12 43 27 16 37 32 42 25 53 43H47L42 34 39 37 42 43H35L27 28 22 31 24 31 19 43Z',
  'M36 20a5 5 0 1 0 10 0 5 5 0 1 0-10 0M22 45H43L27 48Z',
];
const cedar: Inlay = [
  'M26 13 16 28 21 27 13 38 18 37 12 44 24 43 24 49 28 49 28 43 40 44 34 36 39 38 31 27 36 28Z',
  'M42 21 46 30 44 29 50 39 45 38 51 44H41L37 39 42 40 36 31Z',
];
const feather: Inlay = [
  'M16 47 26 34 25 26Q31 13 49 15L45 25 37 29 43 29Q37 39 26 38L18 49ZM23 40 38 23 27 40Z',
  'M19 18 21 23 26 25 21 27 19 32 17 27 12 25 17 23Z',
];
const tower: Inlay = [
  'M23 27H41L40 30 45 48H33V42Q32 39 30 42V48H19L24 30ZM25 25V19H39V25H35V22H29V25Z',
  'M21 17 32 10 43 17ZM12 20 22 22 12 25ZM52 20 42 22 52 25ZM24 35 40 31 41 36 22 40Z',
];
const petals: Inlay = [
  'M32 13Q40 18 36 25 43 16 50 22 50 32 41 33 53 35 47 45 37 47 36 39 38 48 32 51 25 48 28 39 24 47 17 45 12 35 23 33 14 32 14 22 21 16 28 25 24 18 32 13ZM26 32a6 6 0 1 0 12 0 6 6 0 1 0-12 0',
  'M32 26 34 30 38 32 34 34 32 38 30 34 26 32 30 30Z',
];
const pavilion: Inlay = [
  'M12 28Q24 26 32 16 40 26 52 28L46 32H18ZM20 34H25V43H39V34H44V43L49 47H15L20 43Z',
  'M32 10 35 14 32 18 29 14ZM28 33H36L38 39Q32 42 26 39Z',
];
const tent: Inlay = [
  'M12 42Q19 39 29 21L42 42H35L29 31 23 42ZM33 21 42 24 52 39 46 42Z',
  'M27 14Q34 11 42 16L30 19V21H27ZM18 45H45L29 49Z',
];
const arch: Inlay = [
  'M17 46V35H14V30H17V28Q17 18 32 12 47 18 47 28V30H50V35H47V46H41V28Q41 21 32 18 23 21 23 28V46Z',
  'M32 22 35 30 41 33 35 36 32 44 29 36 23 33 29 30ZM16 48H48L32 52Z',
];
const spires: Inlay = [
  'M12 45V26L17 19 22 26V33H25V23L32 13 39 23V33H42V26L47 19 52 26V45H37V39Q32 31 27 39V45ZM30 24H34V29H30Z',
  'M14 47H50L32 51ZM32 8 35 12 32 16 29 12Z',
];
const waves='M13 42Q19 37 26 41T39 42L51 39Q44 48 32 45 21 41 13 45Z';
const cave='M12 42 16 25 26 16 36 14 47 24 52 42H46L42 28 32 21 22 29 18 42Z';
const paw: Inlay=[
  'M16 40Q19 33 28 29 40 27 48 41 52 51 40 47Q32 43 24 47 12 51 16 40Z',
  'M15 24a4 5 0 1 0 1 10 4 5 0 1 0-1-10M25 15a4 6 0 1 0 1 12 4 6 0 1 0-1-12M38 15a4 6 0 1 0-1 12 4 6 0 1 0 1-12M49 24a4 5 0 1 0-1 10 4 5 0 1 0 1-10',
];
const flag: Inlay = [
  'M20 13 24 14 17 43 13 42ZM26 16Q31 13 39 16T52 16L46 25 48 33Q41 36 34 32 30 29 22 32Z',
  'M38 17 40 22 45 24 40 26 38 31 36 26 31 24 36 22ZM20 43 32 33 45 43 32 39Z',
];

const byKind: Record<Exclude<AtlasKind,'ruin'>, Inlay> = {
  view:mountain, camp:tent, gate:arch, hall:spires, wild:paw, trial:flag,
  sky:['M12 20 23 25 27 36 16 32 18 30 13 28ZM52 20 41 25 37 36 48 32 46 30 51 28ZM25 23 32 12 39 23 36 36H28Z',
    'M19 38H45L32 51ZM32 25 35 29 32 33 29 29Z'],
  grotto:[cave,'M32 24 40 35 32 49 24 35Z'],
};
const sites: Record<string, Inlay> = {
  'sky-high-relay':[
    'M14 38Q10 28 21 27 24 17 34 21 42 20 44 28 55 28 50 38H39V32H44L32 20 20 32H25V38Z',
    'M24 34 32 26 40 34H35V48H29V34Z',
  ],
  'sky-high-jade':[
    'M12 26 23 15H41L52 26 32 50ZM17 26H47L39 19H25Z',
    'M23 29H41L32 46ZM32 16 38 24H26Z',
  ],
  'sky-high-garden':[
    'M32 40Q16 28 32 12 48 28 32 40ZM27 41Q13 39 13 23 24 25 27 41ZM37 41Q51 39 51 23 40 25 37 41Z',
    'M12 38Q20 44 32 44T52 38Q35 57 12 38Z',
  ],
  'sky-high-capital':[
    'M14 43V27L19 20 24 27V32H28V23H25L32 12 39 23H36V32H40V27L45 20 50 27V43H36V39Q32 33 28 39V43Z',
    'M15 46H49L32 51ZM32 24 35 28 32 32 29 28Z',
  ],
  'sky-high-bells':[
    'M14 40Q21 36 21 28 21 19 29 17V13H35V17Q43 19 43 28 43 36 50 40V42H14Z',
    'M26 45H38Q32 55 26 45ZM14 19Q7 25 13 34L17 32Q13 26 17 21ZM50 19Q57 25 51 34L47 32Q51 26 47 21Z',
  ],
  'sky-high-tree':[
    'M17 37Q7 32 16 24 15 16 25 17 32 7 40 17 49 15 48 25 58 34 46 38L40 35 43 26 33 35 24 26 26 35Z',
    'M20 33 30 38 32 27 34 38 44 33 36 42 44 49H20L28 42Z',
  ],
  'sky-high-orchard':[
    'M30 25Q13 18 15 34 19 52 31 47 45 53 49 34 51 20 35 25L32 28ZM20 34Q19 27 27 28L23 36Z',
    'M31 23Q33 12 46 14 44 23 31 23ZM29 23Q21 23 19 15 28 15 29 23Z',
  ],
  'sector-arch': [tent[0], 'M27 20Q29 10 42 12 37 22 27 20ZM18 45H45L29 49Z'],
  'sector-deep': [tent[0], 'M28 10 31 14 36 16 31 18 28 22 25 18 20 16 25 14ZM18 45H45L29 49Z'],
  'gate-1': [arch[0], 'M29 42Q20 28 38 23 41 42 31 42L35 29ZM16 48H48L32 52Z'],
  'bell-market': [
    'M12 29 19 19H45L52 29Q50 38 42 31 36 37 32 31 28 37 22 31 14 38 12 29ZM17 36H22V43H42V36H47V47H17ZM21 28 25 21H28L26 28ZM38 28 36 21H39L43 28Z',
    'M30 15 32 11 34 15H44V17H20V15ZM28 35H36V43H28Z',
  ],
  'hall-harbor': [
    'M12 29V21H16V24H21V21H25V34H28V21H36V34H39V21H43V24H48V21H52V29L49 31V38H15V31Z',
    'M30 21V11L43 15 33 18V21Z'+waves,
  ],
  'hall-summit-east': pavilion,
  'hall-orrery': [
    'M14 38Q14 21 32 21 50 21 50 38H44Q44 26 32 26 20 26 20 38ZM16 41H48V45H16Z',
    'M32 12 35 18 42 20 35 22 32 28 29 22 22 20 29 18ZM32 30 40 39H24Z',
  ],
  'hall-tempest': [
    'M13 21 22 26 27 15 30 16 25 30 19 29 22 41H42L45 29 39 30 37 26 41 19 44 26 51 21 46 46H18Z',
    'M33 12 42 11 34 24H40L27 40 30 28H25Z',
  ],
  'waterfall-grotto':[cave,'M28 26H36L41 47 32 42 23 47Z'],
  'mirror-illusion':[
    'M42 17A19 19 0 1 0 49 39A15 15 0 1 1 42 17Z',
    'M39 20 42 28 50 31 42 34 39 42 36 34 28 31 36 28Z',
  ],
  'tide-echo-ruins':[
    'M13 27 32 14 51 27 48 30H16ZM18 33H23V41H18ZM29 33H35V41H29ZM41 33H46V41H41Z',waves,
  ],
  'vista-golden-rim':[
    'M12 39Q23 22 33 34 44 23 52 38L39 34Q24 45 16 40ZM19 45 33 41 44 39 35 47Z',
    'M25 27a7 7 0 1 1 14 0L32 30Z',
  ],
  'vista-mirror-falls':[
    'M13 25 17 18H45L51 26H41L47 44 36 39 32 23 29 42 18 47 22 25Z',
    'M24 16 31 11 37 16Z',
  ],
  'vista-amethyst-coast':[
    'M14 24H22V27H25V24H28V38H14ZM32 14H47V19L44 23V38H35V23L32 19Z',waves,
  ],
  'tide-pools':[
    'M13 35Q21 25 29 31T48 32Q40 42 28 36 22 33 13 38Z'+waves,
    'M35 12 38 20 46 23 38 26 35 32 32 26 24 23 32 20Z',
  ],
  'coral-fan':[
    'M28 46V38Q13 37 14 25H19Q18 32 28 33V27Q21 25 21 16H26Q26 23 31 23 36 23 37 14H42Q42 24 34 28V35Q43 36 45 27H50Q48 40 34 40V46Z',
    'M19 48Q31 40 46 48Z',
  ],
  'shell-bay':[
    'M32 46Q3 31 16 23L24 32 19 20Q23 15 28 18L32 31 35 17Q41 15 45 20L39 32 48 23Q61 31 32 46Z',
    'M22 46 31 38 42 46 32 49Z',
  ],
  'opal-reef':[
    'M13 38 20 24 27 25 36 16 47 34 51 38H42L35 27 30 32 25 30 21 38Z',waves,
  ],
  'cedar-saddle':cedar,
  'white-comb':mountain,
  'sunset-shelf':[
    'M31 45 25 37 13 34 18 30 16 22 25 26 25 19 29 21 32 12 36 21 40 19 40 26 49 22 46 30 51 34 39 37 35 43Z',
    'M30 47 33 29 35 47Z',
  ],
  'copper-crown':[
    'M13 24 24 31 32 14 40 31 51 24 46 41H18Z',
    'M19 44H45L43 48H21ZM32 27 36 33 32 38 28 33Z',
  ],
  'north-sky':[
    'M15 22 36 13 49 27 26 40ZM23 39Q16 41 18 49 20 42 26 42Z',
    'M36 13 26 40 49 27 15 22Z',
  ],
  'sunfield':[
    'M25 43Q13 40 16 29 25 31 25 43ZM31 33Q20 28 25 18 34 24 31 33ZM34 27Q34 15 47 14 46 25 34 27ZM34 36Q38 24 50 31 44 39 34 36ZM26 45Q34 36 45 42 37 50 26 45Z',
    'M19 50 38 23 24 50Z',
  ],
  'mist-summit':pavilion,
  'agate-fork':[
    'M32 13 48 20 51 32 38 49 25 50 13 34 17 21ZM32 20 23 25 20 33 28 44 36 43 44 31 42 25Z',
    'M33 23 39 31 31 42 25 33Z',
  ],
  'poppy-pass':[
    'M26 49Q10 42 21 25 22 32 26 32 23 24 33 12 34 24 41 28 45 26 44 22 56 43 37 49 38 42 32 36 26 41 26 49Z',
    'M32 36Q25 48 32 51 40 48 32 36Z',
  ],
  'longwall':[
    'M14 23 26 17 36 21 47 15 50 23 37 29 26 25 14 31ZM14 34 26 28 37 32 50 27V33L37 39 26 35 14 40Z',
    'M16 43 26 38 37 42 49 37 47 43 37 48 26 44 21 47Z',
  ],
  'violet-shelf':[
    'M26 22 32 12 38 22 32 50ZM23 26 16 22 15 34 27 47ZM41 26 48 22 49 34 37 47Z',
    'M32 12 38 22 32 28Z',
  ],
  'icefield':[
    'M14 23 17 19 32 27 47 19 50 23 36 32 50 41 47 45 32 37 17 45 14 41 28 32ZM29 13H35V51H29Z',
    'M32 23 39 32 32 41 25 32Z',
  ],
  'west-light':tower,
  'orchard':petals,
  'cloud-dial':[
    'M13 39V23L21 17V38L25 43H17ZM51 39V23L43 17V38L39 43H47ZM24 48 28 39H36L40 48Z',
    'M32 12 35 23 42 26 35 29 32 40 29 29 22 26 29 23Z',
  ],
  'glass-hill':[
    'M15 39Q21 36 21 28 21 18 32 17 43 18 43 28 43 36 49 39L44 42H20ZM30 19V12H34V19Z',
    'M26 44H38Q35 54 26 44ZM28 28 33 23 38 28 33 33Z',
  ],
  'sun-hill':[
    'M32 31 19 21 25 14 32 25ZM33 32 42 17 49 24 38 32ZM32 33 45 43 39 50 32 39ZM31 32 22 47 15 40 26 32Z',
    'M27 32a5 5 0 1 0 10 0 5 5 0 1 0-10 0',
  ],
  'red-quarry':[
    'M11 41 16 27 23 23 26 38 29 14 38 17 41 35 46 26 52 42ZM24 45H43L31 50Z',
    'M29 20H39V24H29ZM16 31H24V35H16Z',
  ],
  'glacier-beacon':[
    'M16 47 22 32 19 28V24H45V28L42 32 48 47H36V39Q32 33 28 39V47Z',
    'M32 10 35 16 41 18 35 20 32 26 29 20 23 18 29 16Z',
  ],
  'snow-lanterns':[
    'M17 26 23 19H41L47 26V37L41 43H23L17 37ZM28 24Q20 32 28 39ZM36 24V39Q44 32 36 24Z',
    'M29 12H35V17H29ZM25 15H39V18H25ZM29 44H35V51H29Z',
  ],
  'polar-orbit':[
    'M15 35 35 14 41 21 21 41ZM35 29 46 19 51 25 40 34ZM31 35 44 47H37L31 42 25 47H18Z',
    'M16 13 19 19 25 21 19 23 16 29 13 23 10 21 13 19Z',
  ],
  'whale-fjord':[
    'M13 19Q24 15 32 26 42 15 51 20L45 25Q47 32 38 33L36 45H28L26 33Q17 33 19 25Z',
    'M15 45Q26 40 34 44 40 46 46 43 42 50 32 48 23 44 15 47Z',
  ],
  'ice-arch':[
    'M12 41 16 27 22 18 32 15 45 20 51 41H43Q40 21 32 22 24 21 21 41Z',
    'M32 28 37 36 32 46 27 36Z',
  ],
  'glow-cap':[
    'M12 31Q12 17 25 17 38 17 38 31H28L31 47H19L22 31ZM35 38Q37 29 44 29 51 29 52 38H46L48 45H38L40 38Z',
    'M42 12 44 17 49 19 44 21 42 26 40 21 35 19 40 17Z',
  ],
  'silk-pagoda':[
    'M32 11Q34 16 46 21H18Q30 16 32 11ZM25 23H39L47 29H17ZM23 31H41L50 37H14ZM21 39H43V45H35L32 40 29 45H21Z',
    'M17 47H47L32 51Z',
  ],
  'lotus-bay':[
    'M32 13Q43 27 32 39 21 27 32 13ZM15 24Q28 28 30 41 17 39 15 24ZM49 24Q36 28 34 41 47 39 49 24Z',
    'M12 39 32 44 52 39Q32 56 12 39Z',
  ],
  'red-sails':[
    'M30 13Q24 26 14 35H30ZM33 17Q46 24 49 35H33Z',
    'M11 37Q30 43 53 37L43 46H21ZM32 12 44 16 32 18Z',
  ],
  'wind-perch': [paw[0], 'M17 16Q28 17 31 27 19 28 17 16ZM34 26Q36 15 48 14 47 26 34 26ZM40 30 51 23 49 31Z'],
  'shale-creek': [paw[0], 'M26 24Q26 20 32 11 44 27 32 28 27 28 26 24ZM14 29 19 20 25 26 19 32ZM39 26 46 20 50 29 45 32Z'],
  'ward-crossing': [flag[0], 'M29 19 36 21 43 19Q44 26 36 31 28 26 29 19ZM20 43 32 33 45 43 32 39Z'],
  'wind-span': [flag[0], 'M29 20 37 24 45 18Q44 30 37 30 30 29 29 20ZM20 43 32 33 45 43 32 39Z'],
  'ridge-hike-0':cedar,
  'ridge-hike-1':[
    'M14 25H39Q46 25 42 20L37 22Q40 12 47 18T40 30H14ZM14 34H35Q46 35 39 45 34 50 29 42L35 43Q40 38 29 39H14Z',
    'M41 32H53L47 39Z',
  ],
  'ridge-hike-2':pavilion,
  'ridge-hike-3':feather,
};

export const AtlasMark = memo(function AtlasMark({kind,id,chapter}:MarkProps) {
  const tint = kind==='sky' && id.startsWith('sky-high-') ? 'cloud' : kind;
  const plate=fieldBrush(tint);
  const art = kind==='ruin' ? undefined : sites[id] ?? byKind[kind];
  return <svg className="atlas-mark" aria-hidden="true" viewBox="0 0 64 64"
    fill="#fffbee" fillRule="evenodd">
    {plate && plate.pixels>=48*(window.devicePixelRatio||1)
      ? <image href={plate.image.src} width="64" height="64"/>
      : <Rim tint={tint}/>}
    {art ? <>
      <path d={art[0]}/>
      {art[1] && <path d={art[1]} fill="#ffda77"/>}
    </> : <>
      <path d="M32 10 35 14 32 18 29 14ZM24 46 32 49 40 46 32 54Z" fill="#ffda77"/>
      <text x="32" y="40" textAnchor="middle" fontFamily="system-ui,sans-serif"
        fontSize="23" fontWeight="700" letterSpacing="-.5">{chapter}</text>
    </>}
  </svg>;
});
