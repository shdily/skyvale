import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { bouquets, burstNames, shops, stampCount, wishes, type Progress } from './pinkRules';
import { useTouchAction } from '../ui/useTouchAction';
import './pinkCard.css';

type Keepsake = Pick<Progress,'flower'|'wish'|'stamps'|'blessed'|'lit'> & { year:number };
type CardProps = Keepsake & { onClose:()=>void };

const useModalEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;
const repeat = (n:number,draw:(i:number)=>string) => Array.from({length:n},(_,i)=>draw(i)).join('');
const round = (n:number)=>Math.round(n*10)/10;
const use = (id:string,x:number,y:number,scale=1,angle=0) =>
  `<use xlink:href="#${id}" transform="translate(${round(x)} ${round(y)}) rotate(${round(angle)}) scale(${scale})"/>`;

// All ornaments, pigments and lettering live inside one printable SVG.
// The card uses local fonts and has no references to the scene or its assets.
const palette = `
  <linearGradient id="night" x2="0" y2="1">
    <stop stop-color="#211941"/><stop offset=".38" stop-color="#5c437f"/>
    <stop offset=".70" stop-color="#df7791"/><stop offset="1" stop-color="#ffe4b1"/>
  </linearGradient>
  <linearGradient id="silk" x2="0" y2="1">
    <stop stop-color="#ffb08b"/><stop offset=".45" stop-color="#f65e78"/><stop offset="1" stop-color="#a52154"/>
  </linearGradient>
  <linearGradient id="petal" x2=".25" y2="1">
    <stop stop-color="#fff3ec"/><stop offset=".42" stop-color="#ffb2ce"/><stop offset="1" stop-color="#e74379"/>
  </linearGradient>
  <linearGradient id="lake" x2="0" y2="1">
    <stop stop-color="#472d68"/><stop offset=".35" stop-color="#805085"/><stop offset="1" stop-color="#211941"/>
  </linearGradient>
  <linearGradient id="foil" x2=".22" y2="1">
    <stop stop-color="#ffd887"/><stop offset=".4" stop-color="#fff8d2"/>
    <stop offset=".74" stop-color="#ebb75e"/><stop offset="1" stop-color="#ffd994"/>
  </linearGradient>
  <linearGradient id="wall">
    <stop stop-color="#8c456d"/><stop offset=".4" stop-color="#ffd0ac"/>
    <stop offset=".62" stop-color="#ed8a91"/><stop offset="1" stop-color="#874572"/>
  </linearGradient>
  <linearGradient id="tile" x2=".3" y2="1">
    <stop stop-color="#fa707b"/><stop offset=".51" stop-color="#c13465"/><stop offset="1" stop-color="#672253"/>
  </linearGradient>
  <radialGradient id="paper" r=".76">
    <stop stop-color="#fffbea"/><stop offset="1" stop-color="#ffe0ba"/>
  </radialGradient>
  <radialGradient id="aura">
    <stop stop-color="#fff8b9" stop-opacity=".95"/>
    <stop offset=".51" stop-color="#ffc07e" stop-opacity=".47"/>
    <stop offset="1" stop-color="#ff8881" stop-opacity="0"/>
  </radialGradient>
  <radialGradient id="halo">
    <stop stop-color="#442054" stop-opacity=".46"/><stop offset="1" stop-color="#442054" stop-opacity="0"/>
  </radialGradient>
  <clipPath id="view"><rect x="41" y="41" width="818" height="781" rx="53"/></clipPath>
  <path id="gleam" d="M0-11Q1-1 8 0Q1 1 0 11Q-1 1-8 0Q-1-1 0-11" fill="#fff0bc"/>
  <g id="leaf">
    <path d="M0 0Q-22-19 7-47Q21-15 0 0Z" fill="#287672" stroke="#ffce8c" stroke-width="1.2"/>
    <path d="M0-2L6-41M2-16L-4-27M3-23L11-31" fill="none" stroke="#d2deaf" stroke-width="1"/>
  </g>
  <g id="lantern">
    <path d="M0-29V41M-4 31L-7 56M0 34V60M4 31L7 56" stroke="#ffd175" stroke-width="2.6"/>
    <circle r="51" fill="url(#aura)"/>
    <rect x="-17" y="-22" width="34" height="44" rx="15" fill="url(#silk)" stroke="#ffdc9d" stroke-width="2"/>
    <ellipse rx="9" ry="21" fill="none" stroke="#ffcf77" stroke-width="1.7"/>
    <path d="M-11-22H11M-11 22H11" stroke="#ffdc88" stroke-width="5"/>
    ${use('gleam',0,0,.91)}
  </g>`;

const palace = `
  <path id="window" d="M-7 0V-19Q-7-26 0-31Q7-26 7-19V0Z" fill="#ffe7a0" stroke="#923961" stroke-width="2.7"/>
  <g id="spire" stroke-linejoin="round">
    <path d="M0-192V-128" stroke="#ffd375" stroke-width="3"/>
    <path d="M1-186Q15-195 24-186T45-186Q30-161 1-170Z" fill="#fa5271" stroke="#ffd895" stroke-width="1.7"/>
    <circle cy="-194" r="5" fill="#fff0ac"/>
    <path d="M-33 0V-89L-40-103H40L33-89V0Z" fill="url(#wall)" stroke="#773358" stroke-width="3"/>
    <path d="M-40-102Q-14-129 0-165Q14-129 40-102Z" fill="url(#tile)" stroke="#ffc979" stroke-width="3"/>
    <path d="M0-160Q-5-130-17-102H0Z" fill="#ff967d"/>
    <path d="M0-160Q4-128 22-102M-36-97H36M-33-42H33" fill="none" stroke="#ffde8f" stroke-width="3"/>
    ${[-19,0,19].map(x=>use('window',x,-51,.86)).join('')}
    <path d="M-36-44H36L33-36H-33Z" fill="#812b5e"/>
    ${use('window',0,-2,.89)}
  </g>
  <g id="wing">
    <path d="M-112 0V-72H112V0" fill="url(#wall)" stroke="#81335d" stroke-width="3"/>
    <path d="M-121-74L-97-108H97L121-74Z" fill="url(#tile)" stroke="#ffcb75" stroke-width="3"/>
    ${repeat(9,i=>use('window',i*23-92,-19))}
    <path d="M-110-65H110M-111-12H111" stroke="#ffdfa2" stroke-width="4"/>
  </g>
  <g id="front">
    <path d="M-70 0V-122L0-175L70-122V0" fill="url(#wall)" stroke="#752e56" stroke-width="4"/>
    <path d="M-84-116L0-185L84-116L65-118L0-164L-65-118Z" fill="#a42c5e" stroke="#ffda90" stroke-width="4"/>
    <circle cy="-114" r="25" fill="#642855" stroke="url(#foil)" stroke-width="5"/>
    ${repeat(8,i=>`<ellipse transform="rotate(${i*45} 0 -114)" cy="-125" rx="3.3" ry="7.8" fill="#ffce73"/>`)}
    <circle cy="-114" r="5" fill="#fff9ce"/>
    <path d="M-34 0V-40Q-34-65 0-79Q34-65 34-40V0" fill="#71244f" stroke="#ffd577" stroke-width="5"/>
    <path d="M-24 0V-39Q-24-58 0-67Q24-58 24-39V0" fill="url(#foil)"/>
    <path d="M0-67V0M-24-36H24" stroke="#bc5c60" stroke-width="3"/>
    ${use('window',-51,-27)}${use('window',51,-27)}
  </g>`;

function skyline(preview:boolean) {
  const glints=repeat(3,c=>{
    const lines=repeat(preview?5:24,j=>{
      const i=j*3+c;
      return `M${47+i*101%802} ${654+(i*29)%131}h${9+i*17%57}`;
    });
    return `<path d="${lines}" stroke="${c?'#ef96ab':'#ffd088'}" stroke-width="${c+1}" opacity=".59"/>`;
  });
  return `
    <circle cx="450" cy="406" r="266" fill="url(#aura)"/>
    <circle cx="450" cy="403" r="131" fill="#ffefc4"/>
    <circle cx="450" cy="403" r="141" fill="none" stroke="#ffe6ac" stroke-width="1.6" opacity=".77"/>
    <path fill="#bd7598" d="M0 490Q120 403 230 467T439 446T702 434T900 474V658H0Z"/>
    <path fill="#865283" d="M0 460Q102 454 240 539T508 511T900 498V655H0Z"/>
    ${preview?'':repeat(24,i=>use('spire',52+35*i,601,.29+(i*11%7)*.043))}
    <rect y="627" width="900" height="223" fill="url(#lake)"/>
    ${glints}
    ${repeat(preview?6:18,i=>`<path d="M${365+i*17%56} ${646+i*(preview?24:8)}h${51+i*31%74}" stroke="#ffdaa6" stroke-linecap="round" stroke-width="${6-i%4}" opacity="${.85-.03*i}"/>`)}
    <path d="M40 583H860V684H40Z" fill="#442350"/>
    ${repeat(12,i=>`<path d="M${65+66*i} 685v-18a21 21 0 0 1 42 0v18" fill="url(#lake)" stroke="#c57b96" stroke-width="3"/>`)}
    <path d="M40 610H860M40 621H860" stroke="url(#foil)" stroke-width="4"/>
    ${use('spire',450,506,1.32)}
    ${[-1,1].map(s=>`
      ${use('spire',450+s*97,552,1.09)}
      ${preview?'':use('spire',450+s*174,580,.92)}
      ${use('wing',450+s*139,612,1.09)}
      ${use('spire',450+s*267,611,.88)}
      ${preview?'':use('spire',450+s*73,617,1.12)}
    `).join('')}
    ${use('front',450,620,1.22)}
    <path d="M377 622H523L570 661H330Z" fill="url(#wall)" stroke="#ffd392" stroke-width="3"/>
    <path d="M367 631H533M354 642H546M343 652H557" stroke="#984063" stroke-width="3"/>
    ${preview?'':repeat(15,i=>use('lantern',65+i*55,623,.38))}
  `;
}

// The motif index follows the launch controls. Compact each selection into
// mirrored pairs between the lantern tassels, moon and palace spires.
const heart='M0 51C-82-6-47-66-12-42L0-31C35-74 94-17 0 51Z';
const petals=(n:number,d:string)=>repeat(n,i=>`<path transform="rotate(${360*i/n})" d="${d}"/>`);
const motifs=[
  petals(6,'M0 0C-25-15-29-53-6-51Q10-60 16-35Q18-14 0 0'),
  '<path d="M0-64L15-21L58-20L23 7L36 51L0 25L-36 51L-23 7L-58-20L-15-21Z"/>',
  `<path d="${heart}"/>`,
  '<path d="M-60 33Q-51-64 0-31Q51-64 60 33M-39 46Q-32-56 0-31Q32-56 39 46M-18 54Q-15-46 0-31Q15-46 18 54" stroke-dasharray="10 9"/>',
  '<path d="M0 12C-43-83-90-45-39 5C-76 45-11 62 0 12C11 62 76 45 39 5C90-45 43-83 0 12ZM0 30V-12L-12-30M0-12L12-30"/>',
  petals(8,'M0-19C-27-37-20-59 0-53C20-59 27-37 0-19Z')+
    `<g transform="scale(.55) rotate(22.5)" stroke="#ffe8ca">${petals(8,'M0-10Q-30-51 0-54Q30-51 0-10Z')}</g>`,
  '<circle r="35"/><ellipse rx="65" ry="13" transform="rotate(-27)" stroke="#fff1b2"/><circle cx="38" cy="-43" r="6" fill="#fff5b5"/>',
  `<path d="${heart}" transform="translate(-21 -9) scale(.72)"/><path d="${heart}" transform="translate(21 9) scale(.72)" stroke="#ffe490"/>`,
  '<path d="M0-63L10-43L32-39L16-24L20-3L0-13L-20-3L-16-24L-32-39L-10-43Z"/><path d="M-44-3V34M-22 7V51M0 5V64M22 7V51M44-3V34" stroke-dasharray="6 10"/>',
  '<path d="M-40 3Q-60-60-34-57Q-22-56-15-12Q0-16 15-12Q22-56 34-57Q60-60 40 3C66 64-66 64-40 3Z"/><path d="M-26 12Q-20 4-14 12M14 12Q20 4 26 12M-9 23Q0 36 9 23" stroke="#ff96bb"/>',
  '<path d="M-44 28L-56-27L-25-6L0-46L25-6L56-27L44 28ZM-40 43H40"/><circle cy="-54" r="5" fill="#fff4cc"/>',
  ['#ff889f','#ffbc6c','#ffed88','#99f5c7','#92e8ff','#c3b6ff'].map((c,i)=>
    `<path transform="rotate(${60*i})" stroke="${c}" stroke-width="10" d="M0-18Q40-47 0-57M0-18L-11-45"/>`).join(''),
] as const;
const inks=['#ffacc7','#ffdd74','#ff97ce','#ffd075','#8eeee9','#ffadce',
  '#ade7ff','#ff92af','#a3f6ff','#fff6d8','#ffdf77','#ffffce'];
// One path per ink, instead of a group, line and bead for every spark.
function rays(offset:number) {
  return repeat(10,i=>{
    const angle=(i+offset)*Math.PI/5;
    const at=(r:number)=>round(r*Math.cos(angle))+' '+round(r*Math.sin(angle));
    return 'M'+at(72)+'L'+at(offset?80:87)+'M'+at(offset?88:95)+'h.2';
  });
}
const halo=`<g id="rays"><circle r="98" fill="url(#halo)" stroke="none"/>
  <path d="${rays(0)}" stroke="#ffefae"/><path d="${rays(.5)}"/></g>`;
function fireworks(active:number[]) {
  const pairs=active.length<=4 ? [[165,330,.91],[315,244,.55]]
    :active.length<=8 ? [[150,295,.52],[328,238,.41],[255,300,.42],[121,398,.38]]
    :[[205,305,.49],[337,238,.40],[112,380,.43],[109,282,.33],[232,207,.36],[276,360,.31]];
  return active.map((i,j)=>{
    const [x,y,scale]=pairs[Math.floor(j/2)];
    return `<g transform="translate(${j%2?900-x:x} ${y}) scale(${scale})"
      fill="none" stroke="${inks[i]}" stroke-linecap="round" stroke-linejoin="round">
      <title>${burstNames[i]}</title>
      <use xlink:href="#rays" stroke-width="${scale<.5?5:4}"/>
      <g stroke-width="${scale<.5?7:5.5}">${motifs[i]}</g>
    </g>`;
  }).join('');
}

function blossom(flower:number) {
  if(flower===2)return `
    <path d="M-21 54Q-81-19-30-60Q-44-12-21 54M-20 53Q-22-4 61-30Q48 24-20 53"
      fill="#297771" stroke="#ffe09c" stroke-width="2"/>
    <path d="M-20 53Q-29-86 51-37" fill="none" stroke="#ffda88" stroke-width="4"/>
    ${repeat(5,i=>`<g transform="translate(${[-16,13,43,-4,24][i]} ${[-38,-49,-39,-8,-11][i]}) rotate(${i*5-15})">
      <path d="M0-8V8" stroke="#dfaf65" stroke-width="2"/>
      <path d="M-16 23Q-11 20-12 12C-11-3 11-3 12 12Q11 20 16 23L8 21Q0 30-8 21Z"
        fill="url(#paper)" stroke="#c77665" stroke-width="1.7"/>
      <path d="M-6 15Q-8 4 2 4" fill="none" stroke="white" stroke-width="3"/>
    </g>`)}`;
  const rose=flower===1;
  const petal=rose?'M0 3C-65-14-24-72 30-48Q-1-33 0 3':'M0 6C-56-38-18-67 0-56C22-67 50-24 0 6';
  return [1,.69,.44].map((scale,j)=>`<g transform="rotate(${j*33}) scale(${scale})">
      ${repeat(6,i=>`<path transform="rotate(${i*60})" d="${petal}" fill="${rose?'url(#petal)':'url(#paper)'}"
        stroke="${rose?'#ffdc92':'#cc7865'}" stroke-width="2"/>`)}
    </g>`).join('')+`<circle r="14" fill="#e79939"/>
    ${repeat(8,i=>`<circle transform="rotate(${45*i})" cy="-9" r="3.2" fill="#fff3a6"/>`)}`;
}

function garden(flower:number,preview:boolean) {
  return `<defs><g id="blossom">${blossom(flower)}</g></defs>
    ${[1,-1].map(s=>`
      <g transform="translate(${s===1?0:900} 0) scale(${s} 1)">
        <path d="M35 684Q138 820 392 798L451 812V834H35Z" fill="#ffb4be"/>
        <path d="M35 678Q121 823 396 801M35 668Q174 813 379 789" stroke="#ffdfa8" stroke-width="3" fill="none"/>
        ${preview?'':[[-37,76,762],[27,92,751],[54,123,781],[-8,191,799],[42,228,810],[60,283,811],[58,342,818],[-44,414,831],[-63,390,818],[-12,402,804]].map(([r,x,y])=>use('leaf',x,y,1.05,r)).join('')}
        ${use('blossom',96,772,.76,-31)}
        ${preview?'':use('blossom',168,803,.56,16)+use('blossom',249,811,.35,-22)}
        ${use('gleam',286,764,.76)}
      </g>`).join('')}
    <circle cx="450" cy="803" r="63" fill="#ac406d" stroke="url(#foil)" stroke-width="6"/>
    ${use('blossom',450,803,.95)}`;
}

const moonPool=`
  <g transform="translate(450 709)">
    <ellipse cy="6" rx="98" ry="43" fill="url(#aura)"/>
    <path d="M-12-30A29 29 0 1 0 30 3A26 26 0 0 1-12-30" fill="#fff2b9" stroke="#ffd277" stroke-width="2"/>
    ${use('gleam',10,-10,.92)}
    <path d="M-15 22Q-59-45-83 10M-26 25Q-84-15-104 17M15 22Q59-45 83 10M26 25Q84-15 104 17"
      fill="none" stroke="#fff3bf" stroke-width="3" stroke-dasharray="7 4"/>
    <path d="M-89 29H89M-56 34H56" stroke="#ffdf9b" stroke-width="3" stroke-linecap="round"/>
  </g>`;

// Carved marks in shop order. Empty impressions carry no icon.
const sealPaths=[
  'M0-5C-22-29 22-29 0-5C25-22 29 9 5 2C28 20-2 29 0 6C3 29-28 20-5 2C-29 9-25-22 0-5ZM0-4a4 4 0 1 0 .1 0',
  'M-9-16H9M-9 13H9M0 13V22M-6-12H6Q21-1 6 9H-6Q-21-1-6-12ZM0-12Q-8-2 0 9Q8-2 0-12Z',
  'M-18-9Q-10-12-5-4L-8-19Q7-12 6-3L19-12L12 4L17 14L3 7L-5 17L-4 5Z',
  'M-17 0H17V13H-17ZM-13-1V-9H13V-1M-19 17H19M-17 5Q-11 10-6 5T6 5T17 5M-4-10Q-8-18 0-18T4-10',
  'M0-9Q-9-19 0-20Q9-19 0-9L11 2L0 13L-11 2ZM-10 1Q-22-8-21 1Q-22 9-10 1M10 1Q22-8 21 1Q22 9 10 1M-1 12L-6 20M1 12L6 20',
  'M-16 18L5-5M-8 17L9-2M3-6Q-8-6-5-12Q-3-17 5-13Q5-24 11-21Q16-19 13-12Q23-11 20-5Q17 0 10-4Q9 4 3 1Q0-1 3-6Z',
  'M-17-3H11Q12 15-3 15Q-16 15-17-3ZM11 0Q27-3 15 8L10 9M-15 19H13M-7-8Q-13-13-7-18M1-8Q-4-14 1-18',
  'M-16 1V16H16V1M-18-7H18V1H-18ZM0-7V16M0-7C-26-9-8-29 0-7C26-9 8-29 0-7Z',
];
function seals(stamps:number) {
  return shops.map(({name},i)=>{
    const earned=!!(stamps&(1<<i));
    return `<g transform="translate(${128+92*i} 1030)">
      ${earned?`<circle r="34" fill="none" stroke="#b82d4f" stroke-width="2.8"/>
      <circle r="30" fill="#af2449"/>
      <path d="${sealPaths[i]}" stroke="#ffefb5" fill="none" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>`:
      '<circle r="32" fill="none" stroke="#b57a62" stroke-width="2" stroke-dasharray="4 6"/>'}
      <text y="65" fill="${earned?'#842341':'#885a51'}" font-size="21">${name}</text>
    </g>`;
  }).join('');
}

function artwork({flower,wish,stamps,blessed,lit,year}:Keepsake,preview=false) {
  const active=burstNames.flatMap((_,i)=>lit&(1<<i)?[i]:[]);
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"
      width="${preview?384:1536}" height="${preview?512:2048}" viewBox="0 0 900 1200" text-anchor="middle"
      font-family="Songti SC, STSong, SimSun, Noto Serif CJK SC, PingFang SC, Microsoft YaHei, serif">
    <defs>${palette}${palace}${lit?halo:''}</defs>
    <rect width="900" height="1200" fill="#932045"/>
    <rect x="13" y="13" width="874" height="1174" rx="74" fill="none" stroke="url(#foil)" stroke-width="2"/>
    <rect x="24" y="24" width="852" height="1152" rx="65" fill="url(#paper)" stroke="url(#foil)" stroke-width="5"/>
    <g clip-path="url(#view)">
      <rect width="900" height="828" fill="url(#night)"/>
      ${repeat(preview?15:89,i=>use('gleam',48+i*127%808,49+i*53%431,round(.19+(i*7%13)*.046)))}
      ${skyline(preview)}
      ${fireworks(active)}
      ${[1,-1].map(s=>`
        <g transform="translate(${s===1?0:900} 0) scale(${s} 1)">
          <path d="M102 40V146M156 40V102M45 98Q181 88 227 38" fill="none" stroke="#f5b573" stroke-width="2"/>
          ${use('lantern',102,166,1.18)}${use('lantern',156,116,.74)}
          <path d="M232 146Q269 150 303 136Q291 151 260 151Q252 147 232 146" fill="url(#foil)"/>
          ${use('gleam',217,146,.72)}
        </g>`).join('')}
      <text x="450" y="94" font-size="28" letter-spacing="4" fill="#ffdfab">${Number(year)} · 新年贺笺</text>
      <text x="455" y="173" font-size="70" font-weight="bold" letter-spacing="10" fill="url(#foil)">绯愿王城</text>
      ${blessed?moonPool:''}
    </g>
    <rect x="41" y="41" width="818" height="781" rx="53" fill="none" stroke="url(#foil)" stroke-width="4"/>
    ${garden(flower,preview)}
    <text x="450" y="900" fill="#95234a" letter-spacing="4" font-size="28">${bouquets[flower]} · 新岁心愿${active.length?` · ${active.length} 款烟花`:''}</text>
    <text x="450" y="958" fill="#6d183a" letter-spacing="3" font-size="45" font-weight="bold">${wishes[wish]}</text>
    <path d="M86 978H814M86 1116H814" stroke="#db985c" stroke-width="1.7"/>
    ${seals(stamps)}
    <text x="450" y="1152" font-size="25" fill="#872f49" letter-spacing="3">${blessed?'月泉映花，愿心事都有人听见。':'愿你踏过的每条长街，都有花开。'}</text>
  </svg>`;
  // Many differently scaled fills and strokes in the tiny preview can
  // stall the first paint. Keep the full gradient palette on the print.
  if(!preview)return svg;
  const ink:Record<string,string>={foil:'#ffda93',paper:'#fff1d4',petal:'#ff9aba',
    tile:'#bc3561',wall:'#f39697',lake:'#50356c',silk:'#e95778'};
  return svg.replace(/url\(#(foil|paper|petal|tile|wall|lake|silk)\)/g,(_,id:string)=>ink[id]);
}

type Print = { card:Keepsake; href:string; format:'png'|'svg' };
const svgUrl=(art:string)=>'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(art);

// Keep the SVG's native coordinate system for every strip. A small software
// canvas bounds the raster work before each yield. A single full-size draw
// followed immediately by toBlob can flush the entire picture in one task.
function preparePng(image:HTMLImageElement,ready:(blob:Blob|null)=>void) {
  const width=1536,height=2048;
  const idle=typeof window.requestIdleCallback==='function' && typeof window.cancelIdleCallback==='function';
  let stopped=false,job:number|undefined,timer:number|undefined;
  let page:CanvasRenderingContext2D|null=null,strip:CanvasRenderingContext2D|null=null;
  let y=0,rows=64,quick=0;
  function releaseSurfaces() {
    if(strip)strip.canvas.width=strip.canvas.height=0;
    if(page)page.canvas.width=page.canvas.height=0;
    strip=page=null;
  }
  function stop() {
    stopped=true;
    if(job!==undefined) {
      if(idle)window.cancelIdleCallback(job);
      else window.cancelAnimationFrame(job);
      job=undefined;
    }
    window.clearTimeout(timer);
    image.removeEventListener('load',loaded);
    image.removeEventListener('error',failed);
    releaseSurfaces();
  }
  function finish(blob:Blob|null) {
    if(stopped)return;
    stop();
    ready(blob);
  }
  function failed(){finish(null);}
  function schedule() {
    job=idle ? window.requestIdleCallback(paint,{timeout:40}) : window.requestAnimationFrame(paint);
  }
  function surface(h:number) {
    const canvas=document.createElement('canvas');
    canvas.width=width;
    canvas.height=h;
    // Both canvases are local to this job. Avoid reading back the GPU while
    // the 3D world is still drawing behind the modal.
    const context=canvas.getContext('2d',{willReadFrequently:true});
    if(!context)canvas.width=canvas.height=0;
    return context;
  }
  function paint() {
    job=undefined;
    if(stopped)return;
    try {
      if(!page) {
        page=surface(height);
        strip=surface(rows);
        if(!page || !strip)return failed();
      }else if(y<height) {
        if(!strip)return failed();
        const start=performance.now(),h=Math.min(rows,height-y);
        const scale=image.naturalHeight/height;
        strip.drawImage(image,0,y*scale,image.naturalWidth,h*scale,0,0,width,h);
        page.drawImage(strip.canvas,0,0,width,h,0,y,width,h);
        y+=h;
        const cost=performance.now()-start;
        quick=cost<1.5?quick+1:0;
        if(cost>4 && rows>16)rows/=2;
        else if(quick>=4 && rows<64){rows*=2;quick=0;}
      }else {
        // Encode only after every row is present. toBlob snapshots the
        // bitmap synchronously and completes the PNG asynchronously.
        timer=window.setTimeout(failed,8000);
        page.canvas.toBlob(finish,'image/png');
        releaseSurfaces();
        return;
      }
      schedule();
    } catch { failed(); }
  }
  function loaded() {
    if(stopped)return;
    window.clearTimeout(timer);
    if(!image.naturalWidth || !image.naturalHeight)return failed();
    schedule();
  }
  if(image.complete)loaded();
  else {
    timer=window.setTimeout(failed,8000);
    image.addEventListener('load',loaded,{once:true});
    image.addEventListener('error',failed,{once:true});
  }
  return stop;
}

// Avoid painting the full print SVG in both the modal and the canvas.
// The preview keeps every earned seal and firework. Only the detached
// original can produce the file, ready before the iOS download gesture.
function usePrint(card:Keepsake) {
  const [print,setPrint]=useState<Print>();
  const preview=useMemo(()=>svgUrl(artwork(card,true)),[card]);
  useModalEffect(()=>{
    setPrint(undefined);
    let url='',image:HTMLImageElement|undefined,stop:VoidFunction|undefined,timer:number|undefined;
    function start() {
      const source=svgUrl(artwork(card));
      image=new Image();
      image.decoding='async';
      image.src=source;
      stop=preparePng(image,blob=>{
        image?.removeAttribute('src');
        image=undefined;
        stop=undefined;
        if(blob?.size && blob.type==='image/png'){
          try { url=URL.createObjectURL(blob); } catch { /* retain the vector original */ }
        }
        setPrint(url?{card,href:url,format:'png'}:{card,href:source,format:'svg'});
      });
    }
    // Let the browser present the first dialog frame before loading the print.
    const frame=window.requestAnimationFrame(()=>{timer=window.setTimeout(start,0);});
    return ()=>{
      window.cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      stop?.();
      image?.removeAttribute('src');
      if(url)URL.revokeObjectURL(url);
    };
  },[card]);
  return {preview,file:print?.card===card?print:undefined};
}

export function PinkCard({flower,wish,stamps,blessed,lit,year,onClose}:CardProps) {
  const title=useId();
  const dialog=useRef<HTMLDialogElement>(null);
  const leaving=useRef(false);
  const [help,setHelp]=useState('');
  const card=useMemo(()=>({flower,wish,stamps,blessed,lit,year}),[flower,wish,stamps,blessed,lit,year]);
  const {preview,file}=usePrint(card);
  const marks=shops.filter((_,i)=>stamps&(1<<i)).map(s=>s.name);
  const sky=burstNames.filter((_,i)=>lit&(1<<i));
  const alt=`${year} 年绯愿王城。${bouquets[flower]}，${wishes[wish]}。花印有${marks.join('、')}。`
    +(blessed?'月泉映花。':'')+(sky.length?`烟花有${sky.join('、')}。`:'');

  useModalEffect(()=>{
    const node=dialog.current!;
    node.showModal();
    return ()=>{if(node.open)node.close();};
  },[]);

  function close() {
    if(leaving.current)return;
    leaving.current=true;
    onClose();
  }
  function save() {
    if(!file)return;
    const link=document.createElement('a');
    const manual='可长按或右键点按贺笺保存。';
    if(!('download' in link))return setHelp(manual);
    try {
      link.href=file.href;
      link.download=`绯愿王城·${year}新年贺笺.${file.format}`;
      link.hidden=true;
      dialog.current!.appendChild(link);
      link.click();
      setHelp('已请求下载。'+manual);
    } catch { setHelp(manual); }
    finally { link.remove(); }
  }
  const dismiss=useTouchAction(close);
  const download=useTouchAction(save,!file);
  return <dialog ref={dialog} className="pink-card" data-pink-card="" aria-labelledby={title}
    onKeyDown={e=>e.stopPropagation()} onKeyUp={e=>e.stopPropagation()}
    onCancel={e=>{e.preventDefault();close();}}>
    <div className="pc-sheet">
      <img src={file?.href??preview} decoding="async" alt={alt} className="pc-art" width="1536" height="2048"
        aria-busy={!file} style={file?undefined:{pointerEvents:'none'}}/>
      <div className="pc-note">
        <button type="button" data-pink-close="" className="pc-close" aria-label="关闭贺笺" {...dismiss}>×</button>
        <header>
          <small>{year} · 新年贺笺</small>
          <h2 id={title}>绯愿王城</h2>
        </header>
        <div className="pc-dedication">
          <span>{bouquets[flower]}</span>
          <p>{wishes[wish]}</p>
        </div>
        <div className="pc-tally">花印 {stampCount(stamps)} / 8　烟花 {sky.length} / {burstNames.length}{blessed&&<span>月泉映花</span>}</div>
        <button type="button" data-pink-save="" className="pc-save" disabled={!file} {...download}>
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2"
            strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/></svg>
          {file?`保存贺笺 ${file.format.toUpperCase()}`:'正在准备贺笺'}
        </button>
        <p className="pc-help" role="status">{help || (file?.format==='svg'?'PNG 未能生成，可保存原版 SVG。':'贺笺仅在本机生成。')}</p>
      </div>
    </div>
  </dialog>;
}
