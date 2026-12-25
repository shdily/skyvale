import { useEffect, useRef, useState } from 'react';
import { timeline } from '@/app/TimelineController';
import { Icon } from '@/ui/components';

/** The same inspector is a fixed column on desktop and a drawer on small screens. */
export function useChapterRail(demo: boolean) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const dismiss = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (demo) setOpen(false);
  }, [demo]);
  useEffect(() => {
    if (!open) return;
    const previous = trigger.current;
    dismiss.current?.focus({ preventScroll:true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) setOpen(false);
    };
    const desktop = window.matchMedia('(min-width:981px)');
    const onResize = () => { if (desktop.matches) setOpen(false); };
    desktop.addEventListener('change', onResize);
    window.addEventListener('keydown', onKey);
    return () => {
      desktop.removeEventListener('change', onResize);
      window.removeEventListener('keydown', onKey);
      previous?.focus({ preventScroll:true });
    };
  }, [open]);
  return {
    open,
    dismiss: () => setOpen(false),
    toggle: <button type="button" className="rail-toggle" ref={trigger}
      aria-expanded={open} onClick={() => setOpen(v=>!v)}>{open ? '收起信息' : '章节信息'}</button>,
    close: open && !demo && <button type="button" className="rail-dismiss" ref={dismiss}
      onClick={() => setOpen(false)}>收起信息 <Icon name="close" size={15} /></button>,
  };
}

export function DemoControls({ playing, exit }: { playing:boolean; exit:()=>void }) {
  const step = (direction:number) => {
    timeline.pause();
    timeline.seek(timeline.snapshot.t + direction);
  };
  return (
    <div className="demo-bar" role="group" aria-label="演示控制">
      <button type="button" onClick={()=>{timeline.reset();timeline.play();}}>重播</button>
      <button type="button" aria-label="后退一秒" title="后退一秒（←）" onClick={()=>step(-1)}>−1 秒</button>
      <button type="button" className="demo-bar__play" onClick={()=>timeline.toggle()}>{playing?'暂停':'播放'}</button>
      <button type="button" aria-label="前进一秒" title="前进一秒（→）" onClick={()=>step(1)}>+1 秒</button>
      <button type="button" title="退出演示（Esc）" onClick={exit}>退出演示</button>
    </div>
  );
}
