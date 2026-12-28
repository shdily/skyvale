import {forwardRef, useEffect, useImperativeHandle, useRef, useState} from 'react';
import { finishHabitatVisit } from '@/app/gameState';
import type { WildHabitat } from '../rpg/wildHabitats';
import { companionById } from '../rpg/modelCompanions';
import { matchesVisit, visitTurns, VISIT_LIMIT, VISIT_REWARDS, VISIT_TITLES, type VisitRequest } from '../rpg/habitatVisits';
import type { WildCaptureControls } from './WildCapture';
import './habitat-visit.css';

type Props = {
  site: WildHabitat;
  best: number;
  onClose(): void;
  onTrail(): void;
  onSound(sound:'good'|'miss'|'done'|number): void;
  onAct(progress:number,angle:number,note:number,lane:number,rain:number,feedback:number):void;
};
const names = ['低音','中音','高音'];
const lanes = ['左','中','右'];
const rules = {
  'seed-hollow':'先听籽铃，再按亮起的顺序敲响。可以随时重听。',
  'shale-creek':'看三处雨量，把叶伞移到雨最多的一处。接住下一阵雨。',
  'wind-perch':'转动风标，抵消侧风。让信羽顺着虚线飞向落点。',
};
const reunions = {
  'seed-hollow':'伙伴轻摇籽铃，把最后一声留给了你。',
  'shale-creek':'叶伞下的小苗直起了腰，伙伴抖掉水珠，挨到你身边。',
  'wind-perch':'信羽越过山脊，远处的栖木上亮起一盏回信灯。',
};
const request = (site:WildHabitat, best:number):VisitRequest => ({
  site:site.id,rank:Math.min(best+1,VISIT_LIMIT),seed:Math.floor(Math.random()*4294967296),
});

export const HabitatVisit = forwardRef<WildCaptureControls,Props>(function HabitatVisit(
  {site,best,onClose,onTrail,onAct,onSound},ref) {
  const [round,setRound] = useState(()=>request(site,best));
  const [stage,setStage] = useState<'ready'|'listen'|'play'|'done'>('ready');
  const [answers,setAnswers] = useState<number[]>([]);
  const [note,setNote] = useState(-1);
  const [lane,setLane] = useState(1);
  const [angle,setAngle] = useState(45);
  const [hint,setHint] = useState('');
  const [reward,setReward] = useState(0);
  const [feedback,setFeedback] = useState(0);
  const [beat,setBeat] = useState(0);
  const [replay,setReplay] = useState(0);
  const start=useRef<HTMLButtonElement>(null);
  const next=useRef<HTMLButtonElement>(null);
  const sound=useRef(onSound);
  sound.current=onSound;
  const turns=visitTurns(round);
  const turn=turns[Math.min(answers.length,turns.length-1)];
  const rain = turn.kind==='rain' ? turn.drops.indexOf(Math.max(...turn.drops)) : 1;
  const pet=companionById(site.petId)!;
  const active=stage==='play';
  useEffect(()=>{start.current?.focus({preventScroll:true});},[]);
  useEffect(()=>{if(stage==='done')next.current?.focus({preventScroll:true});},[stage]);
  useEffect(()=>{
    if(stage!=='listen')return;
    const sequence=visitTurns(round);
    const timers:number[]=[];
    sequence.forEach((item,i)=>{
      if(item.kind!=='bell')return;
      timers.push(window.setTimeout(()=>{
        setNote(item.note);setBeat(i);sound.current(item.note);
      },220+i*740));
      timers.push(window.setTimeout(()=>setNote(-1),765+i*740));
    });
    timers.push(window.setTimeout(()=>{setStage('play');setNote(-1)},180+sequence.length*740));
    return ()=>timers.forEach(id=>window.clearTimeout(id));
  },[stage,round,replay]);
  useEffect(()=>{
    onAct(answers.length/turns.length,angle,note,lane,rain,feedback);
  },[answers,angle,note,lane,rain,feedback,turns.length,onAct]);
  function begin(fresh:boolean) {
    if(fresh)setRound(request(site,best));
    setAnswers([]); setFeedback(0); setNote(-1); setLane(1); setAngle(45); setHint('');setBeat(0);
    setStage(turn.kind==='bell'?'listen':'play');
    setReplay(r=>r+1);
  }
  function respond(value:number) {
    if(!active)return;
    if(turn.kind==='bell'){setNote(value);onSound(value)}
    if(turn.kind==='rain')setLane(value);
    if(!matchesVisit(turn,value)){
      setFeedback(-1);onSound('miss');
      setHint(turn.kind==='wind' ? (value+turn.drift>turn.goal?'角度偏大，往回调。':'角度偏小，再抬高。') :
        turn.kind==='rain' ? '这边雨小，看看哪边的雨滴最多。' : '再试这个音，也可以重听整段。');
      return;
    }
    const result=[...answers,value];
    setFeedback(1);setHint('');
    if(result.length===turns.length){
      const earned=finishHabitatVisit(round,result);
      if(earned===null){setHint('进度已变化，请离开后重新进入。');return}
      setReward(earned);setStage('done');onSound('done');
    } else if(turn.kind!=='bell')onSound('good');
    setAnswers(result);
  }
  useImperativeHandle(ref,()=>({touchProp(index){
    if(!active)return;
    if(turn.kind==='bell')respond(index);
    else if(turn.kind==='wind'){setHint('');setAngle(v=>(v+15)%105)}
    else {setHint('');setLane(v=>(v+1)%3)}
  }}));

  return <section className="visit" aria-label={VISIT_TITLES[site.id]} data-stage={stage}>
    <header><span><small>{site.name}　/　默契 {round.rank} 阶</small>
      <strong>{VISIT_TITLES[site.id]}</strong></span><button type="button" onClick={onClose}>离开</button></header>
    <div className="visit__steps" aria-label={`已完成 ${answers.length} / ${turns.length}`}>
      {turns.map((_,i)=><i key={i} data-lit={i<answers.length} data-next={i===(stage==='listen'?beat:answers.length)} />)}
    </div>
    {stage==='ready' ? <>
      <p>{pet.name}在等你。{rules[site.id]}</p>
      <small>{best===VISIT_LIMIT?'三阶已集齐 · 自由练习':`首次完成可获 ${VISIT_REWARDS[round.rank-1]} 碎片 · 20 经验`}</small>
      <footer><button type="button" onClick={onTrail}>追踪试炼</button><button ref={start} type="button" className="visit__gold" onClick={()=>begin(false)}>开始合练</button></footer>
    </> : stage==='done' ? <>
      <strong role="status">{reward?`默契升至 ${round.rank} 阶 · +${reward} 碎片`:'合练完成 · 默契已满'}</strong>
      <p>{reunions[site.id]}</p>
      <footer><button type="button" onClick={onTrail}>追踪试炼</button><button type="button" ref={next} className="visit__gold" onClick={()=>begin(true)}>{round.rank<VISIT_LIMIT?'挑战下一阶':'再来一次'}</button></footer>
    </> : <>
      <output aria-live="polite" data-miss={!!hint}>{hint || (turn.kind==='bell' ? (active?'轮到你了，按顺序回奏':`听第 ${beat+1} 音　${names[note]??'♪'}`) :
        turn.kind==='rain' ? '把叶伞移到雨量最大的地方' : `目标 ${turn.goal}°　风偏 ${turn.drift>0?'+':''}${turn.drift}°`)}</output>
      {turn.kind==='bell' && <>
        <div className="visit__notes">{names.map((name,i)=><button key={name} type="button" aria-label={name} disabled={!active} data-note={note===i} onClick={()=>respond(i)}>
          <svg viewBox="0 0 48 42" aria-hidden="true"><path d="M24 8Q19 3 11 5Q14 11 24 9Q30 1 38 4Q33 11 24 9V14M24 14C9 14 16 29 10 32Q24 36 38 32C32 29 39 14 24 14Z" fill="none" stroke="currentColor" strokeWidth="2.5"/><circle cx="24" cy="36" r="3" fill="currentColor"/></svg>{name}
        </button>)}</div>
        <button type="button" onClick={()=>begin(false)}>重听整段</button>
      </>}
      {turn.kind==='rain' && <div className="visit__rain">{turn.drops.map((n,i)=><button type="button" key={i} aria-pressed={lane===i} aria-label={lanes[i]+n+' 滴'} onClick={()=>respond(i)}>
        <svg viewBox="0 0 42 45" aria-hidden="true">{Array.from({length:n},(_,k)=><path key={k} transform={`translate(${7+14*(k%3)},${5+20*Math.floor(k/3)})`} d="M0 0C-16 21 16 21 0 0Z" fill="currentColor"/>)}</svg>
        {lanes[i]} · {n} 滴</button>)}</div>}
      {turn.kind==='wind' && <>
        <div className="visit__wind">
          <button type="button" aria-label="降低十五度" disabled={!angle} onClick={()=>{setHint('');setAngle(angle-15)}}>−</button>
          <svg viewBox="0 0 140 66" aria-label={`风标 ${angle} 度`} role="img">
            <path d="M15 6V57H66A51 51 0 0 0 15 6Z" fill="#7bcabe19" stroke="#f6db9988"/>
            <path d="M15 57H70" strokeDasharray="3 3" stroke="#a6fded" strokeWidth="3" transform={`rotate(${-turn.goal} 15 57)`}/>
            <path d="M15 57H65" stroke="#ffdda4" strokeWidth="2" transform={`rotate(${-angle-turn.drift} 15 57)`}/>
            <path d="M15 57H59M51 52L60 57L51 62" fill="none" stroke="#ffcf74" strokeWidth="3" transform={`rotate(${-angle} 15 57)`}/>
            <text x="82" y="42" fontSize="23" fill="#fff4d0">{angle}°</text>
          </svg>
          <button type="button" aria-label="升高十五度" disabled={angle>=90} onClick={()=>{setHint('');setAngle(angle+15)}}>＋</button>
        </div>
        <button type="button" className="visit__gold" onClick={()=>respond(angle)}>放飞信羽</button>
      </>}
    </>}
  </section>;
});
