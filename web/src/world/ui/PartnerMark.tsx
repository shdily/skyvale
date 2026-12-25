import { memo, useId, useLayoutEffect, useRef } from 'react';
import { companionById, type CompanionId } from '../rpg/modelCompanions';

// The hull and crest are cut to the individual species so the party can be
// read without text, even where siblings share an ability and a colour.
type Cut = [ink:string, fur:string, crest:string, trim:string, detail:string];
const cuts: Record<CompanionId,Cut> = {
  foundation:['#265782','#9df6ff',
    'M13 34 4 9Q17 11 24 17L31 6l8 11Q47 10 60 8L51 33Q57 50 38 55H23Q5 50 13 34Z',
    'M11 16 23 23l-8 4Zm42 0-12 7 8 4Z',
    'M23 17 32 6l8 11-8 10Z'],
  echo:['#ad473f','#ffd697',
    'M10 35Q4 25 15 17q-2 9 4 10C14 12 37 14 32 2q19 6 13 21l6-10q11 16 2 29Q39 66 15 51Z',
    'M15 31Q11 17 30 15L20 29ZM42 28Q50 25 54 17L52 33Z',
    'M33 8q9 9-4 16-5-7 4-16Z'],
  moss:['#206759','#c5e96b',
    'M9 41Q4 23 16 14l9 2L34 5l6 10 9-2Q62 25 55 42L44 54H19Z',
    'M7 32 4 18 19 23l4 8ZM57 32 60 18 45 23l-4 8ZM18 17 32 7l-5 16Z',
    'M27 21Q18 8 29 3l6 15Q42 3 55 6q-3 14-21 16l-3 7Z'],
  kite:['#2c508f','#dff7ff',
    'M14 27Q15 16 31 14l-4-10Q45 5 49 25l14-7-6 18 5-2-9 12-21 12-21-12L2 34l5 2L1 18Z',
    'M5 24 24 31 12 36ZM59 24 40 31 52 36Z',
    'M24 24 12 9l13 5L22 4q17 2 17 12l-7 10Z'],
  mirror:['#316765','#d1ffae',
    'M9 35Q11 24 4 10q12 2 19 12l9-15 9 15Q47 12 60 10q-8 15-5 25Q58 51 32 56 6 51 9 35Z',
    'M7 15 21 25l-6 6ZM57 15 43 25l6 6Z',
    'M33 5 39 17l-7 9-7-9Z'],
  tide:['#55459a','#f5c4ff',
    'M11 30 3 15l14 4L13 7l13 11 6-15 7 15L51 7l-4 12 14-4-8 15q6 18-11 24H21Q5 49 11 30Z',
    'M3 30 20 27l1 9L7 41ZM61 30 44 27l-1 9 14 5Z',
    'M30 8q0 11 11 11-11 16-18 0Z'],
  seedbell:['#b55a30','#ffdf79',
    'M12 36Q10 24 24 19q9-6 18 0 13 5 10 17l7 12-16 2-11 8-11-8-16-2Z',
    'M14 31Q19 13 34 18L31 25ZM51 31Q48 18 32 18l2 7Z',
    'M31 21Q8 21 7 5q18-2 25 10Q38 1 55 5 52 20 34 21l-3 7Z'],
  shale:['#24516d','#8ce4cf',
    'M6 33 9 18l13-2 8-12 12 12 13 2 4 15-6 16-20 8-22-9Z',
    'M4 28 21 21l-5 14L5 39ZM60 28 43 21l5 14 11 4Z',
    'M17 18 31 5l15 13-14 8Z'],
  swift:['#783c76','#ffccdc',
    'M12 31 1 15l16 4Q12 5 24 8l11 9 18-8-6 12 16-6-11 16 10 8-15 7-15 12-15-12-15-7Z',
    'M9 20 23 30l-11 3ZM55 20 41 30l11 3Z',
    'M28 23Q32 9 49 3L37 23l-5 3Z'],
  'cavern-spark':['#214584','#97fffa',
    'M13 31 3 16 16 20 21 8l7 9 7-15 7 14 8-5-2 13 13-3-8 16Q51 55 32 57 9 55 13 31Z',
    'M8 37 4 19l18 13ZM56 37 60 21 42 32Z',
    'M24 17 35 2l4 15-9 10Z'],
  'foam-fin':['#174992','#9cf8ff',
    'M17 22 29 9l16 12Q52 21 63 8q0 29-12 36l4 4-14 3-9 7-9-7-14-3 4-4Q1 38 1 8q10 12 16 14Z',
    'M5 18 23 29 10 35ZM59 18 41 29 54 35Z',
    'M29 10q14-6 16-8l-8 14 6 3-12 7Z'],
  'prism-moth':['#482776','#f5bdff',
    'M18 25Q2 3 2 12L5 34 1 43l15 9 15-2 17 2 15-9-4-9 3-22q0-9-16 13L32 16Z',
    'M6 17q18 6 15 20L7 30ZM58 17Q40 23 43 37l14-7ZM16 23 17 4l13 16ZM48 23 47 4 34 20Z',
    'M32 8 39 22 32 29 25 22Z'],
  'astral-echo':['#923c64','#ffde71',
    'M10 34 1 25l17-5L27 7l9 10 18-9-4 15 13 6-9 9-3 11-19 8-19-8Z',
    'M5 29 26 20l-7 12ZM58 30 40 21l7 15Z',
    'M31 2 35 13 46 18 35 21 31 30 27 21 16 18 27 13Z'],
};

export const PartnerMark = memo(function PartnerMark({id}: {id:CompanionId}) {
  const gradient = useId();
  const [shadow,light,outline,trim,crest] = cuts[id];
  const bird = id === 'kite' || id === 'swift';
  return <svg className="companion-portrait" width="48" height="48" aria-hidden="true" focusable="false"
    strokeLinejoin="round" viewBox="0 0 64 62">
    <defs>
      <linearGradient x1=".23" x2=".57" y2="1" id={gradient}>
        <stop offset=".14" stopColor={light}/>
        <stop offset=".57" stopColor={companionById(id)?.accent}/>
        <stop offset="1" stopColor={shadow}/>
      </linearGradient>
    </defs>
    <path fill={'url(#'+gradient+')'} stroke="#202c49" strokeWidth="2.7" d={outline}/>
    <path d={trim} fill={shadow} stroke={shadow} strokeWidth="1.2"/>
    <path fill="#fff6d9" d="M14 37q-2-10 5-10 9 1 13 6 8-7 13-6 7 0 5 10-1 14-18 16-17-2-18-16Z"/>
    <path d={crest} fill={id === 'seedbell'||id === 'moss'?'#ace452':id === 'cavern-spark'?'#77fbea':'#ffce68'} stroke={shadow} strokeWidth="2.1"/>
    <path d="M31 13l3 4-4 2Z" fill="#fffce4"/>
    {[22,42].map(x=><g key={x}>
      <ellipse cx={x} cy="36.5" rx="4.7" ry="6.5" fill="#182445"/>
      <ellipse cx={x} cy="39.5" rx="3.2" ry="2.7" fill={shadow}/>
      <circle cx={x-1.3} cy="34" r="2.1" fill="white"/>
      <ellipse cx={x<32?17:47} cy="44" rx="3.7" ry="1.9" fill="#ff9373"/>
    </g>)}
    {bird?<path d="M27 42 32 40l5 2-5 6Z" fill="#ffbc37" stroke="#752e32" strokeWidth="1.5"/>:
      <path d="M29 44q3 4 6 0" strokeLinecap="round" stroke="#461f49" fill="none" strokeWidth="2.1"/>}
  </svg>;
});

// Bake the permanent field buttons once. WebKit otherwise repaints six
// stacks of SVG, masks, gradients, glows and numerals over every camera frame.
// The controls remain real buttons. Keep the larger vector art for the album.
export const PartyMedallion = memo(function PartyMedallion({id,lead,slot}:{
  id:CompanionId; lead:boolean; slot:string;
}) {
  const face = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(()=>{
    const canvas=face.current!;
    const ctx=canvas.getContext('2d');
    if(!ctx)return;
    const [ink,light,outline,trim,crest]=cuts[id];
    const fur=companionById(id)!.accent;
    const unit=canvas.width/64;
    ctx.setTransform(unit,0,0,unit,0,0);
    ctx.clearRect(0,0,64,64);
    ctx.lineJoin=ctx.lineCap='round';
    type Paint=string|CanvasGradient;
    function path(p:Path2D,fill:Paint,stroke?:string,width=1){
      if(fill){ctx!.fillStyle=fill;ctx!.fill(p)}
      if(stroke){ctx!.lineWidth=width;ctx!.strokeStyle=stroke;ctx!.stroke(p)}
    }
    function oval(x:number,y:number,rx:number,ry:number,fill:Paint,stroke?:string,width?:number) {
      const p=new Path2D();
      p.ellipse(x,y,rx,ry,0,0,Math.PI*2);
      path(p,fill,stroke,width);
    }
    const bg=ctx.createLinearGradient(6,4,58,60);
    bg.addColorStop(0,lead?'#1f4859':'#102636e8');
    bg.addColorStop(.55,lead?'#163747':'#0d1f2ee8');
    bg.addColorStop(1,lead?'#2a3c42':'#091724eb');
    const pad=lead?3.5:5;
    const side=64-pad*2;
    const card=new Path2D();
    card.roundRect(pad,pad,side,side,12);
    ctx.shadowColor='#06131faa';ctx.shadowOffsetY=2*unit;ctx.shadowBlur=3*unit;
    path(card,bg,lead?'#f4c878':'#7de0ce88',lead?2.6:1.4);
    ctx.shadowColor='transparent';
    if(lead){
      const beacon=new Path2D();
      beacon.roundRect(18,pad+1.5,28,3.6,2);
      path(beacon,'#f4c878');
    }
    ctx.save();
    ctx.translate(32,33);ctx.scale(lead ? .78 : .72,lead ? .78 : .72);ctx.translate(-32,-31);
    const coat=ctx.createLinearGradient(15,4,36,60);
    coat.addColorStop(.14,light);coat.addColorStop(.57,fur);coat.addColorStop(1,ink);
    ctx.shadowColor='#0818268c';
    path(new Path2D(outline),coat,'#13263a',2.7);
    ctx.shadowColor='transparent';
    path(new Path2D(trim),ink,ink,1.2);
    path(new Path2D('M14 37q-2-10 5-10 9 1 13 6 8-7 13-6 7 0 5 10-1 14-18 16-17-2-18-16Z'),'#fff6d9');
    const hue=id==='seedbell'||id==='moss'?'#ace452':id==='cavern-spark'?'#77fbea':'#ffce68';
    path(new Path2D(crest),hue,ink,2.1);
    path(new Path2D('M31 13l3 4-4 2Z'),'#fffce4');
    for(const x of [22,42]){
      oval(x,36.5,4.7,6.5,'#182445');
      oval(x,39.5,3.2,2.7,ink);
      oval(x-1.3,34,2.1,2.1,'white');
      oval(x<32?17:47,44,3.7,1.9,'#ff9373');
    }
    if(id==='kite'||id==='swift')path(new Path2D('M27 42 32 40l5 2-5 6Z'),'#ffbc37','#752e32',1.5);
    else path(new Path2D('M29 44q3 4 6 0'),'','#461f49',2.1);
    ctx.restore();
    const badge=new Path2D();
    badge.roundRect(6,6,15,15,4);
    path(badge,lead?'#f4c878':'#122e3f',lead?'#fff3cc':'#7de0ce99',1.1);
    ctx.font='750 10.5px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';
    ctx.fillStyle=lead?'#122432':'#e8fbf7';ctx.fillText(slot,13.5,14);
  },[id,lead,slot]);
  const pixels=Math.ceil(56*(window.devicePixelRatio||1));
  return <canvas ref={face} aria-hidden="true" width={pixels} height={pixels} className="party-medallion"/>;
});
