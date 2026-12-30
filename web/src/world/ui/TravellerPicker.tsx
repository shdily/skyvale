import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import * as THREE from 'three';
import { lightPortrait, dressPortrait } from '../render/painterly/studioLight';
import { Dialog } from '@/ui/components';
import { PlayerAdventurer } from '../nodes/PlayerAdventurer';
import { configureHdRenderer } from '../nodes/hdActors';
import { streamFor } from '@/scene3d/manager/FrameStream';
import { activeAppearance, appearancesFor, prepareAppearance, selectAppearance,
  type TravellerAppearance } from '../rpg/travellerAppearance';
import type { TravellerId } from '../rpg/travellers';
import { VoyageIcon } from './VoyageIcon';
import './traveller-picker.css';

type Props = {
  active: TravellerId;
  reduceMotion: boolean;
  onChoose: (id: TravellerId) => void;
  onClose: () => void;
};

type Pose = 'idle' | 'run' | 'strike' | 'wave';
const poses = { idle: '待机', run: '奔跑', wave: '招手', strike: '出招' } as const;

const stories = {
  alder: '他在林间长大。肩上的翠叶龙一竖起耳朵，他就知道风要变了。',
  rowan: '给每一座浮岛送信，也把沿途听到的风声藏进铃铛。',
  reef: '熟悉海雾里的每一盏灯，最喜欢和伙伴一起追浪。',
  clover: '能认出林间最小的脚印，口袋里总有新鲜的浆果。',
  dusk: '在星图的空白处，画下还没有名字的岛屿。',
};

const emblems = { rowan: 'letter', reef: 'sail', clover: 'camp', dusk: 'moon', alder: 'companion' } as const;
const guestEmblems = ['flight', 'badge', 'clear', 'snow', 'sunset', 'sprint'] as const;
type Preview = { choice?: TravellerAppearance; revision: number; yaw: number; pose: Pose; action: boolean; dirty: boolean };

function mountStudio(canvas: HTMLCanvasElement,
    state: Preview, reduceMotion: boolean, onReady: (id: string) => void,
    onFailure: () => void, onAssetError: () => void) {
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  } catch {
    onFailure();
    return;
  }
  // Static thumbnails are baked from the same models by scripts/art/traveller-portraits.mjs.
  // Only create animated models for the selections made during this visit.
  const stage = new THREE.Scene();
  const clearLighting = lightPortrait(renderer, stage);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, .1, 16);
  const unregister = configureHdRenderer(renderer, stage, camera);
  const origin = new THREE.Vector3();
  const still = { speed: 0, boosting: false, strafe: 0, yawRate: 0, flying: false, climb: 0 };
  const run = { ...still, speed: 7.5, boosting: true };
  // An external pack may add many travellers. Keep only the selected actor
  // and let the HD pool own its bounded, per-context asset cache.
  let current: PlayerAdventurer | undefined;
  let currentId: string | undefined;
  let closed = false;
  const galleryMaterials = new Map<THREE.Material, THREE.MeshLambertMaterial>();
  const clearActor = () => {
    current?.dispose();
    current = undefined;
    currentId = undefined;
    galleryMaterials.forEach(paint => paint.dispose());
    galleryMaterials.clear();
  };
  const actorFor = (choice: TravellerAppearance) => {
    if (current && currentId === choice.entityId) return current;
    clearActor();
    const actor = new PlayerAdventurer(reduceMotion, choice.id, choice);
    current = actor;
    currentId = choice.entityId;
    stage.add(actor.group);
    dressPortrait(actor.group, galleryMaterials);
    actor.updateGround(0, origin, -.09, still);
    actor.group.visible = false;
    void actor.hd?.ready.catch(() => {
      if (closed || current !== actor || state.choice !== choice) return;
      state.choice = undefined;
      clearActor();
      onAssetError();
    });
    return actor;
  };
  let framed = state.choice;
  const resize = () => {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h) return;
    const density = Math.min(2, Math.max(1.5, window.devicePixelRatio || 1));
    if (canvas.width !== Math.floor(w * density) || canvas.height !== Math.floor(h * density)) {
      renderer.setSize(w * density, h * density, false);
    }
    framed = state.choice;
    const classic = framed?.id === 'dusk' ? 1.247 : framed?.id === 'reef' || framed?.id === 'alder' ? 1.145 : 1.369;
    const height = framed?.height;
    camera.top = height ? Math.max(height * .6, height * .42 * h / w) : Math.max(classic, .931 * h / w);
    camera.position.set(0, height ? height * .51 : .88 * camera.top, 5);
    camera.bottom = -camera.top;
    camera.right = camera.top * w / h;
    camera.left = -camera.right;
    camera.updateProjectionMatrix();
    state.dirty = true;
  };
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();
  let last = 0;
  let frame = 0;
  let rendered = -1;
  let warming: PlayerAdventurer | undefined;
  let deadline = 0;
  const draw = (time: number) => {
    frame = requestAnimationFrame(draw);
    if (!state.choice) return;
    if (framed !== state.choice) resize();
    // An old preview can still own an asynchronously linking program.
    // Complete its readiness check before actorFor releases that material.
    if (time < deadline && renderer.info.programs?.some(program =>
        (program as { isReady?: () => boolean }).isReady?.() === false)) return;
    deadline = 0;
    const actor = actorFor(state.choice);
    if (!actor.ready) return;
    if (warming !== actor) {
      warming = actor;
      if (renderer.extensions.has('KHR_parallel_shader_compile')) {
        actor.group.visible = true;
        renderer.compile(stage, camera);
        actor.group.visible = false;
        deadline = performance.now() + 2500;
        return;
      }
    }
    if (reduceMotion && !state.dirty && state.pose === 'idle') return;
    const dt = Math.min(.05, (time - last) / 1000);
    last = time;
    actor.group.visible = true;
    if (state.action) {
      if (state.pose === 'wave') actor.greet();
      else actor.triggerFire();
      state.action = false;
    }
    actor.updateGround(dt, origin, state.yaw, state.pose === 'run' ? run : still);
    renderer.render(stage, camera);
    actor.group.visible = false;
    state.dirty = false;
    if (rendered !== state.revision) {
      rendered = state.revision;
      onReady(state.choice.entityId);
    }
  };
  frame = requestAnimationFrame(draw);
  return () => {
    closed = true;
    cancelAnimationFrame(frame);
    observer.disconnect();
    clearActor();
    unregister();
    streamFor(renderer).dispose();
    clearLighting();
    renderer.dispose();
    // A layout effect may immediately be mounted again on the same canvas.
    queueMicrotask(() => { if (!canvas.isConnected) renderer.forceContextLoss(); });
  };
}

export function TravellerPicker({ active, reduceMotion, onChoose, onClose }: Props) {
  const entries = appearancesFor(active);
  const equipped = activeAppearance(active);
  const [choice, select] = useState(equipped);
  const [pose, setPose] = useState<Pose>('idle');
  const [prepared, setPrepared] = useState<string>();
  const [rendered, setRendered] = useState<string>();
  const [noStudio, setNoStudio] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, retry] = useState(0);
  const view = useRef<HTMLCanvasElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const preview = useRef<Preview>({ revision: 0, yaw: .23, pose: 'idle', action: false, dirty: true });
  const ready = choice.entityId === prepared && (noStudio || choice.entityId === rendered);
  const same = choice.entityId === equipped.entityId;

  useLayoutEffect(() => {
    // A slower download must never replace a newer selection or mutate a
    // studio that has already been dismissed.
    const selection = new AbortController();
    preview.current.choice = undefined;
    setPrepared(undefined);
    setRendered(undefined);
    setLoadFailed(false);
    if (entries.length > 5) {
      grid.current?.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    prepareAppearance(choice, 'preview', selection.signal).then(() => {
      if (selection.signal.aborted) return;
      preview.current.choice = choice;
      preview.current.revision++;
      preview.current.dirty = true;
      setPrepared(choice.entityId);
    }, () => { if (!selection.signal.aborted) setLoadFailed(true); });
    return () => selection.abort();
  }, [choice, attempt, entries]);

  useLayoutEffect(() => {
    const canvas = view.current;
    if (!canvas) return;
    setNoStudio(false);
    setRendered(undefined);
    // Show the controls before creating a second GL context or decoding
    // any meshes. A quick dismissal cancels the work entirely.
    let timer = 0;
    let dispose: (() => void) | undefined;
    const frame = requestAnimationFrame(() => {
      timer = window.setTimeout(() => {
        dispose = mountStudio(canvas, preview.current, reduceMotion, setRendered,
          () => setNoStudio(true), () => setLoadFailed(true));
      }, 0);
    });
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      dispose?.();
    };
  }, [reduceMotion]);

  const turn = (angle: number) => {
    preview.current.yaw += angle;
    preview.current.dirty = true;
  };
  return <Dialog open wide bodyScroll title="角色选择" onClose={onClose}>
    <div className="traveller-picker" data-still={reduceMotion || undefined}>
      <section className="traveller-picker__stage" aria-label="角色预览">
        <Lagoon/>
        <canvas ref={view} style={{ visibility: ready && !noStudio ? 'visible' : 'hidden' }}
          aria-label={choice.name + '的角色预览'} onPointerDown={e => {
          e.currentTarget.setPointerCapture(e.pointerId);
        }} onPointerMove={e => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) turn(e.movementX * .017);
        }}/>
        {loadFailed ? <p role="alert">角色资源未能载入，请重试。</p>
          : !ready ? <p role="status">正在准备角色预览…</p>
          : noStudio && <p>当前设备暂时无法显示预览，仍可选择角色。</p>}
        <button type="button" onClick={() => turn(-Math.PI / 4)} aria-label="向左旋转"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14 5-7 7 7 7"/></svg></button>
        <button type="button" onClick={() => turn(Math.PI / 4)} aria-label="向右旋转"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m10 5 7 7-7 7"/></svg></button>
        <div className="traveller-picker__poses" role="group" aria-label="预览动作">
          {(Object.keys(poses) as Pose[]).map(id => <button key={id} type="button" aria-pressed={pose === id}
            onClick={() => {
              setPose(id);
              Object.assign(preview.current, { pose: id, action: id === 'wave' || id === 'strike', dirty: true });
            }}>{poses[id]}</button>)}
        </div>
      </section>
      <section className="traveller-picker__options">
        <header aria-live="polite">
          <div className="traveller-picker__role">
            <svg viewBox="0 0 32 32" aria-hidden="true">
              <path d="m16 0 4 12 12 4-12 4-4 12-4-12-12-4 12-4Z" fill="currentColor"/>
              <path d="M16 10 19 16 16 22 13 16Z" fill="white"/>
            </svg>
            {choice.role}
          </div>
          <strong>{choice.name}</strong>
          <p>{choice.entityId === choice.id ? stories[choice.id] : '循着星潮越过云海，在下一座岛屿留下旅途的故事。'}</p>
        </header>
        <div ref={grid} className="traveller-picker__grid" role="group" aria-label="可用角色"
          style={entries.length > 5 ? { gridTemplateColumns: 'none', gridAutoFlow: 'column',
            gridAutoColumns: 'minmax(44px, 19%)', overflowX: 'auto', overscrollBehaviorX: 'contain',
            padding: '14px 5px 8px', scrollbarWidth: 'thin', scrollSnapType: 'x proximity' } : undefined}>
          {entries.map((entry, index) => <button key={entry.entityId} type="button"
            style={{ '--pigment': entry.cape, scrollSnapAlign: 'start' } as CSSProperties}
            onClick={() => {
              select(entry);
              Object.assign(preview.current, { dirty: true, action: pose === 'wave' || pose === 'strike' });
            }} aria-pressed={entry.entityId === choice.entityId}
              aria-current={entry.entityId === equipped.entityId ? 'true' : undefined}
              aria-label={entry.entityId === equipped.entityId ? entry.name + '，当前角色' : entry.name}>
            {entry.height ? <span aria-hidden="true" style={{ width: '100%', aspectRatio: '1',
              display: 'grid', placeItems: 'center', borderRadius: 7,
              background: 'radial-gradient(circle at 35% 15%,#fff5cd85,transparent 72%),var(--pigment)',
              outline: entry.entityId === choice.entityId ? '2px solid var(--champagne)' : undefined }}>
              <VoyageIcon name={entry.id === entry.entityId ? emblems[entry.id] : guestEmblems[index % guestEmblems.length]}/>
            </span> : <img src={import.meta.env.BASE_URL + 'art/travellers/' + entry.id + '.webp'}
              width="224" height="224" decoding="async" alt="" draggable={false}/>}
            <b>{entry.name}</b>
            {entry.entityId === equipped.entityId && <svg className="traveller-picker__check" aria-hidden="true" viewBox="0 0 16 16">
              <path d="m4 8 2.5 2.5L12 5"/>
            </svg>}
          </button>)}
        </div>
        <button type="button" className="traveller-picker__go" disabled={!same && !ready && !loadFailed}
          onClick={() => {
            if (same) onClose();
            else if (loadFailed) retry(n => n + 1);
            else if (ready) { selectAppearance(choice); onChoose(choice.id); }
          }}>
          {same ? '继续旅程' : loadFailed ? '重新载入' : ready ? '选择' + choice.name : '载入中…'}
          <svg aria-hidden="true" viewBox="0 0 26 20"><path d="M2 10h22m-7-6 7 6-7 6"/></svg>
        </button>
        <small>切换角色会保留队伍、装备和任务进度</small>
      </section>
    </div>
  </Dialog>;
}

function Lagoon() {
  return <div className="traveller-picker__lagoon" aria-hidden="true">
    <svg viewBox="0 0 620 500" preserveAspectRatio="none">
      <defs>
        <linearGradient id="lagoon-far" x2="0" y2="1">
          <stop stopColor="currentColor" stopOpacity=".7"/><stop offset="1" stopColor="currentColor" stopOpacity=".07"/>
        </linearGradient>
        <path id="lagoon-light" d="M0-11Q1-1 9 0 1 1 0 11-1 1-9 0-1-1 0-11Z"/>
        <path id="lagoon-pine" d="M0-36 6-19 3-21 9-10 6-11 12 1H-11L-6-12-10-9-4-22-7-19Z"/>
      </defs>
      <g fill="#c8efe9" opacity=".13">
        <path d="M0 89c34-3 50 20 53 40 18-6 32 2 38 12 35-3 46 17 46 17l52 6-189 6Z"/>
        <path d="M0 179c55-5 98 0 140 1l-140 5Zm448-63 42-4q16-21 40-17 36-42 92-25v48Z"/>
      </g>
      <g fill="#ffe7ad" opacity=".8">
        <path d="m76 144 44-15 13-27 42 12 47-34m327 49-21-38-31 12-13-20" fill="none" stroke="currentColor" strokeWidth="1"/>
        <circle cx="76" cy="144" r="2.5"/><circle cx="120" cy="129" r="2"/>
        <circle cx="133" cy="102" r="3.5"/><circle cx="175" cy="114" r="2.7"/>
        <circle cx="222" cy="80" r="2"/><circle cx="549" cy="129" r="2"/>
        <circle cx="528" cy="91" r="2.5"/><circle cx="497" cy="103" r="1.8"/>
      </g>
      <path fill="url(#lagoon-far)" d="M0 260 42 218 86 243 128 212 138 214 188 195 244 253 264 238 351 250 428 215 453 222 535 158 631 204V350H0Z"/>
      <path fill="url(#lagoon-far)" d="M0 225 29 233 44 252 76 253 93 270 136 252 162 277 294 313 425 261 465 266 525 232 536 233 628 184V351H0Z"/>
      <g fill="#0b3042" opacity=".85">
        <path d="M0 248 36 278Q50 289 78 291L108 314 158 320 193 339 255 347H0ZM380 348 441 327 477 324 529 283 606 263 621 263V348Z"/>
        <use href="#lagoon-pine" x="33" y="288"/><use href="#lagoon-pine" x="60" y="300"/>
        <use href="#lagoon-pine" x="96" y="318"/><use href="#lagoon-pine" x="116" y="325"/>
        <use href="#lagoon-pine" x="505" y="315"/><use href="#lagoon-pine" x="537" y="297"/>
        <path d="M470 325 480 257H501L509 310ZM473 245 490 232 508 245ZM477 256V245H504V256ZM474 255H507V258H474Z"/>
        <path fill="#ffe5a2" d="M481 246h7v8h-7zM492 246h8v8h-8zM488 270h4v8h-4z"/>
        <path fill="#ffedbb" opacity=".36" d="m481 247-98-16 2 25 96-3Z"/>
        <path d="M34 322v-21l12-10 12 10v21m10 5v-14l10-10 10 10v14m16 6v-19l13-11 12 11v19"/>
        <path fill="#ffe3a7" d="M40 304h4v5h-4zM49 304h4v5h-4zM75 315h5v6h-5zM111 316h4v6h-4zM120 316h4v6h-4z"/>
      </g>
      <path fill="#b1e7dc" opacity=".48" d="M1 348h468l-381 5ZM0 378l161 3-161 3Zm486 27 51-3 44 2-68 3Zm-33-49 124-3 30 3Zm-397 64 38-2 14 2-36 2Z"/>
      <g fill="#ffebb3" className="traveller-picker__glints">
        {[[133,194,1],[112,382,.59],[486,163,.64],[458,89,.54],[494,307,.94],
          [181,96,.53],[178,347,.53],[465,408,.52],[59,223,.41],[132,310,.45]].map(([x,y,d]) =>
          <use key={x} href="#lagoon-light" transform={`translate(${x} ${y}) scale(${d})`}/>)}
      </g>
    </svg>
    <svg className="traveller-picker__moon" viewBox="0 0 64 64">
      <path d="M39 3A30 30 0 1 1 3 39a26 26 0 1 0 36-36Z" fill="#ffe7ad"/>
    </svg>
    <i/>
  </div>;
}
