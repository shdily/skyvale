import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTouchAction } from '../ui/useTouchAction';
import { framePhoto, type PinkSnapshot } from './pinkSnapshot';
import './pinkCamera.css';

type Props = { capture:PinkSnapshot; name:string; year:number; onLeave?:()=>void };
type Photo = { blob:Blob; url:string; signal:AbortSignal };
const useModalEffect=typeof window==='undefined' ? useEffect : useLayoutEffect;

function keep(blob:Blob,signal:AbortSignal):Photo {
  const url=URL.createObjectURL(blob);
  signal.addEventListener('abort',()=>URL.revokeObjectURL(url),{once:true});
  return {blob,url,signal};
}

function BrassCamera() {
  return <svg viewBox="0 0 64 64" aria-hidden="true" fill="none">
    <path fill="#932449" d="M10 22h12l4-6h12l5 6h11v24H10z"/>
    <path fill="#ffd18e" d="M12 19h7v4h-7zm8 4 5-7h14l5 7h8q5 0 5 5v15q0 5-5 5H12q-5 0-5-5V28q0-5 5-5z"/>
    <rect x="8" y="28" width="48" height="17" rx="3" fill="#ae3051"/>
    <path d="M26 22h12l-2-3h-8z" fill="#672139"/>
    <circle cx="32" cy="36" r="13" fill="#7d253d" stroke="#ffd283" strokeWidth="2"/>
    <circle cx="32" cy="36" r="10" fill="#421934" stroke="#fff3bb" strokeWidth="1.5"/>
    <path d="M23 40a10 10 0 0 0 18 0c-8 4-6-5-18 0" fill="#be4a64"/>
    <path d="m29 29 1.6 4.2L35 35l-4.4 1.6L29 41l-1.7-4.4L23 35l4.3-1.8z" fill="#fffbd5"/>
    <circle cx="50" cy="33" r="2.4" fill="#fff7c3"/>
    <path d="M13 31v11m3-11v11" stroke="#ffaca0" strokeWidth="1.5"/>
  </svg>;
}

function Icon({kind}:{kind:'frame'|'again'|'download'|'share'}) {
  const path={
    frame:'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6m9-10c0 4-3 7-7 7 4 0 7 3 7 7 0-4 3-7 7-7-4 0-7-3-7-7Z',
    again:'M3 4v6h6M3 10a9 9 0 1 1 1 7',
    download:'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
    share:'M12 15V2m-5 5 5-5 5 5M7 10H4v11h16V10h-3',
  }[kind];
  return <svg viewBox="0 0 24 24" width="19" height="19" fill="none" aria-hidden="true">
    <path d={path} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
  </svg>;
}

type PreviewProps = Omit<Props,'capture'> & { raw:Photo; retake:()=>void };

function Preview({name,year,raw,retake,onLeave}:PreviewProps) {
  const dialog=useRef<HTMLDialogElement>(null);
  const image=useRef<HTMLImageElement>(null);
  const [framed,setFramed]=useState<Photo>();
  const [foil,setFoil]=useState(false);
  const [ready,setReady]=useState(false);
  const [busy,setBusy]=useState(false);
  const locked=useRef(false);
  const [hint,setHint]=useState('');
  const active=foil && framed ? framed : raw;
  const fileName=year+'·'+name+(foil?'·金箔':'')+'.png';
  const {signal}=raw;

  useModalEffect(()=>{
    const node=dialog.current!;
    node.showModal();
    return ()=>{if(node.open)node.close();};
  },[]);

  // Two activations in the same task can precede the disabled button render.
  function lock(value:boolean) {
    locked.current=value;
    setBusy(value);
  }

  async function toggleFrame() {
    if (signal.aborted || locked.current || !ready || !image.current) return;
    if (framed) {
      setFoil(!foil);
      setHint('');
      return;
    }
    lock(true);
    setHint('正在烫印金箔花边…');
    try {
      const blob=await framePhoto(image.current,name,year,signal);
      if (signal.aborted) return;
      setFramed(keep(blob,signal));
      setFoil(true);
      setHint('');
    } catch {
      if (!signal.aborted) setHint('相框暂时不可用，仍可保存原图。');
    } finally { if (!signal.aborted) lock(false); }
  }

  // Keep the native share call in the click gesture. Nothing leaves the device
  // unless the player explicitly selects a destination in the system sheet.
  async function share() {
    if (signal.aborted || locked.current) return;
    const fallback='无法分享文件，可长按照片保存，或点下载。';
    try {
      if (!navigator.share) return setHint(fallback);
      const file=new File([active.blob],fileName,{type:'image/png'});
      const data={files:[file]};
      if (navigator.canShare && !navigator.canShare(data)) return setHint(fallback);
      lock(true);
      setHint('在系统菜单中选择保存或分享。');
      await navigator.share(data);
      if (!signal.aborted) setHint('分享菜单已关闭，仍可下载照片。');
    } catch (error) {
      if (!signal.aborted) setHint(error instanceof DOMException && error.name==='AbortError'
        ? '已取消分享。照片仍在这里。' : fallback);
    } finally { if (!signal.aborted) lock(false); }
  }

  const leave=useTouchAction(()=>{ if (!signal.aborted) {retake();onLeave?.();} });
  const again=useTouchAction(retake);
  const frame=useTouchAction(toggleFrame,busy || !ready);
  return <dialog ref={dialog} className="pink-photo" data-pink-photo="" aria-label="新年留影"
    onKeyDown={e=>{
      e.stopPropagation();
      if (e.key==='Escape') {e.preventDefault();if (!e.repeat) retake();}
      else if (e.repeat && (e.key==='Enter'||e.key===' ')) e.preventDefault();
    }}
    onKeyUp={e=>e.stopPropagation()} onCancel={e=>{e.preventDefault();retake();}}>
    <div className="ph-window">
      <img ref={image} data-pink-preview="" src={active.url} alt={name+' · '+year+' 年新年留影'}
        onLoad={()=>setReady(true)} onError={()=>{
          setFoil(false);
          setReady(false);
          setHint('无法显示照片，仍可下载原图。');
        }}/>
    </div>
    <div className="ph-controls">
      <header>
        <small>{year} · 新年留影</small>
        <strong>{name}</strong>
        <button type="button" className="ph-close" data-pink-photo-close="" aria-label="退出拍照" {...leave}>×</button>
      </header>
      <div className="ph-actions">
        <button type="button" data-pink-frame="" aria-label="金箔相框" aria-pressed={foil} disabled={busy || !ready} {...frame}>
          <Icon kind="frame"/>{foil?'去相框':'金箔框'}
        </button>
        <button type="button" data-pink-retake="" {...again}><Icon kind="again"/>重拍</button>
        <a data-pink-download="" href={busy?undefined:active.url} download={fileName} aria-disabled={busy}
          onClick={e=>{
            if (locked.current || signal.aborted) return e.preventDefault();
            if (!('download' in e.currentTarget)) {
              e.preventDefault();
              setHint('浏览器不支持下载，请长按照片保存。');
            } else setHint('已请求下载，也可长按照片保存。');
          }}>
          <Icon kind="download"/>下载
        </a>
        <button type="button" data-pink-share="" disabled={busy} onClick={share}><Icon kind="share"/>分享</button>
      </div>
      <p data-pink-photo-status="" role="status">{hint || (typeof navigator.share==='function'
        ? '照片仅在本机生成。可长按照片，或通过分享存到相册。'
        : '照片仅在本机生成。可长按照片保存，或直接下载。')}</p>
    </div>
  </dialog>;
}

export function PinkCamera({capture,name,year,onLeave}:Props) {
  const session=useRef<{controller:AbortController; ready:boolean}>();
  const [photo,setPhoto]=useState<Photo>();
  const [pending,setPending]=useState(false);
  const [hint,setHint]=useState('');
  const clear=useCallback((message='')=>{
    session.current?.controller.abort();
    session.current=undefined;
    setPhoto(undefined);
    setPending(false);
    setHint(message);
  },[]);

  useModalEffect(()=>{
    clear();
    const orientation=window.matchMedia('(orientation: portrait)');
    const rotate=()=>{
      if (session.current && !session.current.ready) clear('屏幕已转动，请重新拍照。');
    };
    const hide=()=>clear();
    const visibility=()=>{if (document.hidden) hide();};
    orientation.addEventListener?.('change',rotate);
    window.addEventListener('orientationchange',rotate);
    window.addEventListener('pagehide',hide);
    document.addEventListener('visibilitychange',visibility);
    return ()=>{
      session.current?.controller.abort();
      orientation.removeEventListener?.('change',rotate);
      window.removeEventListener('orientationchange',rotate);
      window.removeEventListener('pagehide',hide);
      document.removeEventListener('visibilitychange',visibility);
    };
  },[capture,name,year,clear]);

  async function shoot() {
    if (session.current || document.hidden) return;
    const current={controller:new AbortController(),ready:false};
    session.current=current;
    const {signal}=current.controller;
    setPending(true);
    setHint('正在冲印…');
    try {
      const blob=await capture.take(signal);
      if (signal.aborted) return;
      setPhoto(keep(blob,signal));
      current.ready=true;
      setPending(false);
      setHint('');
    } catch {
      if (!signal.aborted) clear('未能拍下这一帧，请再试一次。');
    }
  }
  const shutter=useTouchAction(shoot,pending || !!photo);
  return <>
    <div className="pink-shutter">
      {!photo && hint && <span role="status" data-pink-photo-status="">{hint}</span>}
      <button type="button" aria-label="拍照" data-pink-shutter="" disabled={pending} aria-busy={pending}
        onKeyDown={e=>{if(e.repeat && (e.key==='Enter'||e.key===' ')) e.preventDefault();}} {...shutter}>
        <BrassCamera/>
      </button>
    </div>
    {photo && <Preview raw={photo} name={name} year={year} retake={()=>clear()} onLeave={onLeave}/>}
  </>;
}
