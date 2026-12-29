import { useLayoutEffect, useRef, useState } from 'react';
import { getGameSnapshot, useGameState } from '@/app/gameState';
import { countItem, ITEM_LIST, STATUS_LABELS } from '../state/items';
import { boostLabel, medicineChoice, resolveMedicine } from '../combat/battleItems';
import type { ActionCommand, ActionLoop, ActionState, Body, Combatant } from '../combat/actionTypes';
import { expandedSpeciesById } from '../rpg/petStats';
import { companionById } from '../rpg/modelCompanions';
import { PartnerMark } from './PartnerMark';
import { SpeciesPortrait } from './SpeciesPortrait';
import { capturePointer, ownsPointer, releasePointer, watchPlayInput } from './playInput';
import { pulseWorldHaptic, useWorldPreferences } from './worldPreferenceStore';
import './action-hud.css';

interface HudProps {
  loop: ActionLoop;
  paused: boolean;
  onPause: (paused: boolean) => void;
  onFinish: () => void;
}
type Page = 'pause' | 'bag' | 'leave';
const active = (body: Body) => body.team[body.active];
const sealed = (s: ActionState) => s.match.mode === 'pvp' || s.match.noItems || s.match.rule?.flags?.noItems;
const itemBusy = (s: ActionState) => !!(s.player.dodge || s.player.cast || s.player.stun);
const fixedTeam = (s: ActionState) => s.match.rule?.flags?.noSwitch;
const seconds = (value: number) => (Math.ceil(value * 10) / 10).toFixed(1);
const clock = (t: number) => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');
const remedies = ITEM_LIST.filter(i => i.battleUsable);

const cuts = {
  attack: 'M4 21l4-4m-3-3 5 5M8 14 18 4l4-1-1 4-10 10M4 5l5 5m6 5 5 5m0-6-6 6',
  dodge: 'M2 8h6M1 12h5m-3 4h3m5-11 6 7-9 7 4-7zM17 5l5 7-8 7',
  swap: 'M4 10a8 8 0 0 1 14-4l2 3m-5 0h5V4M20 14a8 8 0 0 1-14 4l-2-3m5 0H4v5',
  bag: 'M9 3h6M10 4v4a7 7 0 1 0 4 0V4M6 14q3-2 6 0t6 0M9 18h2',
  pause: 'M8 5v14M16 5v14',
  bolt: 'M15 2 4 14h7l-2 8 11-13h-7z',
  arc: 'M20 4Q5 6 3 21q6-9 18-10l-4-2zM8 18l9-4',
  line: 'M3 21 21 3m-7 1 7-1-1 7M3 15l7-7m-1 13 7-7',
  disk: 'M12 2l3 7 7 3-7 3-3 7-3-7-7-3 7-3zM4 5l2 2m12 10 2 2M18 7l2-2M4 19l2-2',
  dash: 'M2 7h9l-4-5 15 10L7 22l4-5H2m0-5h13',
  guard: 'M12 2 4 5v6q0 7 8 11 8-4 8-11V5zM8 11l3 3 5-6',
  heal: 'M10 3h4v6h6v5h-6v6h-4v-6H4V9h6z',
  star: 'M12 1 14 9 22 12 14 15 12 23 10 15 2 12 10 9ZM4 4l2 2m12 12 2 2M20 4l-2 2M4 20l2-2',
};
function Rune({ type }: { type: keyof typeof cuts }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor"
    strokeWidth={type === 'pause' ? 3.5 : 1.8} strokeLinecap="round" strokeLinejoin="round"><path d={cuts[type]}/></svg>;
}

function nextPartner({ player }: ActionState) {
  for (let i = 1; i < player.team.length; i++) {
    const index = (player.active + i) % player.team.length;
    if (player.team[index].hp > 0) return index;
  }
  return -1;
}

// Keep browser and OS accelerators intact, including releases with a modifier
// pressed after J or WASD. Native Tab and menu button activation still work.
function gameKey(e: KeyboardEvent) {
  if (e.altKey || e.metaKey || e.ctrlKey || e.isComposing) return false;
  return /^(Key[A-Z]|Digit\d|Numpad\d|Arrow\w+|Space|Escape|Tab|Enter|Backspace)$/.test(e.code)
    || e.key === 'Escape' || e.key.length === 1;
}

function bindCombat(root: HTMLElement, loop: ActionLoop, pause: (page: Page) => void,
    hint: (text: string) => void) {
  const held = new Set<string>();
  const attacks = new Map<number, HTMLElement>();
  const stick = root.querySelector<HTMLElement>('.action-hud__stick')!;
  const thumb = stick.firstElementChild as HTMLElement;
  const attack = root.querySelector<HTMLElement>('[data-action=attack]')!;
  let stickId: number | undefined;
  let cx = 0, cy = 0, radius = 1, x = 0, z = 0, lastX = 0, lastZ = 0;
  let stopped = false;
  const down = (a: string, b: string) => Number(held.has(a) || held.has(b));
  function move() {
    const dx = stickId == null ? down('KeyD', 'ArrowRight') - down('KeyA', 'ArrowLeft') : x;
    const dz = stickId == null ? down('KeyS', 'ArrowDown') - down('KeyW', 'ArrowUp') : z;
    const scale = Math.max(1, Math.hypot(dx, dz));
    if (dx / scale === lastX && dz / scale === lastZ) return;
    lastX = dx / scale;
    lastZ = dz / scale;
    if (!loop.state.result) loop.command({ kind: 'move', x: lastX, z: lastZ });
  }
  function steer(e: PointerEvent) {
    const dx = (e.clientX - cx) / radius, dz = (e.clientY - cy) / radius;
    const scale = Math.hypot(dx, dz);
    x = scale < .12 ? 0 : dx / Math.max(1, scale);
    z = scale < .12 ? 0 : dz / Math.max(1, scale);
    thumb.style.transform = 'translate(' + (x * radius) + 'px,' + (z * radius) + 'px)';
    move();
  }
  const attacking = () => held.has('KeyJ') || attacks.size > 0;
  function perform(cmd: ActionCommand, touch: boolean, ms = 12) {
    const accepted = loop.command(cmd);
    if (accepted && touch) pulseWorldHaptic(ms);
    return accepted;
  }
  function strike(touch = false) {
    const s = loop.state;
    if (!stopped && !s.result && !s.player.cast && s.player.recovery <= 0 && s.player.stun <= 0 &&
        s.player.dodge <= 0 && !(active(s.player).cooldowns[0] > 0)) perform({ kind: 'skill', index: 0 }, touch, 8);
  }
  function release(id: number) {
    if (id === stickId) {
      stickId = undefined;
      thumb.style.transform = '';
      move();
      releasePointer(stick, id);
    }
    const node = attacks.get(id);
    if (node) {
      attacks.delete(id);
      releasePointer(node, id);
    }
    attack.toggleAttribute('data-held', attacking());
  }
  // A webview may silently drop capture. Reconcile before the next command
  // as well as on idle frames. Leave other fingers and keyboard input intact.
  function releaseMissing(reused?: number) {
    if (stickId != null && (stickId === reused || !ownsPointer(stick, stickId))) release(stickId);
    if (attacks.size) {
      for (const [id, node] of attacks) {
        if (id === reused || !ownsPointer(node, id)) release(id);
      }
    }
  }
  function stop() {
    if (stopped) return;
    stopped = true;
    held.clear();
    if (stickId != null) release(stickId);
    for (const id of attacks.keys()) release(id);
    move();
    attack.removeAttribute('data-held');
  }
  function open(page: Page) {
    if (stopped || loop.state.result) return;
    stop();
    pause(page);
  }
  function act(action: string, index = -1, touch = false) {
    const s = loop.state;
    if (stopped || s.result) return;
    const pet = active(s.player);
    switch (action) {
      case 'pause': return open('pause');
      case 'attack': return strike();
      case 'bag':
        if (sealed(s)) return hint('本场禁用药剂');
        if (s.itemCd > 0) return hint('药匣冷却中');
        if (itemBusy(s)) return hint('行动结束后可用药');
        return open('bag');
      case 'swap':
      case 'partner': {
        if (fixedTeam(s)) return hint('本场不可换人');
        const target = action === 'swap' ? nextPartner(s) : index;
        if (!(s.player.team[target]?.hp > 0)) return hint('没有可替换的伙伴');
        if (!perform({ kind: 'swap', index: target }, touch)) hint('暂时无法换人');
        break;
      }
      case 'skill': {
        const skill = pet.skills[index];
        if (!skill) return;
        if (pet.cooldowns[index] > 0) return hint(skill.name + '冷却中');
        if (pet.energy < (skill.cost ?? 0)) return hint('能量不足');
        if (!perform({ kind: 'skill', index }, touch)) hint('暂时无法施放');
        break;
      }
      case 'dodge':
        if (!perform({ kind: 'dodge' }, touch, 16)) hint(s.dodgeCd > 0 ? '闪避冷却中' : '暂时无法闪避');
    }
  }
  function keydown(e: KeyboardEvent) {
    if (!gameKey(e)) return;
    e.stopImmediatePropagation();
    if (e.code === 'Tab' || e.code === 'Enter') return;
    e.preventDefault();
    if (stopped || e.repeat || held.has(e.code) || loop.state.result) return;
    releaseMissing();
    held.add(e.code);
    if (e.code === 'KeyJ') {
      attack.toggleAttribute('data-held', true);
      strike();
    } else if (e.code === 'Escape' || e.key === 'Escape') act('pause');
    else if (e.code === 'Space') act('dodge');
    else if (e.code === 'KeyQ') act('swap');
    else if (e.code === 'KeyR') act('bag');
    else if (/^(Digit|Numpad)[1-7]$/.test(e.code)) act('skill', Number(e.code.slice(-1)));
    else move();
  }
  function keyup(e: KeyboardEvent) {
    if (gameKey(e)) e.stopImmediatePropagation();
    if (held.delete(e.code)) {
      attack.toggleAttribute('data-held', attacking());
      move();
    }
  }
  function pointerDown(e: PointerEvent) {
    if (stopped || loop.state.result) return;
    releaseMissing(e.pointerId);
    if (e.button === 2) { e.preventDefault(); act('dodge'); return; }
    if (e.button !== 0) return;
    const button = (e.target as Element).closest<HTMLElement>('[data-action]');
    const action = button?.dataset.action;
    if (!action && e.pointerType !== 'mouse') return;
    e.preventDefault();
    const id = e.pointerId;
    if (action === 'stick') {
      if (stickId != null || !capturePointer(stick, id)) return;
      stickId = id;
      const rect = stick.getBoundingClientRect();
      cx = rect.left + rect.width / 2;
      cy = rect.top + rect.height / 2;
      radius = rect.width * .32;
      steer(e);
    } else if (!action || action === 'attack') {
      const node = button ?? root;
      if (capturePointer(node, id)) attacks.set(id, node);
      attack.toggleAttribute('data-held', attacking());
      strike(e.pointerType === 'touch');
    } else act(action, Number(button?.dataset.index), e.pointerType === 'touch');
  }
  function pointerMove(e: PointerEvent) {
    if (stopped) return;
    // A second mouse button produces pointermove, not another pointerdown.
    if (e.pointerType === 'mouse' && e.button === 2 && (e.buttons & 2)) {
      releaseMissing();
      act('dodge');
    }
    const owner = e.pointerId === stickId ? stick : attacks.get(e.pointerId);
    if (!owner) return;
    if (!ownsPointer(owner, e.pointerId) || (!(e.buttons & 1) && e.pointerType === 'mouse')) release(e.pointerId);
    else if (e.pointerId === stickId) steer(e);
  }
  function end(e: PointerEvent) {
    const owner = e.pointerId === stickId ? stick : attacks.get(e.pointerId);
    if (!owner) return;
    // A delayed loss from a previous target can follow a valid recapture.
    if (e.type === 'lostpointercapture' && e.target !== owner && ownsPointer(owner, e.pointerId)) return;
    release(e.pointerId);
  }
  function click(e: MouseEvent) {
    // Enter, assistive devices and programmatic clicks have no pointerdown.
    if (e.detail || ('pointerType' in e && e.pointerType)) return;
    const button = (e.target as Element).closest<HTMLElement>('[data-action]');
    if (button?.dataset.action) act(button.dataset.action, Number(button.dataset.index));
  }
  const listeners = new AbortController();
  const options = { capture: true, signal: listeners.signal };
  root.addEventListener('pointerdown', pointerDown, options);
  root.addEventListener('click', click, options);
  window.addEventListener('pointermove', pointerMove, options);
  window.addEventListener('pointerup', end, options);
  window.addEventListener('pointercancel', end, options);
  window.addEventListener('lostpointercapture', end, options);
  window.addEventListener('keydown', keydown, options);
  window.addEventListener('keyup', keyup, options);
  const unwatch = watchPlayInput(() => open('pause'));
  return {
    tick() { releaseMissing(); if (attacking()) strike(); },
    dispose() { listeners.abort(); unwatch(); stop(); },
  };
}

// The loop owns time. Cache the readouts once per lineup and write only changed
// values. No React commit, geometry read, or simulation step in the frame path.
function bindReadouts(root: HTMLElement) {
  const nodes = new Map([...root.querySelectorAll<HTMLElement>('[data-read]')].map(n => [n.dataset.read!, n]));
  const values = new Map<string, string | number>();
  function text(id: string, value: string) {
    if (values.get(id) === value) return;
    const node = nodes.get(id);
    if (node) node.textContent = value;
    values.set(id, value);
  }
  function bar(id: string, amount: number, max: number) {
    const value = Math.round(Math.min(1, Math.max(0, amount / (max || 1))) * 1000);
    if (values.get(id) === value) return;
    const node = nodes.get(id);
    if (node) node.style.transform = 'scaleX(' + (value / 1000) + ')';
    values.set(id, value);
  }
  function cooldown(id: string, time: number, low = false) {
    const tenth = time > 0 ? Math.ceil(time * 10) : low ? -1 : 0;
    if (values.get(id) === tenth) return;
    const node = nodes.get(id);
    if (node) {
      node.textContent = tenth === -1 ? '蓄能' : tenth === 0 ? '' : (tenth / 10).toFixed(1);
      const button = node.parentElement as HTMLButtonElement;
      button.setAttribute('aria-disabled', String(Boolean(tenth || button.disabled)));
    }
    values.set(id, tenth);
  }
  function vitals(side: string, body: Body, time: number) {
    const pet = active(body);
    text(side + 'count', Math.ceil(pet.hp) + '/' + pet.max);
    bar(side + 'hp', pet.hp, pet.max);
    bar(side + 'ward', pet.shield, pet.max);
    const ailments = pet.afflictions.map(a => a.status === 'regen' ? '再生' : STATUS_LABELS[a.status]);
    if (body.stun > 0) ailments.unshift('破势');
    if (pet.shield > 0) ailments.unshift('盾 +' + Math.ceil(pet.shield));
    if (pet.boosts) ailments.push(boostLabel(pet, time));
    text(side + 'status', ailments.filter(Boolean).join(' · '));
  }
  const data = root.parentElement!.dataset;
  let lastRead = -1, lastTeam = -1, lastFoe = -1, lastTime = -1;
  return (s: ActionState) => {
    if (lastTime !== s.time) { lastTime = s.time; data.seconds = s.time.toFixed(2); }
    if (lastTeam !== s.player.active) {
      lastTeam = s.player.active;
      data.active = String(lastTeam);
      data.activeId = active(s.player).id;
    }
    if (lastFoe !== s.foe.active) {
      lastFoe = s.foe.active;
      data.target = String(lastFoe);
      data.targetId = active(s.foe).id;
    }
    const cast = s.foe.cast;
    if (cast) bar('warning', cast.elapsed, cast.move.windup);
    text('cast', cast ? cast.move.name + '  ' + seconds(Math.max(0, cast.move.windup - cast.elapsed)) + ' 秒' : '');
    const tenth = Math.floor(s.time * 10);
    if (tenth === lastRead) return;
    lastRead = tenth;
    const pet = active(s.player);
    vitals('player', s.player, s.time);
    vitals('foe', s.foe, s.time);
    bar('poise', s.foe.poise, s.foe.maxPoise);
    bar('energy', pet.energy, 100);
    text('charge', '能量 ' + Math.floor(pet.energy));
    text('time', clock(s.time));
    text('combo', s.combo > 1 ? s.combo + ' 连击' : '');
    text('perfect', s.perfect ? '完美闪避 ×' + s.perfect : '');
    cooldown('dodge', s.dodgeCd);
    cooldown('swap', s.swapCd);
    cooldown('bag', s.itemCd);
    for (let i = 1; i < pet.skills.length && i <= 7; i++) {
      cooldown('skill' + i, pet.cooldowns[i], pet.energy < (pet.skills[i].cost ?? 0));
    }
    for (let i = 0; i < s.player.team.length; i++) {
      const partner = s.player.team[i];
      if (i !== s.player.active) bar('partner' + i, partner.hp, partner.max);
    }
  };
}

function Crest({ pet }: { pet: Combatant }) {
  const fromRoster = pet.fighter && 'speciesId' in pet.fighter ? pet.fighter.speciesId : undefined;
  const id = pet.speciesId ?? pet.meta?.speciesId ?? (typeof fromRoster === 'string' ? fromRoster : pet.id);
  const companion = companionById(id);
  return <span className="ah-crest" aria-hidden="true">{expandedSpeciesById(id)
    ? <SpeciesPortrait speciesId={id}/> : companion ? <PartnerMark id={companion.id}/> : <b>{pet.name.slice(0, 1)}</b>}</span>;
}

function Vitals({ body, side }: { body: Body; side: 'player' | 'foe' }) {
  const pet = active(body);
  return <section className="ah-vitals" data-side={side} data-element={pet.element}
    aria-label={side === 'player' ? '出战伙伴' : '对手'}>
    <div><b>{pet.name}</b><span>{pet.element}</span><small data-read={side + 'count'}/></div>
    <span className="ah-track"><i data-read={side + 'hp'}/><i data-read={side + 'ward'}/></span>
    <span className="ah-track ah-track--minor"><i data-read={side === 'player' ? 'energy' : 'poise'}/></span>
    <div className="ah-effects"><small data-read={side === 'player' ? 'charge' : undefined}>
      {side === 'foe' ? '韧性' : null}</small><span data-read={side + 'status'}/></div>
    {side === 'foe' && <div className="ah-warning"><b data-read="cast"/><i data-read="warning"/></div>}
  </section>;
}

function Controls({ s }: { s: ActionState }) {
  const pet = active(s.player);
  const slots = pet.skills.slice(1, 8).map((skill, i) => <button key={i} type="button" data-action="skill"
    data-element={skill.element} data-index={i + 1} aria-keyshortcuts={String(i + 1)}
    data-long={skill.name.length > 4 || undefined}
    aria-label={skill.name + (skill.cost ? '，消耗 ' + skill.cost + ' 能量' : '')}
    title={skill.name + (skill.description ? ' · ' + skill.description : '')}>
    <Rune type={skill.shape}/><span>{skill.name}</span><kbd>{i + 1}</kbd><i data-read={'skill' + (i + 1)}/>
  </button>);
  return <>
    <div className="ah-top">
      <Vitals side="player" body={s.player}/>
      <button type="button" data-action="pause" aria-label="暂停战斗" aria-keyshortcuts="Escape" title="暂停 · Esc">
        <Rune type="pause"/><small data-read="time"/>
      </button>
      <Vitals side="foe" body={s.foe}/>
    </div>
    <div className="ah-team" aria-label="换上指定伙伴">
      {s.player.team.map((ally, i) => i === s.player.active ? null :
        <button key={i} type="button" data-action="partner" data-index={i} data-element={ally.element}
          title={ally.name} aria-label={'换上' + ally.name} disabled={!!fixedTeam(s) || ally.hp <= 0}>
          <Crest pet={ally}/><span className="ah-track"><i data-read={'partner' + i}/></span>
        </button>)}
    </div>
    <div className="ah-feats"><b data-read="combo"/><span data-read="perfect"/><em role="status"/></div>
    <div className="action-hud__stick" data-action="stick" aria-hidden="true"><i/><span>W A S D</span></div>
    <div className="ah-skills">
      <div className="ah-skill-row" role="group" aria-label="核心招式">{slots.slice(0, 3)}</div>
      {slots.length > 3 && <div className="ah-skill-row" role="group" aria-label="出战招式">{slots.slice(3)}</div>}
    </div>
    <div className="ah-hand">
      <button type="button" data-action="swap" aria-keyshortcuts="Q" disabled={!!fixedTeam(s) || nextPartner(s) === -1}>
        <Rune type="swap"/><span>{fixedTeam(s) ? '禁换' : '换人'}</span><kbd>Q</kbd><i data-read="swap"/>
      </button>
      <button type="button" data-action="bag" aria-keyshortcuts="R" disabled={!!sealed(s)}>
        <Rune type="bag"/><span>{sealed(s) ? '禁药' : '药匣'}</span><kbd>R</kbd><i data-read="bag"/>
      </button>
      <button type="button" data-action="dodge" aria-keyshortcuts="Space" title="闪避 · 空格或鼠标右键">
        <Rune type="dodge"/><span>闪避</span><kbd>空格</kbd><i data-read="dodge"/>
      </button>
      <button type="button" data-action="attack" aria-label="普攻，按住连击" aria-keyshortcuts="J" title="按住连击 · J 或鼠标左键">
        <Rune type="attack"/><span>普攻</span><kbd>J</kbd>
      </button>
    </div>
  </>;
}

function Arena({ loop, pause, finish }: { loop: ActionLoop; pause: (page: Page) => void; finish: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  const hooks = useRef({ pause, finish });
  hooks.current = { pause, finish };
  const paint = useRef<(s: ActionState) => void>();
  const [, refresh] = useState(0);
  useLayoutEffect(() => {
    paint.current = bindReadouts(root.current!);
    paint.current(loop.state);
  });
  useLayoutEffect(() => {
    const node = root.current!;
    node.focus({ preventScroll: true });
    const message = node.querySelector<HTMLElement>('[role=status]')!;
    let until = -1;
    function hint(text: string) {
      message.textContent = text;
      until = loop.state.time + 1.1;
    }
    const input = bindCombat(node, loop, page => hooks.current.pause(page), hint);
    let previousNotice='';
    let player = loop.state.player.active, foe = loop.state.foe.active, perfect = loop.state.perfect;
    let frame = 0;
    function draw() {
      const s = loop.state;
      if (s.result) { input.dispose(); hooks.current.finish(); return; }
      input.tick();
      if (player !== s.player.active || foe !== s.foe.active) {
        player = s.player.active;
        foe = s.foe.active;
        refresh(n => n + 1);
      } else paint.current?.(s);
      const notice=loop.message??'';
      if(notice!==previousNotice){
        if(notice)hint(notice);
        else if(message.textContent===previousNotice){ message.textContent=''; until=-1; }
        previousNotice=notice;
      }
      if (perfect < s.perfect) { perfect = s.perfect; hint('完美闪避'); pulseWorldHaptic(24); }
      if (until >= 0 && s.time >= until) { message.textContent = ''; until = -1; }
      frame = requestAnimationFrame(draw);
    }
    frame = requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(frame); input.dispose(); };
  }, [loop]);
  return <div className="ah-arena" ref={root} tabIndex={-1} data-extended={active(loop.state.player).skills.length > 6 || undefined}>
    <Controls s={loop.state}/>
  </div>;
}

function MedicineCase({ loop, back, resume }: { loop: ActionLoop; back: () => void; resume: () => void }) {
  const { inventory } = useGameState();
  const s = loop.state, pet = active(s.player);
  const available = remedies.filter(item => countItem(inventory, item.id) > 0);
  const [choice, choose] = useState(() => (available.find(item =>
    resolveMedicine(pet, s.time, medicineChoice(pet, item.id, inventory)).ok) ?? available[0])?.id);
  const [error, setError] = useState('');
  const selected = available.find(item => item.id === choice) ?? available[0];
  const preview = selected && resolveMedicine(pet, s.time, medicineChoice(pet, selected.id, inventory));
  function apply() {
    const now = loop.state;
    if (now.result || sealed(now) || itemBusy(now) || now.itemCd > 0 || !selected || !preview?.ok) return;
    // The live loop alone commits stock. An external save or a failed use can
    // invalidate an otherwise valid preview while the case is open.
    const item = medicineChoice(pet, selected.id, getGameSnapshot().inventory);
    if (item.stock && loop.command({ kind: 'item', item })) { pulseWorldHaptic(); resume(); }
    else setError('未使用药剂，请检查库存和伙伴状态。');
  }
  return <>
    <div className="ah-scroll ah-case">
      <div className="ah-list" aria-label="可用库存">
        {available.map(item => <button type="button" key={item.id} data-item={item.id}
          aria-pressed={selected?.id === item.id} onClick={() => { choose(item.id); setError(''); }}>
          {item.name}<small>×{countItem(inventory, item.id)}</small>
        </button>)}
        {!available.length && <p>药匣已空</p>}
      </div>
      <div className="ah-detail" aria-live="polite">
        <b>{pet.name} · {Math.ceil(pet.hp)}/{pet.max}</b>
        {selected && <p>{selected.effect.kind === 'boost' ? selected.name : selected.desc}</p>}
        <strong>{error || (preview?.ok ? preview.text : preview?.reason)}</strong>
      </div>
    </div>
    <footer>
      <button type="button" data-action="back" onClick={back}>返回</button>
      <button type="button" data-action="use" disabled={!preview?.ok || !!sealed(s) || itemBusy(s) || s.itemCd > 0} onClick={apply}>
        使用并继续
      </button>
    </footer>
  </>;
}

function PauseNotes({ s }: { s: ActionState }) {
  const pet = active(s.player);
  return <div className="ah-scroll ah-notes" tabIndex={0}>
    <p>摇杆或 WASD 移动，按住普攻、J 或鼠标左键连击。对手蓄力时，看准落点用空格或右键闪避。</p>
    <p>点招式或按数字键 1–{Math.min(7,pet.skills.length - 1)} 施放。点头像指定换人，Q 轮换伙伴，R 打开药匣。按 Esc 返回。</p>
    {s.match.rule && <p><b>{s.match.rule.label}</b>　{s.match.rule.desc}</p>}
    <h3>{pet.name} · 能量 {Math.floor(pet.energy)}</h3>
    {pet.skills.slice(1, 8).map((skill, i) => <div key={i}>
      <Rune type={skill.shape}/>
      <p><b>{i + 1}　{skill.name}</b>　冷却 {skill.cd} 秒{skill.cost ? '　能量 ' + skill.cost : ''}
        {skill.description && <small>{skill.description}</small>}</p>
    </div>)}
  </div>;
}

export function ActionHud({ loop, paused, onPause, onFinish }: HudProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const hand = useWorldPreferences(p => p.battleHand);
  const scale = useWorldPreferences(p => p.buttonScale);
  const contrast = useWorldPreferences(p => p.battleContrast);
  const [page, setPage] = useState<Page>('pause');
  const [direct, setDirect] = useState(false);
  const [, refresh] = useState(0);
  const settled = useRef(false);
  const s = loop.state;
  const view = s.result ?? (paused ? page : 'battle');
  function resume() {
    setPage('pause');
    setDirect(false);
    onPause(false);
  }
  function back() {
    if (s.result) return;
    if (view === 'battle') { setPage('pause'); onPause(true); }
    else if (view === 'pause' || (view === 'bag' && direct)) resume();
    else setPage('pause');
  }
  const goBack = useRef(back);
  goBack.current = back;
  useLayoutEffect(() => {
    const node = dialog.current!;
    settled.current = false;
    node.showModal();
    return () => node.close();
  }, [loop]);
  useLayoutEffect(() => {
    if (view === 'battle') return;
    const node = dialog.current!;
    node.querySelector<HTMLElement>('.ah-card')?.focus({ preventScroll: true });
    const block = (e: KeyboardEvent) => {
      if (!gameKey(e)) return;
      e.stopImmediatePropagation();
      if (e.type === 'keydown' && (e.key === 'Escape' || (view === 'bag' && e.code === 'KeyR'))) {
        e.preventDefault();
        if (!e.repeat) goBack.current();
      }
    };
    window.addEventListener('keydown', block, true);
    window.addEventListener('keyup', block, true);
    return () => {
      window.removeEventListener('keydown', block, true);
      window.removeEventListener('keyup', block, true);
    };
  }, [view, loop]);
  function flee() {
    if (!loop.state.result) loop.command({ kind: 'flee' });
    if (loop.state.result) refresh(n => n + 1);
    else resume();
  }
  function finish() {
    if (!settled.current && loop.state.result) { settled.current = true; onFinish(); }
  }
  const titles = { won: '战斗胜利', lost: '伙伴力竭', fled: '已撤离', pause: '战斗暂停', bag: '随身药匣', leave: '撤离战斗？' };
  return <dialog className="action-hud" ref={dialog} data-view={view} aria-label={s.match.title}
    data-hand={hand} data-scale={scale} data-contrast={contrast ? 'high' : 'normal'}
    data-mode={s.match.mode} data-status={s.result ?? (paused ? 'paused' : 'live')} data-seconds={s.time.toFixed(2)}
    data-active={s.player.active} data-active-id={active(s.player).id} data-target={s.foe.active} data-target-id={active(s.foe).id}
    onCancel={e => { e.preventDefault(); back(); }}
    onContextMenu={e => { if (view === 'battle') e.preventDefault(); }}>
    {view === 'battle' ? <Arena loop={loop} finish={() => refresh(n => n + 1)}
      pause={p => { setPage(p); setDirect(p === 'bag'); onPause(true); }}/> :
      <div className="ah-veil">
        <section key={view} className="ah-card" tabIndex={-1} aria-label={titles[view]}>
          <header><Rune type="star"/><h2>{titles[view]}</h2><span>{s.match.title}</span></header>
          {view === 'bag' ? <MedicineCase loop={loop} back={back} resume={resume}/> :
            view === 'pause' ? <>
              <PauseNotes s={s}/>
              <footer>
                <button type="button" data-action="flee" onClick={() => setPage('leave')}>撤离</button>
                <button type="button" data-action="bag" disabled={!!sealed(s) || itemBusy(s) || s.itemCd > 0}
                  onClick={() => { setDirect(false); setPage('bag'); }}>{sealed(s) ? '禁药' : '药匣'}</button>
                <button type="button" data-action="resume" onClick={resume}>继续战斗</button>
              </footer>
            </> : view === 'leave' ? <>
              <p className="ah-scroll">现在撤离将结束本场战斗，已使用的药剂不会返还。</p>
              <footer>
                <button type="button" data-action="confirm-flee" onClick={flee}>确认撤离</button>
                <button type="button" data-action="back" onClick={back}>返回</button>
              </footer>
            </> : <>
              <div className="ah-scroll ah-record" role="status">
                <p>用时<b>{clock(s.time)}</b></p>
                <p>伤害<b>{Math.round(s.damage)}</b></p>
                <p>最高连击<b>{s.bestCombo}</b></p>
                <p>完美闪避<b>{s.perfect}</b></p>
              </div>
              <footer><button type="button" data-action="finish" onClick={finish}>
                {view === 'won' ? '结算奖励' : '结束战斗'}
              </button></footer>
            </>}
        </section>
      </div>}
  </dialog>;
}
