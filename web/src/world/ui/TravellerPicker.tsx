import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import * as THREE from 'three';
import { lightPortrait, dressPortrait } from '../render/painterly/studioLight';
import { Dialog } from '@/ui/components';
import { PlayerAdventurer } from '../nodes/PlayerAdventurer';
import { TRAVELLERS, travellerById, type TravellerId } from '../rpg/travellers';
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
  alder: '他在林间长大。肩上的小叶龙一竖起耳朵，他就知道风要变了。',
  rowan: '给每一座浮岛送信，也把沿途听到的风声藏进铃铛。',
  reef: '熟悉海雾里的每一盏灯，最喜欢和伙伴一起追浪。',
  clover: '能认出林间最小的脚印，口袋里总有新鲜的浆果。',
  dusk: '在星图的空白处，画下还没有名字的岛屿。',
};

type Preview = { id: TravellerId; yaw: number; pose: Pose; action: boolean; dirty: boolean };

function mountStudio(canvas: HTMLCanvasElement,
    state: Preview, reduceMotion: boolean, onReady: () => void, onFailure: () => void) {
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
  const origin = new THREE.Vector3();
  const still = { speed: 0, boosting: false, strafe: 0, yawRate: 0, flying: false, climb: 0 };
  const run = { ...still, speed: 7.5, boosting: true };
  const models = new Map<TravellerId, PlayerAdventurer>();
  const galleryMaterials = new Map<THREE.Material, THREE.MeshLambertMaterial>();
  const actorFor = (id: TravellerId) => {
    const existing = models.get(id);
    if (existing) return existing;
    const actor = new PlayerAdventurer(reduceMotion, id);
    dressPortrait(actor.group, galleryMaterials);
    actor.updateGround(0, origin, -.09, still);
    stage.add(actor.group);
    models.set(id, actor);
    actor.group.visible = false;
    return actor;
  };
  let framed = state.id;
  const resize = () => {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h) return;
    const density = Math.min(2, Math.max(1.5, window.devicePixelRatio || 1));
    if (canvas.width !== Math.floor(w * density) || canvas.height !== Math.floor(h * density)) {
      renderer.setSize(w * density, h * density, false);
    }
    framed = state.id;
    camera.top = Math.max(framed === 'dusk' ? 1.247 : ['reef','alder'].includes(framed) ? 1.145 : 1.369, .931 * h / w);
    camera.position.set(0, .88 * camera.top, 5);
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
  let firstFrame = true;
  let deadline = 0;
  const draw = (time: number) => {
    frame = requestAnimationFrame(draw);
    if (firstFrame && !deadline) {
      // Separate context creation from mesh decoding and shader linking.
      actorFor(state.id);
      if (renderer.extensions.has('KHR_parallel_shader_compile')) {
        renderer.compile(stage, camera);
        deadline = performance.now() + 2500;
        return;
      }
    }
    // Like the world renderer, poll here so closing the panel also stops
    // polling without touching programs on a disposed WebGL context.
    if (firstFrame && time < deadline && renderer.info.programs?.some(program =>
        (program as { isReady?: () => boolean }).isReady?.() === false)) return;
    if (reduceMotion && !state.dirty && state.pose === 'idle') return;
    const dt = Math.min(.05, (time - last) / 1000);
    last = time;
    if (framed !== state.id) resize();
    const actor = actorFor(state.id);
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
    if (firstFrame) {
      firstFrame = false;
      onReady();
    }
  };
  frame = requestAnimationFrame(draw);
  return () => {
    cancelAnimationFrame(frame);
    observer.disconnect();
    models.forEach(actor => actor.dispose());
    galleryMaterials.forEach(paint => paint.dispose());
    clearLighting();
    renderer.dispose();
    // A layout effect may immediately be mounted again on the same canvas.
    queueMicrotask(() => { if (!canvas.isConnected) renderer.forceContextLoss(); });
  };
}

export function TravellerPicker({ active, reduceMotion, onChoose, onClose }: Props) {
  const [choice, select] = useState(active);
  const [pose, setPose] = useState<Pose>('idle');
  const [status, setStatus] = useState<'loading'|'ready'|'failed'>('loading');
  const view = useRef<HTMLCanvasElement>(null);
  const preview = useRef({ id: active, yaw: .23, pose: 'idle' as Pose, action: false, dirty: true });
  const model = travellerById(choice);

  useLayoutEffect(() => {
    const canvas = view.current;
    if (!canvas) return;
    // Show the controls before creating a second GL context or decoding
    // any meshes. A quick dismissal cancels the work entirely.
    let timer = 0;
    let dispose: (() => void) | undefined;
    const frame = requestAnimationFrame(() => {
      timer = window.setTimeout(() => {
        dispose = mountStudio(canvas, preview.current, reduceMotion,
          () => setStatus('ready'), () => setStatus('failed'));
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
        <canvas ref={view} aria-label={model.name + '的角色预览'} onPointerDown={e => {
          e.currentTarget.setPointerCapture(e.pointerId);
        }} onPointerMove={e => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) turn(e.movementX * .017);
        }}/>
        {status === 'loading' && <p role="status">正在准备角色预览…</p>}
        {status === 'failed' && <p>当前设备暂时无法显示预览，仍可选择角色。</p>}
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
            {model.role}
          </div>
          <strong>{model.name}</strong>
          <p>{stories[choice]}</p>
        </header>
        <div className="traveller-picker__grid" role="group" aria-label="可用角色">
          {TRAVELLERS.map(entry => <button key={entry.id} type="button" style={{ '--pigment': entry.cape } as CSSProperties}
            onClick={() => {
              select(entry.id);
              Object.assign(preview.current, { id: entry.id, dirty: true, action: pose === 'wave' || pose === 'strike' });
            }} aria-pressed={entry.id === choice} aria-current={entry.id === active ? 'true' : undefined}
              aria-label={entry.id === active ? entry.name + '，当前角色' : entry.name}>
            <img src={import.meta.env.BASE_URL + 'art/travellers/' + entry.id + '.webp'}
              width="224" height="224" decoding="async" alt="" draggable={false}/>
            <b>{entry.name}</b>
            {entry.id === active && <svg className="traveller-picker__check" aria-hidden="true" viewBox="0 0 16 16">
              <path d="m4 8 2.5 2.5L12 5"/>
            </svg>}
          </button>)}
        </div>
        <button type="button" className="traveller-picker__go" onClick={() => choice === active ? onClose() : onChoose(choice)}>
          {choice === active ? '继续旅程' : '选择' + model.name}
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
