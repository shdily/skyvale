import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import * as THREE from 'three';
import { lightPortrait, studioPaint } from '../render/painterly/studioLight';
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

export function TravellerPicker({ active, reduceMotion, onChoose, onClose }: Props) {
  const [choice, select] = useState(active);
  const [pose, setPose] = useState<Pose>('idle');
  const [failed, setFailed] = useState(false);
  const view = useRef<HTMLCanvasElement>(null);
  const thumbs = useRef(new Map<TravellerId, HTMLCanvasElement>());
  const preview = useRef({ id: active, yaw: .23, pose: 'idle' as Pose, action: false, dirty: true });
  const model = travellerById(choice);

  useLayoutEffect(() => {
    const canvas = view.current;
    if (!canvas) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
    } catch {
      setFailed(true);
      return;
    }
    // The world is suspended. One transparent stage supplies all portraits
    // and a single animated full-body model. Nothing here joins the world scene.
    const stage = new THREE.Scene();
    const clearLighting = lightPortrait(renderer, stage);
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, .1, 16);
    const origin = new THREE.Vector3();
    const still = { speed: 0, boosting: false, strafe: 0, yawRate: 0, flying: false, climb: 0 };
    const run = { ...still, speed: 7.5, boosting: true };
    const models = new Map<TravellerId, PlayerAdventurer>();
    const galleryMaterials = new Map<THREE.Material, THREE.MeshLambertMaterial>();
    renderer.setSize(224, 224, false);
    for (const person of TRAVELLERS) {
      const tall = ['dusk','reef','alder'].includes(person.id);
      camera.position.set(0, tall ? person.id === 'dusk' ? 1.887 : 1.807 : 1.902, 5);
      camera.zoom = tall ? 2.58 : person.id === 'clover' ? 1.485 : 1.671;
      camera.updateProjectionMatrix();
      const actor = new PlayerAdventurer(reduceMotion, person.id);
      // Neutral studio lights instead of the outdoor terrain and cloud uniforms.
      actor.group.traverse(node => {
        if (!(node instanceof THREE.Mesh && node.material instanceof THREE.MeshLambertMaterial)) return;
        const source = node.material;
        let paint = galleryMaterials.get(source);
        if (!paint) {
          paint = studioPaint(source);
          galleryMaterials.set(source, paint);
        }
        node.material = paint;
        node.receiveShadow = node.castShadow;
      });
      actor.updateGround(0, origin, -.09, still);
      const lamp = actor.group.getObjectByName('inner-orbit')?.parent;
      if (lamp) lamp.visible = false;
      stage.add(actor.group);
      models.set(person.id, actor);
      renderer.render(stage, camera);
      const tile = thumbs.current.get(person.id);
      tile?.getContext('2d')?.drawImage(canvas, 0, 0, tile.width, tile.height);
      actor.group.visible = false;
    }
    camera.position.set(0, 1.28, 5);
    camera.zoom = 1;
    const state = preview.current;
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
      camera.position.y = .88 * camera.top;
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
    const draw = (time: number) => {
      frame = requestAnimationFrame(draw);
      if (reduceMotion && !state.dirty && state.pose === 'idle') return;
      const dt = Math.min(.05, (time - last) / 1000);
      last = time;
      for (const [id, actor] of models) actor.group.visible = id === state.id;
      if (framed !== state.id) resize();
      const actor = models.get(state.id)!;
      if (state.action) {
        if (state.pose === 'wave') actor.greet();
        else actor.triggerFire();
        state.action = false;
      }
      actor.updateGround(dt, origin, state.yaw, state.pose === 'run' ? run : still);
      renderer.render(stage, camera);
      state.dirty = false;
    };
    draw(performance.now());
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
  }, [reduceMotion]);

  const turn = (angle: number) => {
    preview.current.yaw += angle;
    preview.current.dirty = true;
  };
  return <Dialog open wide bodyScroll title="角色选择" eyebrow="群岛旅人" onClose={onClose}>
    <div className="traveller-picker" data-still={reduceMotion || undefined} style={{ '--pigment': model.cape } as CSSProperties}>
      <section className="traveller-picker__stage">
        <Lagoon/>
        <canvas ref={view} aria-label={model.name + '的角色预览'} onPointerDown={e => {
          e.currentTarget.setPointerCapture(e.pointerId);
        }} onPointerMove={e => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) turn(e.movementX * .017);
        }}/>
        {failed && <p>当前设备暂时无法显示预览，仍可选择角色。</p>}
        <button type="button" onClick={() => turn(-Math.PI / 4)} aria-label="向左旋转"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14 5-7 7 7 7"/></svg></button>
        <button type="button" onClick={() => turn(Math.PI / 4)} aria-label="向右旋转"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m10 5 7 7-7 7"/></svg></button>
        <div className="traveller-picker__poses">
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
            }} aria-pressed={entry.id === choice}>
            <canvas width="180" height="180" aria-hidden="true" ref={el => {
              if (el) thumbs.current.set(entry.id, el);
              else thumbs.current.delete(entry.id);
            }}/>
            <b>{entry.name}{entry.id === active && <em> · 当前</em>}</b>
          </button>)}
        </div>
        <button type="button" className="traveller-picker__go" onClick={() => choice === active ? onClose() : onChoose(choice)}>
          {choice === active ? '继续旅程' : '选择' + model.name}
          <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 12h16m-7-7 7 7-7 7"/></svg>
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
      <g fill="white" opacity=".59">
        <path d="M0 89c34-3 50 20 53 40 18-6 32 2 38 12 35-3 46 17 46 17l52 6-189 6Z"/>
        <path d="M0 179c55-5 98 0 140 1l-140 5Zm448-63 42-4q16-21 40-17 36-42 92-25v48Z"/>
      </g>
      <path fill="url(#lagoon-far)" d="M0 260 42 218 86 243 128 212 138 214 188 195 244 253 264 238 351 250 428 215 453 222 535 158 631 204V350H0Z"/>
      <path fill="url(#lagoon-far)" d="M0 225 29 233 44 252 76 253 93 270 136 252 162 277 294 313 425 261 465 266 525 232 536 233 628 184V351H0Z"/>
      <g fill="currentColor" opacity=".38">
        <path d="M0 248 36 278Q50 289 78 291L108 314 158 320 193 339 255 347H0ZM380 348 441 327 477 324 529 283 606 263 621 263V348Z"/>
        <use href="#lagoon-pine" x="33" y="288"/><use href="#lagoon-pine" x="60" y="300"/>
        <use href="#lagoon-pine" x="96" y="318"/><use href="#lagoon-pine" x="116" y="325"/>
        <use href="#lagoon-pine" x="505" y="315"/><use href="#lagoon-pine" x="537" y="297"/>
        <path d="M470 325 480 257H501L509 310ZM473 255 490 233 508 255ZM477 251V240H504V251Z"/>
      </g>
      <path fill="white" opacity=".73" d="M1 348h468l-381 5ZM0 378l161 3-161 3Zm486 27 51-3 44 2-68 3Zm-33-49 124-3 30 3Zm-397 64 38-2 14 2-36 2Z"/>
      <g fill="#fff" className="traveller-picker__glints">
        {[[133,194,1],[112,382,.59],[486,163,.64],[458,89,.54],[494,307,.94],
          [181,96,.53],[178,347,.53],[465,408,.52],[59,223,.41],[132,310,.45]].map(([x,y,d]) =>
          <use key={x} href="#lagoon-light" transform={`translate(${x} ${y}) scale(${d})`}/>)}
      </g>
    </svg>
    <i/>
  </div>;
}
