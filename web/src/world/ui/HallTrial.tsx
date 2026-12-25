import {useEffect, useRef, useState} from 'react';
import {turnHallDial} from '@/app/gameState';
import {MECHANISMS, HALL_REWARD, type HallKey, type SwitchSide} from '../rpg/hallStudies';
import './hall-trial.css';

interface Props {
  hall:HallKey;
  saved:number;
  companion?:string;
  exit:()=>void;
  send:(side:SwitchSide,correct:boolean,index:number)=>void;
}

// Only shown after an explicit interaction. The room and movement remain
// live. No countdown, involuntary dismissal or repeated reward on replay.
export function HallTrial({hall,saved,companion,exit,send}:Props){
  const mechanism=MECHANISMS[hall];
  const end=mechanism.stages.length;
  const [index,setIndex]=useState(saved===end?0:saved);
  const [miss,setMiss]=useState<SwitchSide|null>(null);
  const [first,setFirst]=useState(false);
  const [confirmed,setConfirmed]=useState(false);
  const cooldown=useRef(0);
  const current=mechanism.stages[index];
  function choose(side:SwitchSide) {
    if(!current||performance.now()<cooldown.current)return;
    cooldown.current=performance.now()+460;
    const next=turnHallDial(hall,index,side);
    send(side,!!next,index);
    setMiss(next?null:side);
    if(next){
      setConfirmed(true);
      setIndex(next.stage);
      setFirst(next.first);
    }
  }
  useEffect(()=>{
    const input=(e:KeyboardEvent)=>{
      if(e.defaultPrevented||e.metaKey||e.altKey||e.ctrlKey||e.isComposing)return;
      if(!(e.key==='Escape'||e.key==='1'||e.key==='2'))return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if(e.repeat)return;
      if(e.key==='Escape')exit();
      else choose(e.key==='1'?0:1);
    };
    window.addEventListener('keydown',input,true);
    return ()=>window.removeEventListener('keydown',input,true);
  });
  const glow=confirmed?mechanism.stages[index-1]?.result:undefined;
  return <section className="hall-trial" aria-label={mechanism.name} data-hall={hall}
    data-step={index} data-missed={miss!==null||undefined} data-cleared={!current||undefined}>
    <header>
      <svg viewBox="0 0 30 30" fill="none" aria-hidden="true" stroke="currentColor" strokeWidth="1.4">
        <circle cx="15" cy="15" r="11"/><path d="m15 1 3 11 11 3-11 3-3 11-3-11-11-3 11-3Z"/>
        <path d="m15 10 4 5-4 5-4-5Z" fill="currentColor"/>
      </svg>
      <strong>{mechanism.name}</strong>
      <span className="hall-trial__progress" aria-label={index+' / '+end}>
        {mechanism.stages.map((_,i)=><i key={i} data-lit={i<index||undefined}/>)}
      </span>
      {current&&<small>{index+1} / {end}</small>}
      <button type="button" aria-label="收起机关" onClick={exit}>
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5l10 10M5 15 15 5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/></svg>
      </button>
    </header>
    <div aria-live="polite" aria-atomic="true">
      <p>{current?current.task:'已点亮「'+mechanism.seal+'」'+(first?'　+'+HALL_REWARD+' 碎片':'')}</p>
      <small>{miss!==null?current.clue:glow??((companion??'引路星')+' · 选择一道指令来传送星光')}</small>
    </div>
    {current?<div className="hall-trial__choices">
      {current.options.map((option,i)=><button type="button" key={i} data-miss={miss===i||undefined}
        onClick={()=>choose(i===0?0:1)}><kbd>{i+1}</kbd>{option}</button>)}
    </div>:<div className="hall-trial__choices">
      <button type="button" onClick={()=>{setIndex(0);setConfirmed(false);setFirst(false);}}>再次练习</button>
      <button type="button" onClick={exit}>继续探索</button>
    </div>}
  </section>;
}
