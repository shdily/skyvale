import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { ComponentPropsWithoutRef, KeyboardEvent } from 'react';
import { useTouchAction } from '../ui/useTouchAction';
import { ownsPointer } from '../ui/playInput';
import './pinkGames.css';

type Game = 'shell' | 'ribbon' | 'beat';
type Props = {
  game: Game;
  beat: () => number;
  onDone: () => void;
  onClose: () => void;
  reduced: boolean;
};

const lamps = ['月牙', '星芒', '花朵'];
const melodies = [2, 1, 3];
const stitches = [1, 3, 5, 2, 4];
const holes = [[150, 52], [243, 120], [208, 229], [92, 229], [57, 120]];
const silk = ['#fb6480', '#44c5b0', '#ffad4f', '#f280bb', '#83c7ed'];
const titles = {
  shell: ['元旦花笺 · 码头', '潮声贝灯', '沿石路到集市东街，找彩灯下没编完的花结。', '记下线索'],
  ribbon: ['元旦花笺 · 商镇', '五瓣花结', '彩丝合成一朵花，花心藏着一封请柬。', '收下请柬'],
  beat: ['街头杂耍 · 鼓点', '流星三彩', '三声鼓响，彩球齐飞。艺人向你行了一礼！', '谢幕'],
};
const useModalEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

function Press({ fire, ...props }: ComponentPropsWithoutRef<'button'> & { fire: () => void }) {
  const handlers = useTouchAction(fire, props.disabled);
  return <button type="button" {...props} {...handlers}/>;
}

const spark = 'M0 -10 Q1 -1 8 0 Q1 1 0 10 Q-1 1 -8 0 Q-1 -1 0 -10Z';
const star = 'M0 -13 3.6 -4.6 12.7 -4 5.7 2.1 7.7 11 -0 6.3 -7.7 11 -5.7 2.1 -12.7 -4 -3.6 -4.6Z';
function Emblem({ kind }: { kind: number }) {
  if (kind === 1) return <path d="M6-12A13 13 0 1 0 12 6 11 11 0 0 1 6-12Z"/>;
  if (kind === 2) return <path d={star} strokeLinejoin="round"/>;
  return <g>{holes.map((_, i) =>
    <path key={i} transform={`rotate(${72*i})`} d="M0-1C-7-5-6-12-2-13L0-11 2-13C6-12 7-5 0-1Z"/>)}
    <circle r="3.4" fill="#ffe7a0" stroke="#77334b" strokeWidth="1"/>
  </g>;
}

function Corner() {
  return <svg viewBox="0 0 100 84" className="pg-corner" aria-hidden="true">
    <g fill="none" stroke="#ffc874" strokeWidth="1.6">
      <path d="M6 82V38Q6 10 25 9H99M12 58Q12 37 25 36C41 35 42 17 31 17S21 30 29 29"/>
      <path d="M11 24C30 4 45 41 60 20Q66 12 74 14"/>
    </g>
    <path fill="#f5ab63" d="M19 49Q12 37 28 39Q28 47 19 49M51 13Q38 10 42 22Q49 22 51 13"/>
    <path fill="#ffe2a0" d={spark} transform="translate(11 11)"/>
    <circle cx="26" cy="26" r="5" fill="#ed5d79" stroke="#ffcf76" strokeWidth="2"/>
    <circle cx="86" cy="15" r="2.4" fill="#ffdb82"/>
  </svg>;
}

function Backdrop({ game }: { game: Game }) {
  return <>
    <svg aria-hidden="true" className="pg-scenery" viewBox="0 0 360 300" preserveAspectRatio="none">
      <g fill="#ffe3a3">
        {[[48,89],[109,52],[202,24],[275,73],[305,219],[89,242],[28,167],[191,261],[248,180],[330,114],[157,85]].map(([x,y],i) =>
          <path key={x} transform={`translate(${x} ${y}) scale(${i%3===0?.84:.45})`} d={spark}/>)}
      </g>
      {game==='shell' && <>
        <g fill="none" stroke="#edb870" strokeWidth="1.8">
          <path d="M4 22Q52 62 103 34Q180 103 257 34Q308 62 356 22"/>
          <path d="M4 30Q52 70 103 42Q180 111 257 42Q308 70 356 30" strokeDasharray=".8 7.5" strokeLinecap="round" strokeWidth="3"/>
          <path d="M59 48V109M180 68V128M301 48V109"/>
          {[59,180,301].map(x=><path key={x} d="M0 -6 5 0 0 6 -5 0Z" fill="#fd7691" transform={`translate(${x} ${x===180?85:61})`}/>)}
        </g>
        {[0,1,2].map(i=><path key={i} transform={`translate(${-30*i} ${i*13})`}
          d="M-10 222Q35 242 83 229T178 238T268 232T354 229T440 224V316H-10Z"
          fill={['#6c3a6f','#483064','#302348'][i]} stroke="#eca685" strokeWidth="1.1"/>)}
        <path fill="none" stroke="#ffc584" strokeLinecap="round" strokeWidth="2"
          d="M42 240h31m10 0h4m21 25h36m-19 7h36m76-24h51m-65 10h29m49-22h16"/>
      </>}
      {game==='beat' && <g fill="none" stroke="#ffcc80" strokeWidth="1.25">
        {[-1,1].map(side=><g key={side} transform={`translate(180 0) scale(${side} 1)`}>
          <path d="M0 7Q97 109 184 24"/>
          <path fill="#f47691" d="M35 37 59 51 34 65Z M136 55 157 44 157 70Z"/>
          <path fill="#fdd27d" d="M84 59 110 59 97 82Z"/>
          <path d="M21 32Q100 103 178 42" strokeDasharray="1 7" strokeWidth="3" strokeLinecap="round"/>
        </g>)}
      </g>}
    </svg>
    <Corner/><Corner/><Corner/><Corner/>
  </>;
}

function Shell({ number }: { number: number }) {
  // Shared gold edges around the coloured inlays keep the first tap light.
  const [light, middle, shade] = [
    ['#d6fff5','#49c4bd','#276084'], ['#fff1ab','#f5a145','#a03552'], ['#ffd6cf','#f86387','#ad245e'],
  ][number-1];
  const shape = 'M56 107Q45 118 34 107L36 99Q6 81 7 64Q0 50 14 44Q9 31 26 29Q29 16 42 21Q56 8 70 21Q83 16 86 29Q103 31 98 44Q112 50 105 64Q106 81 76 99L78 107Q67 118 56 107Z';
  return <svg className="pg-shell" viewBox="0 0 112 131" aria-hidden="true">
    <g stroke="#ffcf78" strokeWidth="3" strokeLinejoin="round">
      <circle cx="56" cy="11" r="8" fill="none"/>
      <path d={shape} transform="translate(0 3)" fill="#85344e" stroke="#482142"/>
      <path d={shape} fill={middle}/>
      <path d="M11 61Q21 80 56 64Q91 80 101 61Q97 80 74 97L56 98L38 97Q15 81 11 61Z" fill={shade} opacity=".8" stroke="none"/>
      <path d="M18 44Q33 20 55 23Q80 20 94 45Q67 36 56 59Q38 39 18 44Z" fill={light} opacity=".67" stroke="none"/>
      <g fill="none" strokeWidth="2">
        <path d="M56 104Q36 72 14 44M56 104Q32 64 26 29M56 104Q40 53 42 21M56 104Q56 48 56 17M56 104Q72 53 70 21M56 104Q80 64 86 29M56 104Q76 72 98 44"/>
        <path stroke="#fff5d2" opacity=".78" d="M13 66Q17 78 30 84M18 41Q17 35 24 34M48 23Q55 17 62 23M89 35Q96 36 93 43"/>
      </g>
      <path d="M33 99Q56 86 79 99L73 107Q56 101 39 107Z" fill={shade}/>
      <circle cx="56" cy="65" r="27" fill="#74405a"/>
      <circle cx="56" cy="65" r="22" fill="#411e46" strokeWidth="1.4" strokeDasharray="2 3"/>
    </g>
    <g transform="translate(56 65) scale(1.29)" className="pg-sigil"><Emblem kind={number}/></g>
    <path d="M56 104Q42 118 56 126Q70 118 56 104Z" fill={light} stroke="#ffce76" strokeWidth="2"/>
    <circle cx="54" cy="114" r="2.3" fill="white"/>
  </svg>;
}

type Puzzle = { count:number; choose:(id:number)=>void; wrong:number; cue:number };

function Shells({ count, choose, wrong, cue }: Puzzle) {
  return <div className="pg-shells">
    {lamps.map((name,i)=>{
      const id=i+1, lit=melodies.slice(0,count).includes(id);
      return <Press key={name} data-pink-choice={id} fire={()=>choose(id)}
        disabled={cue>0 || count===3} aria-label={`${id} 号贝灯，${name}`} aria-pressed={lit}
        data-glow={cue===id || undefined} data-miss={wrong===id || undefined}>
        <Shell number={id}/>
        <span><b>{lit?'✓':id}</b>{name}</span>
      </Press>;
    })}
  </div>;
}

function Loom({ count, choose, wrong, cue }: Puzzle) {
  const points=stitches.slice(0,count).map(id=>holes[id-1]);
  if (count===stitches.length) points.push(points[0]);
  return <div className="pg-loom">
    <svg viewBox="0 0 300 300" aria-hidden="true">
      {/* Raised silk cord with separate edges and a narrow highlight. */}
      <circle cx="150" cy="150" r="139" fill="#432039" stroke="#efae69" strokeWidth="2"/>
      <circle cx="150" cy="150" r="133" fill="none" stroke="#f7bc72" strokeDasharray=".4 7.31" strokeLinecap="round" strokeWidth="3"/>
      {holes.map((_,i)=>{
        const open=stitches.indexOf(i+1)<count;
        return <g key={i} transform={`rotate(${i*72} 150 150)`}>
          <path d="M150 150C117 113 91 63 126 32Q141 19 150 33Q159 19 174 32C209 63 183 113 150 150Z"
            stroke={open?'#ffe29d':'#ae6b74'} strokeWidth="2" fill={open?silk[i]:'#682944'}/>
          <path d="M150 144C102 75 132 52 150 66Q181 54 171 102Z" fill="#581034" opacity=".48"/>
          <path d="M150 143Q100 59 136 36M150 143Q196 65 167 37M150 144Q136 93 143 76" stroke={open?'#fff4c8':'#a7566b'} fill="none" strokeWidth="2"/>
          <path fill="#ffdb88" d={spark} transform="rotate(36 150 150) translate(150 41)"/>
        </g>;
      })}
      {points.map(([x,y],i)=>{
        const [sx,sy]=points[i-1]??[150,150];
        const d=`M${sx} ${sy}L${x} ${y}`;
        return <g key={i} className="pg-thread" fill="none" strokeLinecap="round">
          <path d={d} pathLength="1" stroke="#651d3c" strokeWidth="11"/>
          <path d={d} pathLength="1" stroke="#ffbb56" strokeWidth="7"/>
          <path d={d} pathLength="1" stroke="#fff5c3" strokeWidth="1.6"/>
        </g>;
      })}
      <g transform="translate(150 150)">
        <circle r="24" fill="#852548" stroke="#ffc378" strokeWidth="2"/>
        <g transform={count===5?'scale(1.7)':'scale(1.1)'} fill={count===5?'#ff709c':'#f9b573'} stroke="#ffdc91" strokeWidth="1.2">
          <Emblem kind={3}/>
        </g>
      </g>
    </svg>
    {holes.map(([x,y],i)=>{
      const id=i+1, sewn=stitches.indexOf(id)<count;
      return <Press key={id} style={{left:x/3+'%',top:y/3+'%'}} data-pink-choice={id}
        data-glow={cue===id || undefined} data-miss={wrong===id || undefined}
        aria-pressed={sewn} disabled={count===stitches.length} aria-label={`穿过 ${id} 号花孔`}
        fire={()=>choose(id)}>{id}{sewn&&<b aria-hidden="true">✓</b>}</Press>;
    })}
  </div>;
}

type Strike = { time:number; phase:number; slow:boolean; downbeat:number };
const inTime = ({phase,slow}: Strike) => Math.min(phase,1-phase) <= (slow ? .26 : .22);

function Drum({ beat, slow, reduced, hit, count }: Pick<Props,'beat'|'reduced'> & {
  slow:boolean; hit:(tap:Strike)=>void; count:number;
}) {
  const pad=useRef<HTMLButtonElement>(null);
  const ball=useRef<SVGGElement>(null);
  const source=useRef(beat);
  source.current=beat;
  const clock=useRef({cycle:0,phase:-1,time:0});
  const touch=useRef<Strike>();
  const done=count===3;

  // Follow the performers' actual phase even on a slow phone. Use elapsed
  // time only to bridge a long sampling gap that may span several beats.
  function sample():Strike {
    const time=performance.now();
    const phase=source.current();
    const previous=clock.current;
    if (previous.phase>=0) {
      const elapsed=time-previous.time;
      const skipped=elapsed>350 ? Math.round(elapsed/500+previous.phase-phase) : 0;
      previous.cycle+=Math.max(Number(phase<previous.phase),skipped);
    }
    previous.time=time;
    previous.phase=phase;
    const cycle=previous.cycle;
    const period=slow?2:1;
    return {time,phase:slow ? ((cycle&1)+phase)/2 : phase,slow,
      downbeat:Math.round((cycle+phase)/period)*period};
  }
  useModalEffect(()=>{
    if (reduced || done) ball.current?.setAttribute('transform','translate(150 126)');
    if (done) return;
    let frame=0, wasOpen:boolean|undefined;
    const tick=()=>{
      const tap=sample();
      const open=inTime(tap);
      if (open!==wasOpen && pad.current) {
        pad.current.dataset.pinkWindow=open?'open':'wait';
        wasOpen=open;
      }
      if (!reduced) {
        const t=tap.phase;
        ball.current?.setAttribute('transform',`translate(150 ${126-384*t*(1-t)})`);
      }
      frame=requestAnimationFrame(tick);
    };
    tick();
    return ()=>cancelAnimationFrame(frame);
  },[slow,reduced,done]);

  // Judge the instant of contact, but commit only a valid release. A
  // cancelled drag never becomes a hit, and a slow lift adds no latency.
  const handlers=useTouchAction(()=>{
    const tap=touch.current;
    touch.current=undefined;
    if (tap && (tap.slow!==slow || performance.now()-tap.time>=650)) return;
    hit(tap ?? sample());
  },done);
  return <button ref={pad} className="pg-drum" data-pink-beat="" type="button"
    aria-label="敲鼓，金球落入光圈时按下" aria-keyshortcuts="Space Enter" disabled={done}
    {...handlers}
    onPointerDown={e=>{
      handlers.onPointerDown(e);
      if (e.button===0 && (e.pointerType!=='touch' || ownsPointer(e.currentTarget,e.pointerId))) touch.current=sample();
    }}
    onClickCapture={e=>{if (!e.detail) touch.current=undefined;}}
    onKeyDown={e=>{
      if (e.key!==' ' || e.metaKey || e.altKey || e.ctrlKey) return;
      e.preventDefault();
      if (!e.repeat) hit(sample());
    }}>
    <svg viewBox="0 0 300 300" aria-hidden="true">
      {/* The gold ball uses the same enamel layers as the drum. */}
      {[-1,1].map(side=><g key={side} transform={`translate(150 0) scale(${side} 1)`}>
        <path d="M16 128Q53 34 112 143" fill="none" stroke="#f6b878" strokeWidth="2" strokeDasharray="2 6"/>
        <g transform="translate(78 97) rotate(26)">
          <circle r="13" stroke="#ffdb99" strokeWidth="2" fill={side<0?'#ff6987':'#4ccab2'}/>
          <path d="M-11-4Q0 5 11-4M-11 2Q0 11 11 2" fill="none" stroke="#fff3a8" strokeWidth="2"/>
          <circle cx="-6" cy="-7" r="3" fill="white"/>
        </g>
        <g transform="translate(107 133) rotate(37)" stroke="#ffcf7b" strokeLinejoin="round">
          <path d="M-5 18L-3 86Q0 94 3 86L5 18" fill="#db7746" strokeWidth="2"/>
          <path d="M-9 21Q28 24 32 3Q5 22 9 13" fill="#f65b85"/>
          <rect x="-12" y="-9" width="24" height="32" rx="8" fill="#c32850" strokeWidth="2"/>
          <path d="M-6 17V-3" stroke="#ff8590" strokeWidth="4" strokeLinecap="round"/>
          <path d="M-12 1H12M-12 6H12" strokeWidth="2"/>
        </g>
      </g>)}
      <g className="pg-target">
        <circle cx="150" cy="126" r="28" fill="#f9903b33" stroke="#ffdf83" strokeWidth="2.6"/>
        <circle cx="150" cy="126" r="34" stroke="#ffe3a3" fill="none" strokeWidth="1.7" strokeDasharray="3 7.62"/>
      </g>
      <g ref={ball} transform="translate(150 126)">
        <circle r="18" fill="#e87539" stroke="#fff5bd" strokeWidth="2"/>
        <circle cx="-1" cy="-2" r="15.5" fill="#ffda5f"/>
        <path d="M-14 -6Q-5 -21 9 -11Q-3 -12 -14 -6Z" fill="#fffbd4"/>
        <path d={star} transform="scale(.88)" fill="#bb433b"/>
        <circle cx="-9" cy="-10" r="3" fill="white"/>
      </g>
      <g key={count} className={count?'pg-struck':undefined}>
        <g stroke="#ffce74" strokeWidth="3">
          <path d="M51 190Q40 219 56 247C78 288 222 288 244 247Q260 219 249 190Z" fill="#8b2243"/>
          <g stroke="none">
            <path d="M66 198Q60 237 80 259Q153 290 220 259Q240 237 234 198Z" fill="#d52857"/>
            <path d="M82 203Q79 252 99 265Q136 278 175 270Q193 250 189 203Z" fill="#ef466a"/>
            <path d="M99 216Q96 245 110 267L118 269Q105 251 111 216Z" fill="#ff8795"/>
            <path d="M132 223Q131 244 134 263L138 263Q134 242 138 223Z" fill="#ff8592"/>
          </g>
          <path fill="none" d="M55 238C68 276 232 276 245 238M52 203C67 246 233 246 248 203"/>
          <ellipse cx="150" cy="190" rx="99" ry="33" fill="#963446"/>
          <ellipse cx="150" cy="186" rx="98" ry="32" fill="#ffe7b8"/>
          <ellipse cx="150" cy="186" rx="85" ry="24" fill="#fff5d2" stroke="#d98a4c" strokeDasharray="2 5"/>
        </g>
        {[-2,-1,0,1,2].map(i=><g key={i} transform={`translate(${150+i*38} ${245-i*i*4})`} fill="#ffdd8f">
          <Emblem kind={i===0?3:2}/>
          <circle cx="-18" r="2.5"/>
        </g>)}
      </g>
    </svg>
    <span aria-hidden="true">{done ? '好身手' : <><b>等一拍</b><b>现在敲</b></>}</span>
  </button>;
}

function Progress({game,order,count,cue}: {game:Game;order:number[];count:number;cue:number}) {
  return <ol className="pg-order" aria-label={game==='shell'?'点灯顺序':game==='ribbon'?'穿绳顺序':'合拍次数'}>
    {order.map((id,i)=><li key={id} data-filled={i<count || undefined} data-cue={cue===id || undefined}
      aria-current={i===count?'step':undefined}>
      {game==='ribbon' ? id : <>
        <svg aria-hidden="true" viewBox="-16 -16 32 32"><Emblem kind={game==='shell'?id:2}/></svg>
        <span>{game==='shell'?lamps[id-1]:`第 ${id} 拍`}</span>
      </>}
      {i<count && <b aria-hidden="true">✓</b>}
    </li>)}
  </ol>;
}

export function PinkGames(props: Props) {
  return <Round key={props.game} {...props}/>;
}

function Round({game,beat,onDone,onClose,reduced}: Props) {
  const dialog=useRef<HTMLDialogElement>(null);
  const titleId=useId(), hintId=useId();
  const [location,title,prize,collect]=titles[game];
  const order=game==='shell'?melodies:game==='ribbon'?stitches:[1,2,3];
  const [count,setCount]=useState(0);
  const [wrong,setWrong]=useState(0);
  const [assisted,setAssisted]=useState(game==='beat' && reduced);
  const [preview,setPreview]=useState(game==='shell'?0:-1);
  const position=useRef(0), leaving=useRef(false);
  const lastTap=useRef(-Infinity), lastHit=useRef(-Infinity);
  const done=count===order.length, playing=preview>=0;
  const cue=playing?order[preview]:game==='ribbon' && assisted?order[count]:0;
  useModalEffect(()=>{
    const node=dialog.current!;
    node.showModal();
    return ()=>{if (node.open) node.close();};
  },[]);
  useModalEffect(()=>{
    const node=dialog.current!;
    if (done) node.querySelector<HTMLElement>('[data-pink-finish]')?.focus({preventScroll:true});
    else if (playing) node.focus({preventScroll:true});
    else node.querySelector<HTMLElement>('[data-pink-choice],[data-pink-beat]')?.focus({preventScroll:true});
  },[done,playing]);
  useEffect(()=>{
    if (!playing) return;
    // Pause the demonstration while the shade or another tab hides it.
    let timer:number;
    const resume=()=>{
      window.clearTimeout(timer);
      if (!document.hidden) timer=window.setTimeout(()=>{
        setPreview(preview+1===melodies.length?-1:preview+1);
      },reduced?840:640);
    };
    resume();
    document.addEventListener('visibilitychange',resume);
    return ()=>{
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange',resume);
    };
  },[playing,preview,reduced]);

  function leave() {
    if (leaving.current) return;
    leaving.current=true;
    dialog.current?.close();
    if (position.current===order.length) onDone();
    else onClose();
  }
  function advance() {
    if (leaving.current || position.current>=order.length) return;
    setWrong(0);
    setCount(++position.current);
  }
  function choose(id:number) {
    if (playing || leaving.current || position.current>=order.length) return;
    if (order.indexOf(id)<position.current) return;
    if (order[position.current]!==id) setWrong(id);
    else advance();
  }
  function strike(tap:Strike) {
    if (leaving.current || position.current>=3 || tap.time-lastTap.current<85) return;
    lastTap.current=tap.time;
    if (!inTime(tap)) {setWrong(tap.phase>.5?1:2);return;}
    // Taps on either side of a downbeat, even across a pace change, are one note.
    if (tap.downbeat===lastHit.current) return;
    lastHit.current=tap.downbeat;
    advance();
  }
  function keyboard(e: KeyboardEvent<HTMLDialogElement>) {
    if (e.ctrlKey || e.altKey || e.metaKey || e.nativeEvent.isComposing) return;
    e.stopPropagation();
    if (e.repeat && [' ', 'Enter', 'Escape','1','2','3','4','5'].includes(e.key)) {
      e.preventDefault();
      return;
    }
    if (e.key==='Escape') {e.preventDefault();leave();return;}
    if (playing || done || game==='beat') return;
    const buttons=Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[data-pink-choice]'));
    if (e.key==='ArrowLeft' || e.key==='ArrowRight') {
      e.preventDefault();
      const index=buttons.findIndex(button=>button===document.activeElement);
      const step=e.key==='ArrowLeft'?-1:1;
      buttons[index<0?0:(index+step+buttons.length)%buttons.length]?.focus({preventScroll:true});
    } else if (/^[1-5]$/.test(e.key)) {
      e.preventDefault();
      buttons[Number(e.key)-1]?.focus({preventScroll:true});
      choose(Number(e.key));
    }
  }

  const hint=game==='shell'?'记住亮灯的顺序，照着图案依次点亮贝灯。':
    game==='ribbon'?'从 1 号孔起针，顺时针跳过一孔，穿出五瓣花。':
    assisted?'每两拍敲一次。看见「现在敲」，点鼓面或按空格。':'金球落入光圈时，点鼓面或按空格。合拍三次就好。';
  const feedback=playing?`第 ${preview+1} 盏 · ${lamps[cue-1]}`:
    game==='beat'?(wrong?(wrong===1?'早了一点，等金球落下。':'慢了一点，下一拍再来。'):
      count?`好球！已合拍 ${count} 次。`:assisted?'慢拍提示 · 每分钟 60 拍':'跟着鼓点 · 每分钟 120 拍'):
    game==='shell'?(wrong?`再看一眼，下一盏是${lamps[order[count]-1]}。`:
      count?`已点亮 ${count} 盏，接着来。`:'轮到你了，点贝灯或按数字键。'):
    wrong?`丝线绕住了，下一针穿 ${order[count]} 号孔。`:
      count?`已编好 ${count} 瓣，继续穿线。`:'点花孔或按数字键穿线。';

  return <dialog ref={dialog} className="pink-games" data-pink-game={game} data-pink-step={count}
    data-reduced={reduced} data-complete={done} aria-labelledby={titleId} aria-describedby={hintId}
    onCancel={e=>{e.preventDefault();leave();}} onKeyDown={keyboard}>
    <div className="pg-frame">
      <div className="pg-scene">
        <Backdrop game={game}/>
        {game==='shell' ? <Shells {...{count,choose,wrong,cue}}/> :
          game==='ribbon' ? <Loom {...{count,choose,wrong,cue}}/> :
          <Drum {...{count,hit:strike,beat,reduced,slow:assisted}}/>}
        {done && <div className="pg-sparks" aria-hidden="true">
          {Array.from({length:12},(_,i)=><i key={i} style={{transform:`rotate(${i*30}deg)`}}/>)}
        </div>}
      </div>
      <section className="pg-sheet">
        <header>
          <div>
            <p><svg aria-hidden="true" viewBox="-15 -15 30 30"><Emblem kind={3}/></svg>{location}</p>
            <h2 id={titleId}>{title}</h2>
          </div>
          <Press aria-label="关闭" className="pg-close" data-pink-close="" fire={leave}>
            <svg aria-hidden="true" viewBox="0 0 32 32"><path d="M9 9 23 23M9 23 23 9" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round"/></svg>
          </Press>
        </header>
        <p id={hintId} className="pg-hint">{done?prize:hint}</p>
        <Progress {...{game,order,count,cue}}/>
        <p className="pg-message" data-error={!!wrong} role="status" aria-atomic="true">
          {done?(game==='beat'?'三拍合奏 · 满堂喝彩':'花笺上的金印亮了！'):feedback}
        </p>
        {done ? <Press key="finish" className="pg-action" data-pink-finish="" fire={leave}>{collect}</Press> :
          game==='shell'? <Press key="replay" className="pg-action" data-pink-replay="" disabled={playing}
            fire={()=>{setWrong(0);setPreview(0);}}>
            <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 10a8 8 0 1 1 1 7M4 4v6h6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>
            {playing?'看贝灯亮起':'再看一次'}
          </Press> : <Press key="assist" className="pg-action" data-pink-assist="" aria-pressed={assisted}
            fire={()=>{
              setWrong(0);
              setAssisted(!assisted);
              dialog.current?.querySelector<HTMLElement>('[data-pink-beat]')?.focus({preventScroll:true});
            }}>
            {game==='ribbon'?(assisted?'收起指引':'标出下一针'):(assisted?'恢复原拍':'开启慢拍提示')}
          </Press>}
      </section>
    </div>
  </dialog>;
}
