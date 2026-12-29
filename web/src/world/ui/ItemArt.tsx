import { memo, useId } from 'react';

// All inks are local to the instance. The same item can appear in a shop,
// a tooltip and the quick slots simultaneously, including through portals.
const washes = {
  'heal-low':       ['#ffd898', '#ff6365', '#dd264d', '#721b48'],
  'heal-mid':       ['#fff4b4', '#ff9aac', '#ee5487', '#872e67'],
  'heal-high':      ['#fff0bc', '#ff9d52', '#e53142', '#711c54'],
  'heal-full':      ['#fffee0', '#ffdc6d', '#f98935', '#b33243'],
  'cleanse-all':    ['#f6ffff', '#7df4dd', '#13bdc4', '#225584'],
  'power-tonic':    ['#ffdc79', '#ff6d28', '#d52626', '#681d39'],
  'ward-tonic':     ['#e5ffff', '#72e4ff', '#5285ed', '#3e3c95'],
  'cure-poison':    ['#fff7bd', '#e3de80', '#91b764', '#2b745c'],
  'cure-freeze':    ['#fffcb5', '#ffbb38', '#ff6132', '#b62655'],
  'cure-confusion': ['#d3ffff', '#75cccb', '#387b92', '#28345b'],
  'bell-resonance': ['#fffab0', '#ffcd63', '#dc8539', '#873847'],
  'bell-strong':    ['#c3fcff', '#65bada', '#4555a2', '#292255'],
  'seal-boss':      ['#ffefb2', '#ff8a60', '#c13359', '#582256'],
  'chip-knowledge': ['#fff5bf', '#ff905b', '#eb3950', '#7d226b'],
  'crystal-guard':  ['#d7fff4', '#55e2d0', '#168bb7', '#203675'],
  'dust-exp':       ['#efc3ff', '#af82ee', '#6951b5', '#382862'],
  'pattern-wind':   ['#e5ffb4', '#8de78a', '#22b89b', '#136763'],
  'pattern-tide':   ['#bcfaff', '#3edbe7', '#218bc5', '#264085'],
  'pattern-rock':   ['#fff09d', '#f7af48', '#d56839', '#80304a'],
  'skill-shard':    ['#d3ffff', '#56e8df', '#177997', '#233c73'],
  'sky-plume':      ['#ffffe2', '#a5ffed', '#38ccd2', '#4067af'],
  'sea-tear':       ['#d6ffff', '#52eaff', '#2275e2', '#333080'],
  'dragon-scale':   ['#fff2a2', '#ff9d36', '#dd4c29', '#651d3d'],
  mistleaf:         ['#f1ff92', '#7fdd68', '#1ea777', '#12576a'],
  sunberry:         ['#fff789', '#ffc134', '#fa6521', '#af2443'],
  tidesalt:         ['#f7ffff', '#bef9ff', '#67c7ec', '#476aac'],
  frostbud:         ['#fffffa', '#b9edff', '#6aa4fb', '#704cbc'],
  emberroot:        ['#ffe391', '#ff8851', '#cf3930', '#782146'],
  starcap:          ['#ffcca2', '#d38aed', '#8141bd', '#422663'],
  unlisted:         ['#bfefd2', '#56c2a0', '#1e7d77', '#193c58'],
} as const;

type Motif = keyof typeof washes;
const ink = '#182e43', dark = '#164852', pine = '#146254', cocoa = '#783c38';
const paper = '#ffebae', gleam = '#fffde2', mist = '#c8f8ff';

// Broad silhouettes and smaller, unstroked washes keep the same artwork
// legible at quick-slot size. No blur, filter surfaces or embedded bitmaps.
function shape(d: string, fill: string, width = 2.2, stroke = ink) {
  return <path d={d} fill={fill} stroke={stroke} strokeWidth={width} />;
}
function wash(d: string, fill: string) {
  return <path d={d} fill={fill} />;
}
function pen(d: string, stroke: string, width = 1.8) {
  return <path d={d} stroke={stroke} strokeWidth={width} />;
}
function dot(cx: number, cy: number, r: number, fill: string, stroke?: string) {
  return <circle cx={cx} cy={cy} r={r} fill={fill} stroke={stroke} strokeWidth={stroke ? 1.6 : undefined} />;
}
function sparkle(x: number, y: number, r: number, fill = gleam) {
  return <path transform={'translate('+x+' '+y+') scale('+r+')'}
    d="M0-1Q.14-.14 .84 0Q.14.14 0 1Q-.14.14-.84 0Q-.14-.14 0-1Z" fill={fill} />;
}

// The split stopper and the lip sit in front of the glass shoulder.
function stopper(gold: string) {
  return <>
    {shape('M24 13L22 6Q32 1 42 6L40 13Z', '#ba6343')}
    {wash('M24 6Q31 3 40 6Q34 10 24 7Z', '#ffce73')}
    {pen('M28 9L29 12M37 8V11', cocoa, 1.4)}
    {shape('M21 12Q32 10 43 12L42 18Q32 21 22 18Z',gold,1.9)}
    {pen('M24 14L32 13.5',gleam)}
  </>;
}
function remedy(id: 'heal-low' | 'heal-mid' | 'heal-high' | 'heal-full' | 'cleanse-all' | 'power-tonic' | 'ward-tonic',
  dye: string, gold: string) {
  switch (id) {
    case 'heal-low':
      return <>
        {shape('M25 15H39V24C60 32 55 60 32 60S4 32 25 24Z','#b4e1e7')}
        {wash('M24 26L28 24V17H35V26Q46 31 47 39L15 37Q17 30 24 26Z','#eefef8')}
        {shape('M15 37C24 30 34 40 49 34C54 47 44 57 32 57C19 57 12 48 15 37Z',dye,1.3,'#9d3447')}
        {pen('M18 37C27 34 35 41 47 36','#ffdb9d',1.6)}
        {wash('M32 44C27 37 19 44 32 52C45 44 37 37 32 44Z',gleam)}
        {pen('M20 39Q17 43 20 47M44 48L42 50',gleam,2.6)}
        {stopper(gold)}
        {shape('M25 21Q15 9 6 14Q12 24 25 21Z','#66ca72',1.7)}
        {pen('M12 16L24 21',pine,1.4)}
        {dot(26,24,2.7,gold,cocoa)}
      </>;
    case 'heal-mid':
      return <>
        {shape('M25 15H39V23C52 22 60 31 54 42C50 51 40 55 32 60C24 55 14 51 10 42C4 31 12 22 25 23Z','#f4d2dc')}
        {wash('M15 33Q17 26 30 26V18H35V26Q48 26 50 32L33 39Z','#fff8e9')}
        {shape('M12 35C22 40 41 28 52 34Q56 43 32 56Q10 44 12 35Z',dye,1.3,'#ab4167')}
        {pen('M17 36Q29 37 42 33M17 30L21 28',gleam,2.5)}
        {shape('M22 20Q12 11 7 21L14 21L11 28Q22 26 22 20ZM42 20Q51 11 57 21L50 21L53 28Q42 26 42 20Z','#de4469',1.7)}
        {stopper(gold)}
        {pen('M23 19Q30 27 32 40Q35 25 41 19',cocoa,1.5)}
        {shape('M32 36C25 30 20 39 26 42C22 48 31 51 32 46C36 51 43 46 38 42C44 36 37 32 32 36Z',gleam,1.5,'#ab4965')}
        {dot(32,41,3.2,gold)}
        {dot(43,38,1.6,gleam)}
      </>;
    case 'heal-high':
      return <>
        {shape('M25 16H39L40 23L52 32L46 54L32 61L18 54L12 32L24 23Z',mist)}
        {wash('M14 32L28 25L29 17H35L36 25L49 32L31 38Z','#faffff')}
        {shape('M16 33Q31 37 48 32L43 52L32 57L21 52Z',dye,1.5,'#9a3152')}
        {wash('M20 36L26 37L30 54L23 50ZM40 35L44 34L40 50L34 54Z','#ffad66')}
        {shape('M12 31L5 27L9 40L15 42L19 50L22 49L19 37ZM52 31L59 27L55 40L49 42L45 50L42 49L45 37Z',gold,1.8)}
        {pen('M23 25L17 30M21 38L23 44',gleam,2.8)}
        {stopper(gold)}
        {shape('M21 19L32 21L43 19L37 28L32 32L26 27Z',gold,1.7)}
        {shape('M32 20L36 25L32 29L28 25Z',dye,1.2,cocoa)}
        {sparkle(32,42,8)}
      </>;
    case 'heal-full':
      return <>
        {shape('M23 26C15 25 10 16 4 14Q3 25 9 29L5 28Q6 36 15 39L10 39Q16 47 24 45ZM41 26C49 25 54 16 60 14Q61 25 55 29L59 28Q58 36 49 39L54 39Q48 47 40 45Z','#fff5c9')}
        {pen('M8 22L17 30M10 32L17 36M56 22L47 30M54 32L47 36','#d89540',2.1)}
        {shape('M24 17H40V24L50 32V44L39 56L32 61L25 56L14 44V32L24 24Z',gold)}
        {shape('M31 22L19 34L20 43L32 55L44 43L45 34L33 22Z',dye,1.9,cocoa)}
        {wash('M20 35L29 27L25 40L32 53L21 43Z','#ffda6c')}
        {shape('M32 3L41 11L36 20H28L23 11Z','#36d7bc',1.9)}
        {wash('M25 11L32 5L30 12L36 17L32 18Z',mist)}
        {shape('M18 12L27 17L32 14L37 17L46 12L42 23L32 26L22 23Z',gold,1.9)}
        {shape('M32 26L35 35L43 37L35 40L32 49L29 40L21 37L29 35Z',gleam,1.4,'#bd542f')}
        {dot(32,37,2.5,'#38dac4')}
      </>;
    case 'cleanse-all':
      return <>
        {shape('M25 16H39C37 26 49 29 51 41C53 51 44 58 32 60C20 58 11 51 13 41C15 29 27 26 25 16Z','#d7faf4')}
        {wash('M40 28Q51 33 49 46L39 48Q44 40 36 29L34 17H37Z','#80c8d3')}
        {shape('M17 40Q25 42 32 37Q41 30 47 38Q54 53 32 57Q13 54 17 40Z',dye,1.4,'#1c818d')}
        {pen('M20 35L25 29M20 43Q29 43 36 38',gleam,2.4)}
        {stopper(gold)}
        {shape('M31 56Q21 41 6 42Q8 56 31 56ZM33 56Q42 41 58 42Q56 56 33 56Z','#32bd97',1.7)}
        {shape('M32 58Q22 54 18 45Q24 45 28 47Q27 41 32 36Q37 41 36 47Q40 45 46 45Q42 54 32 58Z',gleam,1.7,dark)}
        {dot(32,51,3.1,gold)}
        {sparkle(45,25,5,'#61f2d1')}
      </>;
    case 'power-tonic':
      return <>
        {shape('M24 16H40L43 24L54 29L49 51L32 60L15 51L10 29L21 24Z','#632438')}
        {shape('M24 21L32 24L40 21L50 31L45 49L32 56L19 49L14 31Z',dye,1.6,cocoa)}
        {wash('M14 32L25 25L19 35L22 45ZM44 31L47 32L42 46L38 48Z','#ff9e49')}
        {shape('M17 37L8 31L6 16L16 26L23 27ZM47 37L56 31L58 16L48 26L41 27Z',gold,1.9)}
        {stopper(gold)}
        {shape('M32 52C18 49 22 38 26 35L29 40Q28 32 35 27Q34 34 39 37Q44 43 38 49Z',gleam,1.5,'#ad3226')}
        {wash('M31 50Q27 47 34 39Q33 43 36 44Q38 50 31 50Z','#f36028')}
        {pen('M16 30L20 28M21 46L24 49',gleam,2.3)}
      </>;
    case 'ward-tonic':
      return <>
        {shape('M24 16H40L41 22L52 27L55 41L50 53L39 59H25L14 53L9 41L12 27L23 22Z',mist)}
        {wash('M15 28L26 24L28 18H35V26L45 29L26 36Z',gleam)}
        {shape('M14 32Q26 37 38 32Q46 29 51 34V43L46 51L38 56H26L18 51L13 43Z',dye,1.6,'#365694')}
        {shape('M20 29L12 36L6 30L10 22H17ZM44 29L52 36L58 30L54 22H47Z',gold,1.9)}
        {pen('M17 37V42L20 47M24 27L29 25',gleam,2.5)}
        {stopper(gold)}
        {shape('M19 34L32 28L45 34Q45 48 32 55Q19 48 19 34Z',gold,1.6)}
        {shape('M22 36L32 32L42 36Q41 46 32 51Q23 46 22 36Z','#3373ba',1.3,'#214679')}
        {wash('M25 43Q22 40 27 39C27 34 36 33 36 39Q41 38 39 43Z',gleam)}
        {pen('M29 46H35',mist,1.4)}
      </>;
  }
}

function curio(id: 'cure-poison' | 'cure-freeze' | 'cure-confusion' | 'bell-resonance' | 'bell-strong' | 'seal-boss',
  dye: string, gold: string) {
  switch (id) {
    case 'cure-poison':
      return <>
        {shape('M24 19L15 9L24 10L28 4L36 9L46 6L39 19C44 22 55 34 54 47Q53 58 41 58L33 56L21 59Q7 58 9 45Q10 31 24 19Z',dye)}
        {wash('M37 19Q52 34 49 46Q46 52 38 52L23 57L37 54L42 56L50 54L53 48L52 40L43 25Z','#40775a')}
        {pen('M25 11L29 17M39 10L35 18M29 22L23 29M37 23L42 33','#997439')}
        {pen('M20 32Q15 38 15 44M17 49L18 50',gleam,2.9)}
        {shape('M22 17L41 15L43 20L22 22Z',gold,1.6,cocoa)}
        {shape('M40 18Q48 5 55 14Q59 23 40 18ZM42 19L57 24L51 26L50 32Z','#ec684c',1.7)}
        {shape('M24 45Q18 32 39 26Q45 44 24 45Z','#2b9660',1.8,pine)}
        {pen('M22 50Q26 40 36 32M29 40L36 39M31 37V34','#dcf092',1.9)}
        {shape('M35 55Q41 49 47 48Q54 49 59 56Z',paper,1.7)}
        {dot(50,45,1.3,gleam)}
        {dot(55,48,1.8,gold)}
      </>;
    case 'cure-freeze':
      return <>
        {shape('M15 46L8 33L5 44L19 55L31 58L45 56L59 42L56 31L49 43L35 51Z','#6abfe7')}
        {wash('M8 39L16 47L20 53L8 44ZM55 37L53 45L45 51Z',mist)}
        {shape('M31 55C10 54 5 34 20 20Q20 28 24 29C32 23 24 14 33 4Q35 15 43 19Q48 22 47 29L52 23Q61 50 31 55Z',dye)}
        {wash('M32 52C22 51 17 43 23 34L27 38Q33 33 34 22Q43 30 39 37L44 34C48 45 42 51 32 52Z','#ffef97')}
        {pen('M31 18L32 13M17 30Q14 36 17 40',gleam,2.7)}
        {shape('M25 53L32 44L39 53L32 61Z',gold,1.6,cocoa)}
        {wash('M29 53L32 48L35 53L32 57Z',mist)}
        {pen('M27 40L28 42M37 40L36 42',cocoa,2.9)}
        {sparkle(49,11,5,'#ffb633')}
      </>;
    case 'cure-confusion':
      return <>
        {shape('M25 31C29 22 11 27 17 14Q21 8 28 15C15 16 38 22 29 31ZM32 29C21 20 49 18 31 11Q26 5 39 3Q32 7 42 10C56 24 30 19 38 29Z','#cfbbff',1.6,'#5b5687')}
        {pen('M35 22Q48 18 41 14M23 19L26 21',gleam,2)}
        {shape('M12 45Q1 35 9 29L17 32L20 41ZM52 45Q63 35 55 29L47 32L44 41Z',gold)}
        {shape('M21 48L15 58L22 59L28 52H36L42 59L49 58L43 48Z',gold,2)}
        {shape('M14 35Q32 16 50 35C58 47 43 55 32 55C21 55 6 47 14 35Z',dye)}
        {shape('M14 33Q32 16 50 33Q35 39 14 33Z',gold,1.7)}
        {pen('M21 31L24 29M29 31L30 28M36 31L35 28M43 31L40 29',cocoa,2.4)}
        {shape('M13 35Q32 40 51 35L50 41Q32 46 14 41Z',gold,1.5)}
        {shape('M32 34L39 41L32 50L25 41Z','#cf67bc',1.7)}
        {wash('M32 36L36 40L29 42Z',gleam)}
        {pen('M17 43L20 47',mist,2.2)}
      </>;
    case 'bell-resonance':
      return <g transform="rotate(13 32 32)">
        {shape('M27 20C18 6 36 0 40 10Q43 16 36 20L33 16C41 8 26 6 31 16Z',gold,2)}
        {shape('M9 44C22 34 9 19 30 15Q48 13 49 33Q49 39 55 43Q59 50 32 51Q7 51 9 44Z',dye)}
        {wash('M39 19Q48 24 47 37L51 42L38 40Q46 29 39 19Z','#b75037')}
        {shape('M10 43Q32 35 54 43Q60 51 32 53Q4 52 10 43Z',gold,2)}
        {shape('M14 47Q30 42 50 47Q33 54 14 47Z','#522940',1.4,cocoa)}
        {dot(32,52,6.7,gold,ink)}
        {dot(30,50,2.2,gleam)}
        {pen('M21 33Q20 24 28 21M16 44L25 42',gleam,3)}
        {shape('M26 16Q12 11 7 20L17 21L12 28Q25 25 26 16Z','#26af94',1.7)}
        {shape('M29 15L35 20L30 25L24 19Z','#6af4cd',1.6,pine)}
        {sparkle(35,32,5)}
      </g>;
    case 'bell-strong':
      return <>
        {shape('M25 20L22 12L32 3L42 12L39 20L34 17L36 13L32 10L28 13L30 17Z',gold)}
        {shape('M27 19C14 5 9 13 5 23Q11 21 17 24L10 35L22 31ZM37 19C50 5 55 13 59 23Q53 21 47 24L54 35L42 31Z','#da3b4f')}
        {pen('M10 18L18 16M54 18L46 16','#ff9759',2.4)}
        {shape('M9 47L14 40L18 24L27 17H37L46 24L50 40L55 47L45 52H19Z',dye)}
        {wash('M19 39L23 26L27 22L24 39ZM41 26L46 39L43 39Z','#80ebea')}
        {shape('M11 42L22 38L32 42L42 38L53 42L55 49L43 53H21L9 49Z',gold,1.9)}
        {shape('M17 48Q32 44 47 48L40 52H24Z','#442855',1.5)}
        {shape('M32 45L39 53L32 61L25 53Z',gold,1.9)}
        {shape('M21 22L32 14L43 22L32 36Z',gold,1.7)}
        {shape('M32 18L38 23L32 31L26 23Z','#e33c55',1.5,cocoa)}
        {pen('M28 23L31 20M15 44L21 42M30 53L32 50',gleam,2)}
      </>;
    case 'seal-boss':
      return <>
        {shape('M21 5H43L58 20V41L43 56L32 61L21 56L6 41V20Z',gold)}
        {shape('M22 10H42L53 21V39L40 52H24L11 39V21Z','#263954',1.6,cocoa)}
        {shape('M32 10L48 22L45 40L32 52L19 40L16 22Z',dye,1.6)}
        {wash('M18 23L31 14L26 28L21 36ZM45 22L39 36L43 40Z','#ff9c70')}
        {shape('M12 16L24 22L27 32L32 17L37 32L40 22L52 16L44 34L38 39L32 48L26 39L20 34Z',gold,1.8,cocoa)}
        {shape('M32 27L37 34L32 42L27 34Z','#53244d',1.5)}
        {dot(32,34,2.8,'#ffed96')}
        {pen('M11 21L21 11M10 26V30M44 50L49 45',gleam,2.5)}
        {dot(16,38,2.1,gold)}
        {dot(48,38,2.1,gold)}
      </>;
  }
}

function treasure(id: 'chip-knowledge' | 'crystal-guard' | 'dust-exp' | 'skill-shard', dye: string, gold: string) {
  switch (id) {
    case 'chip-knowledge':
      return <>
        {shape('M21 47L6 33L8 13L23 23L27 41ZM31 47L46 28L60 26L52 44L34 53Z',dye)}
        {wash('M8 17L16 27L19 42L9 32ZM39 41L56 29L48 40Z','#ffc27c')}
        {shape('M19 41L22 20L49 4L46 33L30 53L21 56Z',dye)}
        {wash('M24 21L46 7L32 27L21 40Z','#ffe394')}
        {wash('M33 28L46 10L44 32L29 49Z','#c22851')}
        {pen('M24 22L33 27L43 32M32 28L28 43','#ffbd6a',1.7)}
        {shape('M11 41L23 44L28 50L42 45L36 55L21 60Z',gold,1.9)}
        {shape('M17 43L25 41L30 50L21 54Z','#b92b52',1.4,cocoa)}
        {pen('M22 45L25 47',gleam,2)}
        {sparkle(30,19,7)}
      </>;
    case 'crystal-guard':
      return <>
        {shape('M9 16L32 4L55 16L52 38L43 51L32 60L21 51L12 38Z',gold)}
        {shape('M14 19L32 9L50 19L47 37L39 49L32 54L25 49L17 37Z',dye,1.9)}
        {wash('M16 20L32 11L48 20L32 26Z','#9cfff2')}
        {wash('M32 26L48 21L45 36L32 51Z','#225896')}
        {wash('M16 21L32 27V51L19 36Z','#259dab')}
        {pen('M18 37L32 32L46 37M32 13V50','#8cffe0',1.5)}
        {shape('M32 15L42 29L32 45L22 29Z',gold,1.7)}
        {shape('M32 20L38 29L32 39L26 29Z',dye,1.4,dark)}
        {wash('M32 22L32 30L27 29Z',gleam)}
        {pen('M12 17L21 12M16 24L17 29',gleam,2.6)}
        {dot(48,40,1.7,gleam)}
      </>;
    case 'dust-exp':
      return <>
        {shape('M12 23L24 24L30 20L40 25L48 24L44 34Q59 49 45 57Q32 63 16 57Q3 51 16 34Z',dye)}
        {wash('M14 26Q27 22 45 27L41 31H20Z','#34205f')}
        {wash('M19 36L26 36Q16 43 18 54Q10 46 19 36Z','#dda3fb')}
        {shape('M15 32Q30 29 44 32L45 37Q26 35 16 38Z',gold,1.8)}
        {shape('M43 34C56 26 61 38 47 38L55 50L50 48L47 54Z',gold,1.6)}
        {shape('M31 39L34 44L41 45L36 50L36 55L30 52L24 55L25 49L20 45L27 44Z',gold,1.4,cocoa)}
        {shape('M27 26L24 18L17 15L25 12L29 4L33 12L42 15L34 19L31 26Z',gold,1.8)}
        {sparkle(29,15,6)}
        {sparkle(48,10,6,'#ffaf3e')}
        {sparkle(9,18,4,'#bc98ff')}
        {dot(40,20,2,gleam)}
        {dot(15,9,2.1,'#f59155')}
        {dot(20,29,1.5,gleam)}
      </>;
    case 'skill-shard':
      return <>
        {shape('M12 19L30 6L40 8L34 20L42 25L33 35L41 44L28 59L12 49L6 32Z',dye)}
        {shape('M44 9L57 16L53 29L42 32L47 24L40 19Z',dye,2)}
        {shape('M48 38L57 36L53 48L42 54L45 46Z',dye,1.8)}
        {wash('M14 21L29 9L35 10L27 18L9 32ZM43 19L46 12L54 16Z','#a1ffef')}
        {wash('M9 34L22 46L36 44L27 56L14 47ZM46 50L54 39L51 47Z','#293f81')}
        {pen('M18 45V30L26 22V14M18 40L28 47M25 31L35 27M48 25L52 19',dark,5)}
        {pen('M18 45V30L26 22V14M18 40L28 47M25 31L35 27M48 25L52 19','#ffe17d',2.6)}
        {dot(18,45,3.5,gold,ink)}
        {dot(26,15,3.4,gold,ink)}
        {shape('M24 24L32 31L24 39L16 31Z',gold,1.6)}
        {dot(24,31,3.4,'#1e607b')}
        {dot(23,30,1.7,gleam)}
      </>;
  }
}

function folio(id: 'pattern-wind' | 'pattern-tide' | 'pattern-rock', dye: string, gold: string) {
  const wind = id === 'pattern-wind', tide = id === 'pattern-tide';
  const edge = wind ? pine : tide ? '#21457c' : cocoa;
  return <g transform={wind ? 'rotate(-11 32 32)' : tide ? 'rotate(10 32 32)' : undefined}>
    {shape('M13 12H51L49 27L52 40L48 53H13L16 34L12 27Z',paper)}
    {wash('M15 15L48 14L49 18L17 20L20 40L16 48L17 34L14 25Z',gleam)}
    {wash('M44 18L49 16L47 29L50 39L46 51H21L24 47L44 45Z','#d79355')}
    {shape('M14 7H51L55 12L51 17H14Q8 12 14 7ZM13 47H50L54 52L51 57H13Q6 52 13 47Z',gold,1.9)}
    {shape('M16 8H46V16H16ZM16 48H46V56H16Z',dye,1.5,edge)}
    {pen('M19 10H34M18 50H31',gleam,1.8)}
    {wind ? <>
      {shape('M10 40Q18 30 30 29C40 28 35 19 30 25C30 16 44 18 42 27C40 38 21 30 10 40Z',dye,1.7,edge)}
      {shape('M20 40Q24 34 35 35Q43 36 53 27Q51 38 41 40Q34 47 26 42L34 39Z',dye,1.7,edge)}
      {pen('M15 27Q20 24 24 25',edge,2.3)}
    </> : tide ? <>
      {shape('M10 38C26 40 23 16 40 20Q51 22 49 31C45 23 32 26 36 34C39 38 47 36 53 32Q48 44 34 44Q19 44 10 38Z',dye,1.8,edge)}
      {pen('M21 39C31 36 28 24 38 23M34 38L39 40',mist,2)}
      {dot(22,26,2.8,dye,edge)}
    </> : <>
      {shape('M10 38L21 25L26 28L32 19L39 30L44 26L54 39L32 45Z',dye,1.8,edge)}
      {wash('M32 21L34 31L39 38L32 41L27 33Z','#ffdb71')}
      {pen('M20 37L26 28M38 30L43 38M24 38L30 40',edge,1.9)}
      {dot(19,22,2.6,gold,cocoa)}
    </>}
    {shape('M44 45L50 43L55 54L50 52L48 60L43 53Z',dye,1.7)}
    {dot(47,47,4.3,gold,cocoa)}
    {dot(46,46,1.5,gleam)}
  </g>;
}

function heirloom(id: 'sky-plume' | 'sea-tear' | 'dragon-scale', dye: string, gold: string) {
  switch (id) {
    case 'sky-plume':
      return <>
        {shape('M16 48Q6 34 19 18L20 27Q23 14 35 10L32 18Q40 7 58 4Q51 13 54 24L42 29L53 28Q48 41 31 43L39 46Q27 51 16 48Z',dye)}
        {wash('M17 43Q13 34 18 24L19 32L30 24L26 30L44 14Q32 30 17 43Z',gleam)}
        {wash('M22 45L36 30L49 17L42 28L49 25L39 31L48 31Q38 42 22 45Z','#2697b6')}
        {pen('M27 35L27 26M33 30L43 26M23 41L34 38M40 23L42 17',mist,1.7)}
        {pen('M7 58Q32 27 51 11',ink,4.4)}
        {pen('M7 58Q32 27 51 11','#fff3ab',2.1)}
        {shape('M14 39L24 47L17 53L9 46Z',gold,1.7)}
        {dot(16,46,3.3,'#22b08c',pine)}
        {dot(15,45,1.3,gleam)}
        {shape('M23 47Q32 49 31 57Q23 55 23 47Z',gold,1.4)}
        {sparkle(48,45,5,'#56d4cc')}
      </>;
    case 'sea-tear':
      return <>
        {shape('M32 4C31 14 13 25 13 38C13 61 51 61 51 38C51 27 37 15 32 4Z',dye)}
        {wash('M24 43Q15 29 32 15Q22 32 35 34Q43 34 43 27Q51 42 38 49Z','#33bde7')}
        {wash('M22 45C16 36 27 29 34 36Q27 35 29 41Q35 49 45 38Q40 51 29 49Z',mist)}
        {pen('M21 33Q22 27 29 21M31 18L32 16',gleam,3.2)}
        {shape('M13 35Q9 39 6 30C3 50 19 54 25 54L32 60L39 54Q58 51 58 30Q55 39 51 35C49 44 41 49 32 50C20 47 16 43 13 35Z',gold,1.9)}
        {pen('M10 39Q12 45 19 48M54 39L51 45',cocoa,1.4)}
        {dot(32,53,5.2,'#f4dbaf',dark)}
        {dot(31,52,2.9,gleam)}
        {dot(47,15,3.7,'#91eeea',dark)}
        {dot(46,14,1.5,gleam)}
        {sparkle(13,21,5,'#3dd3e3')}
      </>;
    case 'dragon-scale':
      return <>
        {shape('M9 24L17 8L30 13L34 5L47 16L55 13L54 31L58 34L45 50L32 60L13 45L6 30Z','#742e47')}
        {shape('M12 21L32 7L52 21L49 39L32 56L15 39Z',dye,2)}
        {wash('M14 22L31 10L29 30L22 41L17 37Z','#ffba54')}
        {wash('M33 12L45 26L40 38L32 51Z','#a52c34')}
        {shape('M10 18L23 24L32 42L41 24L54 18L46 39L32 53L18 39Z',gold,1.7,cocoa)}
        {shape('M32 11L41 24L32 43L23 24Z',dye,1.7,cocoa)}
        {wash('M32 14V37L26 24Z','#ffdf7c')}
        {pen('M15 21L22 18M24 17L30 12M18 29L22 35',gleam,2.5)}
        {pen('M47 30L43 37L36 44',cocoa,1.7)}
      </>;
  }
}

function ingredient(id: 'mistleaf' | 'sunberry' | 'tidesalt' | 'frostbud' | 'emberroot' | 'starcap',
  dye: string, gold: string) {
  switch (id) {
    case 'mistleaf':
      return <>
        {shape('M14 48Q3 31 19 17Q29 8 54 5Q47 15 55 22L48 24L54 26Q51 36 42 39L46 41Q34 54 14 48Z',dye)}
        {wash('M13 41Q9 25 26 16L20 23L32 16L29 20L48 10L29 29Z','#c6f47b')}
        {wash('M19 45L44 21L49 27L40 34L44 35Q30 47 19 45Z','#218b5d')}
        {pen('M8 58Q11 43 45 16',dark,4.7)}
        {pen('M8 58Q11 43 45 16M19 40L18 29M26 34L28 21M26 34L41 30M17 43L32 42','#f2ff95',1.9)}
        {shape('M44 31C42 39 33 40 33 48C33 62 57 62 56 48C55 41 49 39 44 31Z','#79e4eb',2)}
        {wash('M36 50Q44 56 53 45Q56 54 46 56Q39 56 36 50Z','#268bc1')}
        {pen('M38 47L41 43',gleam,3.6)}
        {dot(33,20,4.2,'#8be9db',pine)}
        {dot(32,19,1.8,gleam)}
        {sparkle(52,32,4,gold)}
      </>;
    case 'sunberry':
      return <>
        {shape('M37 27Q38 13 55 9Q57 25 37 27Z','#78c73e')}
        {shape('M30 24Q11 26 6 11Q25 6 30 24Z','#51b661')}
        {pen('M12 14L30 22M39 23L51 14',pine,1.8)}
        {pen('M25 29Q33 18 36 6',ink,5.5)}
        {pen('M25 29Q33 18 36 6','#b47a3e',2.4)}
        {shape('M35 30Q29 20 38 12L41 18L48 17L46 26Z',gold,1.5,cocoa)}
        {dot(44,33,14.6,dye,ink)}
        {dot(20,36,15.5,dye,ink)}
        {dot(35,45,15,dye,ink)}
        {wash('M22 47Q31 56 46 42C46 55 29 64 22 47Z','#e34629')}
        {pen('M9 36Q9 29 16 27M38 24L42 23M25 43Q26 38 32 36',gleam,3.3)}
        {wash('M34 41L36 45L41 44L38 48L41 52L35 51L32 54L32 49L28 47L33 46Z','#ffe278')}
        {dot(17,40,1.6,'#f79528')}
        {sparkle(53,22,5)}
      </>;
    case 'tidesalt':
      return <>
        {shape('M7 39L17 34L23 37L30 33L42 39L56 36L59 46L52 55L31 60L10 53L5 47Z','#2e7692')}
        {shape('M20 39L16 16L27 5L39 12L42 38L29 51Z',dye)}
        {wash('M18 16L28 8L37 13L25 21Z',gleam)}
        {wash('M26 22L37 15L40 36L29 46Z','#65b9e4')}
        {pen('M24 22L27 40M30 22L37 18',mist,2.2)}
        {shape('M34 43L41 20L53 15L58 26L49 47Z',dye,1.9)}
        {wash('M36 42L42 23L50 19L43 44Z',mist)}
        {shape('M8 43L6 29L15 24L25 31L27 47L18 51Z',dye,1.9)}
        {wash('M8 29L15 26L23 31L16 35Z',gleam)}
        {pen('M16 35L18 47','#569ac4',1.7)}
        {shape('M10 49L20 47L25 42L33 46L40 39L48 45L55 43L55 50L43 55L24 56Z',dye,1.7)}
        {pen('M21 49L29 53L40 48M39 24L38 30',gleam,2)}
        {dot(48,50,2.2,gold,cocoa)}
        {sparkle(48,9,5,'#56c3da')}
      </>;
    case 'frostbud':
      return <>
        {shape('M30 55Q14 55 5 30Q17 31 25 39L44 35L58 26Q55 50 30 55Z','#207885')}
        {pen('M11 35L24 48M52 35L45 44','#90f2d1',2.2)}
        {shape('M32 5Q48 18 48 32L32 48L16 31Q18 15 32 5Z',dye)}
        {wash('M32 8L33 31L20 23Q23 16 32 8Z',gleam)}
        {shape('M31 47C14 43 10 29 13 16Q19 23 29 24L38 36Z',dye,1.9)}
        {shape('M30 48Q25 35 37 25Q46 20 49 12Q57 39 30 48Z',dye,1.9)}
        {wash('M32 45Q44 31 46 23Q51 34 32 45Z','#6467cb')}
        {pen('M16 22L23 27M33 36L39 29M35 14L36 17',gleam,2.4)}
        {shape('M32 53Q19 54 14 45L28 47L24 41L32 44L40 41L36 47L50 44Q46 53 36 53L30 60L26 58Z','#4bb6a2',1.8)}
        {dot(32,49,3.7,gold,cocoa)}
        {sparkle(12,10,5,'#71caed')}
      </>;
    case 'emberroot':
      return <>
        {shape('M24 22Q6 16 9 6Q19 8 26 15Q30 2 41 4Q39 13 30 19Q44 13 51 19Q42 26 26 24Z','#65ae51')}
        {pen('M14 11L29 23M27 17L36 8M31 21L43 19',pine,1.9)}
        {shape('M18 21Q26 16 35 23L38 31L48 28L55 20Q59 34 47 39L39 42Q42 50 54 52L58 58Q44 60 34 52L26 46L21 51L12 57L6 56L16 47L20 36Q11 32 18 21Z',dye)}
        {wash('M23 37Q30 42 36 36L37 45L48 54Q39 51 33 46L26 42L17 51Z','#aa2d33')}
        {pen('M16 27Q24 23 31 22M20 35L29 31M39 36L41 39M31 48L36 45M21 46L24 48','#973537',2)}
        {pen('M19 30L25 28M23 39L26 37M43 32L47 31',paper,2.6)}
        {shape('M32 39L36 33L39 41L35 45Z',gold,1.3,cocoa)}
        {wash('M36 37L37 41L35 42Z',gleam)}
      </>;
    case 'starcap':
      return <>
        {shape('M26 29Q30 42 19 51Q17 58 32 60Q46 58 44 50Q35 41 39 29Z',paper)}
        {wash('M34 34Q51 59 30 57Q37 51 29 37Z','#cd895c')}
        {shape('M18 42Q31 41 37 35L45 41L41 46L36 44L32 49L28 44L23 46Z',gold,1.8,cocoa)}
        {shape('M5 30Q32 14 59 30Q54 42 32 41Q11 41 5 30Z','#dd9685')}
        {pen('M12 31L26 37M21 31L29 38M53 31L38 37M44 31L35 38',paper,2.1)}
        {shape('M4 30Q12 25 17 16Q24 3 34 5Q44 5 50 20Q53 26 60 30Q52 36 38 33Q21 30 14 34Q7 34 4 30Z',dye)}
        {wash('M6 30Q18 31 24 27Q33 24 42 28L37 24L54 30L46 31L30 29L11 33Z','#633192')}
        {shape('M34 11L37 17L44 18L39 23L39 29L33 26L27 29L28 22L23 17L31 17Z',gold,1.4,cocoa)}
        {pen('M16 24Q18 18 23 15M30 20L33 19',gleam,2.8)}
        {dot(47,24,2.1,'#fff0ae')}
        {dot(19,28,1.7,'#ffc59a')}
        {pen('M26 49L24 53',gleam,2.3)}
      </>;
  }
}

function paint(id: Motif, dye: string, gold: string) {
  switch (id) {
    case 'heal-low': case 'heal-mid': case 'heal-high': case 'heal-full':
    case 'cleanse-all': case 'power-tonic': case 'ward-tonic':
      return remedy(id, dye, gold);
    case 'cure-poison': case 'cure-freeze': case 'cure-confusion':
    case 'bell-resonance': case 'bell-strong': case 'seal-boss':
      return curio(id, dye, gold);
    case 'chip-knowledge': case 'crystal-guard': case 'skill-shard': case 'dust-exp':
      return treasure(id, dye, gold);
    case 'pattern-wind': case 'pattern-tide': case 'pattern-rock':
      return folio(id, dye, gold);
    case 'sky-plume': case 'sea-tear': case 'dragon-scale':
      return heirloom(id, dye, gold);
    case 'mistleaf': case 'sunberry': case 'tidesalt': case 'frostbud': case 'emberroot': case 'starcap':
      return ingredient(id, dye, gold);
    case 'unlisted':
      return <>
        {shape('M10 23L22 10H42L54 23L32 55Z',dye)}
        {pen('M12 23H52M22 11L26 24L32 52L38 24L42 11',mist,2)}
        {shape('M13 41L32 51L51 41L32 59Z',gold)}
      </>;
  }
}

// Decorative only. The enclosing control supplies the localized item name.
export const ItemArt = memo(function ItemArt({ id, size = 48 }: {id: string; size?: number}) {
  const uid = 'item-' + useId().replaceAll(':','');
  const motif = Object.hasOwn(washes, id) ? id as Motif : 'unlisted';
  const [shine, light, body, shade] = washes[motif];
  return (
    <svg className="item-art" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <defs>
        <radialGradient id={uid} cx="28%" cy="21%" r="83%">
          <stop stopColor={shine} />
          <stop offset=".31" stopColor={light} />
          <stop offset=".71" stopColor={body} />
          <stop offset="1" stopColor={shade} />
        </radialGradient>
        <linearGradient id={uid+'-metal'} x1="0" y1="0" x2=".68" y2="1">
          <stop stopColor="#fff6b0" />
          <stop offset=".27" stopColor="#ffd264" />
          <stop offset=".57" stopColor="#d47b34" />
          <stop offset=".73" stopColor="#ffca61" />
          <stop offset="1" stopColor="#9e4733" />
        </linearGradient>
      </defs>
      <g fill="none" stroke="none" strokeLinecap="round" strokeLinejoin="round">
        {paint(motif, 'url(#'+uid+')', 'url(#'+uid+'-metal)')}
      </g>
    </svg>
  );
});
