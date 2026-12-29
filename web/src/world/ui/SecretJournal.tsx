import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { SECRET_SITES, type SecretSite } from '../graph/secretSites';
import { TREASURE_REGIONS } from '../rpg/treasureSites';
import './secret-journal.css';

export interface SecretJournalProps {
  found: readonly string[];
  origin: { x: number; y: number; z: number };
  onTrack: (site: SecretSite) => void;
  onClose: () => void;
}

type Region = SecretSite['region'];
type Kind = SecretSite['kind'];
const regions = { ...TREASURE_REGIONS, sky: { name: '天空之城' } };
const themes: Record<Kind, string> = {
  prism: '折光虹', beacon: '灯号', trail: '足印宝藏', garden: '花蝶', chime: '风铃', pond: '跃鲤',
};
const regionKeys = Object.keys(regions) as Region[];
const themeKeys = Object.keys(themes) as Kind[];
const PAGE = 6;

// Each region has a separate screen-print palette: sky, horizon, distant and near ink.
const plates: Record<Region, [string, string, string, string]> = {
  harbor: ['#65d8db', '#fff2b0', '#57b69b', '#166c6f'],
  falls: ['#80cfdf', '#f0ffd4', '#56afb4', '#116477'],
  orchard: ['#f39d7c', '#ffedb8', '#c75e63', '#683d63'],
  dunes: ['#f48361', '#ffdc83', '#e98c49', '#a74b3a'],
  whale: ['#7b8cd4', '#d5f8ff', '#87b6d9', '#425686'],
  shore: ['#be77b5', '#ffd8ae', '#d3778e', '#703c77'],
  crown: ['#39508c', '#efa693', '#67528d', '#29395e'],
  sky: ['#3f86ce', '#fff7cc', '#799dd0', '#4e579e'],
};

const silhouettes: Record<Kind, string> = {
  prism:'M9 79a52 52 0 0 1 102 0H98a39 39 0 0 0-76 0Zm51-43 29 49-28 21-29-21Z',
  beacon:'M43 35 60 12 79 35 76 59 88 94l10 7H24l10-7 11-35Z',
  trail:'M21 65q4-18 23-19l33-4q18-3 21 18l4 33-70 9Zm37-36q-10-17 4-14l8 11-3 9Z',
  garden:'M60 50C29 1 3 16 26 64c-18 32 17 47 34 12 20 38 54 15 34-12C119 13 87 6 60 50Z',
  chime:'M56 20h8v9q24 3 26 39H64l4 8-8 29-15-5 12-32H29q0-34 27-39Z',
  pond:'M20 56C19 16 94 5 90 36Q61 50 68 76l27 14-31-3-22 18 5-27Q22 70 20 56Z',
};

function Spark({ x, y, s = 1 }: { x: number; y: number; s?: number }) {
  return <path transform={`translate(${x} ${y}) scale(${s})`} d="M0-8Q1-1 7 0 1 1 0 8-1 1-7 0-1-1 0-8Z"
    fill="#fff8c6" stroke="#c7832e" strokeWidth=".75" />;
}

function Painting({ kind }: { kind: Kind }) {
  switch (kind) {
    case 'prism': return <>
      <g fill="none" strokeWidth="6">
        <path stroke="#bb4959" d="M11 75a49 49 0 0 1 98 0" />
        <path stroke="#ff8356" d="M15 75a45 45 0 0 1 90 0" />
        <path stroke="#ffdf78" d="M19 75a41 41 0 0 1 82 0" />
        <path stroke="#40cda0" d="M23 75a37 37 0 0 1 74 0" />
        <path stroke="#538bca" d="M27 75a33 33 0 0 1 66 0" />
      </g>
      <path fill="#fffbe5" d="M6 74q0-7 8-7 6-13 15-2 13-2 12 10 2 6-13 6H15q-10 0-9-7Zm77 2q-6-10 7-11 5-12 14-1 8-4 10 7 2 8-10 9H89q-7 0-6-4Z" />
      <path fill="#4d5ca3" d="m60 34 26 47-26 24-26-24Z" />
      <path fill="#88f4eb" d="M60 34 34 81l22-7Z" />
      <path fill="#f4fefa" d="m60 34-4 40 17 4Z" />
      <path fill="#8ac3fb" d="m60 34 13 44 13 3Z" />
      <path fill="#36bebf" d="m34 81 22-7 4 31Z" />
      <path fill="#887ee3" d="m56 74 17 4-13 27Z" />
      <path d="m47 63 9-15m11 9 4 13M37 81l18-5 17 3" stroke="#fffdec" fill="none" />
      <Spark x={56} y={70} s={1.45} /><Spark x={86} y={24} /><Spark x={28} y={44} s={.7} />
    </>;
    case 'beacon': return <>
      <path fill="#ffd278" stroke="none" d="M48 43 5 25l-2 36Zm23-1 45-20v31Z" />
      <path d="m43 38-28-8m66 11 25-11" fill="none" stroke="#fff8c0" strokeWidth="3" />
      <path d="M29 98 41 57h36l12 41Z" fill="#fff3ca"/>
      <path d="m34 82 45-20 4 14-53 21Z" fill="#e95e43"/>
      <path d="M43 54h33V34H43Z" fill="#ffba38"/>
      <path fill="#fff9ad" d="M51 34h17v21H51Z"/>
      <path d="M60 18V9l16 4-16 5M36 33l24-16 23 16Z" fill="#ee5941"/>
      <path d="M49 29l10-8 8 8" fill="none" stroke="#ffb268"/>
      <path d="M35 48v10h48V48m-48 4h48M60 64v4" fill="none" strokeWidth="3"/>
      <path d="M52 97V87a7 7 0 0 1 14 0v10" fill="#245170"/>
      <path d="M9 98q8-17 18-5 9-8 21 3t22 0q11-9 18 0 19 4 17-16 15 9 3 22-21 8-44 3T9 98Z" fill="#49c5c6"/>
      <path d="M15 96q8-11 14 1 6-5 13 1m39 2q24 5 26-10" fill="none" stroke="#fffad7" strokeWidth="3"/>
      <Spark x={59} y={43} s={1.3}/><Spark x={95} y={52}/><Spark x={21} y={67} s={.7}/>
    </>;
    case 'trail': return <>
      <path d="M22 57Q8 42 30 39T66 26t34-6" stroke="#99662d" strokeWidth="2.5" strokeDasharray="2 7" fill="none"/>
      {[[28,28,-24],[59,17,14],[91,28,30]].map(([x,y,r]) => <g key={x} transform={`translate(${x} ${y}) rotate(${r})`} fill="#664142" stroke="none">
        <path d="M-6 5q-1-4 6-7 8 4 6 8-5 3-12-1Z"/>
        <ellipse cx="-7" cy="-4" rx="2.5" ry="3.2"/><ellipse cy="-7" rx="2.6" ry="3.5"/><ellipse cx="7" cy="-4" rx="2.5" ry="3.2"/>
      </g>)}
      <g transform="rotate(-8 60 78)">
        <path d="M22 69V57q0-14 14-14h48q13 0 13 14v12Z" fill="#d56734"/>
        <path d="M27 55q1-8 9-8h47q8 0 9 8" stroke="#ffb96d" fill="none" strokeWidth="3"/>
        <path d="M22 62h75v35H22Z" fill="#934226"/>
        <path d="M24 72h71v22H24Z" fill="#d77736"/>
        <path d="m24 79 70 1m-70 7 70 1M31 54h59" stroke="#833f29" fill="none"/>
        <path d="M30 44h8v53h-8zm50 0h8v53h-8zM20 65h79v8H20Z" fill="#ffd269"/>
        <path d="m48 66 12-5 11 5-2 14-9 4-10-4Z" fill="#ffdc79"/>
        <path d="m60 66 5 5-5 7-5-7Z" fill="#2bd6cc"/>
        <path d="M34 64v-9m50 9V51M40 68h8" fill="none" stroke="#fff4b6" strokeWidth="2.8"/>
      </g>
      <Spark x={83} y={47} s={1.45}/><Spark x={46} y={48}/><Spark x={17} y={89} s={.8}/>
    </>;
    case 'garden': return <>
      <path fill="#46ae81" d="M9 94q19-9 31 4 22-2 27-12 20-15 41-6-17 25-47 18-18 13-52-4Z"/>
      <g transform="rotate(-12 60 55)">
        <path d="M58 47Q50 29 47 34m15 12q10-18 13-13" fill="none" strokeWidth="2.5"/>
        {[1,-1].map(side => <g key={side} transform={`translate(60 53) scale(${side} 1)`}>
          <path fill="#1a526e" d="M0 3q13-40 45-35 6 20-16 34 14 13 0 24l2 13-11-12Q5 27 0 7Z"/>
          <path fill="#6bdecc" d="M4 2q13-26 31-28Q38-5 4 2Z"/>
          <path fill="#4babe2" d="M7 5q22-8 23 7-5 21-23-7Z"/>
          <path d="M7 1 26-18M16-6l12-4" stroke="#1d7f96" fill="none"/>
          <circle cx="23" cy="13" r="6" fill="#ff9f5a"/><circle cx="23" cy="13" r="2.4" fill="#fff1af"/>
          <path d="m41-24-1 3m-1 3-2 3m-1 3-3 3" stroke="#fff9ac" strokeWidth="2" fill="none"/>
        </g>)}
        <path d="M56 49q4-8 8 0l-4 27Z" fill="#ffd15c"/>
      </g>
      {[[34,87,1],[58,97,.73],[90,87,.63]].map(([x,y,s]) => <g key={x} transform={`translate(${x} ${y}) scale(${s})`}>
        {[0,72,144,216,288].map(a => <ellipse key={a} cy="-8" rx="5" ry="8" fill={x===58?'#ff9c8a':'#fff4d8'} stroke="#d47c56" transform={`rotate(${a})`}/>)}
        <circle r="6" fill="#ffb627" stroke="#ac6130"/>
      </g>)}
      <Spark x={24} y={30} s={.85}/><Spark x={89} y={14} s={.7}/>
    </>;
    case 'chime': return <>
      <path d="M59 9v68m-17-59q-12 7-13 20m58-17q7 4 9 16" fill="none" stroke="#c87936" strokeWidth="2.5"/>
      <path d="M55 7q-15-1-6 12l10 3q17-3 10-12-5-5-10 8Z" fill="#e84d3d"/>
      <path d="M53 25h12v-7H53Z" fill="#f7c153"/>
      <path d="M22 65q6-41 37-41t37 41q-36 13-74 0Z" fill="#5bd0d7"/>
      <path d="M26 61q6-29 30-34-16 20-9 39Z" fill="#b1fff3" stroke="none"/>
      <path d="M67 28q18 9 14 35l12-2q-5-25-26-33Z" fill="#3885b3" stroke="none"/>
      <path d="M26 57q5-13 17-4t16-3q17 14 30 1" fill="none" stroke="#f2ffe4" strokeWidth="3"/>
      <path d="M37 42q3-7 10-9" fill="none" stroke="#fffef7" strokeWidth="4"/>
      <ellipse cx="59" cy="65" rx="37" ry="7" fill="#e9b053"/>
      <ellipse cx="59" cy="66" rx="32" ry="4" fill="#245779"/>
      <path d="M58 68v14" fill="none" stroke="#b96e2e" strokeWidth="3"/>
      <circle cx="58" cy="73" r="5" fill="#ffd67c"/>
      <path d="M53 78q-5 10-28 14l6 14q23-1 34-25Z" fill="#ff745d"/>
      <path d="M33 97q13-3 18-9" stroke="#ffefd9" strokeWidth="2.5" fill="none"/>
      <path d="M78 82q23-8 23 1t-8 3m-28 9 16-4M11 43q-4-9 5-7" fill="none" stroke="#308690" strokeWidth="2.5"/>
      <Spark x={73} y={43} s={1.05}/><Spark x={20} y={73}/>
    </>;
    case 'pond': return <>
      <path fill="#54cbd1" d="M12 97q12 3 14-17 15 16 19 12 9-10 21-3 17 7 26-17 15-5 12 14-6-8-13 8-11 20-79 3Z"/>
      <path d="M20 97q8-2 10-7m22 10q30 4 40-14" stroke="#fffceb" strokeWidth="3" fill="none"/>
      <path fill="#fe8a47" d="M45 49q-4-30 23-36-6 7-4 20ZM53 78q9 7 34-2-4 9-17 12l5 14q-23-3-22-24Z"/>
      <path fill="#fff4cb" d="M54 87Q21 62 41 36 56 14 93 24q12 16-16 24T63 83Z"/>
      <path fill="#ee5939" d="M72 22q12-2 21 2 9 8-3 16l-15-2-8-10ZM39 41q10-11 17-5t4 16q-8 11-22 4ZM46 71q-2-9 9-6t8 16Z" stroke="none"/>
      <path d="M67 26q-6 15 10 22M82 51q6 7 18-1M91 37q15 0 12-13" stroke="#9a582d" fill="none"/>
      <path fill="#ff9b44" d="M64 46q19 13 4 23L57 49Z"/>
      <circle cx="83" cy="30" r="5" fill="#fff3c9"/>
      <circle cx="84" cy="30" r="2.3" fill="#13324e" stroke="none"/>
      <path d="M16 65q-7-10 0-14 6 4 0 14ZM96 69q1-13 9-11 0 8-9 11ZM20 81q-9-2-8-8 8-1 8 8Z" fill="#9df2e4" stroke="#207a9b"/>
      <Spark x={35} y={24}/><Spark x={103} y={42} s={.7}/><Spark x={82} y={96} s={.7}/>
    </>;
  }
}

function Seal({ kind, earned }: { kind: Kind; earned: boolean }) {
  return <svg className="sj-seal" viewBox="0 0 120 120" aria-hidden="true" focusable="false">
    {earned ? <g stroke="#253f57" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <Painting kind={kind} />
    </g> : <>
      <path className="sj-shadow" fill="currentColor" d={silhouettes[kind]} />
      <path d="M47 51c-2-16 27-17 26-1 0 11-13 9-13 20m0 11v1" fill="none" stroke="#fffbed" strokeWidth="7" strokeLinecap="round" />
    </>}
  </svg>;
}

function Badge({ summary = false }: { summary?: boolean }) {
  return <svg className={summary ? 'sj-summary-badge' : 'sj-badge'} viewBox="0 0 26 30" aria-hidden="true" focusable="false">
    <path d="m6 15-3 14 7-4 3 4 3-4 7 4-3-14Z" fill="#dc6045" stroke="#934928"/>
    <path d="m13 1 4 2 4 .5 1 4 3 4-2 4-.8 4-5 1.5-4.2 3-4-3-5-1.5-.7-4L1 11l3-4 1-3.5L9 3Z" fill="#ffdb77" stroke="#985323"/>
    <circle cx="13" cy="12" r="7.9" fill="#e9a139" stroke="#fff3b8"/>
    <path d="m8.5 12 3 3.5 6-7" fill="none" stroke="#563421" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"/>
  </svg>;
}

function Landmark({ region }: { region: Region }) {
  switch (region) {
    case 'harbor': return <>
      <path d="M0 119q17-8 23-26l13-5 7-17 14 12 7 19q13-4 51 24Zm216 2q39-38 53-22 17-25 51-23v59Z" />
      <path d="M30 98 35 53h11l6 45Z" fill="#ffe6a3"/><path d="m31 55 10-14 9 14Z" fill="#bf5147"/>
      <g transform="translate(41 60)" stroke="#fff8de" strokeWidth="2" fill="#ffecc9">
        {[20,110,200,290].map(a => <path key={a} transform={`rotate(${a})`} d="M0 0V-24l5-2v16Z" />)}
      </g>
      <path d="M249 112h44l-9 7h-26Z"/><path fill="#fff4cd" d="m269 69 1 38h-21Zm5 10 18 28h-18Z"/>
    </>;
    case 'falls': return <>
      <path d="M0 37h38l21 17 20 2 5 44 27 25H0Zm320-12-48 21-13 31h-14l-30 50h105Z" />
      <path fill="#cafff3" d="M33 45q10 25 3 53l-14 23h38Q42 97 52 50Zm239 14q2 34-10 54h19l1-55Z"/>
      <path stroke="#72ced3" strokeWidth="3" d="M41 57q5 30-2 55m238-48-5 44" fill="none"/>
      {[10,24,60,248,288,302,319].map(x => <path key={x} transform={`translate(${x} ${x < 100 ? 39 : 52})`} d="M-11 15-4 2h-5L0-21 9 2H4l7 13Z"/>)}
    </>;
    case 'orchard': return <>
      <path d="M0 111Q51 78 98 113l51 27H0Zm214 14q39-46 106-43v56Z" />
      {[14,40,67,238,287].map((x,i) => <g key={x} transform={`translate(${x} ${[81,68,79,91,72][i]})`}>
        <path d="m0 30 3-38" fill="none" stroke="#743d52" strokeWidth="4"/>
        <path d="M-13 7Q-29-4-13-13q12-17 23-2 19 2 9 19Q8 12-13 7Z" fill={i%2?'#ffefd7':'#f9a6a0'}/>
        <path d="M-11-8h2m12 1h2M-4 0h2" stroke="#e26e5e" strokeWidth="3" strokeLinecap="round"/>
      </g>)}
      <path d="M250 105V71h30v26Z" fill="#ffe8ae"/><path d="m241 73 23-23 24 23Z" fill="#af4052"/>
    </>;
    case 'dunes': return <>
      <path d="M0 77q46-14 105 31t121-3q55-35 94-37v79H0Z"/>
      <path d="M20 99V42h16v51zm35-6V30h17v63Zm194 7V50h16v43Zm32-14V39h13v47Z"/>
      <path d="M14 43h31l8-14h25v9H56v13H14Zm229 7h53v7h-53Z" fill="#f9c277"/>
      <path d="M0 97q55-26 107 16t213-11v30H0Z" fill="#f2ad55"/>
      <path d="M0 125Q49 77 132 133Q281 81 320 108v35H0Z" fill="#d96e46"/>
    </>;
    case 'whale': return <>
      <path d="m0 89 45-63 34 51 19-23 40 61Zm196 29 50-58 14 6 29-39 31 46v57Z"/>
      <path d="M18 64 45 26 76 72 47 49 38 64 32 55Zm241 3 30-40 30 45-22-14-10 8-12-11Z" fill="#f2fcff"/>
      <path d="M0 96 57 82l38 41 129 10 85-53 11 13v49H0Z" fill="#b0effb" />
      <path d="M215 44q18-18 39-8 8 2 15-6l-1 7 7 4q-7 3-13 1-26 19-47 2Z"/>
    </>;
    case 'shore': return <>
      <path d="M0 99q12 5 39-13l12 5 25-4 46 27h109q40-28 89-18v27H0Z"/>
      <path d="m16 111 11-50 18-4 7 48 9 10Zm237 5 24-38 19 3 24-50v87Z"/>
      <path d="M32 108 37 49l11 59ZM29 48l9-12 11 12Z" fill="#fff0b9"/>
      <path d="M30 49h16v9H30Zm3 17h9l1 7H32Z" fill="#ed6149"/>
      <path d="M246 119q13-23 35-12-18 6 7 14m-224 5q-8-10 4-13-24-5-28 13" fill="#ffe7c4"/>
    </>;
    case 'crown': return <>
      <path d="M0 127V68h13V44h20v21h19V52h7v10h10v-9h8v12h8v-6h8v63Zm218 4V73h20V38h18v24h15V43h9v20h21V43h19v93Z" />
      {[23,60,246,277,311].map((x,i) => <g key={x} transform={`translate(${x} ${[46,61,40,48,45][i]})`}>
        <path d="M-12 0 0-25 12 0Z" fill="#f7aa61"/>
        <path d="M0-25v-9l14 5-14 3M-5 12v9m8-9v9" fill="#ffeda7" stroke="#ffeda7" strokeWidth="2"/>
      </g>)}
    </>;
    case 'sky': return <>
      {[15,55,255,300].map((x,i) => <g key={x} transform={`translate(${x} ${[82,52,41,91][i]})`}>
        <path d="m-29 0 14 9 12 18 7-4 6-11L27 1Z" />
        <path d="M-29 0q3-9 15-7 7-8 17-2 17-4 24 10Q3 9-29 0Z" fill="#73cabe"/>
        <path d="M-9-8v-11H5v11ZM9-7v-18h7v18Z" fill="#fff2c9"/>
        <path d="m-12-18 10-11 9 11Zm18-7 7-9 7 9Z" fill="#d96c5a"/>
      </g>)}
      <path d="M1 116q4-13 15-11 9-21 34 1 14-9 41 4l119 7q14-27 35-13 8-23 32-9 24-6 43 16v22H0Z" fill="#fcf2d6"/>
    </>;
  }
}

function Postcard({ region }: { region: Region }) {
  const [sky, horizon, far, near] = plates[region];
  const ref = useId();
  return <svg className="sj-land" viewBox="0 0 320 140" preserveAspectRatio="none" aria-hidden="true" focusable="false">
    <defs><linearGradient id={ref} x1="0" x2="0" y1="0" y2="1">
      <stop stopColor={sky}/><stop offset=".7" stopColor={horizon}/>
    </linearGradient></defs>
    <path fill={`url(#${ref})`} d="M0 0h320v140H0Z"/>
    <circle cx="259" cy="39" r="28" fill="#fffad4" opacity=".36"/><circle cx="259" cy="39" r="21" fill="#fff3bb"/>
    <path fill="#ffffeb" opacity=".66" d="M0 35q6-12 19-7 13-21 34-1 17-4 27 10Zm206 21q14-15 42-7 11-2 28 7Zm-156-7 54 1q-31-16-54-1Z"/>
    <path fill={far} opacity=".65" d="M0 73 24 67 33 70 72 43 77 52 89 50 163 94 210 59 278 86 320 35V136H0Z"/>
    <path fill="none" stroke={near} strokeWidth="1.5" strokeLinecap="round" d="M63 27q5-2 7 3 2-6 8-6m0 9q4-1 6 2 1-4 5-4"/>
    <g fill={near}><Landmark region={region}/></g>
    <path d="M0 108q46-8 115 1t205-1v32H0Z" fill={far}/>
    <path d="M0 119q94 12 189 3t131-2v20H0Z" fill={near} opacity=".83"/>
    <path d="M4 113h29m7 4h30m187-4h18m9 10h25M12 130h45m185-1h30" fill="none" stroke="#fff3c6" strokeWidth="1.6" opacity=".65" strokeLinecap="round"/>
  </svg>;
}

function Filter<T extends string>({ label, options, value, change }: {
  label: string;
  options: readonly { id: T; name: string; count: number; total: number }[];
  value: T | '';
  change: (key: T | '') => void;
}) {
  const all = '全部' + label;
  return <div className="sj-filter">
    <div className="sj-options" role="group" aria-label={label}>
      <button type="button" aria-pressed={value === ''} onClick={() => change('')}>{all}</button>
      {options.map(({ id, name, count, total }) => {
        const complete = total > 0 && total === count;
        const caption = `${name} · ${count}/${total}${complete ? ' · 已集齐' : ''}`;
        return <button key={id} type="button" title={caption} aria-label={caption}
          aria-pressed={value === id} onClick={() => change(id)}>
          {complete && <Badge/>}
          <span>{name}</span>
          <span className="sj-inkbar" aria-hidden="true"><i style={{ width: (total ? count / total : 0) * 100 + '%' }}/></span>
        </button>;
      })}
    </div>
    <select aria-label={label} value={value} onChange={event => change(event.target.value as T | '')}>
      <option value="">{all}</option>
      {options.map(({ id, name, count, total }) =>
        <option key={id} value={id}>{total && total === count ? '✓ ' : ''}{name} {count}/{total}</option>)}
    </select>
  </div>;
}

function Arrow({ next = false }: { next?: boolean }) {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={next ? 'M4 12h16l-7-7m7 7-7 7' : 'M20 12H4l7-7m-7 7 7 7'} />
  </svg>;
}

export function SecretJournal({ found, origin, onTrack, onClose }: SecretJournalProps) {
  const [region, setRegion] = useState<Region | ''>('');
  const [kind, setKind] = useState<Kind | ''>('');
  const [newOnly, setNewOnly] = useState(false);
  const [far, setFar] = useState(false);
  const [selected, setSelected] = useState('');
  const titleId = useId();
  const clueId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const current = useRef<HTMLButtonElement>(null);
  const focusPage = useRef(false);
  const known = new Set(found);
  const collected = SECRET_SITES.filter(site => known.has(site.id));
  const progress = <T extends Region | Kind,>(id: T, name: string, field: 'kind' | 'region') => ({
    id, name, count: collected.filter(site => site[field] === id).length,
    total: SECRET_SITES.filter(site => site[field] === id).length,
  });
  const regionOptions = regionKeys.map(key => progress(key, regions[key].name, 'region'));
  const kindOptions = themeKeys.map(key => progress(key, themes[key], 'kind'));
  const groups = [...regionOptions, ...kindOptions];
  const complete = groups.filter(item => item.total > 0 && item.total === item.count);
  // A missing Y denotes the walkable surface, not sea level. Include the
  // vertical gap only when a deck altitude is actually known.
  const matches = SECRET_SITES
    .filter(site => (!region || site.region === region) && (!kind || site.kind === kind) && (!newOnly || !known.has(site.id)))
    .map(site => ({ site, earned: known.has(site.id),
      metres: Math.hypot(site.x - origin.x, site.z - origin.z, (site.y ?? origin.y) - origin.y) }))
    .sort((a,b) => far ? b.metres - a.metres : a.metres - b.metres);
  const index = Math.max(0, matches.findIndex(({ site }) => site.id === selected));
  const active = matches[index];
  const page = Math.floor(index / PAGE);
  const pages = Math.ceil(matches.length / PAGE);
  const visible = matches.slice(page * PAGE, (page + 1) * PAGE);

  useLayoutEffect(() => {
    const node = dialog.current!;
    const previous = document.activeElement;
    node.showModal();
    current.current?.focus({ preventScroll: true });
    return () => {
      node.close();
      if (previous instanceof HTMLElement && previous.isConnected && document.activeElement === document.body) {
        previous.focus({ preventScroll: true });
      }
    };
  }, []);
  useLayoutEffect(() => {
    if (!focusPage.current) return;
    focusPage.current = false;
    current.current?.focus({ preventScroll: true });
    current.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [active?.site.id]);

  function goTo(n: number) {
    const target = matches[Math.max(0, Math.min(matches.length - 1, n))];
    if (!target || target === active) return;
    focusPage.current = true;
    setSelected(target.site.id);
  }

  function keyboard(event: KeyboardEvent<HTMLDialogElement>) {
    // Keep map and combat shortcuts out of this modal, including Space.
    event.stopPropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      if (!event.repeat) onClose();
      return;
    }
    if (event.key === 'Tab') {
      const buttons = [...event.currentTarget.querySelectorAll<HTMLElement>('button:enabled,select')]
        .filter(el => el.tabIndex >= 0 && el.getClientRects().length);
      const first = buttons[0], last = buttons.at(-1);
      if ((event.shiftKey && event.target === first) || (!event.shiftKey && event.target === last)) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      }
      return;
    }
    if (event.target !== current.current || event.altKey || event.ctrlKey || event.metaKey) return;
    const targets: Record<string, number> = {
      ArrowLeft: index - 1, ArrowRight: index + 1, ArrowUp: index - 3, ArrowDown: index + 3,
      PageUp: index - PAGE, PageDown: index + PAGE, Home: 0, End: matches.length - 1,
    };
    if (Object.hasOwn(targets, event.key)) {
      event.preventDefault();
      goTo(targets[event.key]);
    }
  }

  return createPortal(<dialog className="secret-journal" ref={dialog} aria-labelledby={titleId}
    onCancel={event => { event.preventDefault(); onClose(); }} onKeyDown={keyboard}
    onClick={event => {
      if (event.target !== event.currentTarget) return;
      const box = event.currentTarget.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) onClose();
    }}>
    <header className="sj-head">
      <svg className="sj-emblem" viewBox="0 0 46 40" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden="true">
        <path d="M23 33Q17 28 3 31V8q12-3 20 4 8-7 20-4v23q-14-3-20 2Z" fill="#11525e"/>
        <path d="M23 31Q18 25 7 26V4q10 0 16 7 6-7 16-7v22q-11-1-16 5Z" fill="#ffebbd"/>
        <path d="M23 11v20M10 12l8 3m-8 2 6 2m13 3 6-3" stroke="#b97142"/>
        <Spark x={34} y={10} s={1.1}/>
      </svg>
      <h2 id={titleId}>奇遇集章册</h2>
      <div className="sj-tally" aria-label="集章进度">
        <strong>{collected.length}</strong><span> / {SECRET_SITES.length} 枚</span>
        <span className="sj-thread"><i style={{ width: (collected.length / Math.max(1, SECRET_SITES.length)) * 100 + '%' }}/></span>
      </div>
      {complete.length > 0 && <span className="sj-honors" role="img" title={complete.map(group => group.name).join('、')}
        aria-label={`地区与主题徽章 ${complete.length} / ${groups.length}`}>
        <Badge summary/>{complete.length}<span> / {groups.length}</span>
      </span>}
      <button type="button" className="sj-close" aria-label="关闭奇遇集章册" onClick={onClose}>
        <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <path d="M6 6l12 12M6 18 18 6"/>
        </svg>
      </button>
    </header>

    <nav className="sj-filters" aria-label="筛选奇遇">
      <Filter label="地区" options={regionOptions} value={region} change={key => { setRegion(key); setSelected(''); }}/>
      <Filter label="主题" options={kindOptions} value={kind} change={key => { setKind(key); setSelected(''); }}/>
      <button type="button" className="sj-undiscovered" aria-pressed={newOnly}
        onClick={() => { setNewOnly(!newOnly); setSelected(''); }}>未发现</button>
      <button type="button" className="sj-sort" aria-label={far ? '从远到近' : '从近到远'}
        onClick={() => { setFar(!far); setSelected(''); }}>
        <svg width="16" height="16" viewBox="0 0 16 16" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
          <path d={far ? 'M2 3h12M2 8h8M2 13h4' : 'M2 3h4M2 8h8M2 13h12'}/>
        </svg>{far ? '最远' : '最近'}
      </button>
    </nav>

    {active ? <div className="sj-spread">
      <div className="sj-sheet">
        <div className="sj-stamps" role="group" aria-label="奇遇印章">
          {visible.map(({ site, earned, metres }, i) => {
            const label = earned ? site.name : regions[site.region].name;
            const n = page * PAGE + i;
            return <button key={site.id} type="button" className="sj-stamp" data-region={site.region} data-earned={earned}
              tabIndex={index === n ? 0 : -1} aria-pressed={index === n} ref={index === n ? current : undefined}
              aria-describedby={index === n ? clueId : undefined}
              aria-label={`${n + 1} · ${label}，${earned ? '已集章' : '未发现'}，${Math.round(metres)} 米`}
              onClick={() => setSelected(site.id)}>
              <span className="sj-mark" style={{ backgroundColor: plates[site.region][1], color: plates[site.region][3] }}>
                <Seal kind={site.kind} earned={earned}/>
              </span>
              <strong>{label}</strong>
              <small>{Math.round(metres)} 米</small>
            </button>;
          })}
        </div>
        <div className="sj-pages">
          <button type="button" aria-label="上一页" disabled={page === 0} onClick={() => goTo((page - 1) * PAGE)}><Arrow/></button>
          <span aria-live="polite">第 {page + 1} / {pages} 页</span>
          <button type="button" aria-label="下一页" disabled={page + 1 >= pages} onClick={() => goTo((page + 1) * PAGE)}><Arrow next/></button>
        </div>
      </div>
      <div className="sj-spine" aria-hidden="true"><i/><i/><i/><i/></div>

      <article className="sj-postcard" data-earned={active.earned} data-region={active.site.region}>
        <div className="sj-note" key={active.site.id}>
          <div className="sj-window" style={{ color: plates[active.site.region][3] }}>
            <Postcard region={active.site.region}/>
            <div className="sj-medal"><Seal kind={active.site.kind} earned={active.earned}/></div>
            {active.earned && <span className="sj-postmark">已集章</span>}
          </div>
          <div className="sj-copy" aria-live="polite" aria-atomic="true">
            <div>
              <span>{regions[active.site.region].name}{active.earned && ' · ' + themes[active.site.kind]}</span>
              <strong>{Math.round(active.metres)} 米</strong>
            </div>
            <h3>{active.earned ? active.site.name : '旅途线索'}</h3>
            <p id={clueId}>{active.site.hint}</p>
          </div>
        </div>
        <button type="button" className="sj-track" onClick={() => onTrack(active.site)}>
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="9.5"/><path d="m16 7-2.5 6.5L7 17l3.5-6.5Z" fill="#eeb76e"/>
          </svg>
          {active.earned ? '再去一次' : '追踪线索'}
        </button>
      </article>
    </div> : <div className="sj-empty" role="status">
      <Badge/>
      <strong>{newOnly ? '这里的印章已集齐' : '没有匹配的奇遇'}</strong>
      <button type="button" onClick={() => { focusPage.current = true; setNewOnly(false); setRegion(''); setKind(''); setSelected(''); }}>查看全部奇遇</button>
    </div>}
  </dialog>, document.body);
}
