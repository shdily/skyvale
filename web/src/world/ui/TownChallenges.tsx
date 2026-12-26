import { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from '@/app/useReducedMotion';
import type { StreetGame } from '../rpg/townLife';
import { BAKE_STEPS, DYE_PATHS, channels, harvest, needleAt, starOrder, traceDye, turns } from '../rpg/townPuzzles';
import { VoyageIcon } from './VoyageIcon';
import './town-games.css';

type Props={win:(score:number)=>void};
export function TownChallenges({game,win,back}:Props & {game:StreetGame;back:()=>void}) {
  const Match={orchard:Orchard,oven:Oven,loom:Loom,academy:Academy}[game];
  const [attempt,restart]=useState(0);
  return <div className="town-play">
    <Match key={attempt} win={win}/>
    <div className="town-play__actions">
      <button type="button" onClick={back}>返回委托</button>
      <button type="button" onClick={()=>restart(v=>v+1)}>重新开始</button>
    </div>
  </div>;
}

/** A hidden tab never burns a turn. Move the fruit or needle without
 * rendering the entire interface on each frame. */
function useFrame(onFrame:(ms:number)=>void,active:boolean) {
  const ref=useRef(onFrame);
  ref.current=onFrame;
  useEffect(()=>{
    if(!active)return;
    let id=0,prev=performance.now();
    const frame=(now:number)=>{
      if(!document.hidden)ref.current(Math.min(70,Math.max(0,now-prev)));
      prev=now;
      id=requestAnimationFrame(frame);
    };
    id=requestAnimationFrame(frame);
    return ()=>cancelAnimationFrame(id);
  },[active]);
}
function useGameKeys(handle:(event:KeyboardEvent)=>void) {
  const ref=useRef(handle);
  ref.current=handle;
  useEffect(()=>{
    const capture=(e:KeyboardEvent)=>{
      if(!e.altKey&&!e.metaKey&&!e.ctrlKey&&!e.repeat)ref.current(e);
    };
    window.addEventListener('keydown',capture,true);
    return ()=>window.removeEventListener('keydown',capture,true);
  },[]);
}
function Fruit({cone=false}:{cone?:boolean}) {
  return cone ? <g stroke="#55392b" strokeWidth="2" strokeLinejoin="round">
    <path fill="#884634" d="M0 -16 Q-7 -11 -9 -4 Q-20 13 0 15 Q20 13 9 -4 Q7 -11 0 -16Z"/>
    {[-7,0,7].map((y,i)=><path key={i} d={'M-'+(7+i*2)+' '+y+'l5 5 4 -4 4 4 5 -5'} fill="none" stroke="#e9ab73"/>)}
  </g> : <g stroke="#855120" strokeWidth="1.6">
    <path fill="#fbd448" d="M-7-6Q-6-15 0-14Q6-14 7-5C12 0 19 15 0 15C-19 15-15 1-7-6Z"/>
    <path d="M-10 6Q-3 12 10 4Q10 13-1 13Q-9 12-10 6" stroke="none" fill="#f69726"/>
    <path d="M0-13Q-1-21-6-20" strokeWidth="2.5" fill="none"/>
    <path d="M0-13Q5-24 14-21Q11-13 0-13" fill="#89d641" stroke="#316145"/>
    <ellipse cx="-5" cy="-3" rx="2" ry="4" transform="rotate(22)" fill="#fffab2" stroke="none"/>
  </g>;
}
function Orchard({win}:Props) {
  const still=useReducedMotion();
  const [drops]=useState(()=>harvest());
  const [step,setStep]=useState(0);
  const [score,setScore]=useState(0);
  const [basket,move]=useState(1);
  const [note,setNote]=useState('接满 6 颗蜜梨');
  const [playing,start]=useState(false);
  const drop=useRef<SVGGElement>(null);
  const time=useRef(0);
  const ended=step>=drops.length;
  const fruit=drops[step];
  const finishDrop=()=>{
    if(!fruit)return;
    const hit=basket===fruit.lane;
    const points=hit ? fruit.cone?-1:1 : 0;
    const count=Math.max(0,score+points);
    setScore(count);
    setNote(hit ? fruit.cone?'松果！掉了 1 颗':'接到了！+1' : fruit.cone?'躲开了松果':'差一点');
    setStep(v=>v+1);
    if(step===drops.length-1 && count>=6)win(count);
    time.current=0;
  };
  useFrame(ms=>{
    if(!fruit)return;
    time.current+=ms;
    const progress=Math.min(1,time.current/(1510-step*32));
    drop.current?.setAttribute('transform','translate('+(55+110*fruit.lane)+' '+(35+139*progress*progress)+') rotate('+(progress*55-28)+')');
    if(progress>=1)finishDrop();
  },!still && playing && !ended);
  useGameKeys(e=>{
    if(!playing||ended)return;
    const i=Number(e.key)-1;
    if(i>=0&&i<4)move(i);
    else if(e.key==='ArrowLeft')move(n=>Math.max(n-1,0));
    else if(e.key==='ArrowRight')move(n=>Math.min(n+1,3));
    else return;
    e.preventDefault();
  });
  return <>
    <header><strong>蜜梨 {score} / 6</strong><b role="status">{ended?'再试试吧':note}</b><span>{step} / 12</span></header>
    <div className="orchard">
      <svg viewBox="0 0 440 220" aria-label={fruit && playing?(fruit.cone?'松果':'蜜梨')+'落在第 '+(fruit.lane+1)+' 列':'蜜梨果园'}>
        <rect width="440" height="220" fill="#96dff1"/>
        <circle cx="311" cy="64" r="30" fill="#fff6b6"/>
        <path fill="#e2fbf8" d="M20 64q12-20 37-14Q74 14 111 50Q143 40 156 61ZM228 79q16-12 31-9q11-21 42-4q17-6 35 9Z"/>
        <path fill="#65bbac" d="M0 116 62 68 122 106 168 75 261 125 366 68 440 105V209H0Z"/>
        <path fill="#aace5e" d="M0 106Q120 155 241 116T440 126V220H0Z"/>
        {[0,1,2,3,4,5,6,7,8].map(n=><g key={n} transform={'translate('+(15+n*56)+' '+(143+Math.sin(n)*6)+')'}>
          <path fill="#7b6540" d="M-3-20H4L7 1H-7Z"/>
          <ellipse cy="-20" rx="28" ry="23" fill="#479775"/><ellipse cx="-5" cy="-27" rx="22" ry="19" fill="#8bbe57"/>
          <circle cx="-13" cy="-27" r="3.5" fill="#fff4a4"/><circle cx="6" cy="-21" r="3" fill="#ffb965"/>
        </g>)}
        <path d="M0 140Q215 182 440 135V220H0Z" fill="#b5dc62"/>
        <path d="M0 180Q215 150 440 186V220H0Z" fill="#e5c075"/>
        {[0,1,2,3,4,5,6,7,8,9].map(n=><g key={n} transform={'translate('+(n*50)+' 0)'}><circle r={25+4*(n%3)} fill="#368568"/><circle cx="-5" cy="-8" r="25" fill="#6ab344"/></g>)}
        {[110,220,330].map(x=><path key={x} d={'M'+x+' 27v193'} stroke="#fffece" strokeWidth="2" strokeDasharray="6 7" opacity=".75"/>)}
        <rect x={basket*110+3} y="29" width="104" height="188" rx="14" fill="#fff" opacity=".21"/>
        {fruit && playing && <g key={step} ref={drop} transform={'translate('+(55+110*fruit.lane)+' '+(still?95:35)+')'}><Fruit cone={fruit.cone}/></g>}
        <g transform={'translate('+(basket*110+55)+' 187)'}>
          <ellipse rx="46" ry="8" cy="21" fill="#875323" opacity=".3"/>
          <path d="M-29 -3Q0 -56 29 -3" stroke="#95532c" strokeWidth="6" fill="none"/>
          {Array.from({length:Math.min(5,score)},(_,n)=><g key={n} transform={'translate('+(n*11-22)+' '+(-9+n%2*4)+')scale(.68)'}><Fruit/></g>)}
          <path d="M-38-5H38L29 21H-29Z" fill="#e69737" stroke="#814325" strokeWidth="3"/>
          <path d="M-30 11H30M-24-3l4 22M-12-3l2 22M0-3v22M12-3l-2 22M24-3l-4 22" stroke="#ad5e21" strokeWidth="3"/>
          <rect x="-41" y="-10" width="82" height="9" rx="4" fill="#ffe788" stroke="#9a5125" strokeWidth="2"/>
        </g>
      </svg>
      {playing && !ended && <div>{[0,1,2,3].map(i=><button type="button" aria-pressed={i===basket} key={i}
        onClick={()=>move(i)} onPointerDown={()=>move(i)}><b>{i+1}</b></button>)}</div>}
    </div>
    {ended ? <p role="status">接到了 {score} 颗，集齐 6 颗就能交付。点下方重新开始。</p>
      : !playing ? <><p>点选任意一列移动篮子，或按方向键、数字 1–4。接到松果会掉一颗梨。</p>
        <button type="button" className="city-action" onClick={()=>start(true)}>开始采摘</button></>
      : still ? <button type="button" className="city-action" onClick={finishDrop}>放下{fruit.cone?'松果':'蜜梨'}</button>
        : <p>点选落点接梨，留意棕色的松果。</p>}
  </>;
}


function Oven({win}:Props) {
  const still=useReducedMotion();
  const [round,setRound]=useState(0);
  const [mistakes,miss]=useState(0);
  const [tips,note]=useState('看准绿色范围');
  const [fixed,adjust]=useState(0);
  const gauge=useRef<HTMLDivElement>(null);
  const elapsed=useRef(0);
  const stage=BAKE_STEPS[round];
  const value=()=>still ? fixed : needleAt(elapsed.current,round);
  useFrame(ms=>{
    elapsed.current+=ms;
    if(gauge.current)gauge.current.style.left=(value()*100)+'%';
  },!still);
  function press() {
    const level=value();
    if(Math.abs(level-stage.center)>stage.margin) {
      miss(m=>m+1);
      note(stage.label+(stage.center>level?'偏低，等它高一点':'偏高，等它低一点'));
      return;
    }
    if(round===2){win(Math.max(3,9-mistakes));return;}
    elapsed.current=0;
    adjust(0);
    setRound(r=>r+1);
    note(stage.name+'成功！');
  }
  useGameKeys(e=>{
    if(e.code!=='Space' || (e.target instanceof HTMLButtonElement && !e.target.classList.contains('city-action')))return;
    e.preventDefault();
    press();
  });
  return <>
    <header><strong>{round+1} / 3　{stage.name}</strong><b aria-live="polite">{tips}</b></header>
    <svg className="oven-art" viewBox="0 0 440 159" aria-hidden="true">
      <rect width="440" height="159" fill="#a34f37"/>
      {[0,1,2,3,4].map(y=><path key={y} stroke="#723329" opacity=".62" strokeWidth="3" fill="none"
        transform={'translate(0 '+y*26+')'} d={'M0 26H440m-'+(y%2?12:54)+' 0v-26m-83 0v26m-83 0v-26m-83 0v26m-83 0v-26m-83 0v26'}/>)}
      <path d="M63 140V105C63 -8 377 -8 377 105V140" fill="#502a30" stroke="#e69953" strokeWidth="24"/>
      <path d="M63 140V105C63 -8 377 -8 377 105V140" fill="none" stroke="#803a29" strokeWidth="24" strokeDasharray="3 47"/>
      {[108,144,182,220,260,296,332].map((x,i)=><g key={i} transform={'translate('+x+' 118) scale('+(i%2?.73:.9)+')'}>
        <path fill="#ed7035" d="M-26 0C-42-25-7-46-17-73Q8-60 7-40Q12-45 14-53Q41-23 26 0Z"/>
        <path fill="#ffce5d" d="M-18 0Q-20-20-3-43Q-3-28 12-19Q19-16 16 0Z"/>
      </g>)}
      <path d="M0 129H440V159H0" fill="#ebaa62"/><path d="M0 140H440" stroke="#f8c77d" strokeWidth="6"/>
      <ellipse cx="220" cy="132" rx="144" ry="17" opacity=".45" fill="#873e25"/>
      <ellipse cx="220" cy="125" rx="130" ry="18" fill="#d8f7ef" stroke="#6f929e" strokeWidth="5"/>
      <path fill={['#fff4c6','#f6ce79','#e88b35'][round]} stroke="#a05e2c" strokeWidth="4"
        d="M113 114C113 44 327 44 327 114Q327 133 220 133T113 114Z"/>
      {[164,208,252].map(x=><path key={x} transform={'translate('+x+' 75)'} d="M0 35Q40 25 30 0Q51 17 24 35Z" fill="#bb722e"/>)}
      {round>0 && <g transform="translate(220 61) scale(1.22)"><Fruit/></g>}
      {[24,406].map(x=><g key={x} transform={'translate('+x+' 124)scale(1.45)'}><Fruit/></g>)}
    </svg>
    <div className="baking-line">
      <span style={{left:(stage.center-stage.margin)*100+'%',width:stage.margin*200+'%'}}/>
      <div ref={gauge} style={still?{left:fixed*100+'%'}:undefined}/>
    </div>
    {still ? <label>{stage.label} · {Math.round(fixed*100)}%，目标 {Math.round(stage.center*100)}%
      <input aria-label={stage.label} type="range" value={Math.round(fixed*100)} onChange={e=>adjust(Number(e.target.value)/100)}/></label>
      : <p>指针移到绿色区域时按空格或点下方按钮。失手可以继续，做好再收蜜梨。</p>}
    <button type="button" className="city-action" onClick={press}>确定{stage.label}</button>
  </>;
}

function Loom({win}:Props) {
  const [puzzle]=useState(()=>channels(DYE_PATHS[Math.floor(Math.random()*DYE_PATHS.length)]));
  const [tiles,setTiles]=useState(puzzle.tiles);
  const [count,tick]=useState(0);
  const [hint,setHint]=useState(false);
  const {wet}=traceDye(tiles);
  const mismatch=tiles.findIndex((t,i)=>t!==puzzle.solved[i]);
  const move=(i:number)=>{
    const next=tiles.slice();
    next[i]=turns(tiles[i]);
    tick(v=>v+1);
    setTiles(next);
    if(traceDye(next).complete)win(Math.max(1,50-count-1));
  };
  return <>
    <header><strong>水车 → 染缸</strong><b>转动 {count} 次</b></header>
    <div className="loom">
      <div className="loom-start">
        <svg viewBox="0 0 54 60" aria-hidden="true"><path strokeWidth="10" stroke="#55d1f1" d="M29 30H54"/>
          <circle cx="24" cy="30" r="20" stroke="#9f6736" strokeWidth="6" fill="#714020"/>
          {[0,45,90,135].map(a=><path key={a} d="M24 7V53" transform={'rotate('+a+' 24 30)'} strokeWidth="5" stroke="#ebc37b"/>)}
          <circle cx="24" cy="30" r="7" fill="#57dded" stroke="#70381f" strokeWidth="2"/>
        </svg>
      </div>
      {tiles.map((t,i)=>{
        const dirs=['北','东','南','西'].filter((_,n)=>t&(1<<n)).join('');
        const bend=t!==5&&t!==10;
        const rotation=bend?[3,6,12,9].indexOf(t)*90:t===5?0:90;
        const d=bend?'M36 -1V20Q36 36 52 36H73':'M36 -1V73';
        return <button type="button" key={i} aria-label={'第'+(i+1)+'格 '+dirs+(wet.has(i)?' 已通水':'')}
          className={hint && i===mismatch?'suggest':''} onClick={()=>move(i)}>
          <svg viewBox="0 0 72 72" aria-hidden="true">
            <path d="M4 7H68M4 64H68" stroke="#ffe09c" fill="none" strokeDasharray="7 39 8" strokeWidth="2" opacity=".5"/>
            <g transform={'rotate('+rotation+' 36 36)'}>
              <path d={d} fill="none" stroke="#5a362c" strokeWidth="31"/>
              <path d={d} fill="none" stroke="#ffcf84" strokeWidth="27"/>
              <path d={d} fill="none" stroke={wet.has(i)?'#35bef1':'#745450'} strokeWidth="20"/>
              {wet.has(i)&& <path d={d} fill="none" stroke="#e2ffff" strokeWidth="4" strokeDasharray="9 8" opacity=".8"/>}
            </g>
          </svg>
        </button>;
      })}
      <div className="loom-end">
        <svg viewBox="0 0 54 60" aria-hidden="true"><path strokeWidth="10" stroke="#795046" d="M0 30H30"/>
          <path d="M17 20H45Q60 36 46 50H16Q1 36 17 20" fill="#5882ba" stroke="#314c7c" strokeWidth="4"/>
          <ellipse cx="31" cy="20" rx="18" ry="6" fill="#3d4977" stroke="#ade9f8" strokeWidth="4"/>
          <path d="M23 37L31 30L39 37L31 44Z" fill="#c1f3ff"/>
        </svg>
      </div>
    </div>
    <p>点木槽顺时针转动，让蓝染从左向右流通。{hint?'继续旋转发光的木槽，直到光圈移到下一格。':'只需连通一条水路。'}</p>
    <button type="button" onClick={()=>setHint(v=>!v)}>{hint?'收起提示':'提示下一格'}</button>
  </>;
}


const SKY=[[14,56],[30,22],[44,72],[58,38],[76,77],[87,29]];
function Academy({win}:Props) {
  const [round,setRound]=useState(0);
  const [order,shuffle]=useState(()=>starOrder(3));
  const [done,setDone]=useState(0);
  const [flash,show]=useState(-1);
  const [error,setError]=useState(false);
  const demo=flash<order.length;
  const answer=(value:number)=>{
    if(demo)return;
    if(order[done]!==value){
      setError(true);setDone(0);
      return;
    }
    setError(false);
    if(done+1===order.length) {
      if(round===2){win(3);return;}
      shuffle(starOrder(4+round));
      setRound(r=>r+1);
      setDone(0);show(-1);
    }else setDone(i=>i+1);
  };
  useGameKeys(e=>{
    const i=Number(e.key);
    if(i>=1&&i<=6){e.preventDefault();answer(i-1);}
  });
  useEffect(()=>{
    if(!demo)return;
    const time=window.setTimeout(()=>show(n=>n+1),flash<0?680:900);
    return ()=>window.clearTimeout(time);
  },[demo,flash]);
  return <>
    <header><strong>第 {round+1} / 3 轮</strong>
      <b aria-live="polite">{demo ? flash<0?'请看星空':'第 '+(flash+1)+' 颗 · 星 '+(order[flash]+1)
        : error?'顺序错了，从头点亮':'轮到你了　'+done+' / '+order.length}</b></header>
    <div className="academy-sky">
      <svg viewBox="0 0 440 216" preserveAspectRatio="none" aria-hidden="true">
        {Array.from({length:105},(_,i)=><circle key={i} cx={((i+1)*123.4)%438} cy={((i+21)**2*51.3)%206} r={i%3*.4+.4} fill="#eafffe" opacity={i%4*.16+.34}/>)}
        <path d="M0 171L44 136L69 153L98 125L138 168L216 198L290 175L393 140L440 158V216H0Z" fill="#254978"/>
        <path d="M0 189L36 168L98 192L150 178L232 213L289 199L360 183L440 163V216H0Z" fill="#182949"/>
        <polyline points={order.slice(0,demo?flash+1:done).map(n=>(SKY[n][0]*4.4)+','+(SKY[n][1]*2.16)).join(' ')}
          fill="none" stroke="#ffe998" strokeWidth="2.5" strokeDasharray="5 3"/>
      </svg>
      {SKY.map(([x,y],i)=><button type="button" key={i} disabled={demo}
        data-lit={(demo ? order[flash]===i : order.slice(0,done).includes(i))||undefined}
        style={{left:x+'%',top:y+'%'}} aria-label={'星 '+(i+1)} onClick={()=>answer(i)}>
        <svg viewBox="-25 -25 50 50" aria-hidden="true">
          <path d="M0-24Q5-6 23-6Q9 4 14 21Q0 12-14 21Q-9 4-23-6Q-5-6 0-24Z" strokeWidth="1.6"/>
        </svg><span>{i+1}</span></button>)}
    </div>
    <p>记住星星亮起的顺序，再依次点击，或按对应数字。每轮多一颗。</p>
    <button type="button" onClick={()=>{show(-1);setError(false);setDone(0);}} disabled={demo}>
      <VoyageIcon name="moon"/> 再看一遍
    </button>
  </>;
}
