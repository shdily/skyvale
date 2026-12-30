import { useLayoutEffect, useRef, useState } from 'react';
import { getGameSnapshot, useGameState } from '@/app/gameState';
import { countItem, ITEM_LIST, STATUS_LABELS } from '../state/items';
import { boostLabel, medicineChoice, resolveMedicine } from '../combat/battleItems';
import { DODGE_CD } from '../combat/actionTypes';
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
const directions = ['正前方','右前方','右侧','右后方','身后','左后方','左侧','左前方'];

// Enamel silhouettes and fine inlaid edges stay readable on the small controls.
const cuts = {
  attack: ['M3 26 8 20l4 4-6 5H3zM9 19 26 3l4-1-1 5-15 16zM4 15l4-1 10 10-1 4z', 'M12 19 27 5M3 11l5-5M1 16l4-4M20 22l3 2 5-7'],
  dodge: ['M3 23 13 15 4 9l13 2 7 5-10 8zM19 7l8 2 4 7-8 7-5 1 8-8z', 'M3 6h10l7 3M1 14h7M2 18h4M8 27l8-1'],
  swap: ['M2 14A14 14 0 0 1 25 6l3-3 1 10-10-1 3-3A10 10 0 0 0 2 14M30 18a14 14 0 0 1-23 8l-3 3-1-10 10 1-3 3a10 10 0 0 0 20-5', 'M13 16l3-3 3 3-3 3z'],
  bag: ['M10 3h12v4H10zM6 19q4-4 10-1t10-1a10 10 0 1 1-20 2z', 'M12 9v2a10 10 0 1 0 8 0V9M10 21l3 3M16 11v2M27 5v6m-3-3h6'],
  pause: ['M7 5h6v22H7zM19 5h6v22h-6z', 'M9 7v14M21 7v14'],
  lock: ['M16 9l6 7-6 7-6-7z', 'M13 5H6v7m13-7h7v7M6 20v7h7m13-7v7h-7M16 2v4M16 26v4'],
  bolt: ['M18 1 4 19h10l-3 12 17-19H17l5-11z', 'M5 11l6-7M21 26l6-7M14 16h5'],
  arc: ['M2 29Q5 6 30 3L19 11l6 1Q10 17 2 29z', 'M11 25l5-5 12-5M4 15Q9 5 16 4'],
  line: ['M3 29 15 10l-5-1 20-7-7 20-1-6Z', 'M3 20l7-7M13 29l6-7M23 9l-7 7'],
  disk: ['M16 1l4 11 10 4-10 4-4 11-4-11-10-4 10-4z', 'M5 10l5-5m12 0 5 5M5 22l5 5m12 0 5-5M14 16l2-3 2 3-2 3z'],
  dash: ['M2 10h13l-4-7 19 13-19 13 4-7H2l8-6z', 'M3 16h13M6 6h3M6 26h3'],
  guard: ['M16 2 3 7l2 13 11 10 11-10 2-13z', 'M7 10l9-4 9 4-2 8-7 7-7-7zM12 14l4 5 5-8'],
  heal: ['M12 3h8v9h9v8h-9v9h-8v-9H3v-8h9z', 'M5 7h3m-1-2v4m17 16h4m-2-2v4M15 7v9H7'],
  star: ['M16 1 19 12 31 16 19 20 16 31 13 20 1 16 13 12Z', 'M5 5l3 3m16 16 3 3M27 5l-3 3M5 27l3-3'],
};
function Rune({ type }: { type: keyof typeof cuts }) {
  const [body, edge] = cuts[type];
  return <svg viewBox="0 0 32 32" aria-hidden="true" focusable="false" strokeLinejoin="round">
    <path d={body} fill="currentColor"/>
    <path d={edge} fill="none" stroke="var(--etch,currentColor)" strokeWidth="1.8" strokeLinecap="round"/>
  </svg>;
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
  const turning = new Set<string>();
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
    if (!Number.isFinite(dx + dz)) return;
    const scale = Math.hypot(dx, dz);
    const nx = scale < .12 ? 0 : dx / Math.max(1, scale);
    const nz = scale < .12 ? 0 : dz / Math.max(1, scale);
    if (nx === x && nz === z && lastX === x && lastZ === z) return;
    x = nx;
    z = nz;
    thumb.style.transform = 'translate(' + (x * radius) + 'px,' + (z * radius) + 'px)';
    move();
  }
  // A blank-space mouse press is a tap, a sustained attack, or a camera
  // drag. Decide once per contact, before sending an irreversible attack.
  let pan: { id: number; x: number; y: number; since: number; mouse: boolean;
    mode: 'pending' | 'drag' | 'attack' } | undefined;
  // The camera consumes CSS pixels just like exploration. Only touch and pen
  // share the touch sensitivity and the optional inverted vertical axis.
  function look(dx: number, dy: number, touch: boolean) {
    const prefs = useWorldPreferences.getState();
    const gain = touch ? prefs.touchSensitivity : prefs.sensitivity;
    loop.look?.(dx * gain, dy * gain * (touch && prefs.invertY ? -1 : 1));
  }
  function panMove(e: PointerEvent) {
    if (!pan || pan.mode === 'attack' || loop.state.result) return;
    const dx = e.clientX - pan.x, dy = e.clientY - pan.y;
    if (!Number.isFinite(dx + dy) || !(dx || dy)) return;
    if (pan.mode === 'pending' && Math.hypot(dx, dy) < (pan.mouse ? 3 : 4)) return;
    pan.mode = 'drag';
    pan.x = e.clientX;
    pan.y = e.clientY;
    look(dx, dy, !pan.mouse);
  }
  let lastTurn = 0;
  function turn(distance: number) {
    const dx = Number(turning.has('ArrowRight')) - Number(turning.has('ArrowLeft'));
    const dy = Number(turning.has('ArrowDown')) - Number(turning.has('ArrowUp'));
    if (dx || dy) look(dx * distance, dy * distance, false);
  }
  const ownerOf = (id: number) => id === stickId ? stick : id === pan?.id ? root : attacks.get(id);
  const attacking = () => held.has('KeyJ') || attacks.size > 0 || pan?.mode === 'attack';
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
    if (id === pan?.id) {
      pan = undefined;
      releasePointer(root, id);
    }
    if (id === stickId) {
      stickId = undefined;
      x = z = 0;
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
    if (pan && (pan.id === reused || !ownsPointer(root, pan.id))) release(pan.id);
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
    turning.clear();
    if (pan) release(pan.id);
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
      case 'lock':
        if (!loop.toggleLock) return;
        loop.toggleLock();
        if (touch) pulseWorldHaptic(8);
        return hint(loop.locked === false ? '自由瞄准 · 拖动画面调整方向' : '已锁定目标');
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
    if (e.code === 'Tab' || e.code === 'Enter' || (e.code === 'Space' && (e.target as Element)?.tagName === 'BUTTON')) return;
    e.preventDefault();
    if (stopped || e.repeat || held.has(e.code) || turning.has(e.code) || loop.state.result) return;
    releaseMissing();
    if (e.shiftKey && e.code.startsWith('Arrow') && loop.look) {
      turning.add(e.code);
      lastTurn = loop.state.time;
      turn(8);
      return;
    }
    held.add(e.code);
    if (e.code === 'KeyJ') {
      attack.toggleAttribute('data-held', true);
      strike();
    } else if (e.code === 'Escape' || e.key === 'Escape') act('pause');
    else if (e.code === 'Space') act('dodge');
    else if (e.code === 'KeyQ') act('swap');
    else if (e.code === 'KeyR') act('bag');
    else if (e.code === 'KeyF') act('lock');
    else if (/^(Digit|Numpad)[1-7]$/.test(e.code)) act('skill', Number(e.code.slice(-1)));
    else move();
  }
  function keyup(e: KeyboardEvent) {
    if (gameKey(e)) e.stopImmediatePropagation();
    turning.delete(e.code);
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
    const button = (e.target as Element).closest<HTMLButtonElement>('[data-action]');
    if (button?.disabled) return;
    const action = button?.dataset.action;
    if (!action && !loop.look && e.pointerType !== 'mouse') return;
    e.preventDefault();
    const id = e.pointerId;
    if (!action && loop.look) {
      if (pan || !capturePointer(root, id)) return;
      pan = { id, x: e.clientX, y: e.clientY, since: loop.state.time, mouse: e.pointerType === 'mouse', mode: 'pending' };
    } else if (action === 'stick') {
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
      if (pan?.id === e.pointerId && pan.mode === 'pending') release(e.pointerId);
      act('dodge');
    }
    const owner = ownerOf(e.pointerId);
    if (!owner) return;
    if (!ownsPointer(owner, e.pointerId) || (!(e.buttons & 1) && e.pointerType === 'mouse')) release(e.pointerId);
    else if (e.pointerId === stickId) steer(e);
    else if (e.pointerId === pan?.id) panMove(e);
  }
  function end(e: PointerEvent) {
    const owner = ownerOf(e.pointerId);
    if (!owner) return;
    // A delayed loss from a previous target can follow a valid recapture.
    if (e.type === 'lostpointercapture' && ownsPointer(owner, e.pointerId)) return;
    if (e.type === 'pointerup' && e.pointerId === pan?.id && ownsPointer(owner, e.pointerId)) {
      panMove(e);
      if (pan?.mouse && pan.mode === 'pending' && e.button === 0) strike();
    }
    release(e.pointerId);
  }
  function click(e: MouseEvent) {
    // Enter, assistive devices and programmatic clicks have no pointerdown.
    if (e.detail || ('pointerType' in e && e.pointerType)) return;
    const button = (e.target as Element).closest<HTMLButtonElement>('[data-action]');
    if (button?.dataset.action && !button.disabled) act(button.dataset.action, Number(button.dataset.index));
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
    tick() {
      if (stopped || loop.state.result) return;
      releaseMissing();
      if (turning.size && loop.state.time > lastTurn) {
        turn(Math.min(.05, loop.state.time - lastTurn) * 540);
        lastTurn = loop.state.time;
      }
      if (pan?.mouse && pan.mode === 'pending' && loop.state.time - pan.since >= .12) {
        pan.mode = 'attack';
        attack.toggleAttribute('data-held', true);
      }
      if (attacking()) strike();
    },
    dispose() { listeners.abort(); unwatch(); stop(); },
  };
}

// The loop owns time. Cache the readouts once per lineup and write only changed
// values. No React commit, geometry read, or simulation step in the frame path.
function bindReadouts(root: HTMLElement, loop?: ActionLoop) {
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
    if (node) {
      node.style.transform = 'scaleX(' + (value / 1000) + ')';
      if (id === 'poise' || id === 'energy') {
        node.parentElement?.setAttribute('aria-valuenow', String(Math.round(value / 10)));
      }
    }
    values.set(id, value);
  }
  function cooldown(id: string, time: number, total: number, low = false) {
    const tenth = time > 0 ? Math.ceil(time * 10) : low ? -1 : 0;
    if (values.get(id) === tenth) return;
    const node = nodes.get(id);
    if (node) {
      node.textContent = tenth === -1 ? '蓄能' : tenth === 0 ? '' : (tenth / 10).toFixed(1);
      const button = node.parentElement as HTMLButtonElement;
      button.style.setProperty('--remaining', Math.round(Math.min(1, time / (total || 1)) * 360) + 'deg');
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
  function aim() {
    if (!loop?.toggleLock) return;
    const locked = loop.locked ?? true;
    if (values.get('locked') !== +locked) {
      values.set('locked', +locked);
      root.dataset.locked = String(locked);
      const button = nodes.get('lock')?.parentElement;
      button?.setAttribute('aria-pressed', String(locked));
      text('lock', locked ? '锁定' : '自由');
    }
    // Positive is clockwise from the camera forward vector. Quantize small
    // changes so idle camera damping does not write sub-pixel updates forever.
    const angle = Math.round((loop.bearing ?? 0) * 180 / Math.PI);
    if (!Number.isFinite(angle) || values.get('angle') === angle) return;
    values.set('angle', angle);
    const needle = nodes.get('bearing');
    if (needle) {
      needle.style.transform = 'rotate(' + angle + 'deg)';
      needle.toggleAttribute('data-away', Math.abs(angle) >= 15);
    }
    const sector = (Math.round(angle / 45) % 8 + 8) % 8;
    text('direction', '对手在' + directions[sector]);
  }
  const data = root.parentElement!.dataset;
  let lastRead = -1, lastTeam = -1, lastFoe = -1, lastTime = -1;
  return (s: ActionState) => {
    aim();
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
    text('alert', cast ? '对手正在施放' + cast.move.name : '');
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
    cooldown('dodge', s.dodgeCd, DODGE_CD);
    cooldown('swap', s.swapCd, 2);
    cooldown('bag', s.itemCd, 4);
    for (let i = 1; i < pet.skills.length && i <= 7; i++) {
      cooldown('skill' + i, pet.cooldowns[i], pet.skills[i].cd, pet.energy < (pet.skills[i].cost ?? 0));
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
    {side === 'player' && <Crest pet={pet}/>}
    <span className="ah-track"><i data-read={side + 'hp'}/><i data-read={side + 'ward'}/></span>
    <span className="ah-track ah-track--minor" role="meter" aria-label={side === 'player' ? '能量' : '韧性'}
      aria-valuemin={0} aria-valuemax={100}>
      <i data-read={side === 'player' ? 'energy' : 'poise'}/>
    </span>
    <div className="ah-effects"><small data-read={side === 'player' ? 'charge' : undefined}>
      {side === 'foe' ? '韧性' : null}</small><span data-read={side + 'status'}/></div>
    {side === 'foe' && <>
      <div className="ah-warning"><b data-read="cast"/><i data-read="warning"/></div>
      <span className="ah-sr" role="status" data-read="alert"/>
    </>}
  </section>;
}

function Controls({ s, canAim = false }: { s: ActionState; canAim?: boolean }) {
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
      <Vitals side="foe" body={s.foe}/>
      <div className="ah-tools">
        {canAim && <button type="button" data-action="lock" aria-label="锁定目标" aria-keyshortcuts="F"
          aria-describedby="action-bearing"
          title="切换锁定与自由瞄准 · F">
          <Rune type="lock"/><small data-read="lock"/><kbd>F</kbd>
          <span className="ah-sr" id="action-bearing" data-read="direction"/>
        </button>}
        <button type="button" data-action="pause" aria-label="暂停战斗" aria-keyshortcuts="Escape" title="暂停 · Esc">
          <Rune type="pause"/><small data-read="time"/>
        </button>
      </div>
    </div>
    {canAim && <div className="ah-sight" aria-hidden="true"><i data-read="bearing"/></div>}
    <div className="ah-team" role="group" aria-label="换上指定伙伴">
      {s.player.team.map((ally, i) => i === s.player.active ? null :
        <button key={i} type="button" data-action="partner" data-index={i} data-element={ally.element}
          title={ally.name} aria-label={'换上' + ally.name} disabled={!!fixedTeam(s) || ally.hp <= 0}>
          <Crest pet={ally}/><span className="ah-track"><i data-read={'partner' + i}/></span>
        </button>)}
    </div>
    <div className="ah-feats"><b data-read="combo"/><span data-read="perfect"/><em role="status" aria-atomic="true"/></div>
    <div className="action-hud__stick" data-action="stick" aria-hidden="true"><i/><span>W A S D</span></div>
    <div className="ah-skills">
      <div className="ah-skill-row" role="group" aria-label="核心招式">{slots.slice(0, 3)}</div>
      {slots.length > 3 && <div className="ah-skill-row" role="group" aria-label="出战招式">{slots.slice(3)}</div>}
    </div>
    <div className="ah-hand" role="group" aria-label="战斗操作">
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
    paint.current = bindReadouts(root.current!, loop);
    paint.current(loop.state);
  });
  useLayoutEffect(() => {
    const node = root.current!;
    node.focus({ preventScroll: true });
    const message = node.querySelector<HTMLElement>('.ah-feats [role=status]')!;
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
  return <div className="ah-arena" ref={root} tabIndex={-1}
    data-extended={active(loop.state.player).skills.length > 6 || undefined}>
    <Controls s={loop.state} canAim={!!loop.toggleLock}/>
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

function PauseNotes({ s, canAim }: { s: ActionState; canAim: boolean }) {
  const pet = active(s.player);
  return <div className="ah-scroll ah-notes" tabIndex={0}>
    <p>摇杆或 WASD 移动，按住普攻、J 或鼠标左键连击。对手蓄力时，看准落点用空格或右键闪避。</p>
    {canAim && <p>拖动空白处或按住 Shift 加方向键转动镜头。点顶部准星或按 F 切换锁定和自由瞄准。金色箭头指向对手。</p>}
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
    node.querySelector<HTMLElement>('.ah-arena,.ah-card')?.focus({ preventScroll: true });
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
              <PauseNotes s={s} canAim={!!loop.toggleLock}/>
              <footer>
                <button type="button" data-action="flee" onClick={() => setPage('leave')}>撤离</button>
                <button type="button" data-action="bag" disabled={!!sealed(s) || itemBusy(s) || s.itemCd > 0}
                  onClick={() => { setDirect(false); setPage('bag'); }}>{sealed(s) ? '禁药' : '药匣'}</button>
                <button type="button" data-action="resume" onClick={resume}>继续战斗</button>
              </footer>
            </> : view === 'leave' ? <>
              <p className="ah-scroll">{s.match.mode === 'pvp'
                ? '现在撤离将计为败北，影响本场排位积分。' : '现在撤离将结束本场战斗，已使用的药剂不会返还。'}</p>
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
