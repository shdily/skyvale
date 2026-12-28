import { memo, useEffect, useRef, useState } from 'react';
import type { Scene3DManager } from '@/scene3d/manager/Scene3DManager';
import './frameMeter.css';

interface Props {
  manager: Scene3DManager;
  close: () => void;
}

const empty = {fps:0, percentile:0, worst:0, width:0, height:0, resting:false, count:0};

/** Local diagnostics. Only the world renderer supplies samples, never a
 * second rAF loop or the loader. One small update per half second. */
export const FrameMeter = memo(function FrameMeter({manager,close}:Props) {
  const [open,setOpen]=useState(false);
  const [resolution,setResolution]=useState(manager.worldResolution);
  const [sample,setSample]=useState(empty);
  const clear=useRef(()=>{});
  useEffect(()=>{
    let previous=0, shown=0, count=0, cursor=0, worst=0;
    const ring=new Float64Array(240);
    const ordered=new Float64Array(ring.length);
    const reset=()=>{previous=0;count=0;cursor=0;worst=0;shown=0;};
    clear.current=()=>{reset();setSample(empty);};
    const resync=()=>{previous=0;};
    document.addEventListener('visibilitychange',resync);
    const stop=manager.observeWorldFrames((time,canvas,resting)=>{
      if(document.hidden||!time){resync();return;}
      if(!previous){previous=shown=time;return;}
      const ms=time-previous;
      previous=time;
      if(ms<=0)return;
      ring[cursor]=ms;
      cursor=(cursor+1)%ring.length;
      if(count<ring.length)count++;
      worst=Math.max(worst,ms);
      if(time-shown<500||count<2)return;
      shown=time;
      let sum=0, n=0;
      for(;n<count&&sum<2000;n++){
        const value=ring[(cursor+ring.length-1-n)%ring.length];
        ordered[n]=value;
        sum+=value;
      }
      ordered.subarray(0,n).sort();
      setSample({
        fps:Math.round(1000*n/sum),percentile:Math.round(ordered[Math.ceil(.95*n)-1]),
        worst:Math.round(worst),width:canvas.width,height:canvas.height,resting,count:n,
      });
    });
    return ()=>{
      document.removeEventListener('visibilitychange',resync);
      stop();
    };
  },[manager]);

  return <aside className="frame-meter" data-open={open||undefined} aria-label="世界帧率">
    <button type="button" className="frame-meter__key" onClick={()=>setOpen(!open)}
      aria-label={open?'收起帧率详情':'展开帧率详情'} aria-expanded={open}>
      <span><i />{sample.count?sample.fps:'…'} FPS {sample.resting?'· 静止':''}</span>
    </button>
    {open&&<section>
      <header>世界画面<span>{sample.width} × {sample.height}</span></header>
      <div>近两秒 P95 <b>{sample.percentile} ms</b></div>
      <div>最长一帧 <b>{sample.worst} ms</b></div>
      {resolution && <div className="frame-meter__resolution" role="group" aria-label="场景分辨率">
        {([['auto','自动'],['smooth','流畅'],['quality','清晰']] as const).map(([mode,label])=>
          <button type="button" key={mode} aria-pressed={resolution===mode} onClick={()=>{
            manager.setWorldResolution(mode);
            setResolution(mode);
            clear.current();
          }}>{label}</button>)}
      </div>}
      <p>{resolution==='auto' ? '按屏幕和设备内存匹配分辨率，掉帧时保持清晰度。'
        : resolution==='smooth' ? '固定较低分辨率，减轻绘制负担。'
        : resolution==='quality' ? '固定当前设备允许的最高分辨率。'
        : '按世界画面提交间隔统计。'}静止时可能主动节电。</p>
      <footer>
        <button type="button" onClick={()=>clear.current()}>重新计时</button>
        <button type="button" onClick={close}>关闭读数</button>
      </footer>
    </section>}
  </aside>;
});
