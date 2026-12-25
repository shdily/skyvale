import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTimeline } from '@/app/useTimeline';
import { timeline } from '@/app/TimelineController';
import { STATIONS } from '@/scene3d/scenes/pipeline/PipelineScene';
import { LAYERS } from '@/scene3d/scenes/neuralNet/NeuralNetScene';
import { DIGIT, features, pooled } from '@/scene3d/scenes/cnn/featureGrid';
import { sampleAt, traceStartAt, STEPS_PER_SECOND, type RunResult } from '@/scene3d/scenes/lossTerrain/simulation';
import { TERRAINS } from '@/scene3d/scenes/lossTerrain/terrain';
import './flatLesson.css';

export function chapterCanvas() {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', { alpha:true, antialias:true, powerPreference:'high-performance' });
  if (!gl) return null;
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = gl.getParameter(ext?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
  return /SwiftShader|llvmpipe|Software Rasterizer/i.test(gpu) ? null : canvas;
}

const gold = '#ffe2a1', mint = '#81edce';
const span = (n: number) => Array.from({length:n},(_,i)=>i);

type Focus = (info:{label:string;detail:string}|null)=>void;
type NodeFocus = (info:{label:string;connections:number}|null)=>void;
function Harbour({t,batch,focus}:{t:number;batch?:number;focus?:Focus}) {
  const current = t < 4 || t >= 36 ? -1 : Math.min(4,Math.floor(t/4)-1);
  const reverse = t >= 16 && t < 20;
  const x = 50 + 400 * (reverse ? 1-(t%4)/4 : (t%4)/4);
  return <>
    <path d="M0 96 Q116 83 230 96 T500 96V210H0Z" fill="#13627b" opacity=".75"/>
    {span(7).map(i=><path key={i} d={'M'+(13+i*43)+' '+(125+i%3*6)+'h'+(28+i*7)} stroke="#72cab9" opacity=".5"/>)}
    {STATIONS.map(({name,color},i)=><g key={name} transform={'translate('+(50+i*100)+' 70)'}
      data-control={i} data-selected={current===i}
      onClick={()=>{ timeline.seek(4+i*4); focus?.({label:name,detail:STATIONS[i].detail}); }} style={{cursor:'pointer'}}>
      <rect x="-45" y="-48" width="90" height="100" fill="transparent"/>
      <path d="M-27 38v-44L0-24 26-6v44Z" fill={current===i?gold:'#91b4b9'} stroke="#122940" strokeWidth="3"/>
      <path d="M-33 0 0-30 32 0H19L0-14-20 0Z" fill={color} stroke="#193044" strokeWidth="2"/>
      <path d="M-8 38V16a8 8 0 0 1 16 0v22M-33 39H33" fill="#1a394b" stroke="#0e2935" strokeWidth="4"/>
      <text y="-41" fill={current===i?gold:'#f3fcff'}>{name}</text>
    </g>)}
    <g transform={'translate('+x+' 152)'} fill={gold}>
      <path d="M-34 0H34L22 14H-19Z" fill="#ce8054" stroke="#452f35" strokeWidth="2"/>
      <path d="M0-39V-3H-24Z M4-33 22-5H4Z"/>
      <rect x="-2" y="-38" width="3" height="40" fill="#f4dab4"/>
    </g>
    <text x="250" y="198" fill={mint}>{reverse?'梯度回传':'样本批次'}{batch ? ' · '+batch : ''}　点站点跳转</text>
  </>;
}

function Network({t,focus}:{t:number;focus?:NodeFocus}) {
  const [chosen,select]=useState('');
  const nodes=LAYERS.map((layer,i)=>span(layer.count).map(j=>({
    x:72+i*178,y:104+(j-(layer.count-1)/2)*38,id:i+'-'+j,
  })));
  const back = t>=17.6 && t<26.4;
  const pos=(t%2)/2;
  return <>
    {nodes.slice(0,2).map((list,i)=>list.flatMap(a=>nodes[i+1].map(b=>{
      const active=!chosen||chosen===a.id||chosen===b.id;
      const rate=Math.min(1,Math.max(0,(back?1-pos:pos)*2-i));
      return <g key={a.id+b.id} opacity={active?1:.075}>
        <path d={'M'+a.x+' '+a.y+'L'+b.x+' '+b.y} stroke={back?'#e19893':'#6fd0cc'} strokeWidth={chosen?2:1.5} opacity=".58"/>
        {active&&rate>0&&rate<1&&<circle cx={a.x+rate*(b.x-a.x)} cy={a.y+rate*(b.y-a.y)} r="3" fill={back?'#ff8878':gold}/>}
      </g>;
    })))}
    {nodes.map((list,i)=><g key={i}>
      <text x={list[0].x} y="209" fill={mint}>{LAYERS[i].name}</text>
      {list.map(({x,y,id})=><g key={id} transform={'translate('+x+' '+y+')'} style={{cursor:'pointer'}}
        data-control={id} data-selected={chosen===id} onClick={()=>{
          select(chosen===id?'':id);
          focus?.(chosen===id?null:{label:LAYERS[i].name+' · '+(Number(id.split('-')[1])+1),
            connections:(LAYERS[i-1]?.count??0)+(LAYERS[i+1]?.count??0)});
        }}>
        <circle r="19" fill="transparent"/>
        <circle r="13" stroke={chosen===id?'white':LAYERS[i].accent} strokeWidth="3" fill={chosen===id?gold:'#142c47'}/>
        <circle r="6" fill={LAYERS[i].accent}/>
      </g>)}
    </g>)}
  </>;
}

function Filter({t,inspect}:{t:number;inspect?:Focus}) {
  const [focus,setFocus]=useState<number>();
  const index=focus??Math.max(0,Math.min(35,Math.floor((t-9)/8.5*36)));
  const row=Math.floor(index/6),col=index%6;
  return <>
    {[DIGIT,features,pooled].map((grid,k)=>{
      const size=grid.length, left=[10,185,326][k],top=99-9*size;
      return <g key={k} transform={'translate('+left+' '+top+')'}>
        {grid.map((line,r)=>line.map((value,c)=><rect key={r+'-'+c} x={18*c} y={18*r} width="17" height="17" rx="3"
          fill={k===0?'#85edce':k===1?'#ffd181':'#a7acff'} fillOpacity={.12+.88*value}
          data-control={k===0?r*8+c:undefined} data-selected={k===1&&focus===r*6+c}
          style={{cursor:k===0?'pointer':'default'}} onClick={()=>{
            if(k!==0)return;
            const cell=Math.min(5,Math.max(r-1,0))*6+Math.min(5,Math.max(c-1,0));
            setFocus(focus===cell?undefined:cell);
            inspect?.(focus===cell?null:{label:'输入第 '+(r+1)+' 行 '+(c+1)+' 列',
              detail:'3×3 感受野对应特征图第 '+(Math.floor(cell/6)+1)+' 行 '+(cell%6+1)+' 列'});
          }}/>))}
        {k<2&&<rect x={col*18} y={row*18} width={k?17:53} height={k?17:53} rx="2" stroke={gold} strokeWidth="3" fill="none" pointerEvents="none"/>}
        <text fill={mint} x={9*size} y={207-top}>{['输入 8×8','特征 6×6','池化 4×4'][k]}</text>
      </g>;
    })}
    {['3','8','?'].map((tag,i)=><g key={tag} transform={'translate(458 '+(52+46*i)+')'}>
      <circle r="19" stroke={mint} fill={i===0&&t>=24?gold:'#214764'}/>
      <text y="6" fill={i===0&&t>=24?'#143046':'white'}>{tag}</text>
    </g>)}
  </>;
}

type BasinProps={run:RunResult;drop:(pt:[number,number])=>void;gradientField:boolean;rates:number[]|null};
function Basin({run,step,drop,gradientField,rates}:BasinProps & {step:number}) {
  const ref=useRef<HTMLCanvasElement>(null);
  const [moved,setMoved]=useState(false);
  const point=sampleAt(run.samples,step);
  const surface=TERRAINS[point.terrain];
  useEffect(()=>{
    const ctx=ref.current?.getContext('2d');
    if(!ctx)return;
    const w=420,h=194;
    const data=ctx.createImageData(w,h);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const loss=surface.height((x/w-.5)*14.4,(y/h-.5)*14.4);
      const level=Math.log1p(Math.max(0,loss))*3;
      const p=(y*w+x)*4;
      const band=level%1<.09?27:0;
      data.data[p]=16+level*4+band;
      data.data[p+1]=144-level*5+band;
      data.data[p+2]=138-level*2+band;
      data.data[p+3]=255;
    }
    ctx.putImageData(data,0,0);
  },[surface]);
  const x=(n:number)=>210+n*420/14.4;
  const y=(n:number)=>97+n*194/14.4;
  const start=run.guided?traceStartAt(point.t):0;
  const path=run.samples.slice(start*STEPS_PER_SECOND,point.step+1).filter(s=>s.terrain===point.terrain&&Number.isFinite(s.x+s.y));
  return <div className="flat-basin" role="button" tabIndex={0} aria-label="点按地形或使用方向键移动起点"
    onClick={e=>{
      const box=e.currentTarget.getBoundingClientRect();
      setMoved(true);
      drop([((e.clientX-box.left)/box.width-.5)*14.4,((e.clientY-box.top)/box.height-.5)*14.4]);
    }}
    onKeyDown={e=>{
      const offset:Record<string,number[]>={ArrowLeft:[-.25,0],ArrowRight:[.25,0],ArrowUp:[0,-.25],ArrowDown:[0,.25]};
      const delta=offset[e.key];
      if(!delta)return;
      e.stopPropagation();
      e.preventDefault();
      const bound=(v:number)=>Math.max(-7.2,Math.min(7.2,v));
      drop([bound(point.x+delta[0]),bound(point.y+delta[1])]);
    }}>
    <canvas ref={ref} width="420" height="194"/>
    <svg viewBox="0 0 420 194" preserveAspectRatio="none">
      <path d={'M'+x(surface.minimum[0])+' '+y(surface.minimum[1])+'l8 -9 8 9 -8 9Z'} stroke="white" fill="#142f40" transform="translate(-8 0)"/>
      {gradientField&&span(45).map(i=>{
        const a=i%9*1.6-6.4, b=Math.floor(i/9)*2.7-5.4;
        const [dx,dy]=surface.gradient(a,b);
        if(Math.hypot(dx,dy)<.01)return null;
        const angle=Math.atan2(-dy*194,-dx*420)*180/Math.PI;
        return <path data-vector={i} key={i} d="M-8 0H8M2-4L8 0 2 4" fill="none" stroke="#cff6ec" strokeWidth="1.6"
          transform={'translate('+x(a)+' '+y(b)+') rotate('+angle+')'}/>;
      })}
      {rates?.map((rate,i)=>{
        const colour=i?'#ff9f9d':'#98d4ff';
        let [a,b]=surface.start;
        const line=[x(a)+','+y(b)];
        const steps=Math.min(420,Math.floor((point.t-start)/.11));
        for(let j=0;j<steps;j++){
          const [dx,dy]=surface.gradient(a,b);
          if(!Number.isFinite(dx+dy)||Math.hypot(dx,dy)<.08)break;
          a-=rate*dx; b-=rate*dy;
          line.push(x(a)+','+y(b));
          if(Math.max(Math.abs(a),Math.abs(b))>7.2)break;
        }
        return <g key={rate} data-rate={rate}>
          <polyline points={line.join(' ')} fill="none" strokeWidth="2.2" stroke={colour}/>
          <circle cx={x(a)} cy={y(b)} r="6" stroke="#12394c" fill={colour}/>
          <text x={12+i*107} y="180" fontSize="14" fontWeight="700" fill={colour} stroke="#163343" strokeWidth="3" paintOrder="stroke">η {rate}</text>
        </g>;
      })}
      {path.length>1&&<polyline points={path.map(p=>x(p.x)+','+y(p.y)).join(' ')} stroke={gold} strokeWidth="3" fill="none"/>}
      {Number.isFinite(point.x+point.y)&&<circle cx={x(point.x)} cy={y(point.y)} r="8" fill="#ffb450" stroke="#fff5bf" strokeWidth="3"/>}
    </svg>
    <span>{surface.name} · {moved?'已更新起点':'点按更换起点'}</span>
  </div>;
}

type Lesson = {kind:'pipeline';batch?:number;focus?:Focus}|{kind:'cnn';focus?:Focus}
  |{kind:'network';focus?:NodeFocus}|({kind:'basin'} & BasinProps);

export function FlatLesson(props:Lesson & {label:string}) {
  const {t,step}=useTimeline(20);
  const container=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    const el=container.current!;
    const body=el.closest<HTMLElement>('.chapter__body')!;
    const chapter=body.closest<HTMLElement>('.chapter')!;
    // Caption text, open inspectors and landscape phones change the usable area.
    const reflow=()=>{
      const rect=body.getBoundingClientRect();
      const bounds=el.getBoundingClientRect();
      let top=6,bottom=6;
      for(const node of chapter.querySelectorAll('.stage-head,.subtitle-card,.subtitle-restore,.dock')){
        const b=node.getBoundingClientRect();
        if(!b.width||!b.height||b.right<=bounds.left||b.left>=bounds.right)continue;
        if(node.matches('.stage-head'))top=Math.max(top,b.bottom-rect.top+8);
        else bottom=Math.max(bottom,rect.bottom-b.top+8);
      }
      el.style.top=top+'px';
      el.style.bottom=bottom+'px';
    };
    const size=new ResizeObserver(reflow);
    const observe=()=>{
      size.disconnect();
      for(const node of chapter.querySelectorAll('.chapter__body,.stage-head,.subtitle-card,.subtitle-restore,.dock'))size.observe(node);
      reflow();
    };
    const changes=new MutationObserver(entries=>{
      if(entries.some(e=>Array.from(e.addedNodes).concat(Array.from(e.removedNodes)).some(node=>
        node instanceof Element&&(node.matches('.subtitle-card,.subtitle-restore,.dock')||
          node.querySelector('.subtitle-card,.subtitle-restore,.dock')))))observe();
    });
    changes.observe(chapter,{childList:true,subtree:true});
    observe();
    return ()=>{changes.disconnect();size.disconnect();};
  },[]);
  return <div ref={container} className="flat-lesson" data-scene={props.kind} data-step={step} aria-label={props.label}>
    {props.kind==='basin'? <Basin {...props} step={step}/> :
      <svg viewBox="0 0 500 226" role="group" aria-label={props.label}>
        {props.kind==='pipeline'?<Harbour t={t} batch={props.batch} focus={props.focus}/>:props.kind==='network'?<Network t={t} focus={props.focus}/>:<Filter t={t} inspect={props.focus}/>}
      </svg>}
  </div>;
}
