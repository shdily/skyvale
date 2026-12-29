import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent as Key, PointerEvent as Touch, ReactNode } from 'react';
import { useReducedMotion } from '@/app/useReducedMotion';
import type { SecretSite } from '../graph/secretSites';
import {
  aimAt, arcPoint, beaconCode, beatEnd, beatOpen, beatStart, cacheSite, chimeBeats, clamp,
  flowerRoute, initialAim, launch, leapResult, lilyHoops, meadow, pollinate, possibleSites,
  prismAccuracy, prismSetup, randomFor, rays, reply, steps,
} from './secretGames';
import type { Lens, Point } from './secretGames';
import './secret-encounter.css';

type Props = {
  site: SecretSite;
  partner: string;
  cleared: boolean;
  onPulse: (amount:number) => void;
  onComplete: () => void;
  onClose: () => void;
};
type Stage = Pick<Props,'partner'|'site'> & {
  variant:number;
  still:boolean;
  pulse:(amount:number)=>void;
};
const games = { prism:Prism, beacon:Beacon, trail:Trail, garden:Garden, chime:Chime, pond:Pond };
const useModalEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

export function SecretEncounter(props: Props) {
  return <Encounter key={props.site.id} {...props}/>;
}
function Encounter({site,partner,cleared,onPulse,onComplete,onClose}: Props) {
  const [variant,reroll] = useState(cleared ? 1 : 0);
  const [progress,setProgress] = useState(0);
  const still = useReducedMotion();
  const Game = games[site.kind];
  const dialog = useRef<HTMLDialogElement>(null);
  const ended = useRef(false);
  const title = useId();
  useModalEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  useModalEffect(() => {
    dialog.current?.querySelector<HTMLElement>('[data-entry]')?.focus({preventScroll:true});
  }, [variant]);
  const leave = (win:boolean) => {
    if (ended.current) return;
    ended.current = true;
    dialog.current?.close();
    if (win) onComplete();
    else onClose();
  };
  const pulse = (amount:number) => {
    if (ended.current) return;
    const value = clamp(amount,0,1);
    setProgress(value);
    onPulse(value);
    if (value === 1) leave(true);
  };
  return <dialog ref={dialog} className="secret-frame" data-secret={site.kind} data-site={site.id}
    data-progress={progress} data-still={still} aria-labelledby={title}
    onCancel={e=>{ e.preventDefault(); leave(false); }}
    onKeyDown={e=>{
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); leave(false); }
      if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault();
    }}>
    <div className="secret-plate">
      <header className="secret-crown">
        <div>
          <h2 id={title}>{site.name}</h2>
          {cleared && <span>重游</span>}
        </div>
        <button type="button" className="secret-icon" data-reroll="" title="换一局" aria-label="换一局"
          onClick={()=>{pulse(0); reroll(v=>v+1);}}>
          <svg viewBox="0 0 24 24"><path d="M20 10A8 8 0 1 0 19 16M20 4v6h-6"/></svg>
        </button>
        <button type="button" className="secret-icon" data-leave="" title="离开" aria-label="离开彩蛋" onClick={()=>leave(false)}>
          <svg viewBox="0 0 24 24"><path d="m6 6 12 12M6 18 18 6"/></svg>
        </button>
      </header>
      <div className="secret-meter" role="progressbar" aria-label="彩蛋进度" aria-valuenow={Math.round(progress*100)}>
        <i style={{width:(progress*100)+'%'}}/>
      </div>
      <Game key={variant} site={site} partner={partner} variant={variant} still={still} pulse={pulse}/>
    </div>
  </dialog>;
}

// Advance the local clock only while visible. A suspended tab neither consumes
// the light sequence nor counts a miss. No world state updates per frame.
function useClock(active: boolean, next: (dt:number)=>void) {
  const tick = useRef(next);
  tick.current = next;
  useEffect(() => {
    if (!active) return;
    let last = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now();
      if (!document.hidden) tick.current(Math.min(80,now-last));
      last = now;
    }, 36);
    return () => window.clearInterval(timer);
  }, [active]);
}
const list = (count:number) => Array.from({length:count},(_,i)=>i);
const star = 'M0 -7Q1 -1 6 0Q1 1 0 7Q-1 1 -6 0Q-1 -1 0 -7Z';

function Scene({children}: {children:ReactNode}) {
  return <svg className="secret-art" aria-hidden="true" focusable="false" viewBox="0 0 360 168">
    {children}
  </svg>;
}
function Stars() {
  return <g fill="#ffedb4" opacity=".8">
    {list(24).map(i => <path key={i} d={star}
      transform={'translate('+(9+i*101%342)+' '+(7+i*23%89)+') scale('+(i%5 ? .24 : .63)+')'}/>)}
  </g>;
}
function Hint({children}: {children:ReactNode}) {
  return <p className="secret-instruction">{children}</p>;
}
function Tip({children}: {children:ReactNode}) {
  return <output className="secret-tip" aria-live="polite">{children}</output>;
}

function Prism({site,variant,pulse}: Stage) {
  const [{target,start}] = useState(()=>prismSetup(randomFor(site.id,variant)));
  const [lens,setLens] = useState(start);
  const dragging = useRef<number|null>(null);
  const current = useRef(lens);
  const wanted = rays(target), projected = rays(lens);
  const tones = ['#ffae86','#9bffdf','#c2b5ff'];
  const shapes = ['M0 -7 7 5H-7Z','M0 -7 7 0 0 7 -7 0Z','M-6 0a6 6 0 1 0 12 0a6 6 0 1 0-12 0'];
  function adjust(key:keyof Lens, value:number) {
    const changed = {...current.current,[key]:value};
    current.current = changed;
    setLens(changed);
    const score = prismAccuracy(changed,target);
    // Touching a matching notch while dragging through it is only a preview.
    if (score !== 1 || dragging.current == null) pulse(score);
  }
  const accuracy = prismAccuracy(lens,target);
  return <>
    <Hint>调节光心和开度，让三束光穿过右侧同形星孔。</Hint>
    <div className="secret-stage">
      <Scene>
        <Stars/>
        <g fill="none" stroke="#d6eeff" opacity=".28">
          <circle cx="94" cy="88" r="69" strokeDasharray="1 6" strokeWidth="6"/>
          <circle cx="94" cy="88" r="61"/>
          <path d="M318 8V160M307 84h24M94 11V159M8 84H288" strokeDasharray="3 5"/>
        </g>
        <path d="M-3 76 88 81 90 89 -3 99" fill="#ffe9a6" opacity=".18"/>
        <path d="M0 86 83 84" stroke="#fff7d2" strokeWidth="4"/>
        {projected.map((y,i)=><g key={i} stroke={tones[i]}>
          <path d={'M94 84 318 '+y} strokeWidth="12" opacity=".15"/>
          <path d={'M94 84 318 '+y} strokeWidth={y===wanted[i]?3:1.8}/>
          <path d={shapes[i]} transform={'translate(258 '+(84+(y-84)*.73)+') scale(.8)'} fill={tones[i]}/>
          <g transform={'translate(318 '+wanted[i]+')'}>
            <circle r="11" fill={y===wanted[i]?tones[i]:'#182b44'} strokeWidth="1.6"/>
            <path d={shapes[i]} fill={y===wanted[i]?'#173451':'none'} stroke={y===wanted[i]?'#173451':tones[i]} strokeWidth="1.8"/>
          </g>
        </g>)}
        <g transform={'rotate('+((lens.axis-3)*4)+' 94 84)'}>
          <path d="M94 28 150 126 38 126Z" fill="#63bfdf" stroke="#f6dfaa" strokeWidth="3" strokeLinejoin="round"/>
          <path d="M94 28 94 96 38 126Z" fill="#bcefff"/>
          <path d="M94 96 150 126H38Z" fill="#6369b4"/>
          <path d="M94 44 131 113 56 113Z" fill="#e7f7ff" opacity=".34"/>
          <path d={star} transform="translate(94 87) scale(2.4)" fill="#fffad5"/>
        </g>
      </Scene>
    </div>
    <div className="secret-tune">
      {(['axis','spread'] as const).map(key=>{
        const axis = key === 'axis', delta = target[key]-lens[key];
        const hint = !delta ? '已对齐' : (axis ? (delta>0?'下移':'上移') : (delta>0?'展开':'收拢'))+Math.abs(delta)+' 格';
        const label = axis ? '光心' : '开度';
        return <label key={key}>
          <span>{label}<b>{hint}</b></span>
          <input type="range" min={0} max={axis?6:4} step={1} value={lens[key]} data-entry={axis?'':undefined}
            aria-label={label} aria-valuetext={hint} data-control={key} data-target={target[key]}
            onPointerDown={e=>{dragging.current=e.pointerId;}}
            onPointerUp={e=>{
              if (dragging.current!==e.pointerId) return;
              dragging.current=null;
              if (prismAccuracy(current.current,target)===1) pulse(1);
            }}
            onLostPointerCapture={()=>{dragging.current=null;}}
            onPointerCancel={()=>{dragging.current=null;}}
            onChange={e=>adjust(key,e.currentTarget.valueAsNumber)}/>
        </label>;
      })}
    </div>
    {accuracy===1 && <span className="secret-match">松手收虹</span>}
  </>;
}

const signals = ['月','日','星'];
function Lamp({index,lit}: {index:number;lit:boolean}) {
  const body = lit ? '#ffd583' : '#234467';
  const ink = lit ? '#692c29' : '#fff1c6';
  return <g transform={'translate('+(60+120*index)+' '+[79,62,79][index]+')'}>
    {lit && <>
      <circle r="57" fill="#ffbc54" opacity=".13"/>
      <circle r="44" fill="#fffbb0" opacity=".19"/>
      {list(12).map(i=><path key={i} d="M0 45v7" stroke="#fffebc" strokeWidth="2" transform={'rotate('+i*30+')'}/>)}
    </>}
    <path d="M0 -92V-42M0 30v23" stroke="#ffd79d" strokeWidth="2"/>
    <path d="M-7 52 0 41 7 52 8 61H-8Z" fill="#ed8561" stroke="#ffdb95"/>
    <path d="M-16 -31C-42 -26 -42 26 -16 31H16C42 26 42 -26 16 -31Z" fill={body} stroke="#ffdf98" strokeWidth="2"/>
    <path d="M-12 -29Q-36 0 -12 29M12 -29Q36 0 12 29" fill="none" stroke={ink} opacity=".47"/>
    <path d="M-19 -29 0 -46 19 -29ZM-17 30H17L12 36H-12Z" fill="#b55c50" stroke="#ffde98" strokeWidth="1.6"/>
    {index===0 && <path fill={ink} d="M3 -14A14 14 0 1 0 13 7Q-9 10 3 -14Z"/>}
    {index===1 && <g fill={ink} stroke={ink}>
      <circle r="8"/>
      {list(8).map(i=><path key={i} d="M0 11v5" strokeWidth="2" transform={'rotate('+i*45+')'}/>)}
    </g>}
    {index===2 && <path fill={ink} d="M0 -16 5 -5 16 -5 8 3 10 14 0 8 -10 14 -8 3 -16 -5 -5 -5Z"/>}
  </g>;
}
function Beacon({site,variant,still,pulse}: Stage) {
  const [code] = useState(()=>beaconCode(randomFor(site.id,variant)));
  const [elapsed,setTime] = useState(0);
  const [received,setCount] = useState(0);
  const [miss,setMiss] = useState(false);
  const interval = still ? 1150 : 890;
  const light = Math.floor(elapsed/interval)-1;
  const showing = light < code.length;
  const lit = showing ? code[light] : code[received-1];
  useClock(showing,dt=>setTime(t=>t+dt));
  const send = (i:number) => {
    if (showing) return;
    const count = reply(code,received,i);
    setCount(count);
    setMiss(count===0);
    pulse(count/code.length);
  };
  return <>
    <Hint>记住亮灯的次序，再点灯回信。也可按 1、2、3。</Hint>
    <div className="secret-stage" data-code={code.join(',')} data-phase={showing?'watch':'answer'}
      data-light={lit ?? ''} onKeyDown={e=>{
        if (!e.repeat && /^[123]$/.test(e.key)) { e.preventDefault(); send(Number(e.key)-1); }
      }}>
      <Scene>
        <Stars/>
        <path d="M0 102Q20 73 75 98T192 82Q239 58 309 83L360 65V148H0Z" fill="#283856"/>
        <path d="M0 123Q55 116 118 121T245 117L360 109V168H0Z" fill="#31617a"/>
        {list(25).map(i=><path key={i} d={'M'+(i*47%347)+' '+(125+i*13%41)+'h'+(10+i%5*4)} stroke="#a8dede" opacity=".4"/>)}
        {signals.map((label,i)=><Lamp key={label} index={i} lit={i===lit}/>)}
      </Scene>
      <div className="secret-nodes secret-lights">
        {signals.map((s,i)=><button key={s} type="button" data-pad={i}
          aria-label={'点亮'+s+'灯，按键'+(i+1)} aria-disabled={showing} data-entry={i===0?'':undefined}
          onClick={()=>send(i)}><span>{i+1} · {s}</span></button>)}
      </div>
    </div>
    <div className="secret-foot">
      <Tip>{showing ? light<0?'灯语将至…':(light+1)+' / '+code.length+'　'+signals[lit]+'灯'
        : miss?'次序有误，从第一盏再来':received?'已回 · '+code.slice(0,received).map(i=>signals[i]).join(' '):'轮到你回信了'}</Tip>
      <button type="button" className="secret-key" data-replay="" onClick={e=>{
        setTime(0); setCount(0); setMiss(false); pulse(0);
        e.currentTarget.closest('dialog')?.querySelector<HTMLElement>('[data-entry]')?.focus();
      }}>再看一遍</button>
    </div>
  </>;
}

function Paw() {
  return <g fill="#794334">
    <path d="M-7 1Q0 -9 7 1Q17 14 3 11Q0 10 -3 11Q-17 14 -7 1Z"/>
    {[-11,-4,4,11].map(x=><ellipse key={x} cx={x} cy={Math.abs(x)>9?-5:-11} rx="3.1" ry="4.3"/>)}
  </g>;
}
function mapCell(index:number, width:number) {
  return {x:(index%width+.5)*360/width, y:(Math.floor(index/width)+.5)*56};
}
function routeLine(path:number[],width:number) {
  return path.map(i=>{const p=mapCell(i,width);return p.x+','+p.y;}).join(' ');
}
const arrow: Record<string,[number,number]> = {
  ArrowDown:[0,1], ArrowLeft:[-1,0], ArrowUp:[0,-1], ArrowRight:[1,0],
};
function gridFocus(e:Key<HTMLDivElement>,width:number) {
  const diff = arrow[e.key];
  if (!diff) return;
  const targets = Array.from(e.currentTarget.querySelectorAll('button'));
  const i = targets.indexOf(document.activeElement as HTMLButtonElement);
  const next = i + diff[0] + diff[1]*width;
  if (i<0) return;
  e.preventDefault();
  if (targets[next] && steps(i,next,width)===1) targets[next].focus();
}
function Trail({site,variant,partner,pulse}: Stage) {
  const [{den,cache}] = useState(()=>cacheSite(randomFor(site.id,variant)));
  const [visited,visit] = useState([den]);
  const current = visited[visited.length-1];
  const distance = steps(current,cache,5);
  const candidates = possibleSites(cache,visited);
  const spade = useRef<HTMLButtonElement>(null);
  useEffect(()=>{if(distance===0)spade.current?.focus({preventScroll:true});},[distance]);
  const [note,say] = useState('');
  const sniff = (i:number) => {
    if (distance===0) return;
    if (!candidates.includes(i)) { say('线索排除了这里，试试有叶子的土堆'); return; }
    if (visited.includes(i)) return;
    const path = [...visited,i];
    visit(path);
    say('');
    const count = possibleSites(cache,path).length;
    pulse(i===cache ? .9 : .8/count);
  };
  return <>
    <Hint>{partner}闻到了宝物。点土堆找脚印，数字是到宝物的横竖总步数。</Hint>
    <div className="secret-stage" data-cache={cache} data-distance={distance}>
      <Scene>
        {meadow.map(i=>{
          const {x,y} = mapCell(i,5), active = candidates.includes(i);
          return <g key={i} transform={'translate('+x+' '+y+')'}>
            <path d="M-29 12Q-24 -14 -6 -11Q16 -25 29 9Q15 21 -29 12" fill={active?'#cd8f58':'#517962'} stroke={active?'#ffd18a':'#67947a'}/>
            <path d="M-23 5Q-12 -14 14 -9" fill="none" stroke={active?'#ffe1a4':'#729d80'} strokeWidth="3" strokeLinecap="round"/>
            {active && <path d="M0 -6Q-17 -5 -15 -20Q-2 -19 0 -6Q4 -24 16 -19Q15 -7 0 -6" fill="#dbf064" stroke="#425634" strokeWidth="1.6"/>}
            {!active && <path d="M-18 11h4M15 3h3" stroke="#b6d08e" strokeLinecap="round" strokeWidth="3"/>}
          </g>;
        })}
        <polyline points={routeLine(visited,5)} stroke="#fff5bf" strokeWidth="2.5" strokeDasharray="4 6" fill="none"/>
        {visited.map(i=>{
          const {x,y}=mapCell(i,5);
          return <g key={i} transform={'translate('+x+' '+y+')'}>
            <circle r="19" fill="#ffe6a4" stroke="#654338" strokeWidth="1.5"/>
            {i===current?<Paw/>:<text y="6" fontSize="19" fontWeight="800" textAnchor="middle" fill="#713f34">{steps(i,cache,5)}</text>}
          </g>;
        })}
      </Scene>
      <div className="secret-nodes secret-burrows" onKeyDown={e=>gridFocus(e,5)}>
        {meadow.map(i=><button type="button" key={i} data-cell={i} data-entry={i===den?'':undefined}
          data-possible={candidates.includes(i)} aria-label={'第'+(1+Math.floor(i/5))+'排第'+(1+i%5)+'列，'+
            (visited.includes(i)?'相距'+steps(i,cache,5)+'步':candidates.includes(i)?'闻一闻':'已排除')}
          onClick={()=>sniff(i)}/>)}
      </div>
    </div>
    <div className="secret-foot">
      <Tip>{distance ? note || '还有 '+distance+' 步 · '+candidates.length+' 处可寻' : '爪印下的泥土松动了'}</Tip>
      <button type="button" ref={spade} className="secret-key" data-dig="" disabled={distance!==0} onClick={()=>{if (!distance) pulse(1);}}>挖宝</button>
    </div>
  </>;
}

function Butterfly() {
  return <g stroke="#4a3755" strokeWidth="1.7" strokeLinejoin="round">
    {[-1,1].map(side=><g key={side} transform={'scale('+side+' 1)'}>
      <path d="M0 -3Q11 -25 24 -18Q28 -3 9 2Q28 12 12 20Q5 19 0 5Z" fill="#ffac5c"/>
      <path d="M3 -3Q10 -17 20 -15Q20 -2 3 -3M4 4Q17 4 14 15Q5 15 4 4" fill="#ffeb93" stroke="#ac5652"/>
      <path d="M0 -3Q1 -15 6 -14" fill="none"/>
    </g>)}
    <ellipse rx="2.4" ry="9" fill="#734863"/>
  </g>;
}
function Garden({site,variant,pulse}: Stage) {
  const [bed] = useState(()=>flowerRoute(randomFor(site.id,variant)));
  const [path,setPath] = useState([bed[0]]);
  const trail = useRef(path);
  const finger = useRef<number|null>(null);
  const [hint,setHint] = useState('');
  const last = path[path.length-1];
  const fly = (i:number) => {
    const prev = trail.current;
    if (i===prev[prev.length-1]) return;
    const next = pollinate(bed,prev,i);
    if (next===prev) {
      setHint(!bed.includes(i)?'石头上没有花粉':prev.includes(i)?'这朵花已到过':'请移到相邻的花');
      return;
    }
    trail.current=next;
    setPath(next);
    setHint('');
    pulse((next.length-1)/(bed.length-1));
  };
  const drag = (e:Touch<HTMLDivElement>) => {
    if (finger.current!==e.pointerId) return;
    const r=e.currentTarget.getBoundingClientRect();
    const x=4*(e.clientX-r.left)/r.width, y=3*(e.clientY-r.top)/r.height;
    if (x<0 || x>=4 || y<0 || y>=3 || Math.abs(x%1-.5)>.41 || Math.abs(y%1-.5)>.43) return;
    fly(Math.floor(y)*4+Math.floor(x));
  };
  return <>
    <Hint>从蝴蝶出发，横竖相邻的花各访一次。可滑过或逐朵点。</Hint>
    <div className="secret-stage" data-route={bed.join(',')} data-path={path.join(',')}>
      <Scene>
        {list(12).map(i=>{
          const {x,y}=mapCell(i,4);
          const picked=path.includes(i);
          return <g key={i} transform={'translate('+x+' '+y+')'}>
            {bed.includes(i) ? <>
              <path d="M-2 7Q-41 -9 -34 12Q-30 24 0 8Q36 25 34 2Q31 -13 -2 7" fill="#64b99c" stroke="#255758"/>
              <g transform={'rotate('+i*19+')'}>
                {list(6).map(j=><path key={j} transform={'rotate('+60*j+')'} d="M0 -2Q-18 -18 0 -23Q18 -18 0 -2"
                  fill={picked?'#ffcb62':'#f6dfdc'} stroke={picked?'#c66b3e':'#c084a2'} strokeWidth="1.5"/>)}
              </g>
              <circle r="9" fill={picked?'#714742':'#ee9d4f'} stroke="#ffe398" strokeWidth="2"/>
              {picked && i!==last && <path d="M-4 0l3 3 6 -7" stroke="#ffefb2" strokeWidth="3" fill="none"/>}
            </> : <>
              <path d="M-23 9Q-20 -17 -3 -15L19 -9 25 8 10 16 -16 14Z" fill="#6b8487" stroke="#345460" strokeWidth="2"/>
              <path d="M-18 1 -10 -11 -2 -13 14 -8 6 -5" fill="#9aadaa"/>
              <path d="M-9 -3 10 4 -1 8" fill="#56757d"/>
            </>}
          </g>;
        })}
        <polyline points={routeLine(path,4)} fill="none" stroke="#ffd672" strokeWidth="4" strokeLinecap="round" strokeDasharray="2 8"/>
        <g transform={'translate('+mapCell(last,4).x+' '+mapCell(last,4).y+')'}>
          <Butterfly/>
        </g>
      </Scene>
      <div className="secret-nodes secret-flowers" onKeyDown={e=>{
        if (e.key==='Backspace') { e.preventDefault(); if(path.length>1) fly(path[path.length-2]); }
        else gridFocus(e,4);
      }} onPointerMove={drag} onPointerUp={()=>{finger.current=null;}} onPointerCancel={()=>{finger.current=null;}}
      onLostPointerCapture={()=>{finger.current=null;}}>
        {list(12).map(i=><button type="button" key={i} data-flower={i} data-entry={i===bed[0]?'':undefined}
          aria-label={'第'+(1+Math.floor(i/4))+'排第'+(1+i%4)+'列，'+(i===last?'蝴蝶':!bed.includes(i)?'石头':path.includes(i)?'已访':'花朵')}
          onPointerDown={e=>{
            if (!e.isPrimary || e.button!==0) return;
            finger.current=e.pointerId;
            e.currentTarget.setPointerCapture(e.pointerId);
            fly(i);
          }}
          onClick={e=>{if(e.detail===0)fly(i);}}/>)}
      </div>
    </div>
    <div className="secret-foot">
      <Tip>{hint || '已授粉 '+path.length+' / '+bed.length+' 朵'}</Tip>
      <button type="button" className="secret-key" data-back="" disabled={path.length<2}
        onClick={()=>fly(path[path.length-2])}>退一朵</button>
    </div>
  </>;
}

function Chime({site,variant,still,pulse}: Stage) {
  const [beats] = useState(()=>chimeBeats(randomFor(site.id,variant)));
  const [slow,setSlow] = useState(still);
  const [count,setCount] = useState(0);
  const [phase,setPhase] = useState(0);
  const [hint,setHint] = useState('');
  const time = useRef(0);
  const tempo = beats[count]*(slow?1.75:1);
  useClock(count<beats.length, dt=>{
    time.current += dt;
    if (time.current>=tempo) { time.current=0; setHint('下一拍再试'); }
    setPhase(time.current/tempo);
  });
  const hit = beatOpen(phase);
  // Score against the displayed cue. A touch released just past its edge
  // still belongs to this beat if the player pressed while it was lit.
  const pressed = useRef(-Infinity);
  const strike = (held = false) => {
    if (!hit && !held) { setHint(phase<beatStart?'早了一点':'迟了一点'); return; }
    time.current=0;
    setPhase(0);
    setHint('铃声清亮');
    setCount(count+1);
    pulse((count+1)/beats.length);
  };
  const cue = hit ? '敲铃' : phase<beatStart ? '准备' : '稍候';
  const bell = 32+296*(beatStart+beatEnd)/2;
  return <>
    <Hint>{still?'看到“敲铃”就点一下，合上四拍。':'光点进入金框时敲铃，合上四拍。也可按空格。'}</Hint>
    <button type="button" className="secret-stage secret-instrument" data-entry="" data-strike=""
      data-hit={hit} data-count={count} aria-label="敲响风铃"
      onPointerDown={e=>{ if (e.isPrimary) pressed.current = hit && e.button===0 ? e.timeStamp : -Infinity; }}
      onPointerCancel={()=>{ pressed.current = -Infinity; }}
      onClick={e=>{
        const elapsed = e?.timeStamp - pressed.current;
        pressed.current = -Infinity;
        strike(elapsed >= 0 && elapsed <= 220);
      }}
      onKeyDown={e=>{if(e.key===' ' || e.key==='Enter'){e.preventDefault();if(!e.repeat)strike();}}}>
      <Scene>
        <Stars/>
        <path d="M0 132Q64 69 113 113T320 93L360 85V168H0Z" fill="#31537a"/>
        <path d="M0 118Q70 155 130 129T293 136L360 128V168H0Z" fill="#243957"/>
        <path d="M0 30Q98 77 170 24M-8 73Q97 94 149 62M214 17Q279 44 360 12" stroke="#dfd2fe" strokeWidth="2" opacity=".48" fill="none"/>
        <g transform={'translate('+bell+' 0) rotate('+(still?0:Math.sin(phase*Math.PI*2)*6)+')'}>
          <path d="M0 0V107" stroke="#ffe79c" strokeWidth="3"/>
          <path d="M-6 80 6 80 10 109 0 105 -9 111Z" fill="#ffaf8a"/>
          <circle cy="20" r="6" fill="#b96050" stroke="#ffcb8d" strokeWidth="2"/>
          <path d="M-35 68Q-33 25 0 25Q33 25 35 68Z" fill={hit?'#ffe88e':'#9bd9dc'} stroke="#fff0b3" strokeWidth="2.5"/>
          <ellipse cy="68" rx="35" ry="7" fill="#64445e" stroke="#fbd7a8" strokeWidth="2"/>
          <path d="M-31 55Q-15 49 0 54T31 55" fill="none" stroke="#43758a" strokeWidth="4"/>
          <path d="M-19 45Q-14 34 -4 34" stroke="#fff" strokeLinecap="round" strokeWidth="5" fill="none"/>
          <circle cy="70" r="7" fill="#ffcb71"/>
        </g>
        <g fill="none" stroke="#fff2ac" strokeLinecap="round">
          <path d="M32 131H328" opacity=".6" strokeWidth="2"/>
          <rect x={32+296*beatStart} y="116" width={296*(beatEnd-beatStart)} height="30" rx="15" strokeWidth="2.5" fill="#ffce6222"/>
          {list(4).map(i=><circle key={i} cx={52+i*29} cy="70" r="8" fill={i<count?'#ffe794':'#192f4a'}/>)}
        </g>
        <g transform={'translate('+(still?bell:32+296*phase)+' 131)'}>
          <circle r="10" fill={hit?'#fff4ac':'#c6f7ff'} stroke="#355679" strokeWidth="2"/>
          <path d={star} fill="#744667"/>
        </g>
        <text x="94" y="106" textAnchor="middle" fill={hit?'#ffe77e':'#fff9e9'} fontSize="21" fontWeight="800">{cue}</text>
      </Scene>
    </button>
    <div className="secret-foot">
      <Tip>{count} / 4　{hit?'敲铃':hint||cue}</Tip>
      <button type="button" className="secret-key" aria-pressed={slow}
        onClick={e=>{time.current=0; setPhase(0); setSlow(!slow); e.currentTarget.closest('dialog')?.querySelector<HTMLElement>('[data-entry]')?.focus();}}>
        {slow?'恢复原速':'放慢节奏'}
      </button>
    </div>
  </>;
}

function Koi({x,y,tilt}:Point & {tilt:number}) {
  return <g transform={'translate('+x+' '+y+') rotate('+tilt+')'}>
    <path d="M-8 -2Q-22 -18 -29 -11Q-21 0 -29 12Q-17 12 -8 1M-5 -4Q-6 -18 8 -13L9 -6"
      fill="#ef8662" stroke="#ffd094" strokeWidth="1.6"/>
    <path d="M-16 0Q0 -17 17 -3Q23 3 12 8Q0 13 -16 0" fill="#fff2c4" stroke="#f39760" strokeWidth="1.5"/>
    <path d="M-15 0Q-7 -6 -1 -7L3 -2 -2 6ZM5 -8Q19 -5 17 3L10 2Z" fill="#f27549"/>
    <path d="M5 4Q-3 14 -7 6L0 1" fill="#ffb77c" stroke="#d57b58"/>
    <circle cx="11" cy="-1" r="2.2" fill="#202f46"/>
  </g>;
}
function Pond({site,variant,still,pulse}: Stage) {
  const [rounds] = useState(()=>lilyHoops(randomFor(site.id,variant)));
  const [round,setRound] = useState(0);
  const [aim,setAim] = useState(initialAim);
  const [flight,setFlight] = useState(0);
  const [note,setNote] = useState('');
  const jumping = useRef(false);
  const pointer = useRef<number|null>(null);
  const board = useRef<HTMLDivElement>(null);
  const {hoop,solution} = rounds[round];
  const result = leapResult(aim,hoop);
  const land = () => {
    if (!jumping.current) return;
    jumping.current=false;
    setFlight(0);
    if (result!=='穿环') { setNote('水花落空 · '+result); return; }
    if (round+1<rounds.length) {
      setRound(round+1);
      setAim(initialAim);
      setNote('穿环了！瞄准下一道');
    }
    pulse((round+1)/rounds.length);
  };
  useClock(flight>0,dt=>{
    if (flight+dt/780>=1) land();
    else setFlight(flight+dt/780);
  });
  const jump = () => {
    if (jumping.current) return;
    jumping.current=true;
    if (still) land();
    else setFlight(.001);
    board.current?.focus({preventScroll:true});
  };
  const steer = (x:number,y:number) => {
    if (jumping.current) return;
    setAim(aimAt(x,y));
    setNote('');
  };
  const aimPointer = (e:Touch<HTMLDivElement>) => {
    const r=e.currentTarget.getBoundingClientRect();
    steer(360*(e.clientX-r.left)/r.width,168*(e.clientY-r.top)/r.height);
  };
  const fish = arcPoint(aim,flight);
  const crest = arcPoint(aim,.5);
  const tilt = Math.atan2(-4*(launch.y-aim.y)*(1-2*flight),aim.x-launch.x)*180/Math.PI;
  return <>
    <Hint>左右调远近，上下调高度。让虚线穿环，按跃起或空格。</Hint>
    <div ref={board} className="secret-stage secret-pool" role="group" tabIndex={0} data-entry=""
      aria-label="鱼跃水面，方向键调整落点和高度，空格跃起"
      data-pond-aim={aim.x+','+aim.y} data-solution={solution.x+','+solution.y}
      data-round={round} data-ready={result==='穿环'} data-flying={flight>0}
      onPointerDown={e=>{
        if (!e.isPrimary || e.button!==0) return;
        pointer.current=e.pointerId; e.currentTarget.setPointerCapture(e.pointerId);
        aimPointer(e);
      }} onPointerMove={e=>{if(pointer.current===e.pointerId)aimPointer(e);}}
      onPointerCancel={()=>{pointer.current=null;}} onPointerUp={()=>{pointer.current=null;}}
      onLostPointerCapture={()=>{pointer.current=null;}}
      onKeyDown={e=>{
        const diff=arrow[e.key];
        if (diff) { e.preventDefault(); steer(aim.x+diff[0]*8,aim.y+diff[1]*8); }
        if (e.key===' ' || e.key==='Enter') { e.preventDefault(); if(!e.repeat)jump(); }
      }}>
      <Scene>
        <circle cx="62" cy="41" r="23" fill="#fff2c4"/>
        <circle cx="62" cy="41" r="30" fill="none" stroke="#fff2c4" opacity=".4"/>
        <path d="M0 82Q37 61 75 87T147 86Q197 44 243 83T360 62V137H0Z" fill="#418086"/>
        <path d="M0 97Q57 74 136 114Q174 124 276 98T360 106V135H0Z" fill="#285762"/>
        <path d="M0 131Q61 124 118 132T231 130T360 132V168H0Z" fill="#409da7"/>
        {list(16).map(i=><path key={i} d={'M'+(i*97%353)+' '+(136+i*17%32)+'h'+(7+i*7%19)} stroke="#abefeb" opacity=".73"/>)}
        <ellipse cx={launch.x} cy={launch.y+3} rx="28" ry="6" fill="none" stroke="#defaff" opacity=".72"/>
        <ellipse cx={aim.x} cy={launch.y} rx="18" ry="4" fill="none" stroke="#ffe3a0" strokeWidth="2"/>
        <path d={'M'+launch.x+' '+launch.y+'Q'+crest.x+' '+(2*aim.y-launch.y)+' '+aim.x+' '+launch.y}
          stroke={result==='穿环'?'#ffff9d':'#ffffff'} strokeWidth="2.7" strokeDasharray="2 7" strokeLinecap="round" fill="none"/>
        <path d={'M'+aim.x+' '+aim.y+'V'+(launch.y-7)+'M'+aim.x+' '+aim.y+'H'+crest.x}
          stroke="#fff0c4" opacity=".7" strokeDasharray="4 4" fill="none"/>
        <circle cx={aim.x} cy={aim.y} r="8" fill="#24475c" stroke="#fff0c4" strokeWidth="2"/>
        <path d={star} transform={'translate('+aim.x+' '+aim.y+')'} fill="#fff0c4"/>
        <g transform={'translate('+hoop.x+' '+hoop.y+')'} fill="none" stroke="#ffd979">
          <ellipse rx="9" ry="22" strokeWidth="4"/>
          {[0,90,180,270].map(a=><path key={a} d="M0 -7Q-19 -38 0 -28Q19 -38 0 -7" fill="#ffbb9f" stroke="#fff1c5"
            transform={'translate(0 -22) rotate('+a+') scale(.33)'}/>)}
          <circle cy="-22" r="3.5" fill="#fff4a8"/>
        </g>
        <Koi {...fish} tilt={flight?tilt:-14}/>
        {flight>0 && <path transform={'translate('+hoop.x+' '+hoop.y+')'} d="M0 -22A9 22 0 0 1 0 22" stroke="#fff6b5" strokeWidth="3.5" fill="none"/>}
      </Scene>
    </div>
    <div className="secret-foot">
      <Tip>{round} / 3　{flight?'鱼跃水面':note||(result==='穿环'?'已对准，可以跃起':result)}</Tip>
      <button type="button" className="secret-key" data-jump="" disabled={flight>0} onClick={jump}>跃起</button>
    </div>
  </>;
}
