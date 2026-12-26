import { memo, useId, type ReactNode } from 'react';

// Keep a common oblique light source across the travel menu and the field.
// Each drawing shares its gradient stops between the fill and small details.
const enamels = {
  honey: ['#fff4a5', '#ffce56', '#d48a23'],
  mango: ['#ffe1a2', '#fdaf55', '#cc693d'],
  coral: ['#ffa68a', '#f97961', '#c74751'],
  berry: ['#ffbdd2', '#fa85a5', '#cc5179'],
  sea: ['#9df5db', '#33c9b4', '#058482'],
  blue: ['#aff8f7', '#57bfe7', '#3976bb'],
  iris: ['#e0d4ff', '#ac9bed', '#6765bd'],
  leaf: ['#f8ffb7', '#94ddb0', '#489c81'],
  milk: ['#fffef6', '#fff4d9', '#efc78d'],
  pearl: ['#f2ffff', '#d8f4ff', '#8fb7d6'],
  cocoa: ['#f7cd93', '#b57555', '#79434a'],
  night: ['#81aab7', '#427183', '#254558'],
} as const;

type Colour = keyof typeof enamels;
type Paint = (name: Colour) => string;
const ink = '#26485a';
const cream = '#fffbed';

function shell(d: string, fill: string) {
  return <path d={d} fill={fill}/>;
}
function shine(d: string) {
  return <path d={d} fill="none" stroke="#fff" strokeOpacity=".74" strokeWidth="1.65"/>;
}
function star(x: number, y: number, radius: number, fill: string, rim = false) {
  const d = 'M-1-9Q0-11 1-9L4-4 9-3Q11-3 9-1L6 3 6 8Q6 10 4 9L0 7-5 9Q-7 10-6 7L-5 3-9-1Q-11-3-9-3L-3-4Z';
  return <g transform={`translate(${x} ${y}) scale(${radius / 10})`} strokeWidth="1.35">
    {rim && <path d={d} stroke={cream} strokeWidth="3.3"/>}
    <path d={d} fill={fill}/>
  </g>;
}
function sparkle(x: number, y: number, r = 4) {
  return <path transform={`translate(${x} ${y}) scale(${r / 4})`} stroke="none" fill="#fff"
    d="M0-5Q1-1 5 0 1 1 0 5-1 1-5 0-1-1 0-5"/>;
}
function face(x: number, y: number, span: number) {
  return <g transform={`translate(${x} ${y}) scale(${span / 10})`} stroke="none">
    <path fill="#ff897a" d="M-10 3a2 1.3 0 1 0 4 0 2 1.3 0 1 0-4 0M6 3a2 1.3 0 1 0 4 0 2 1.3 0 1 0-4 0"/>
    <g fill={ink}>
      <ellipse cx="-5.5" rx="1.6" ry="2.45"/><ellipse cx="5.5" rx="1.6" ry="2.45"/>
    </g>
    <g fill="white"><circle cx="-5.9" cy="-.8" r=".65"/><circle cx="5.1" cy="-.8" r=".65"/></g>
    <path d="M-1.7 2Q0 4.4 1.7 2" stroke={ink} strokeWidth="1.5" fill="none"/>
  </g>;
}
function paw(x: number, y: number, size: number, fill: string) {
  return <g transform={`translate(${x} ${y}) scale(${size / 10})`} fill={fill} strokeWidth="1.8">
    <ellipse cx="-7.5" cy="-2" rx="2.6" ry="3.6" transform="rotate(-20 -7.5 -2)"/>
    <ellipse cy="-6" rx="3" ry="3.8"/>
    <ellipse cx="7.5" cy="-2" rx="2.6" ry="3.6" transform="rotate(20 7.5 -2)"/>
    <path d="M-6 4Q0-4 6 4C11 12 3 9 0 9S-11 12-6 4Z"/>
  </g>;
}
function cloud(p: Paint) {
  return <>
    {shell('M11 24C2 24 1 12 10 11 13 1 27 1 29 12 38 11 40 24 30 24Z', p('pearl'))}
    {shine('M14 12Q16 7 21 8')}
  </>;
}
const disc = 'M4 20a16 16 0 1 0 32 0 16 16 0 1 0-32 0';
const spark = 'M19 17 12 27H19L17 36 30 23H23L28 17Z';

const shapes = {
  bag: (p: Paint) => <>
    {shell('M8 18Q6 10 14 8C14 1 26 1 26 8Q34 9 33 18L36 22V29Q36 33 31 33Q29 36 25 36H14Q10 36 9 33 4 33 4 29V23Q4 19 8 18Z', p('mango'))}
    <path fill={p('cocoa')} d="M15 8Q15 3 20 3Q25 3 25 8ZM9 19H8Q4 19 4 23V27H9ZM31 19Q36 19 36 23V27H31Z"/>
    <rect x="8" y="9" width="24" height="27" rx="6" fill={p('honey')}/>
    <rect x="11" y="22" width="18" height="11" rx="3.5" fill={p('sea')}/>
    <path fill={p('coral')} d="M7 15Q7 8 14 8H26Q33 8 33 15V17Q32 21 20 21T7 17Z"/>
    {shine('M10 15Q10 11 15 11H17M14 26H19')}
    {star(20, 20, 6, p('honey'))}
  </>,
  traveller: (p: Paint) => <>
    {shell('M5 23Q3 19 6 16Q5 5 19 4Q33 3 35 16L33 21Q37 27 31 30Q28 36 20 36Q9 36 7 29Q3 28 5 23Z', p('cocoa'))}
    <path fill={p('milk')} d="M9 22Q16 21 18 16L23 21 24 18 31 22C36 40 4 40 9 22Z"/>
    {face(20, 26, 11)}
    <path fill={p('sea')} d="M6 17C3 2 29-2 34 14Q20 11 6 17Z"/>
    <path fill={p('honey')} d="M7 14Q26 8 35 14Q39 18 32 18Q15 16 7 21Q3 22 4 18Z"/>
    {shine('M10 11Q12 8 16 8')}
    {star(26, 12, 5.8, p('coral'))}
  </>,
  companion: (p: Paint) => <>
    {shell('M6 18C6 12 4 1 10 5L17 11Q20 10 24 11L31 5Q36 2 34 18C42 30 30 36 20 36S-2 30 6 18Z', p('mango'))}
    <path stroke="none" fill="#db5558" d="M9 15V9L14 13ZM26 13 31 9 31 15Z"/>
    <path fill={p('milk')} stroke="none" d="M6 26Q6 20 13 20L20 23 27 20Q34 20 34 26C31 37 9 37 6 26"/>
    {face(20, 24, 13)}
    {star(20, 15, 4.6, p('honey'))}
    {shine('M8 19L10 18')}
  </>,
  map: (p: Paint) => <>
    {shell('M4 12Q4 10 6 10L15 6 25 10 33 7Q36 6 36 9V29Q36 31 34 31L25 35 15 31 6 35Q4 36 4 33Z', p('milk'))}
    <path stroke="none" fill={p('leaf')} d="M6 13 15 9 22 12 16 18 10 17 6 22ZM18 23 26 18 34 21 34 29 25 32 18 29Z"/>
    <path fill="none" stroke="#a76335" strokeOpacity=".6" strokeWidth="1.5" d="M15 8V30M25 11V33"/>
    <path fill="none" stroke="#884244" strokeDasharray="2 4" d="M8 28Q12 20 16 23T26 20"/>
    {shell('M19 12a8 8 0 0 1 16 0Q35 17 27 24 19 17 19 12Z', p('coral'))}
    <circle cx="27" cy="12" r="3.1" fill={cream} stroke="none"/>
  </>,
  camp: (p: Paint) => <>
    {shell('M4 30 15 13V5Q15 3 17 4L29 7 17 11V14L25 16 36 31Q37 34 34 34H6Q2 34 4 30Z', p('honey'))}
    <path fill={p('coral')} d="M16 13V4L30 7 16 12ZM16 13 25 16 36 31Q37 34 34 34H27Z"/>
    <path fill={p('night')} d="M10 34 16 23 22 34Z"/>
    {shine('M10 26L15 18')}
    {sparkle(25, 22, 3)}
  </>,
  trainer: (p: Paint) => <>
    {shell('M11 7Q14 3 22 4Q34 5 34 18Q37 22 33 26L29 28Q27 36 18 36Q8 36 7 23Q1 22 4 17L7 15Z', p('cocoa'))}
    <path fill={p('milk')} d="M9 21 22 15 28 21 30 26C28 39 7 39 9 21Z"/>
    {face(18, 26, 10)}
    <path fill={p('coral')} d="M7 17Q8 3 21 4Q35 5 34 19L25 17Z"/>
    <path fill={p('blue')} d="M4 17Q16 10 27 17Q28 19 23 20L6 22Q2 21 4 17Z"/>
    <path strokeWidth="2" fill={p('honey')} d="M27 10 30 14 26 17 22 13Z"/>
    {shine('M12 11Q14 8 18 8')}
  </>,
  guide: (p: Paint) => <>
    {shell('M6 10Q6 5 12 5H31Q33 5 33 8V29L35 33Q35 35 32 35H11Q6 35 6 30Z', p('sea'))}
    <path fill={p('milk')} d="M33 27H12Q6 27 6 31Q6 35 12 35H34L32 31Z"/>
    <path fill={p('honey')} d="M23 31H29V37L26 35 23 37Z"/>
    <path d="M13 6V26" stroke="#185773" strokeWidth="1.5"/>
    {paw(22, 16, 8, p('honey'))}
    {shine('M9 14V11Q9 8 12 8')}
  </>,
  explore: (p: Paint) => <>
    {shell('M23 29A13.5 13.5 0 1 1 29 23L35 29Q38 32 35 35T29 35Z', p('mango'))}
    <circle cx="17" cy="17" r="13.5" fill={p('honey')}/>
    <circle cx="17" cy="17" r="9.6" fill={p('sea')}/>
    <path d="M26 31 31 26"/>
    {sparkle(17, 17, 6)}
    {shine('M8 12L11 9')}
  </>,
  capture: (p: Paint) => <>
    {shell('M10 17V13a10 10 0 0 1 20 0V17Q35 17 35 22V31Q35 36 30 36H10Q5 36 5 31V22Q5 17 10 17ZM16 17H24V13a4 4 0 0 0-8 0Z', p('pearl'))}
    <rect x="5" y="16" width="30" height="20" rx="5" fill={p('honey')}/>
    <path fill={p('coral')} d="M20 32C4 24 16 17 20 22C24 17 36 24 20 32Z"/>
    {shine('M9 23Q9 20 12 20')}
  </>,
  workshop: (p: Paint) => <>
    {shell('M17 6 11 10 4 22 11 26 14 22 13 34Q20 37 28 34L27 22 30 26 36 22 29 10 24 6Q21 15 17 6Z', p('sea'))}
    <path fill={p('coral')} d="M12 10 16 6Q20 10 24 6L28 10Q24 17 20 17T12 10Z"/>
    <path fill={p('honey')} d="M4 22 7 18 14 22 11 26ZM36 22 33 18 27 22 30 26Z"/>
    {star(20, 24, 5.5, p('honey'))}
    {shine('M12 14L10 17')}
  </>,
  hoof: (p: Paint) => <>
    {shell('M11 12Q7 1 14 5L20 9Q32 1 34 15L36 26 31 25Q34 36 28 36L17 33 19 26Q13 33 6 28Q0 24 7 18Z', p('mango'))}
    <path fill={p('cocoa')} d="M18 10C27 2 35 8 34 17L36 26 30 23 32 32 26 28Q26 16 18 10Z"/>
    <path fill={p('milk')} d="M7 19Q14 19 14 28C7 33-1 25 7 19Z"/>
    <ellipse cx="16" cy="17" rx="1.8" ry="2.4" stroke="none" fill={ink}/>
    <path d="M8 24H9M14 26Q22 25 25 17" fill="none"/>
    {star(26, 17, 5, p('honey'))}
  </>,
  ruins: (p: Paint) => <>
    {shell('M4 15 18 5Q20 3 22 5L36 15 34 19H31V30H34L36 35H4L6 30H9V19H5Z', p('milk'))}
    <path fill={p('iris')} d="M4 15 18 5Q20 3 22 5L36 15 34 19H5Z"/>
    <path fill={p('night')} d="M15 30V19H25V30Z"/>
    <path d="M9 30H31"/>
    {star(20, 13, 5.6, p('honey'))}
  </>,
  camera: (p: Paint) => <>
    {shell('M4 14Q4 10 8 10H13L16 6H24L27 10H32Q36 10 36 14V29Q36 34 31 34H9Q4 34 4 29Z', p('mango'))}
    <path fill={p('milk')} d="M4 17V14Q4 10 8 10H13L16 6H24L27 10H32Q36 10 36 14V17Z"/>
    <circle cx="20" cy="22" r="9" fill={p('night')}/>
    <circle cx="20" cy="22" r="6" fill={p('blue')} strokeWidth="1.4"/>
    {shine('M17 21L19 19M8 14H11')}
    {sparkle(31, 10, 4)}
  </>,
  cottage: (p: Paint) => <>
    {shell('M7 21Q1 21 5 16L18 6Q20 4 23 6L35 16Q39 20 33 21V32Q33 35 29 35H11Q7 35 7 32Z', p('milk'))}
    <path fill={p('coral')} d="M5 16 18 5Q20 4 23 6L35 16Q38 22 32 21L20 13 8 21Q1 21 5 16Z"/>
    <path fill={p('sea')} d="M15 35V27a5 5 0 0 1 10 0V35Z"/>
    <circle cx="22" cy="30" r="1.3" fill={ink} stroke="none"/>
    {shine('M10 15L16 10')}
  </>,
  letter: (p: Paint) => <>
    {shell('M4 12Q4 8 8 8H32Q36 8 36 12V29Q36 32 32 32H8Q4 32 4 29Z', p('honey'))}
    <path fill={p('milk')} d="M4 29 20 18 36 29Q36 32 32 32H8Q4 32 4 29ZM4 12Q4 8 8 8H32Q36 8 36 12L20 24Z"/>
    <circle cx="20" cy="22" r="6.6" fill={p('coral')}/>
    {star(20, 22, 4, p('honey'))}
    {shine('M8 11H15')}
  </>,
  timing: (p: Paint) => <>
    {shell('M6 32A16 16 0 1 1 34 32L27 29Q20 26 13 29Z', p('sea'))}
    <path fill={p('night')} d="M10 30A12 12 0 1 1 30 30L24 28H16Z"/>
    {shine('M11 22H13M15 15L16 16M20 13V15')}
    <path fill={p('coral')} d="M17 23 29 15 23 27Z"/>
    <circle cx="20" cy="25" r="4.5" fill={p('honey')}/>
  </>,
  clear: (p: Paint) => <>
    {shell('M17 9 20 4 24 9 31 8 31 15 36 20 31 24 32 32 25 31 20 36 15 31 8 32 9 25 4 20 9 16 8 8Z', p('mango'))}
    <circle cx="20" cy="20" r="11.4" fill={p('honey')}/>
    {face(20, 21, 9)}
    {shine('M14 15L17 13')}
  </>,
  moon: (p: Paint) => <>
    {shell('M20 5C-1 6 0 35 20 35Q32 35 35 23C23 29 13 14 20 5Z', p('honey'))}
    {star(29, 12, 6.4, p('iris'), true)}
    <path d="M10 22Q12 26 15 23" fill="none"/>
    {shine('M10 17L12 13')}
  </>,
  sunset: (p: Paint) => <>
    {shell('M5 24H9A11 11 0 1 1 31 24H35L32 29H8Z', p('coral'))}
    <path d="M20 5V8M6 10 9 13M34 10 31 13M12 34H28" stroke={cream} strokeWidth="5.5"/>
    <path d="M6 24H34M20 5V8M6 10 9 13M34 10 31 13M12 34H28" strokeWidth="3"/>
    <path fill={p('honey')} d="M9 23A11 11 0 1 1 31 23Z"/>
    {shine('M14 18L17 16')}
  </>,
  rain: (p: Paint) => <>
    {cloud(p)}
    <path fill={p('blue')} d="M14 22Q16 32 11 32T14 22ZM25 24Q29 36 22 36T25 24Z"/>
  </>,
  snow: (p: Paint) => <>
    {shell(disc, p('blue'))}
    <path d="M20 8V32M10 14 30 26M10 26 30 14M16 11 20 14 24 11M16 29 20 26 24 29M11 18 15 17 14 13M26 27 25 23 29 22M11 22 15 23 14 27M26 13 25 17 29 18" stroke="white" strokeWidth="2.8" fill="none"/>
  </>,
  storm: (p: Paint) => <>
    {cloud(p)}
    <path d={spark} fill={p('honey')}/>
  </>,
  sail: (p: Paint) => <>
    {shell('M4 26H7L20 4 33 26H36L31 34H10Z', p('milk'))}
    <path d="M20 4 33 26H20Z" fill={p('coral')}/>
    <path d="M4 26H36L31 34H10Z" fill={p('sea')}/>
    {shine('M11 29H17')}
  </>,
  panels: (p: Paint) => <>
    {(['sea', 'honey', 'blue', 'sea'] as const).map((colour, i) =>
      <rect key={i} fill={p(colour)} x={4 + i % 2 * 18} y={i > 1 ? 22 : 4} width="14" height="14" rx="4.5"/>)}
    {shine('M8 9H11M26 9H29M8 27H11M26 27H29')}
  </>,
  close: () => <path d="M10 10 30 30M10 30 30 10" stroke="currentColor" strokeWidth="3.1"/>,
  retry: (p: Paint) => <>
    {shell('M8 12A15 15 0 1 1 6 27L12 24A9 9 0 1 0 14 16L19 19 4 23 5 7Z', p('sea'))}
    {shine('M14 10Q18 7 23 8')}
  </>,
  exit: (p: Paint) => <>
    {shell('M5 9Q5 5 9 5H23Q26 5 26 9V30Q26 34 23 34H8Q5 34 5 31Z', p('night'))}
    <path d="M5 8 17 5V36L5 32Z" fill={p('mango')}/>
    <circle cx="13" cy="22" r="1.6" stroke="none" fill={ink}/>
    {shell('M20 16H26V11L36 20 26 29V24H20Z', p('sea'))}
  </>,
  sprint: (p: Paint) => <>
    {shell('M6 21 14 6 25 10 24 18 34 26Q39 33 31 34H17L5 26Z', p('coral'))}
    <path fill={p('milk')} d="M5 21 18 29H35Q37 34 31 34H17L4 26Z"/>
    <path fill={p('honey')} d="M14 6 26 10 24 15 11 11Z"/>
    {shine('M23 18L20 21M27 21L24 24')}
    <path d="M4 12H9M4 16H7"/>
  </>,
  touch: (p: Paint) => <>
    {shell('M11 30 4 22Q3 16 9 18L14 22V8Q17 2 20 8V15Q23 11 26 16Q29 14 31 18Q37 16 35 25L30 35H15Z', p('milk'))}
    <path d="M13 30H33L30 36H15Z" fill={p('sea')}/>
    {sparkle(20, 23)}
    {star(29, 9, 5, p('honey'), true)}
  </>,
  jump: (p: Paint) => <>
    {shell('M5 18 18 5Q20 3 22 5L35 18Q37 22 33 22H27V30H13V22H7Q3 22 5 18Z', p('leaf'))}
    {shine('M12 17L19 10')}
    <path d="M13 35H27" stroke={cream} strokeWidth="6"/>
    <path d="M13 35H27" strokeWidth="3.5"/>
  </>,
  evade: (p: Paint) => <>
    {shell('M4 28 14 20 9 12 20 9 26 19 16 30Z', p('iris'))}
    {shell('M17 32 25 20 19 8 29 6 36 20 27 34Z', p('blue'))}
    {shine('M25 10L28 16')}
  </>,
  call: (p: Paint) => <>
    {shell(disc, p('coral'))}
    {paw(20, 20, 12, p('honey'))}
    {shine('M9 13L12 10')}
  </>,
  flight: (p: Paint) => <>
    {shell('M6 31Q3 19 14 14Q26 12 34 5Q37 12 31 17H35Q34 24 27 26L30 28Q21 37 6 31Z', p('pearl'))}
    <path d="M31 17Q28 20 22 21M27 26 20 27" fill="none"/>
    {star(11, 27, 8, p('honey'))}
    {shine('M15 18L21 16')}
  </>,
  land: (p: Paint) => <>
    {shell('M14 5H26V15H33L20 29 7 15H14Z', p('blue'))}
    {shell('M5 30 20 33 35 30V35H5Z', p('leaf'))}
    {shine('M18 9V15')}
  </>,
  guard: (p: Paint) => <>
    {shell('M5 11 20 4 35 11Q35 29 20 36 5 29 5 11Z', p('honey'))}
    <path d="M10 14 20 9 30 14Q30 25 20 31 10 25 10 14Z" fill={p('blue')}/>
    {star(20, 20, 6.5, p('milk'))}
    {shine('M9 13L17 9')}
  </>,
  assist: (p: Paint) => <>
    {shell('M20 35Q4 25 4 15C4 5 15 3 20 11C25 3 36 5 36 15Q36 25 20 35Z', p('berry'))}
    <path d="M20 14V25M14.5 19.5H25.5" stroke="white" strokeWidth="4.5"/>
    {shine('M8 15Q8 11 12 11')}
  </>,
  swap: (p: Paint) => <>
    {shell('M6 17Q6 10 13 10H24V4L36 14 24 22V17Z', p('sea'))}
    {shell('M34 23Q34 30 27 30H16V36L4 26 16 18V23Z', p('honey'))}
    {shine('M13 13H18')}
  </>,
  shop: (p: Paint) => <>
    {shell('M7 17 9 6H31L34 17V31Q34 35 30 35H10Q7 35 7 31Z', p('milk'))}
    <path fill={p('sea')} d="M12 35V23H20V35ZM24 24H30V29H24Z"/>
    <path fill={p('coral')} d="M4 15 9 6H31L36 15Q36 22 28 18Q23 22 20 18Q16 22 12 18Q4 22 4 15Z"/>
    <path fill={cream} stroke="none" d="M15 7H19V17Q16 20 13 17ZM23 7H27L31 17Q27 20 24 17Z"/>
  </>,
  badge: (p: Paint) => <>
    {shell('M10 18H30L34 35 25 32 20 36 15 32 6 35Z', p('coral'))}
    <circle cx="20" cy="17" r="13" fill={p('honey')}/>
    {star(20, 17, 8.5, p('mango'))}
    {shine('M11 14L14 10')}
  </>,
  duel: (p: Paint) => <>
    {[0, 1].map(i => <g key={i} transform={i ? 'translate(40) scale(-1 1)' : undefined}>
      <path d="M5 5 13 7 30 25 25 30 7 13Z" fill={p('pearl')}/>
      <path d="M23 30 31 36 36 31 30 23ZM20 31 31 20 34 24 24 34Z" fill={p(i ? 'honey' : 'coral')}/>
    </g>)}
  </>,
  trophy: (p: Paint) => <>
    {shell('M10 6H30V10H36Q36 22 27 22L23 26V30H29V35H11V30H17V26L13 22Q4 22 4 10H10Z', p('honey'))}
    <path d="M10 10Q10 27 20 27T30 10M17 30H23" fill="none"/>
    {star(20, 16, 6, p('coral'))}
  </>,
} satisfies Record<string, (paint: Paint) => ReactNode>;

export type VoyageMark = keyof typeof shapes;

export const VoyageIcon = memo(function VoyageIcon({ name }: { name: VoyageMark }) {
  // Duplicate marks coexist on the HUD and in dialogs. Scope each paint server to
  // its instance and only mount colours actually used by this drawing.
  const id = useId();
  const used = new Set<Colour>();
  const drawing = shapes[name](colour => {
    used.add(colour);
    return `url(#${id}-${colour})`;
  });
  return <svg className="voyage-icon" data-mark={name} width="32" height="32" viewBox="0 0 40 40"
    strokeLinejoin="round" strokeLinecap="round" focusable="false" aria-hidden="true">
    <defs>
      {Array.from(used, colour => {
        const [light, body, shade] = enamels[colour];
        return <radialGradient key={colour} id={`${id}-${colour}`} cx=".33" cy=".21" r=".89">
          <stop stopColor={light}/><stop offset=".55" stopColor={body}/><stop offset="1" stopColor={shade}/>
        </radialGradient>;
      })}
    </defs>
    <g fill="none" stroke={ink} strokeWidth="1.16" strokeOpacity=".76" strokeLinejoin="round" strokeLinecap="round">
      {drawing}
    </g>
  </svg>;
});
