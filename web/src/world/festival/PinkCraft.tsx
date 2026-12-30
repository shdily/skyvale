import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { ComponentPropsWithoutRef, KeyboardEvent, PointerEvent } from 'react';
import { capturePointer, ownsPointer, releasePointer, watchPlayInput } from '../ui/playInput';
import { useTouchAction } from '../ui/useTouchAction';
import './pinkGames.css';
import './pinkCraft.css';

type Props = {
  game: 'sugar' | 'weave';
  onDone: () => void;
  onClose: () => void;
  reduced: boolean;
};
type Stepper = { count: number; wrong: number; choose: (id:number) => number };
const useModalEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;
const beads = [[47,244],[49,113],[112,40],[217,92],[316,113],[260,255],[143,186]];
const outline = [
  'C82 224 111 182 127 157 C104 152 72 144 49 113',
  'C93 132 129 126 168 116 Q133 91 112 40',
  'C158 67 196 60 217 92',
  'C239 87 251 70 277 82 Q294 87 295 104 L316 113',
  'L294 119 C285 151 250 169 221 174 Q245 195 260 255',
  'C224 214 178 236 143 186',
  'C106 212 85 235 47 244',
];
const swallow = 'M47 244 '+outline.join(' ')+' Z';
const silk = ['#fa6988','#ffba54','#4bd4bb'];
const silkNames = ['桃红','桂金','湖绿'];
const shuttles = [1,2,1,2,1,2];
const star = 'M0-10C1-3 2-1 8 0Q1 1 0 10Q-1 1-8 0C-2-1-1-3 0-10Z';

function Press({ fire, ...props }: ComponentPropsWithoutRef<'button'> & { fire: () => void }) {
  const handlers = useTouchAction(fire, props.disabled);
  return <button type="button" {...props} {...handlers}/>;
}

function Peony({x,y,r=1}:{x:number;y:number;r?:number}) {
  return <g transform={'translate('+x+' '+y+') scale('+r+')'}>
    {Array.from({length:8},(_,i)=>
      <path key={i} transform={'rotate('+i*45+')'} d="M0 0Q-12-15-3-21L0-18 3-21Q12-15 0 0"
        stroke="#ffcf77" strokeWidth="1.25" fill={i%2?'#f77798':'#d94478'}/>)}
    <circle r="8" stroke="#ffcf77" strokeWidth="1.6" fill="#82354e"/>
    <path d={star} transform="scale(.62)" fill="#ffe39b"/>
  </g>;
}

function Sky() {
  return <svg className="pc-sky" viewBox="0 0 360 300" aria-hidden="true">
    <g fill="none" stroke="#ffcd82" strokeWidth="1.35">
      <ellipse cx="180" cy="149" rx="129" ry="121" opacity=".21"/>
      <ellipse cx="180" cy="149" rx="123" ry="115" opacity=".33" strokeDasharray="1 6" strokeLinecap="round"/>
      {[1,-1].map(side=><g key={side} transform={'translate(180 0) scale('+side+' 1)'}>
        <path d="M-164 68V38Q-164 16-143 16H-99M-157 49Q-160 32-143 32C-121 32-134 13-141 24" />
        <path d="M-164 234V263Q-164 284-144 284H-96M-153 252Q-153 270-138 270Q-124 270-124 259" />
        <path fill="#db8b78" d="M-145 273Q-150 258-157 259Q-156 269-145 273M-137 271Q-130 253-119 254Q-123 266-137 271"/>
      </g>)}
    </g>
    <g fill="#ffdc99">{[[83,73],[165,27],[236,41],[305,67],[36,183],[97,274],[184,249],[290,193],[322,161]].map(([x,y],i)=>
      <path key={i} d={star} transform={'translate('+x+' '+y+') scale('+(i%3?.46:.73)+')'}/>)}</g>
  </svg>;
}

function SugarBird({count}:{count:number}) {
  const done=count===beads.length;
  return <svg aria-hidden="true" className="pc-pattern" viewBox="0 0 360 300">
    {/* A lacquer edge and a glint share the outline. A separate gradient
        per segment otherwise creates new paint shaders at first touch. */}
    <g fill="none" strokeLinecap="round" strokeLinejoin="round">
      <path d="M197 151L162 295" stroke="#6d283d" strokeWidth="11"/>
      <path d="M197 151L162 295" stroke="#d98748" strokeWidth="7"/>
      <path d="M197 155L164 295" stroke="#ffe4a1" strokeWidth="2"/>
      <path d={swallow} transform="translate(0 4)" stroke="#51152a" strokeWidth="9" fill="#461b32"/>
      <path d={swallow} stroke="#f4b87e" strokeWidth="2.2" strokeDasharray="3 6"
        fill="#ffa043" fillOpacity={done?.98:.22}/>
      <g strokeWidth="3.6" stroke={done?'#a94024':'#dd8a68'} opacity={done?1:.78}>
        <path d="M137 156Q178 156 218 108Q258 64 293 104M155 142Q175 133 183 120"/>
        <path d="M124 47Q161 99 205 98M139 76Q161 104 190 106M151 99L178 111"/>
        <path d="M148 177Q194 186 228 164M159 189Q204 214 234 206M182 187Q209 197 225 191"/>
        <path d="M204 156Q236 151 249 122Q256 106 266 120C270 129 258 132 257 123"/>
        <path d="M137 167Q185 164 205 136C216 121 195 116 192 130Q191 139 200 134"/>
      </g>
      <circle cx="275" cy="102" r="6.1" fill="#68213b" stroke="#ffdf87" strokeWidth="2"/>
      <circle cx="277" cy="100" r="1.9" fill="#fff8d7"/>
      {outline.map((d,i)=>{
        if (count<i+2 && !done) return null;
        const path='M'+beads[i].join(' ')+d;
        return <g key={i} className="pc-pour" data-sugar-arc={i+1}>
          <path d={path} pathLength="1" stroke="#d87921" strokeWidth="9.5"/>
          <path d={path} pathLength="1" stroke="#ffce62" strokeWidth="6"/>
          <path d={path} pathLength="1" stroke="#fff7ce" strokeWidth="1.7" transform="translate(0 -1.1)"/>
        </g>;
      })}
      {beads.slice(0,count).map(([x,y],i)=>
        <circle key={i} cx={x} cy={y} r={done?3:5.3} fill="#ffefac" stroke="#ffb242" strokeWidth="2"/>)}
      {done && <g stroke="#fff0af" strokeWidth="2.6" className="pc-bloom">
        <path d="M131 61Q172 79 207 90M129 169C109 191 93 208 73 222M236 164Q269 151 282 123"/>
        <path d="M254 237Q224 218 206 217M208 171Q228 158 245 129"/>
        <path d="M306 115Q308 147 298 163" stroke="#a69957" strokeWidth="2.5"/>
        <path d="M303 151Q313 136 329 145Q320 157 303 151 M304 140Q286 136 290 126Q302 127 304 140" fill="#70ccb0" strokeWidth="1.25"/>
        <Peony x={297} y={169} r={.81}/>
        <path d="M182 213Q149 195 145 212L174 220L156 240L183 222L204 247L200 220Q224 189 182 213Z" fill="#dd466b" strokeWidth="1.5"/>
        <circle cx="183" cy="216" r="7" fill="#ffca61"/>
      </g>}
    </g>
  </svg>;
}

type Stroke = { id:number; start:number; x:number; y:number; begun:boolean; next:number };

function Sugar({count,wrong,choose}:Stepper){
  const stage=useRef<HTMLDivElement>(null);
  const stroke=useRef<Stroke|null>(null);
  function reset(){
    const active=stroke.current;
    stroke.current=null;
    if (active && stage.current) releasePointer(stage.current,active.id);
  }
  useEffect(()=>{
    const stop=watchPlayInput(reset,id=>{
      if(stroke.current?.id===id) reset();
    });
    return ()=>{stop();reset();};
  },[]);

  function begin(e:PointerEvent<HTMLDivElement>){
    if(!e.isPrimary || e.button!==0 || stroke.current) return;
    const point=(e.target as HTMLElement).closest('button[data-sugar-point]');
    if(!point || !capturePointer(e.currentTarget,e.pointerId)) return;
    e.preventDefault();
    stroke.current={id:e.pointerId,start:Number(point.getAttribute('data-sugar-point')),
      x:e.clientX,y:e.clientY,begun:false,next:count};
  }
  function move(e:PointerEvent<HTMLDivElement>,end=false){
    const pen=stroke.current;
    if(!pen || pen.id!==e.pointerId) return;
    if(!ownsPointer(e.currentTarget,e.pointerId)){reset();return;}
    const dx=e.clientX-pen.x, dy=e.clientY-pen.y, length2=dx*dx+dy*dy;
    if(!pen.begun){
      if(!end && length2<36) return;
      pen.next=choose(pen.start);
      pen.begun=true;
    }
    if(length2>0 && pen.next<beads.length){
      // Test the swept segment, not just the latest sample. A fast stroke
      // may cross two beads between input frames on a phone.
      const rect=e.currentTarget.getBoundingClientRect();
      let last=0;
      while(pen.next<beads.length){
        const [u,v]=beads[pen.next];
        const x=rect.left+u*rect.width/360-pen.x;
        const y=rect.top+v*rect.height/300-pen.y;
        const t=Math.max(0,Math.min(1,(x*dx+y*dy)/length2));
        if(t<last || Math.hypot(x-t*dx,y-t*dy)>Math.max(22,rect.width*.066)) break;
        const next=choose(pen.next+1);
        if(next<=pen.next) break;
        pen.next=next;
        last=t;
      }
    }
    pen.x=e.clientX;
    pen.y=e.clientY;
    if(end) reset();
  }
  return <div className="pc-stage pc-sugar" ref={stage} data-sugar-canvas=""
    onPointerDown={begin} onPointerMove={e=>move(e)} onPointerUp={e=>move(e,true)}
    onPointerCancel={e=>{if(stroke.current?.id===e.pointerId)reset();}}
    onLostPointerCapture={e=>{if(stroke.current?.id===e.pointerId&&!ownsPointer(e.currentTarget,e.pointerId))reset();}}>
    <Sky/>
    <SugarBird count={count}/>
    {beads.map(([x,y],i)=>i<count?null:
      <button key={i} type="button" className="pc-dot" style={{left:x/3.6+'%',top:y/3+'%'}}
        data-sugar-point={i+1} data-cue={i===count||undefined} data-miss={wrong===i+1||undefined}
        aria-current={i===count?'step':undefined} aria-label={'落糖点 '+(i+1)}
        onClick={e=>{if(e.detail===0)choose(i+1);}}>
        <span>{i+1}</span>
      </button>)}
  </div>;
}

// Track the three actual ribbons through a succession of over-and-under
// crossings. The outer strand always passes over the middle one.
function braid(count:number) {
  const rows: {before:number[]; after:number[]; side:number}[]=[];
  let lanes=[0,1,2];
  for(let i=0;i<shuttles.length;i++){
    const side=shuttles[i]===1?0:2, after=lanes.slice();
    [after[side],after[1]]=[lanes[1],lanes[side]];
    rows.push({before:lanes,after,side});
    lanes=after;
  }
  return {rows,loose:rows[Math.min(count,rows.length-1)].before};
}
const loomX=[144,180,216];
const lineY=(row:number)=>63+row*26;
function Ribbon({path,color}:{path:string;color:number}){
  return <g fill="none" strokeLinecap="butt">
    <path d={path} stroke="#521f42" strokeWidth="26"/>
    <path d={path} stroke="#ffcf84" strokeWidth="22"/>
    <path d={path} stroke={['#a12a52','#c26432','#137379'][color]} strokeWidth="18"/>
    <path d={path} stroke={silk[color]} strokeWidth="14"/>
    <path d={path} stroke={['#ffd3cf','#fff4bf','#c0fbe7'][color]} strokeWidth="6" strokeDasharray="10 19"/>
    <path d={path} stroke="#fff4b6" strokeWidth="1.7" strokeDasharray="3 3" opacity=".88"/>
  </g>;
}

function Weaving({count,wrong,choose}:Stepper) {
  const done=count===shuttles.length;
  const {rows,loose}=braid(count);
  return <div className="pc-stage pc-weave">
    <Sky/>
    <svg viewBox="0 0 360 300" className="pc-pattern" aria-hidden="true">
      <path d="M127 56H233" stroke="#d07549" strokeWidth="12" strokeLinecap="round"/>
      <g fill="none" stroke="#ffdf97" strokeWidth="1.6">
        <path d="M25 49Q86 116 137 47M223 47Q274 116 335 49" opacity=".72"/>
        <path d="M25 56Q86 123 137 54M223 54Q274 123 335 56" strokeWidth="3" strokeDasharray="1 8" strokeLinecap="round"/>
        {[83,277].map(x=><g key={x} transform={'translate('+x+' 83)'}>
          <path d="M0 0V48"/><Peony x={0} y={24} r={.63}/>
          <path fill="#6dd5bd" d="M0 42Q-12 56 0 60Q12 56 0 42Z"/>
        </g>)}
        <path d="M127 52H233Q240 58 233 64H127Q120 58 127 52Z" fill="#ffb762"/>
        <path d="M129 54H231" stroke="#fff1af" strokeWidth="2"/>
        <circle cx="180" cy="34" r="23" fill="#6b244f"/>
        <path fill="#ffe198" d="M180 16A19 19 0 1 0 198 39A16 16 0 0 1 180 16Z"/>
        <path d={star} transform="translate(189 26) scale(.7)" fill="#ffecb3"/>
      </g>
      <g stroke="#ffdf9c" strokeDasharray="1 6" opacity=".52" strokeWidth="2.4" strokeLinecap="round">
        {loomX.map(x=><path key={x} d={'M'+x+' 65V218'}/>)}
      </g>
      {rows.slice(0,count).map(({before,after,side},row)=>{
        const y=lineY(row);
        return <g key={row} className="pc-cross" data-weave-row={row+1}>
          {[2-side,1,side].map(lane=>{
            const ink=before[lane],a=loomX[lane],b=loomX[after.indexOf(ink)];
            const path='M'+a+' '+y+'C'+a+' '+(y+11)+' '+b+' '+(y+15)+' '+b+' '+(y+26);
            return <Ribbon key={ink} color={ink} path={path}/>;
          })}
        </g>;
      })}
      {!done && loose.map((ink,lane)=>{
        const from=loomX[lane],to=[62,180,298][lane],y=lineY(count);
        const path='M'+from+' '+y+'Q'+from+' '+(y+24)+' '+to+' '+(lane===1?274:230);
        return <Ribbon key={lane} path={path} color={ink}/>;
      })}
      {done&&<g className="pc-bloom" stroke="#ffdd8b" strokeWidth="1.9" strokeLinejoin="round">
        <path fill="#dd456c" d="M172 214Q120 243 108 264L134 261L142 279L181 229Z"/>
        <path fill="#40bbae" d="M187 214Q233 238 253 261L227 261L219 279L180 228Z"/>
        <path d="M180 238V267" fill="none"/>
        <path fill="#ffbd53" d="M180 257Q161 279 180 284Q199 279 180 257Z"/>
        <Peony x={180} y={221} r={1.52}/>
        <path d={star} transform="translate(124 187)" fill="#ffdc9b"/>
        <path d={star} transform="translate(237 204)" fill="#ffdc9b"/>
      </g>}
    </svg>
    {!done&&[0,2].map((lane,i)=>{
      const active=shuttles[count]===i+1,label=i?'右梭':'左梭';
      return <Press key={lane} className="pc-shuttle" data-weave-side={i?'right':'left'}
        data-cue={active||undefined} data-miss={wrong===i+1||undefined}
        aria-label={label+'，'+silkNames[loose[lane]]+'丝带'} aria-current={active?'step':undefined}
        fire={()=>choose(i+1)}>
        <svg viewBox="0 0 96 50" aria-hidden="true">
          <g transform={i?'translate(96 0) scale(-1 1)':undefined}>
            <path d="M3 25Q18 1 44 5H71Q81 5 93 25Q82 44 71 45H44Q18 49 3 25Z"
              fill="#8a3548" stroke="#ffe1a0" strokeWidth="2.7"/>
            <rect x="24" y="8" width="45" height="34" rx="9" fill={silk[loose[lane]]} stroke="#ffe2a1" strokeWidth="2"/>
            <path d="M29 16H65M26 22H67M26 28H67M29 34H65" stroke="#fff9dc" opacity=".63" strokeWidth="2"/>
            <path d="M77 18L84 25L77 32" stroke="#ffebaf" strokeWidth="3" strokeLinecap="round" fill="none"/>
          </g>
        </svg>
        <span>{label}</span>
      </Press>;
    })}
  </div>;
}

export function PinkCraft(props:Props){
  return <CraftRound key={props.game} {...props}/>;
}

function CraftRound({game,onDone,onClose,reduced}:Props){
  const dialog=useRef<HTMLDialogElement>(null);
  const titleId=useId(),helpId=useId();
  const [count,setCount]=useState(0),[wrong,setWrong]=useState(0);
  const step=useRef(0),leaving=useRef(false);
  const sugar=game==='sugar';
  const order=sugar?beads.map((_,i)=>i+1):shuttles;
  const done=count===order.length;
  const side=order[count]===1?'左':'右';

  useModalEffect(()=>{
    const node=dialog.current!;
    node.showModal();
    return ()=>{if(node.open)node.close();};
  },[]);
  useModalEffect(()=>{
    const node=dialog.current!;
    const selector=done?'[data-pink-finish]':'[data-cue]';
    node.querySelector<HTMLButtonElement>(selector)?.focus({preventScroll:true});
  },[done,count]);

  function leave(){
    if(leaving.current)return;
    leaving.current=true;
    dialog.current?.close();
    if(step.current===order.length)onDone();
    else onClose();
  }
  function choose(id:number){
    const i=step.current;
    if(leaving.current || i>=order.length)return i;
    if(id!==order[i]){
      setWrong(id);
      return i;
    }
    setWrong(0);
    setCount(++step.current);
    return step.current;
  }
  function keyboard(e:KeyboardEvent<HTMLDialogElement>){
    if(e.ctrlKey||e.altKey||e.metaKey||e.nativeEvent.isComposing)return;
    e.stopPropagation();
    if(e.key==='Tab')return;
    if(e.repeat){
      e.preventDefault();
      return;
    }
    if(e.key==='Escape'){
      e.preventDefault();
      leave();
      return;
    }
    if(done)return;
    if(sugar&&/^[1-7]$/.test(e.key)){
      e.preventDefault();
      if(Number(e.key)>step.current)choose(Number(e.key));
    }else if(!sugar&&['1','2','ArrowLeft','ArrowRight'].includes(e.key)){
      e.preventDefault();
      choose(e.key==='1'||e.key==='ArrowLeft'?1:2);
    }
  }

  const hint=sugar?'从 1 开始，按顺序划过糖珠，也能逐颗点亮。':'把发亮的梭子穿到中间，左右交替编六次。';
  const prize=sugar?'燕子衔着第一枝春花，金糖已经凝住了。':'三股锦缎编成花绳，月牙下缀着一朵花。';
  const tip=sugar
    ? wrong?'顺着金线，接着点第 '+(count+1)+' 颗。':count?'下一颗是 '+(count+1)+' 号，松手也能接着画。':'点糖珠，或按数字键 1 至 7。'
    : wrong?'丝带交错了，这一针用'+side+'梭。':count?'换'+side+'梭，编进下一股丝带。':'先点左梭，也可以按左右方向键。';

  return <dialog ref={dialog} className="pink-games pink-craft" data-pink-game={game} data-pink-craft={game}
    data-pink-step={count} data-complete={done} data-reduced={reduced}
    aria-labelledby={titleId} aria-describedby={helpId} onKeyDown={keyboard}
    onCancel={e=>{e.preventDefault();leave();}}>
    <div className="pg-frame">
      <div className="pg-scene">
        {sugar?<Sugar {...{count,wrong,choose}}/>:<Weaving {...{count,wrong,choose}}/>}
        {done&&<div className="pg-sparks" aria-hidden="true">
          {Array.from({length:12},(_,i)=><i key={i} style={{transform:'rotate('+30*i+'deg)'}}/>)}
        </div>}
      </div>
      <section className="pg-sheet">
        <header>
          <div>
            <p><svg viewBox="-24 -24 48 48" aria-hidden="true"><Peony x={0} y={0}/></svg>花灯长街 · {sugar?'糖画摊':'织愿坊'}</p>
            <h2 id={titleId}>{sugar?'金糖报春燕':'月光花绳'}</h2>
          </div>
          <Press className="pg-close" aria-label="关闭" data-pink-close="" fire={leave}>
            <svg aria-hidden="true" viewBox="0 0 32 32"><path d="M9 9 23 23M9 23 23 9" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round"/></svg>
          </Press>
        </header>
        <p id={helpId} className="pg-hint">{done?prize:hint}</p>
        <ol className="pg-order" aria-label={sugar?'点亮糖珠':'穿梭顺序'}>
          {order.map((id,i)=><li key={i} aria-current={count===i?'step':undefined}
            data-filled={i<count||undefined}>
            {sugar?id:id===1?'左':'右'}
            {i<count&&<b aria-hidden="true">✓</b>}
          </li>)}
        </ol>
        <p role="status" aria-atomic="true" className="pg-message" data-error={!!wrong}>
          {done?(sugar?'一笔成燕，春意到了。':'花绳编好了，系个新年心愿吧。'):tip}
        </p>
        {done?<Press key="finish" className="pg-action" data-pink-finish="" fire={leave}>
          {sugar?'接过糖画':'收好花绳'}
        </Press>:<Press key="restart" className="pg-action" data-pink-replay="" fire={()=>{
          step.current=0;
          setCount(0);
          setWrong(0);
          dialog.current?.querySelector<HTMLButtonElement>('[data-cue]')?.focus({preventScroll:true});
        }}>
          <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 10a8 8 0 1 1 1 7M4 4v6h6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>
          {sugar?'重新落糖':'重新编织'}
        </Press>}
      </section>
    </div>
  </dialog>;
}
