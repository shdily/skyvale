import { memo } from 'react';

// Each miniature has its own silhouette at map scale. A warm paper keyline
// makes it legible over snow, water, cliff hatching and dark forest alike.
export type AtlasKind='sky'|'hall'|'camp'|'gate'|'grotto'|'view'|'wild'|'trial'|'ruin';
type MarkProps={kind:AtlasKind;id:string;chapter?:string|number};
const ink='#173247',gold='#ffbd51',cream='#fff1bf',white='#fffce5';
function Hall({site}:{site:string}) {
  const coastal=site==='hall-harbor',storm=site==='hall-tempest',star=site==='hall-orrery';
  if(site==='bell-market') return <>
    <path d="M11 50V28h42v22M8 52h48" fill="#b96346" strokeWidth="4"/>
    <path d="M18 32h28v12H18z" fill="#4a6062"/>
    <path d="M16 41h32v8H16z" fill={gold}/>
    <path d="M5 26 15 11h34l10 15v2q-4 11-11 2-6 10-11 0-5 10-11 0-5 10-11 0-8 8-10-2Z" fill="#e65b45"/>
    <path d="M15 29 21 12h6l-2 17q-5 9-10 0ZM37 29l-2-17h6l6 17q-5 9-10 0Z" fill={cream} stroke="none"/>
    <path d="M3 25h58" fill="none"/>
  </>;
  const tile=site==='cloud-crown'?'#2859a5':star?'#5baed7':storm?'#a88ce9':coastal?'#37bfad':'#e76c50';
  return <>
    <path d="M6 51h52l-4 5H11z" fill={ink}/>
    <path d="M24 44V22h16v22" fill={cream}/>
    {star ? <>
      <circle cx="32" cy="18" r="11.4" fill="#338197"/>
      <path d="M32 8q-11 10 0 20 11-10 0-20Zm-11 10h22" fill="none" stroke={cream} strokeWidth="2"/>
      <ellipse cx="32" cy="18" rx="17" ry="5.3" transform="rotate(-24 32 18)" fill="none" stroke={gold} strokeWidth="3.3"/>
    </> : <>
      <path d="M32 15V3l12 4-12 4" fill={storm?gold:'#ff7554'}/>
      <path d="M19 26 32 9l13 17Z" fill={tile}/>
      <path d="m23 24 9-12-4 12Z" fill={white} stroke="none"/>
      {storm&&<path d="M27 29h10l-7 12-1-7h-4" fill={gold}/>}
    </>}
    <path d="M16 51V34h32v17" fill="#e3a85b"/>
    {[-1,1].map(s=><g key={s} transform={'translate('+(32+s*18)+' 0)'}>
      <path d="M-6 51V33H6v18" fill={cream}/>
      <path d="M-10 34 0 18l10 16Z" fill={tile}/>
      <path d="M-3 39h3v5h-3z" fill={ink} stroke="none"/>
    </g>)}
    <path d="M21 51V39l11-7 11 7v12" fill={white}/>
    <path d="M28 52V43a4 4 0 0 1 8 0v9" fill={ink}/>
    <path d="M6 53h52" stroke={gold} strokeWidth="3"/>
  </>;
}
function Pool({site}:{site:string}){
  const water=site==='waterfall-grotto',ruin=site==='tide-echo-ruins',mirror=site==='mirror-illusion';
  const rim=mirror?'#d799ee':water?'#75f1dc':ruin?'#ffaf67':'#bac1fe';
  return <>
    <path d="M5 49 10 31l7-6 4-10 14-8 12 9 1 10 7 5 4 19-22 6Z" fill="#605b99"/>
    <path d="m11 36 7-9 4-10 11-6-4 11-7 3-3 9ZM38 14l6 4 1 10-5-6Z" fill={rim} stroke="none"/>
    <path d="M16 49q0-24 16-27 17 4 17 27z" fill="#162d59" stroke={rim} strokeWidth="3"/>
    <path d="M8 51q17-9 49-1l-12 6H23Z" fill="#39caca"/>
    <path d="M19 52h24" stroke="#bbffff" strokeWidth="2"/>
    {water?<path d="M26 25h11l3 23H21z" fill="#82ebff" stroke={white}/>:ruin?
      <path d="M24 45V31h16v14m-18-9h20" stroke={gold} strokeWidth="4" fill="none"/>:
      <path d="m32 25 3.6 8.3L43 36l-7.4 2.8L32 47l-3.7-8.2L21 36l7.3-2.7Z" stroke="none" fill={mirror?'#ffb5f7':white}/>}
  </>;
}
const paintings={
  sky:<>
    <path d="M9 40h46l-9 10-6-1-8 12-7-10-9 1Z" fill="#596fa2"/>
    <path d="m21 41 23 2-11 12Z" fill="#9ad4ef" stroke="none"/>
    <path d="M9 39h46v5H9Z" fill={gold}/>
    <path d="M21 38V21h22v17h-6v-7a5 5 0 0 0-10 0v7Z" fill={white}/>
    <path d="M18 22q10-4 14-18 4 14 14 18Z" fill="#2ec9cd"/>
    <path d="M32 4v13m-9 4h18" stroke={gold} strokeWidth="2.5"/>
    <path d="M7 29Q1 23 2 15q10 9 17 8l2 15q-12-1-16-6h8M57 29q6-6 5-14-10 9-17 8l-2 15q12-1 16-6h-8" fill="#d0faff"/>
    <path d="m32 1 5 6-5 5-5-5Z" fill={gold}/>
  </>,
  camp:<>
    <path d="M4 50Q31 38 61 49L50 56H13Z" fill="#377269"/>
    <path d="M44 43 54 12l6 32Z" fill="#50b889"/>
    <path d="M28 22V5l16 5-16 6" fill="#f86b44"/>
    <path d="M27 17 9 49h31l14-4-12-24Z" fill="#419b95"/>
    <path d="m27 17 15 4 12 24-16 4Z" fill="#207683"/>
    <path d="M7 49 27 17l14 32Z" fill={cream}/>
    <path d="m18 49 8-18 6 18Z" fill="#943e35"/>
    <path d="M8 49h35M21 12l7 8 6-8" fill="none" strokeWidth="3"/>
    <circle cx="48" cy="45" r="5" fill={gold}/>
    <path d="M48 43v4" stroke={white} strokeWidth="2"/>
  </>,
  gate:<>
    <path d="M8 49h48l3 6H5Z" fill="#39989c"/>
    <path d="M14 47V26a18 18 0 0 1 36 0v21Z" fill="#ffd27c"/>
    <path d="M21 47V27a11 11 0 1 1 22 0v20" fill="#185e91"/>
    <path d="M24 44V30q7-15 16-1v15Z" fill="#38cdc6" stroke="none"/>
    <path d="M10 25h12v7H10Zm32 0h12v7H42ZM10 42h12v7H10Zm32 0h12v7H42Z" fill={cream}/>
    <path d="m32 4 8 8-8 8-8-8Z" fill="#ff8952"/>
    <path d="m32 24 2.5 7.5 6 2.5-6 2.5L32 44l-2.5-7.5-6-2.5 6-2.5ZM18 52h27" fill={white} strokeWidth="1.8" stroke={white}/>
  </>,
  view:<>
    <circle cx="41" cy="20" r="14" fill={gold}/>
    <path d="M3 51 24 12l12 18 7-7 18 28Z" fill="#54888d"/>
    <path d="M14 33 24 12l10 16-6 4-5-5Z" fill={white}/>
    <path d="m24 29 5 5 6-3 9 17H23Z" fill="#8ac583" stroke="none"/>
    <path d="M9 53q23-9 48 0" stroke="#ffe2a6" fill="none" strokeWidth="4"/>
    <path d="M36 11q5-3 8-1 2-5 9-5" strokeWidth="3" fill="none"/>
  </>,
  wild:<>
    <path d="M5 42Q35 40 51 7q9 45-33 48Z" fill="#66b869"/>
    <path d="M10 57 46 26" stroke="#287262" strokeWidth="4"/>
    <path d="M16 42q11-28 28-6 8 19-8 14-18-2-19-1Z" fill={cream}/>
    {[[11,30],[22,19],[36,16],[49,24]].map(([x,y])=><ellipse key={x} cx={x} cy={y} rx="5" ry="7.4" fill="#ffc07b" transform={'rotate(-14 '+x+' '+y+')'}/>)}
  </>,
  trial:<>
    <path d="m10 56 9-47" strokeWidth="5"/>
    <path d="M18 14Q37 1 43 13t17-1l-9 16 4 10q-10 3-16-2-7-9-25-2Z" fill="#df5853"/>
    <path d="m29 10 2 5 5 2-5 2-2 6-3-5-6-2 6-3Z" stroke="none" fill={cream}/>
    <circle cx="20" cy="9" r="5" fill={gold}/>
    <path d="m4 55 13-14 17 14Z" fill="#78ada6"/>
  </>
};
// Keep the tiny silhouettes distinct when the chart is zoomed out. The
// destination card reuses the very same drawing as its pin.
function landscape(id:string) {
  const ice='#96e7f8',sea='#3ba8ae',red='#ec5742',jade='#257d77';
  switch(id) {
    case 'snow-lanterns': return <>
      <path d="M19 57V46H3l12-14H9l11-13h-5L25 2l13 17h-6l11 13h-6l10 14H29v11Z" fill="#416e8a"/>
      <path d="m25 2 13 17-8-2-4 5-5-5-6 2ZM9 32l8-10 6 4 8-5 8 9-9-3-6 6-6-5Z" fill={white}/>
      <path d="M30 23h18v10m0 15v10" fill="none" strokeWidth="4"/>
      <path d="M40 31h16l4 10-4 10H40l-4-10Z" fill={red}/>
      <ellipse cx="48" cy="41" rx="5.3" ry="8" fill={gold} stroke="none"/>
    </>;
    case 'polar-orbit': return <>
      <path d="M10 56q3-17 22-17t22 17ZM8 57h48" fill="#4583ac"/>
      <circle cx="32" cy="25" r="20.5" fill={ink} stroke={gold} strokeWidth="4"/>
      <circle cx="32" cy="25" r="9" fill={gold} stroke="none"/>
      <ellipse cx="32" cy="25" rx="29" ry="9" transform="rotate(-26 32 25)" fill="none" stroke={cream} strokeWidth="3.8"/>
      <circle cx="46" cy="9" r="6" fill={ice}/>
      <path d="M22 51h20" stroke={white} strokeWidth="4"/>
    </>;
    case 'whale-fjord': return <>
      <path d="M5 36Q5 17 21 17q12-1 19 9 12 11 12-3-10-3-9-15 8 1 12 8l8-6q1 10-6 14-1 31-34 28Q6 51 5 36Z" fill="#437ba4"/>
      <path d="M6 37q13 5 27 3l11-3Q30 56 13 47Z" fill={ice} stroke="none"/>
      <path d="M21 38Q12 41 5 36m23 1q3 13 15 16l-6-15" fill="#479fc5"/>
      <circle cx="16" cy="30" r="3.1" fill={gold} stroke="none"/>
      <path d="m20 11-5-6m11 6 2-7" strokeWidth="4"/>
    </>;
    case 'ice-arch': return <>
      <path d="M3 53 8 29l9-13 13-9 16 5 11 15 5 26H43l2-19-12-10-12 8-1 21Z" fill="#4d92c2"/>
      <path d="m8 29 9-13 13-9 16 5 11 15-17-9-10 4-9-1ZM4 53l3-26 8 12-2 14Zm48 0 1-16 7-8 2 24Z" fill={ice}/>
      <path d="m32 1 7 13-7 11-6-11Z" fill={white}/>
      <path d="m21 32 5 6 3-11m7 0 4 11 5-4" fill={ice}/>
    </>;
    case 'glow-cap': return <>
      <path d="M22 24q5 15-7 30l21 1q-7-17-4-31Z"/>
      <path d="M4 29Q9 6 26 6q17 0 23 22-22 13-45 1Z" fill="#9a57be"/>
      <path d="M5 28q20 2 43-1" fill="none" stroke="#ffcdf3" strokeWidth="4"/>
      <circle cx="21" cy="17" r="5" fill={white} stroke="none"/>
      <circle cx="34" cy="20" r="3" fill={gold} stroke="none"/>
      <path d="m44 42-4 15 16-1-4-15Z"/>
      <path d="M34 43q12-26 28-2-11 9-28 2Z" fill={red}/>
      <path d="m51 4 3 7 7 3-7 3-3 7-3-7-7-3 7-3Z" fill={gold}/>
    </>;
    case 'silk-pagoda': return <>
      <path d="M16 58V37h3V22h5V12h16v10h5v15h3v21Z" fill={red}/>
      <path d="M32 3v10M6 58h52" strokeWidth="4"/>
      <path d="M32 22v6m0 5v8m0 8v7" strokeWidth="6" stroke={gold}/>
      <path d="M9 14q11 1 23-9 11 10 23 9l-5 5H14ZM7 27q11 1 14-3h22q3 4 14 3l-5 5H12ZM3 41q9 2 15-4h28q7 6 15 4l-5 5H8Z" fill="#37577b"/>
    </>;
    case 'lotus-bay': return <>
      <ellipse cx="32" cy="50" rx="29" ry="8" fill={jade}/>
      <path d="M32 50Q9 50 12 14q17 5 20 17 4-13 20-17 2 35-20 36Z" fill="#f79cc6"/>
      <path d="M32 49Q12 28 32 5q18 23 0 44Z" fill="#fff0e5"/>
      <path d="M32 49Q10 54 3 29q20-2 29 20 11-22 29-20-7 25-29 20Z" fill="#ed5189"/>
      <path d="m32 30 6 10-6 9-6-9Z" fill={gold}/>
    </>;
    case 'red-sails': return <>
      <path d="M5 50h55l-9 8H13Z" fill={sea}/>
      <path d="M11 43h44l5-5-7 15H12L3 39Z" fill="#a8593b"/>
      <path d="M27 42V5m18 38V14" strokeWidth="4"/>
      <path d="M6 38q9-12 7-22L31 6l2 31ZM37 37l4-18 10-6q-2 14 8 24Z" fill={red}/>
      <path d="M15 22l14-6M13 30l17-4m12 2 9-1M16 47h30" stroke={gold} strokeWidth="3"/>
    </>;

    case 'tide-pools': return <>
      <path d="M3 44 17 26l13 5L46 21l15 21L48 54H16Z" fill="#c57538"/>
      <ellipse cx="32" cy="42" rx="21" ry="9" fill="#4ddcc9"/>
      <path d="M25 40q-6-12 6-24l10 8-5 16Z" fill={gold}/>
      <path d="M11 18h10m-5-5v10M43 8v9m-4-5h8" strokeWidth="4"/>
    </>;
    case 'coral-fan': return <>
      {[ink,'#ff794d'].map((stroke,i)=><path key={stroke} d="M30 51V10M8 18q-1 17 22 18 22-6 20-23M19 11v21m20-8V7M30 45q21 1 27-10" stroke={stroke} strokeWidth={i?5:10} fill="none"/>)}
      <path d="M8 55q3-12 19-8 8-7 14 1 11-1 14 7Z" fill={sea}/>
    </>;
    case 'shell-bay': return <>
      <path d="M22 50Q-2 36 7 23q1-8 9-7Q19 6 27 10q5-8 12 0 11-3 11 9 9-1 9 11 0 9-17 20Z" fill="#ffb28b"/>
      <path d="m15 19 16 26 3-34m15 10L34 45" fill="none" stroke="#994859" strokeWidth="3"/>
      <path d="M6 44q25 11 52 0-23 28-52 0Z" fill="#f06672"/>
      <circle cx="32" cy="39" r="11" fill={white}/>
    </>;
    case 'opal-reef': return <>
      <path d="m3 47 8-22 13-13 18 3 10 11 9 21H44q1-23-12-21-10 0-15 21Z" fill={jade}/>
      <path d="m11 25 13-13 18 3 10 11-10 2-9-6-16 8Z" fill="#77ebc4"/>
      <path d="M4 45q9 7 18 0t18 0 20 0l-6 11H9Z" fill={ice}/>
    </>;
    case 'cedar-saddle': return <>
      <path d="M21 55V45H4l12-16H9L25 5l17 24h-8l12 16H29v10Z" fill={jade}/>
      <path d="M28 51l12-16h-7l12-19 12 19h-7l11 16Z" fill="#61b470"/>
      <path d="m15 27 10-15-4 13Z" fill={cream} stroke="none"/>
    </>;
    case 'white-comb': return <>
      <path d="M3 53 31 17l11 12 7-5 12 29Z" fill="#5b85a6"/>
      <path d="M14 39 31 17l11 12-7 8-5-5-6 10Z" fill={white}/>
      <path d="M31 19V2l23 5-23 8Z" fill={red}/>
    </>;
    case 'sunset-shelf': return <>
      <path d="M32 58V39" strokeWidth="5"/>
      <path d="M32 5 41 24l13-8-3 13 10 1-16 14 3 6-16-4-17 4 3-7L3 29l11 1-3-15 13 9Z" fill="#ff6435"/>
      <path d="m17 31 15 11 14-11M32 42V20" stroke={gold} strokeWidth="3" fill="none"/>
    </>;
    case 'copper-crown': return <>
      <path d="M4 16 19 29l13-21 12 21 16-13-8 34H12Z" fill="#dc7832"/>
      <path d="M10 38h44l-2 13H12Z" fill={jade}/>
      <path d="m32 21 8 14-8 12-8-12Z" fill={gold}/>
      <path d="M14 53h36" strokeWidth="4"/>
    </>;
    case 'north-sky': return <>
      <path d="M32 33Q14 41 27 49T9 59" strokeWidth="4" fill="none"/>
      <path d="M40 4 59 26 26 46 11 14Z" fill="#338ac1"/>
      <path d="M40 4 26 46 11 14l48 12Z" fill="#ff8657"/>
    </>;
    case 'sunfield': return <>
      <path d="m15 58 25-42" strokeWidth="4"/>
      <path d="M37 23Q34 6 55 5q-2 19-18 18ZM29 35q-15-8-6-23 14 9 6 23ZM28 36q8-16 27-9-8 13-27 9ZM21 49Q4 45 9 27q13 5 12 22Zm1 0q14-13 27-4-12 15-27 4Z" fill={gold}/>
    </>;
    case 'mist-summit': return <>
      <path d="M14 52V26h7v26Zm29 0V26h7v26Z" fill={red}/>
      <path d="M4 20Q22 26 32 4q12 21 28 16l-8 10H11Z" fill={jade}/>
      <path d="M4 56q0-10 11-8 2-11 16-6 6-9 17 4 11-4 13 10Z" fill={white}/>
    </>;
    case 'agate-fork': return <>
      <path d="M9 35Q19 1 37 6t18 22q3 24-18 29T9 35Z" fill="#d24e4a"/>
      <path d="M19 34q9-25 20-17t6 20Q37 54 25 47t-6-13Z" fill="#d04d23" strokeWidth="5" stroke={cream}/>
      <ellipse cx="33" cy="32" rx="5" ry="8" fill="#803148"/>
    </>;
    case 'poppy-pass': return <>
      <path d="M31 58V38M11 46q8-3 20 8-17 3-20-8Z" fill="#4faa6b" strokeWidth="4"/>
      <path d="M16 18Q17 3 32 9q15-5 17 10 20 12 1 20-4 13-18 7-12 6-18-7-19-11 2-21Z" fill={red}/>
      <circle cx="32" cy="28" r="9" fill={ink} stroke={gold} strokeWidth="4"/>
    </>;
    case 'longwall': return <>
      <path d="m5 54 5-38 16-6 11 4 18-5 4 45Z" fill="#997979"/>
      <path d="m10 22 16-6 11 4 16-5M9 36l16-5 12 4 18-4M8 48l15-4 14 4 19-4" stroke="#ffd189" strokeWidth="5" fill="none"/>
      <path d="m26 11-4 40m15-36 1 37"/>
    </>;
    case 'violet-shelf': return <>
      <path d="M23 53 7 36 6 18l15 7 9 20M35 52l5-24 17-11v19L45 53Z" fill="#9c78d5"/>
      <path d="m20 42 2-24L35 3l10 15-5 27-11 12Z" fill="#c57bff"/>
      <path d="m35 4-3 20-9-6ZM32 24 43 18 31 51Z" fill={white} stroke="none"/>
    </>;
    case 'glass-hill': return <>
      <path d="M11 53 6 26l6-11 11 13 3 25Zm12-1 1-31L34 3l9 18 2 30Z" fill="#4c9ac9"/>
      <path d="M39 50l3-12 13-19 3 17-9 17ZM24 21 34 3l9 18-9 7Z" fill={ice}/>
      <path d="M3 56q16-14 29-7 10-8 29 6Z" fill={white}/>
    </>;
    case 'icefield': return <>
      <circle cx="32" cy="32" r="26" fill="#456dab"/>
      <g stroke={ice} strokeWidth="4" fill="none">{[0,60,120,180,240,300].map(a=>
        <path key={a} d="M32 32V10m-6 4 6 7 6-7" transform={'rotate('+a+' 32 32)'}/>)}</g>
    </>;
    case 'west-light': return <>
      <path d="m16 53 8-32h16l7 32Z" fill={white}/>
      <path d="m20 36 23-6 2 9-27 6Z" fill={red}/>
      <path d="M22 23V13h20v10Z" fill={gold}/>
      <path d="M16 12 32 3l15 9ZM13 55h38" fill={red} strokeWidth="4"/>
      <path d="M4 18h9m38 0h9" stroke={gold} strokeWidth="5"/>
    </>;
    case 'orchard': return <>
      <path d="M21 59q16-21 31-31M26 50Q6 59 6 38q13 0 20 12Z" strokeWidth="4" fill={jade}/>
      <path d="M26 16C22 1 46 0 44 16c17-6 22 14 7 18 10 14-9 22-16 11-9 11-23 1-15-12C3 29 9 11 26 16Z" fill="#ffbfc9"/>
      <circle cx="35" cy="26" r="6" fill={gold}/>
    </>;
    case 'cloud-dial': return <>
      <path d="M3 54V29h9l5 25Zm44 0 5-25h9v25ZM19 54l6-18h14l6 18Z" fill="#716887"/>
      <circle cx="32" cy="24" r="19" fill="#196881" strokeWidth="4"/>
      <path d="M32 8 37 20 49 24 37 29 32 41 27 29 15 24 27 20Z" fill={gold}/>
    </>;
    case 'sun-hill': return <>
      <path d="m17 58 7-36h15l8 36Z"/>
      <path d="M18 25 31 9l15 16Zm9 33V44h10v14Z" fill={red}/>
      {[0,90,180,270].map(a=><path key={a} d="M31 32 25 8l11-3-2 27Z" transform={'rotate('+(a+35)+' 32 31)'} fill={jade}/>)}
      <circle cx="32" cy="31" r="6" fill={gold}/>
    </>;
    case 'red-quarry': return <>
      <path d="m4 53 7-19 8-2 2-23 17-2 4 29 4-13 10-2 4 32Z" fill="#cc4f34"/>
      <path d="M22 14h14M22 25h15M10 43h13m21-10h10M28 47h10" stroke="#ffae5d" strokeWidth="5"/>
    </>;
    case 'glacier-beacon': return <>
      <path d="m15 55 8-29h18l8 29Z" fill="#6176ae"/>
      <path d="M21 30V16h22v14Z" fill={ice}/>
      <path d="M12 17 32 2l20 15ZM13 32h38M9 56h46" strokeWidth="4" fill={white}/>
      <path d="M32 39v8" strokeWidth="6" stroke={ice}/>
    </>;
    default: return paintings.view;
  }
}

export const AtlasMark=memo(function AtlasMark({kind,id,chapter}:MarkProps){
  const icon=kind==='hall'?<Hall site={id}/>:kind==='grotto'?<Pool site={id}/>
    :kind==='ruin'?<>
      <path d="m32 3 24 13v31L32 61 8 47V16Z" fill="#233e5b"/>
      <path d="m32 10 17 10v23L32 53 15 43V20Z" stroke={gold} strokeWidth="2" fill="#19666f"/>
      <text x="32" y="40" textAnchor="middle" fontSize="24" fontWeight="900" fill={white} stroke="none">{chapter}</text>
    </>:kind==='view'?landscape(id):paintings[kind];
  return <svg className="atlas-mark" aria-hidden="true" viewBox="-3 -3 70 70" fill={cream}
    stroke={ink} strokeWidth="2.6" strokeLinejoin="round" strokeLinecap="round">{icon}</svg>;
});
