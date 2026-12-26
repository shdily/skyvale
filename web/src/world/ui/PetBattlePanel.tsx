import { fusionArt, FUSION_COST } from '../combat/fusionArts';
import { sealed } from '../combat/statusEffects';
import { useEffect, useRef, useState } from 'react';
import { advantage, moveInfo, nextIntent, playTurn, skills,
  type BattleAction, type BattleBeat, type PetBattle } from '../combat/petBattle';
import { PartnerMark } from './PartnerMark';
import { VoyageIcon } from './VoyageIcon';
import { useFieldLayout } from './FieldParty';
import './pet-battle.css';
import './field-battle.css';

type Props = {
  initial:PetBattle;
  onBeat:(beat:BattleBeat, impact?:()=>void, finish?:()=>void)=>void;
  onVictory:()=>void;
  onLeave:()=>void;
};

function Health({unit,foe=false}:{unit:PetBattle['foe']|PetBattle['team'][number];foe?:boolean}) {
  const percent=100*unit.hp/unit.max;
  return <div className={'duel__status'+(foe?' duel__rival':'')}>
    {'id' in unit ? <PartnerMark id={unit.id}/> : <VoyageIcon name={unit.boss?'call':'assist'}/>}
    <div><b>{unit.name}</b><span>{unit.element}系</span></div>
    <div className="duel__hp" role="meter" aria-label={unit.name+'体力'} aria-valuemin={0} aria-valuemax={unit.max} aria-valuenow={unit.hp}>
      <i style={{width:percent+'%',backgroundColor:percent<25?'#ff9072':undefined}}/>
    </div>
    <div><small>{'rank' in unit?`合体 ${unit.rank} 阶 · 共鸣 ${unit.charge}/3`:unit.boss?'首领':'异象'}</small>
      {'charge' in unit && <span className="duel__gems" aria-hidden="true">{[1,2,3].map(n=>
        <i key={n} data-lit={unit.charge>=n} />)}</span>}
      <strong>{unit.hp} / {unit.max}</strong></div>
  </div>;
}

function Rune({index}:{index:number}) {
  return <svg viewBox="0 0 36 36" aria-hidden="true" className="duel__rune">
    <circle cx="18" cy="18" r="16" opacity=".28" />
    <path d={['M6 17h6l4-9 4 20 3-10h7M10 23h3M24 12h3',
      'M7 26Q9 9 29 7Q28 22 17 24L21 18L7 26ZM8 30L19 23',
      'M18 6Q23 10 28 10Q29 23 18 30Q7 23 8 10Q13 10 18 6ZM13 17L17 21L24 14',
      'M18 4Q19 17 32 18Q19 19 18 32Q17 19 4 18Q17 17 18 4ZM26 6V12M23 9H29'][index]}/>
  </svg>;
}

export function PetBattlePanel({ initial,onBeat,onVictory,onLeave }:Props) {
  const [state,setState]=useState(initial);
  const mobile=useFieldLayout();
  const [planning,plan]=useState(false);
  const preview=mobile && planning;
  const [picker,showPicker]=useState(false);
  const [busy,setBusy]=useState(false);
  const [beatInPlay,setMove]=useState<BattleBeat>();
  const [message,setMessage]=useState('');
  const [leaving,setLeaving]=useState(false);
  const locked=useRef(false);
  const pressedHere=useRef(false);
  const panel=useRef<HTMLDivElement>(null);
  const pet=state.team[state.active];
  const intent=nextIntent(state);
  const replace=state.result==='replace';
  const art=fusionArt(pet.element);
  const silenced=sealed(pet.afflictions);
  const projection=preview && !busy && !silenced && state.result==='choose' && pet.charge>=FUSION_COST
    ? playTurn(state,{skill:'fusion'}).at(-1)?.state : undefined;
  const won=state.result==='won', lost=state.result==='lost';
  useEffect(()=>{
    const root=panel.current;
    if (!root || busy || root.contains(document.activeElement)) return;
    // A resolved action can remove the fusion button or the whole party list.
    const target=root.querySelector<HTMLButtonElement>('button:enabled');
    (target ?? root).focus({preventScroll:true});
  },[busy, picker, replace, leaving, won, lost]);

  const choose=(action:BattleAction)=>{
    if(locked.current) return;
    const beats=playTurn(state,action);
    if(!beats.length) return;
    showPicker(false);
    plan(false);
    setBusy(true);
    locked.current=true;
    const show=(index:number)=>{
      const beat=beats[index];
      if(!beat){
        locked.current=false;
        setBusy(false);
        return;
      }
      // One clock for the camera, projectile, health meters and the next action.
      // A hidden or rotated game cannot spend the next turn behind the curtain.
      setMove(beat);
      setMessage(beat.cast ?? beat.text);
      onBeat(beat, () => {
        setState(beat.state);
        setMessage(beat.text);
      }, () => show(index+1));
    };
    show(0);
  };

  return <div className="duel" ref={panel} role="dialog" aria-modal="true" tabIndex={-1}
    data-actor={busy ? beatInPlay?.source : undefined} data-element={pet.element}
    aria-label="精灵对战" data-turn={state.turn} data-result={state.result} aria-busy={busy}
    onPointerDownCapture={()=>{ pressedHere.current=true; }}
    onPointerCancelCapture={()=>{ pressedHere.current=false; }}
    onClickCapture={e=>{
      // A touch released on a field prompt can generate a click AFTER it has
      // been replaced by this panel. Keyboard activation has detail zero.
      if(e.detail && !pressedHere.current) { e.preventDefault(); e.stopPropagation(); }
      pressedHere.current=false;
    }}
    onKeyDown={e=>{
      if(e.key==='Escape' && !busy && !won && !lost){
        e.preventDefault();
        if(preview) plan(false);
        else if(picker) showPicker(false);
        else setLeaving(!leaving);
      }
      if(e.key==='Tab'){
        const buttons=Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled'));
        if(!buttons.length) return;
        const i=buttons.indexOf(document.activeElement as HTMLButtonElement);
        e.preventDefault();
        buttons[(i+(e.shiftKey?(i<0?0:-1):1)+buttons.length)%buttons.length].focus();
      }
    }}>
    <header className="duel__head">
      <Health unit={pet}/>
      <div className="duel__turn">回合<b>{state.turn}</b></div>
      <Health unit={state.foe} foe/>
    </header>
    <section className="duel__commands" data-preview={preview || undefined}>
      <div className="duel__report" role="status" aria-live="polite">
        <strong>{busy?message:won?'护势已破':lost?'精灵需要休息':replace?'请选择下一只精灵':message||pet.name+' · 合体完成'}</strong>
        {!busy && !won && !lost && <span className={intent.heavy?'is-heavy':''}>
          {state.openingWard?'护盾就绪 · ':''}{state.bonus?'机关共鸣 +45% · ':''}{intent.enraged?'激怒 · ':''}对手将用{intent.name} · {advantage(state,pet)}
        </span>}
      </div>
      {!busy && (won||lost||leaving) ? <div className="duel__outcome">
        {won?<button className="duel__primary" onClick={onVictory}>继续净化</button>:<>
          {lost?<button className="duel__primary" onClick={()=>{
            setState(initial);setMessage('重新出战');
            onBeat({state:initial,source:'swap',text:'重新出战',damage:0});
          }}>再战一次</button>:<><span>撤离后本次对战进度会重置。</span><button onClick={()=>setLeaving(false)}>继续战斗</button></>}
          <button onClick={onLeave}>撤离战斗</button>
        </>}
      </div>:<>
        {picker || (!busy && replace) ? <div className="duel__team">
          {state.team.map((p,i)=><button key={p.id} disabled={busy || !p.hp || i===state.active}
            onClick={()=>choose({swap:i})}>
            {mobile && <PartnerMark id={p.id}/>}<b>{p.name} · {p.element}系</b><small>{!p.hp?'已倒下':i===state.active?'合体中':advantage(state,p)} · {p.hp}/{p.max}</small>
          </button>)}
        </div>:<div className="duel__moves">
          {skills.map((skill,i)=>{
            const move=moveInfo(pet,skill);
            // Ask the same pure resolver as the live turn. A slower pet may
            // faint before attacking, and a finishing blow prevents a reply.
            const beats=preview ? playTurn(state,{skill}) : [];
            const next=beats.at(-1)?.state;
            const delta=next ? next.team[state.active].hp-pet.hp : 0;
            return <button key={skill} data-skill={skill}
              data-playing={busy && beatInPlay?.source==='pet' && beatInPlay?.skill===skill} disabled={busy || !pet.uses[skill] || (silenced && (skill==='signature' || skill==='resonance')) || (skill==='resonance' && pet.charge<2)}
              onClick={()=>choose({skill})}>
              {mobile ? <VoyageIcon name={skill==='shelter'?'guard':skill==='resonance'?'assist':
                skill==='pulse'?'call':pet.element==='风'?'flight':pet.element==='潮'?'sail':'evade'}/> : <Rune index={i}/>}
              <span><b>{move.name}</b>
                <small>{skill==='resonance' && pet.charge<2 ? '还需 '+(2-pet.charge)+' 点共鸣' : move.note}</small></span>
              {preview && <span className="duel__forecast">
                {next ? <>
                  <b>{beats[0].source==='pet'?'我方先手':'对手先手'} · 对手 −{state.foe.hp-next.foe.hp}</b>
                  <small>体力 {delta>0?'+':''}{delta} · 共鸣 {next.team[state.active].charge}/3</small>
                </> : <b>{pet.uses[skill]?'共鸣不足':'次数用尽'}</b>}
              </span>}
              <em>{skill==='pulse'?'∞':pet.uses[skill]}</em>
            </button>;
          })}
        </div>}
        <div className="duel__tools">
          <button disabled={busy||replace||!state.team.some((p,i)=>i!==state.active&&p.hp)}
            onClick={()=>{plan(false);showPicker(!picker);}}>
            {mobile && <VoyageIcon name="swap"/>}{picker?'返回技能':'换宠'}</button>
          {!picker && !replace && pet.charge >= FUSION_COST ?
            <button className="duel__fusion" data-skill="fusion" disabled={busy || silenced}
              title={art.note} onClick={()=>choose({skill:'fusion'})}>
              <b>合体技 · {art.name}</b>
              <span>{silenced ? '沉默中' : projection
                ? '敌 −'+(state.foe.hp-projection.foe.hp)+' · 我方体力 '+projection.team[state.active].hp
                : art.note}</span>
            </button>
            : <small>{picker?'换宠合体占用本回合':replace?'补位不消耗回合':'共鸣满 3 点 · '+art.name}</small>}
          {mobile && !picker && !replace && <button disabled={busy} aria-pressed={preview}
            onClick={()=>plan(!preview)}><VoyageIcon name="guide"/>{preview?'收起':'推演'}</button>}
          <button disabled={busy} onClick={()=>{plan(false);setLeaving(true);}}>
            {mobile && <VoyageIcon name="exit"/>}撤离</button>
        </div>
      </>}
    </section>
  </div>;
}
