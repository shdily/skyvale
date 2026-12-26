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
export const AtlasMark=memo(function AtlasMark({kind,id,chapter}:MarkProps){
  const icon=kind==='hall'?<Hall site={id}/>:kind==='grotto'?<Pool site={id}/>
    :kind==='ruin'?<>
      <path d="m32 3 24 13v31L32 61 8 47V16Z" fill="#233e5b"/>
      <path d="m32 10 17 10v23L32 53 15 43V20Z" stroke={gold} strokeWidth="2" fill="#19666f"/>
      <text x="32" y="40" textAnchor="middle" fontSize="24" fontWeight="900" fill={white} stroke="none">{chapter}</text>
    </>:paintings[kind];
  return <svg className="atlas-mark" aria-hidden="true" viewBox="-3 -3 70 70" fill={cream}
    stroke={ink} strokeWidth="2.6" strokeLinejoin="round" strokeLinecap="round">{icon}</svg>;
});
