import { useState, type CSSProperties } from 'react';
import { Dialog } from '@/ui/components';
import { toast } from '@/app/toast';
import type { GameSnapshot } from '@/app/gameState';
import { FIRST_EGGS, trailLength } from '../rpg/fieldTrail';
import { checkBreeding, petLabel, petStatsOf, type PetInstance } from '../rpg/petBreeding';
import { EGG_STEPS, MIN_BREED_LEVEL, expandedSpeciesById, natureById, speciesChain } from '../rpg/petStats';
import { RARITY_LABELS } from '../rpg/petIV';
import { FIELD_REGIONS, TIME_SLOT_LABELS, speciesRegion, timeSlotAt, type TimeSlotId,
  availableForTrail, availableIn, fieldAffinity, habitatHint, requiresWater, WILD_WEATHER_LABELS, wildSky } from '../rpg/wildEncounter';
import type { WeatherPreset } from '../render/look';
import {
  ROSTER_BOX_CAP, ROSTER_PARTY_MAX, arrangeRosterParty, chooseFirstEgg, fieldParty, rosterBoxCount,
  hatchRosterEgg, pairRosterPets, releaseRosterPet, setFieldTrail, type RosterSave,
} from '../state/rosterState';
import { SpeciesPortrait } from './SpeciesPortrait';
import { MenuIcon } from './VoyageIcon';
import './field-camp.css';

export type CampPage = 'tracks' | 'nest' | 'team';
interface Props {
  time?: TimeSlotId;
  weather?: WeatherPreset;
  initialPage?: CampPage;
  game: GameSnapshot;
  roster: RosterSave;
  onMeet: () => void;
  onClose: () => void;
}
const icons = { tracks: 'explore', nest: 'camp', team: 'duel' } as const;
const pages = { tracks: '野外寻迹', nest: '灵脉共育', team: '出战编队' };
const nameOf = (id: string) => expandedSpeciesById(id)?.name ?? '伙伴';
const families: Record<string, string> = { avian: '飞羽', beast: '走兽', spirit: '精灵', water: '水生', golem: '岩灵' };
const mark = (id: string) => {
  const pet = expandedSpeciesById(id)!;
  return <i className="field-camp__mark" style={{ '--tone': pet.accent } as CSSProperties}>
    <SpeciesPortrait speciesId={id} />
  </i>;
};

export function FieldCamp({ initialPage, game, roster, time, weather, onMeet, onClose }: Props) {
  const { egg } = roster.daycare;
  const [page, show] = useState<CampPage>(initialPage ?? (egg && egg.progress >= egg.requiredSteps ? 'nest' : 'tracks'));
  return <Dialog open wide bodyScroll title="巡野营地" onClose={onClose}
    eyebrow={'仓库 ' + rosterBoxCount(roster) + ' / ' + ROSTER_BOX_CAP +
      (roster.previewInstances?.length ? '　·　试玩 ' + roster.previewInstances.length : '') + '　·　已孵化 ' + roster.daycare.totalHatched}>
    <div className="field-camp">
      <nav aria-label="巡野营地功能">
        {(Object.keys(pages) as CampPage[]).map(id => <button key={id} type="button" aria-pressed={page === id}
          onClick={() => show(id)}><MenuIcon name={icons[id]}/>{pages[id]}
          {id === 'nest' && egg && egg.progress >= egg.requiredSteps && ' · 可孵化'}
        </button>)}
      </nav>
      {page === 'tracks' && <Tracks game={game} roster={roster} time={time} weather={weather} onMeet={onMeet} onClose={onClose}/>}
      {page === 'nest' && <Nest roster={roster} onClose={onClose} team={() => show('team')}/>}
      {page === 'team' && <Team roster={roster} search={() => show('tracks')}/>}
    </div>
  </Dialog>;
}

/** A small painted trail badge. The same silhouette is shared with the field record. */
function TrailArt({ egg = false }: { egg?: boolean }) {
  return <svg className="field-camp__art" viewBox="0 0 236 108" aria-hidden="true">
    <rect width="236" height="108" fill="#9fe9fe"/>
    <path fill="#62ccfa" d="M0 0H236V42Q89 10 0 52Z"/>
    <circle cx="162" cy="37" r="24" fill="#fff393"/>
    <path fill="#ffffff" d="M0 29q32-9 41-5t58 3l-39 4-60 1M114 24l66-7 56 4v3l-57-1Z"/>
    <path fill="#40abae" d="M0 62 52 23 87 54 115 31 151 61 197 27 236 50V108H0Z"/>
    <path fill="#dffffa" d="M32 38 52 23 70 39 52 31 46 37 46 33ZM93 49l22-18 16 14-17-7-9 8 2-5Z"/>
    <path fill="#72d585" d="M0 40Q90 91 236 43V108H0Z"/>
    <path fill="#169978" d="m5 85 16-25h-8l10-16h-5l10-18 10 18h-5l10 16h-8l17 25 54-10 74 5 22-27h-8l11-21 14 21h-8l25 28v27H0Z"/>
    <path fill="#a9e45c" d="M0 108V88Q63 71 139 80T236 83V108"/>
    <path fill="#ffe28f" d="M19 108 71 88l79-4 69 16-69-6-44 14Z"/>
    {egg ? <>
      <path fill="#ffdea1" stroke="#793d35" strokeWidth="2" d="M86 66C86 45 104 20 119 20S151 46 151 66C151 98 86 98 86 66Z"/>
      <path fill="#249383" d="m88 55 14-9 17 12 20-15 10 10 2 13-12-10-20 14-17-13-16 11Z"/>
      <path fill="#fff5d9" d="m109 39 6-11 5 10-6 8Z"/>
      <path fill="none" stroke="#9f6038" strokeWidth="6" strokeLinecap="round" d="M73 77q45 25 88 1M83 78l25 15m46-17-33 17"/>
    </> : <>
      <path fill="#ff743e" d="m60 85 45-46 42 4 30 41Z"/>
      <path fill="#ffcf49" d="m60 85 45-46 29 48Z"/>
      <path fill="#573a37" d="m86 86 17-34 11 35Z"/>
      <path stroke="#ffc675" strokeWidth="2" d="M105 39V16m0 24L50 87m95-43 38 42"/>
      <path fill="#ff5249" d="m106 18 21 5-21 7Z"/>
    </>}
    <path fill="#ffffff" d="m30 82 3 5 4-3-2 7-5-1zm146 13 4-6 3 7-5 3zm22-6 5-4-1 6-6 1z"/>
  </svg>;
}

// The expedition picker has its own six-region table. Tracking follows the
// full field catalogue, including the native creatures of the three frontiers.
const trailRegions = [...FIELD_REGIONS].sort((a,b) => a.requiredLevel - b.requiredLevel);
// Bearings are relative to the same landmark, not the current camera. Each
// leads to an actual clearing in that region, never to a reserved individual.
const trailBearings: Record<string, string> = {
  'qinglan-meadow': '西南 · 落日浅洲',
  'secret-forest': '北 · 雾林深处',
  'crescent-shoal': '西 · 月贝湾东',
  'ruins-desert': '东南 · 砾金沙坡',
  frostfield: '北 · 霜原雪谷',
  'moss-ravine': '东北 · 苔谷林缘',
  'ember-cavern': '东 · 流火山口',
  'wind-spires': '东 · 王城风廊',
  'deep-tide': '东南 · 镜湖下滩',
};

function Tracks({ game, roster, onMeet, onClose, time, weather }: Props) {
  const { trail } = roster;
  const [area, setArea] = useState(() => (trail && speciesRegion(trail.speciesId)) || trailRegions[0].id);
  const [abandon, setAbandon] = useState(false);
  const region = trailRegions.find(r => r.id === area) ?? trailRegions[0];
  const affinity = fieldAffinity(region.id);
  const preference = [affinity?.time && TIME_SLOT_LABELS[affinity.time],
    affinity?.weather && WILD_WEATHER_LABELS[affinity.weather]].filter(Boolean).join('或');
  const now = time ?? timeSlotAt(new Date());
  const sky = weather && wildSky(now,weather);
  const length = trail ? trailLength(trail.speciesId) : 0;
  const full = rosterBoxCount(roster) >= ROSTER_BOX_CAP;
  const novice = !trail && game.level <= 3;
  const choices = region.slots.map(slot => {
    const pet = expandedSpeciesById(slot.speciesId)!;
    const available = game.level >= region.requiredLevel && availableForTrail(slot,now,weather);
    const found = !!game.petDex?.entries[pet.id]?.caught;
    const steps = trailLength(pet.id);
    const favoured = !!sky && sky === slot.favours;
    return {slot,pet,available,found,steps,favoured};
  });
  // Put one short, available walk within a new traveller's first screen.
  // Keep the remaining catalogue order stable as the weather changes.
  const first = novice ? choices.filter(c => c.available).sort((a,b) =>
    Number(a.found) - Number(b.found) || a.steps - b.steps ||
    Number(b.favoured) - Number(a.favoured) || b.pet.catchRate - a.pet.catchRate)[0] :
    choices.find(c => c.pet.id === trail?.speciesId);
  const rows = first ? [first,...choices.filter(c => c !== first)] : choices;
  return <div className="field-camp__grid">
    <section className="field-camp__sheet">
      <TrailArt/>
      <h3>{trail ? nameOf(trail.speciesId) + '的足迹' : first ? '先找' + first.pet.name : '顺着足迹找伙伴'}</h3>
      {trail ? <>
        <progress max={length} value={trail.steps} aria-label="寻迹进度"/>
        <b>{trail.steps} / {length} 步 · {TIME_SLOT_LABELS[trail.timeSlot]}
          {trail.weather && ' · ' + WILD_WEATHER_LABELS[wildSky(trail.timeSlot, trail.weather)]}的线索</b>
        <p>{trail.steps < length ? '野外步行或奔跑可推进寻迹。途中偶遇的机会会提高，走满步数后回营地接近目标。' :
          full ? '请先到出战编队腾出仓库位置。' : '已找到踪迹。可以直接尝试捕捉，也可以先和伙伴并肩应战。'}</p>
        {trail.steps < length && requiresWater(trail.speciesId) && <small>想在途中偶遇它，沿有水的岸边找找。</small>}
        <button className="camp-gold" type="button" disabled={full && trail.steps >= length}
          onClick={trail.steps >= length ? onMeet : onClose}>{trail.steps >= length ? '接近目标' : '继续赶路'}</button>
        {abandon ? <div className="field-camp__actions">
          <button type="button" onClick={() => { setFieldTrail(null); setAbandon(false); }}>确认清除进度</button>
          <button type="button" onClick={() => setAbandon(false)}>保留</button>
        </div> : <button type="button" onClick={() => setAbandon(true)}>放弃本次寻迹</button>}
      </> : <p>点选伙伴会提高途中偶遇的机会，出现地点仍是随机的。在野外步行或奔跑，走满步数后回营地接近目标。骑乘、飞行和传送不计步。</p>}
    </section>
    <section className="field-camp__choices">
      <label style={{ flexWrap: 'wrap' }}>线索来源
        <select aria-label="寻迹区域" style={{ minWidth: '7em' }} value={region.id} onChange={e => setArea(e.target.value)}>
          {trailRegions.map(r => <option key={r.id} value={r.id} disabled={game.level < r.requiredLevel}>
            {r.name}{game.level < r.requiredLevel ? ' · Lv.' + r.requiredLevel + ' 开启' : ''}
          </option>)}
        </select>
        <span>{TIME_SLOT_LABELS[now]}{sky && ' · ' + WILD_WEATHER_LABELS[sky]}</span>
      </label>
      <p aria-live="polite" style={{ lineHeight: 1.35 }}>
        <b>{trailBearings[region.id] ? '朝岚花坡往' + trailBearings[region.id] : region.name}</b>
        {' · '}{preference ? preference + '更活跃' : '昼夜都有伙伴出没'}
      </p>
      <div key={region.id} className="field-camp__list" role="group" aria-label={region.name+'寻迹目标'}>
        {rows.map(({slot,pet,available,found,steps}) => {
          const active = pet.id === trail?.speciesId;
          const condition = slot.skies || slot.slots ? habitatHint(slot) +
            (available && !availableIn(slot, now, weather) ? '出没 · 试玩可寻迹' : '可寻迹') :
            slot.favours ? '喜'+WILD_WEATHER_LABELS[slot.favours] : requiresWater(pet.id) ? '水边' : '';
          return <button type="button" key={pet.id} disabled={!available || !!trail}
            data-active={active}
            onClick={() => {
              if (!setFieldTrail(pet.id, now, weather)) return toast('环境已变化，请重新选择线索。', 'warning');
              toast('开始寻迹 · ' + pet.name + '，在野外步行或奔跑。', 'success');
              onClose();
            }}>
            {mark(pet.id)}<span style={{ minWidth: 0, lineHeight: 1.3 }}><strong>{pet.name}{found && ' ✓'}</strong>
              <small>{RARITY_LABELS[pet.rarity]} · {pet.element}系{condition && ' · ' + condition}</small></span>
            <em style={{ flexShrink: 0 }}>{active ? '寻迹中' : available ? steps + ' 步' : '待时机'}</em>
          </button>;
        })}
      </div>
    </section>
  </div>;
}

function Nest({ roster, onClose, team }: Pick<Props, 'roster' | 'onClose'> & { team: () => void }) {
  const { egg } = roster.daycare;
  const [first, setFirst] = useState('');
  const [second, setSecond] = useState('');
  const a = roster.instances.find(p => p.uid === first);
  const b = roster.instances.find(p => p.uid === second);
  const pair = a && b ? checkBreeding(a, b) : undefined;
  const full = rosterBoxCount(roster) >= ROSTER_BOX_CAP;
  const ready = egg && egg.progress >= egg.requiredSteps;
  const hatch = () => {
    if (!egg) return;
    const result = hatchRosterEgg();
    if (!result.ok) return toast(result.reason ?? '请稍后再试', 'warning');
    toast(nameOf(egg.speciesId) + '破壳了！已加入仓库并点亮图鉴。', 'success');
    team();
  };
  return <div className="field-camp__grid">
    <section className="field-camp__sheet">
      <TrailArt egg/>
      <h3>{egg ? nameOf(egg.speciesId) + '的蛋' : '带一枚蛋去旅行'}</h3>
      {egg && <><progress max={egg.requiredSteps} value={egg.progress} aria-label="孵化进度"/>
        <b>{egg.progress} / {egg.requiredSteps} 步</b></>}
      <p>{ready ? full ? '仓库已满，蛋会留在暖巢等你。' : '听见破壳声了！新伙伴将从 Lv.5 开始成长。' :
        '在野外步行或奔跑满 ' + (egg?.requiredSteps ?? EGG_STEPS) + ' 步后回来孵化。可同时寻迹。'}</p>
      {egg && <button className="camp-gold" type="button" onClick={ready ? full ? team : hatch : onClose}>
        {ready ? full ? '整理仓库' : '迎接新伙伴' : '出去走走'}</button>}
    </section>
    <section className="field-camp__choices">
      {!egg && !roster.firstEggClaimed && <>
        <h3>营地赠蛋 · 三选一</h3>
        <div className="field-camp__gifts">
          {FIRST_EGGS.map(id => <button key={id} type="button" onClick={() => chooseFirstEgg(id)}>
            {mark(id)}{nameOf(id)}<small>{expandedSpeciesById(id)!.element}系</small>
          </button>)}
        </div>
      </>}
      <h3>配对筑巢</h3>
      <p>选择两只同蛋组、达到 Lv.{MIN_BREED_LEVEL} 的非传说伙伴。幼体沿用第一只的初始形态，并继承双亲的部分潜质。</p>
      {egg ? <p>暖巢正在使用中，孵化后可以再次配对。</p> : <>
        {['第一只', '第二只'].map((label, index) => <label key={label}>{label}
          <select value={index ? second : first} onChange={e => (index ? setSecond : setFirst)(e.target.value)}>
            <option value="">选择伙伴</option>
            {roster.instances.map((p, i) => <option value={p.uid} key={p.uid}>
              #{i+1} {petLabel(p)} · Lv.{p.level} · {families[expandedSpeciesById(p.speciesId)!.eggGroup]}
            </option>)}
          </select>
        </label>)}
        <p role="status">{pair?.ok && a ? '预计孵出 ' + nameOf(speciesChain(a.speciesId)[0]) : pair?.reason ?? '配对不会消耗伙伴。'}</p>
        <button className="camp-gold" type="button" disabled={!pair?.ok} onClick={() => {
          const result = pairRosterPets(first, second);
          toast(result.message, result.ok ? 'success' : 'warning');
        }}>配对筑巢</button>
      </>}
    </section>
  </div>;
}

function Team({ roster, search }: Pick<Props, 'roster'> & { search: () => void }) {
  const lineup = fieldParty(roster);
  const ids = lineup.map(p => p.uid);
  const [selected, select] = useState(lineup[0]?.uid);
  const [confirm, setConfirm] = useState(false);
  const pet = roster.instances.find(p => p.uid === selected) ?? roster.instances[0];
  if (!pet) return <section className="field-camp__empty">
    <TrailArt/><h3>还没有出战伙伴</h3><p>去野外寻迹捕捉伙伴，或在灵脉共育领取第一枚蛋。</p>
    <button className="camp-gold" type="button" onClick={search}>去寻迹</button>
  </section>;
  const stats = petStatsOf(pet);
  const rank = ids.indexOf(pet.uid);
  const others = ids.filter(id => id !== pet.uid);
  const arrange = (next: string[] | null) => {
    const result = arrangeRosterParty(next);
    if (!result.ok) toast(result.reason ?? '编队失败', 'warning');
    setConfirm(false);
  };
  const pick = (p: PetInstance) => { select(p.uid); setConfirm(false); };
  return <div className="field-camp__grid">
    <section className="field-camp__sheet">
      <h3>{petLabel(pet)} · Lv.{pet.level}</h3>
      <b>{natureById(pet.natureId)?.name} · {expandedSpeciesById(pet.speciesId)?.element}系 · {rank < 0 ? '候补' : rank === 0 ? '首发' : '第 ' + (rank + 1) + ' 位'}</b>
      <dl>{Object.entries({体力:stats.hp,攻击:stats.atk,防御:stats.def,特攻:stats.spa,特防:stats.spd,速度:stats.spe}).map(([k,v]) =>
        <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      {confirm ? <>
        <p role="alert">放生后将失去这只伙伴及其训练和技能记录，无法撤销。</p>
        <div className="field-camp__actions">
          <button type="button" onClick={() => setConfirm(false)}>取消</button>
          <button type="button" onClick={() => {
            const result = releaseRosterPet(pet.uid);
            if (result.ok) { select(others[0]); setConfirm(false); toast('伙伴已回到野外。', 'success'); }
            else toast(result.reason ?? '放生失败', 'warning');
          }}>确认放生</button>
        </div>
      </> : <>
        <button className="camp-gold" type="button" disabled={rank === 0 || (rank < 0 && ids.length >= ROSTER_PARTY_MAX)}
          onClick={() => arrange([pet.uid, ...others])}>{rank === 0 ? '已是首发' : '设为首发'}</button>
        <div className="field-camp__actions">
          <button type="button" disabled={rank < 0 ? ids.length >= ROSTER_PARTY_MAX : ids.length <= 1}
            onClick={() => arrange(rank < 0 ? [...ids, pet.uid] : others)}>{rank < 0 ? '加入队尾' : '转为候补'}</button>
          <button type="button" onClick={() => setConfirm(true)}>放生</button>
        </div>
      </>}
    </section>
    <section className="field-camp__choices">
      <div className="field-camp__actions"><strong>野外对战 · {ids.length}/{ROSTER_PARTY_MAX}</strong>
        <button type="button" disabled={!roster.party.length} onClick={() => arrange(null)}>
          {roster.party.length ? '恢复自动编队' : '自动编队中'}
        </button>
      </div>
      <div className="field-camp__list">
        {[...lineup, ...roster.instances.filter(p => !ids.includes(p.uid))].map(p => {
          const slot = ids.indexOf(p.uid);
          return <button type="button" key={p.uid} aria-pressed={pet.uid === p.uid} onClick={() => pick(p)}>
            {mark(p.speciesId)}<span><strong>{petLabel(p)}</strong><small>Lv.{p.level} · {natureById(p.natureId)?.name}</small></span>
            <em>{slot < 0 ? '候补' : slot === 0 ? '首发' : '#' + (slot + 1)}</em>
          </button>;
        })}
      </div>
      <p>伙伴按队列出战。战斗中可换人，共鸣由各自保留。满队后先将一只转为候补。</p>
    </section>
  </div>;
}
