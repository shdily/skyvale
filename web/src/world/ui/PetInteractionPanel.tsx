import { useMemo } from 'react';
import { readSaveRecord } from '@/app/appSave';
import { recordFeeding, refreshGameState, useGameState } from '@/app/gameState';
import { evolutionStageView } from '../rpg/evolution';
import { formPreview } from './albumUtils';
import { Button, Card, CardHead, Stat, Tag } from '@/ui/components';
import { companionById } from '../rpg/modelCompanions';
import type { PetInstance } from '../rpg/petBreeding';
import { getRulesFor } from '../rpg/evolutionData';
import { careForRosterPet } from '../state/rosterState';
import { SpeciesPortrait } from './SpeciesPortrait';
import { PartnerMark } from './PartnerMark';
import { CareFeedback, individualLabel, useCareResponse, VisitControl, type CareGesture, type CareProps } from './CareResponse';
import { getParkState, BOND_MAX } from '../rpg/petPark';
import {
  bondTierProgress, bondDecayNotice, bondBattleBonus, bondSkillOf,
  BOND_EVENTS,
} from '../rpg/bondSystem';
import { getStatusState, decayStatus, emptyStatus, washPet, offerSnack, SNACK_COST, SNACK_DAILY_LIMIT, WASH_DAILY_LIMIT, STATUS_MAX } from '../rpg/petStatus';
import {
  TOUCHES, GIFTS, TOUCH_DAILY_LIMIT, GIFT_DAILY_LIMIT, HUG_MIN_BOND,
  touchPet, giftPet, talkToPet, triggerBondEvent, petExpression, bondMetaFor,
  readInteractionState, fieldCareDaily, fieldCareOptions, FIELD_CARE_LIMITS,
} from '../rpg/petInteraction';
import './pet-care.css';

/**
 * 灵契互动面板：状态四维 + 表情 + 触摸/对话/礼物 + 亲密度事件。
 * 所有动作走 rpg 层纯函数 + 持久化入口，面板只负责展示与刷新。
 */
export function PetInteractionPanel({ petId, onBack, onCareAction, onCareCheck }: CareProps & { petId: string; onBack?: () => void }) {
  const game = useGameState();
  const pet = companionById(petId);
  const { response, respond, check } = useCareResponse(pet?.id ?? '', onCareAction, undefined, onCareCheck);
  const feedback = (section: string) => <CareFeedback response={response} section={section}>
    {pet && <PartnerMark id={pet.id}/>}
  </CareFeedback>;
  const run = (perform: () => { ok: boolean; message: string }, gesture: CareGesture, section: string) => {
    if (!check(gesture, section)) return;
    const result = perform();
    if (result.ok) refreshGameState();
    respond(result, gesture, section);
  };

  const data = useMemo(() => {
    const park = getParkState();
    const pet = park.pets[petId] ?? { bond: 0, stamina: 100, mood: 60, tired: false };
    const care = getStatusState();
    const status = decayStatus(care.pets[petId] ?? emptyStatus(), Date.now());
    const meta = bondMetaFor(petId);
    const record = (readSaveRecord('game') ?? {}) as Record<string, unknown>;
    const interaction = readInteractionState((record as { petInteraction?: unknown }).petInteraction);
    const daily = interaction.daily[petId];
    return {
      pet, status, meta, cores: game.cores,
      snacksLeft: SNACK_DAILY_LIMIT - (care.daily[petId]?.snacks ?? 0),
      washesLeft: WASH_DAILY_LIMIT - (care.daily[petId]?.washes ?? 0),
      touchesLeft: Math.max(0, TOUCH_DAILY_LIMIT - (daily?.touches ?? 0)),
      giftsLeft: Math.max(0, GIFT_DAILY_LIMIT - (daily?.gifts ?? 0)),
    };
  }, [petId, game]);

  const stage = game.evolutionStages?.[petId] ?? 0;
  const form = evolutionStageView(petId, stage);
  const evolution = formPreview(petId, stage);
  const bond = game.bond?.[petId] ?? 0;
  const snack = () => run(() => {
    const result = offerSnack(petId);
    if (!result.ok) return result;
    const feeding = recordFeeding(petId);
    return { ...result, message: result.message + (feeding.ok && feeding.bond > bond ? ' · 进化亲密度 +1' : '') };
  }, 'feed', 'status');
  const progress = bondTierProgress(data.pet.bond);
  const bonus = bondBattleBonus(data.pet.bond);
  const skill = bondSkillOf(data.pet.bond);
  const expression = petExpression(data.status);
  const notice = bondDecayNotice(data.pet.bond, data.meta.lastTouch, Date.now());

  return (
    <Card className="pet-interaction-panel">
      <CardHead
        title={`${form.formName || pet?.name || '伙伴'} · 互动`}
        meta={<Tag tone={progress.tier.id === 'soulbound' ? 'accent' : 'default'}>{progress.tier.label}</Tag>}
        action={onBack ? <Button size="sm" variant="quiet" onClick={onBack}>返回</Button> : undefined}
      />

      <div style={{ display: 'grid', gap: 12, padding: 12 }}>
        <section aria-label="表情与状态">
          <p style={{ fontSize: 20, margin: 0 }}>
            <span aria-hidden="true">{expression.face}</span>{' '}
            <Tag tone={expression.tone === 'success' ? 'success' : expression.tone === 'danger' ? 'danger' : 'quiet'}>
              {expression.label}
            </Tag>
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 8, marginTop: 8 }}>
            <Stat label="饱食" value={Math.round(data.status.hunger)} unit={`/${STATUS_MAX}`} />
            <Stat label="心情" value={Math.round(data.status.mood)} unit={`/${STATUS_MAX}`} />
            <Stat label="体力" value={Math.round(data.status.stamina)} unit={`/${STATUS_MAX}`} />
            <Stat label="清洁" value={Math.round(data.status.cleanliness)} unit={`/${STATUS_MAX}`} />
          </div>
          <div className="pet-care__actions">
            <Button size="sm" variant="ghost" disabled={!data.washesLeft} onClick={() => run(() => washPet(petId), 'wash', 'status')}>
              梳洗 · 剩 {data.washesLeft} 次
            </Button>
            <Button size="sm" variant="ghost" disabled={!data.snacksLeft || data.cores < SNACK_COST} onClick={snack}>
              喂小食 · {SNACK_COST} 碎片 · 剩 {data.snacksLeft} 次
            </Button>
          </div>
          {feedback('status')}
        </section>

        <section aria-label="亲密度">
          <Stat
            label={`日常好感 · ${progress.tier.label}`}
            value={Math.round(data.pet.bond)}
            unit={`/${BOND_MAX}`}
            hint={progress.next ? `距「${progress.next.label}」还差 ${progress.nextAt - progress.intoNext} 点` : '已达到最高等级'}
          />
          <p style={{ margin: '4px 0', fontSize: 12 }}>{progress.tier.desc}</p>
          <p style={{ margin: 0, fontSize: 12 }}><Tag tone="quiet">{bonus.note}</Tag>{skill ? <Tag tone="accent"> 羁绊技：{skill.name}</Tag> : null}</p>
          <div className="pet-care__growth">
            <strong>进化亲密度 {bond}/10</strong>
            <span>{evolution}</span>
          </div>
          {notice && <p className="pet-care__notice">{notice}</p>}
        </section>

        <section aria-label="触摸互动">
          <strong style={{ fontSize: 13 }}>触摸互动（今日剩 {data.touchesLeft} 次）</strong>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 6 }}>
            {TOUCHES.map((touch) => {
              const locked = touch.id === 'hug' && data.pet.bond < HUG_MIN_BOND;
              return (
                <Button key={touch.id} size="sm" variant="subtle" disabled={locked || data.touchesLeft <= 0}
                  title={locked ? `日常好感需达 ${HUG_MIN_BOND}` : touch.note}
                  onClick={() => run(() => touchPet(petId, touch.id), 'pet', 'touch')}>
                  {touch.name}{locked ? ' 🔒' : ''}
                </Button>
              );
            })}
            <Button size="sm" variant="ghost" onClick={() => run(() => talkToPet(petId), 'cheer', 'touch')}>说说话</Button>
          </div>
          {feedback('touch')}
        </section>

        <section aria-label="礼物">
          <strong style={{ fontSize: 13 }}>赠送礼物（今日剩 {data.giftsLeft} 份 · 持有 {data.cores} 碎片）</strong>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 6 }}>
            {GIFTS.map((gift) => (
              <Button key={gift.id} size="sm" variant="subtle" title={gift.note}
                disabled={data.giftsLeft <= 0 || data.cores < gift.cost}
                onClick={() => run(() => giftPet(petId, gift.id), 'gift', 'gift')}>
                {gift.name}（{gift.cost}）
              </Button>
            ))}
          </div>
          {feedback('gift')}
        </section>

        <section aria-label="亲密度事件">
          <strong style={{ fontSize: 13 }}>特殊时刻</strong>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 6 }}>
            {BOND_EVENTS.map((event) => {
              const used = event.once && data.meta.seenEvents.includes(event.id);
              return (
                <Button key={event.id} size="sm" variant={used ? 'quiet' : 'ghost'} disabled={used}
                  title={event.desc} onClick={() => run(() => triggerBondEvent(petId, event.id),
                    event.id === 'rain-shelter' ? 'guard' : event.id === 'victory-parade' ? 'highFive' : 'cheer', 'event')}>
                  {event.name}{used ? '（已珍藏）' : ''}
                </Button>
              );
            })}
          </div>
          {feedback('event')}
        </section>

      </div>
    </Card>
  );
}
const CARE_LABELS = { touch: '抚摸', feed: '喂食', gift: '赠礼' } as const;

export function RosterInteractionPanel({ pet, pets = [pet], onBack, onCareAction, onCareCheck, onVisitPet }: CareProps & {
  pet: PetInstance; pets?: readonly PetInstance[]; onBack: () => void;
}) {
  const game = useGameState();
  const { response, respond, check } = useCareResponse(pet.speciesId, onCareAction, pet.uid, onCareCheck);
  const daily = fieldCareDaily(game.roster?.care?.[pet.uid]);
  const options = fieldCareOptions(pet, daily, game.petPark?.food ?? {}, game.cores);
  const affection = pet.affection ?? 0;
  const progress = bondTierProgress(affection);
  const condition = getRulesFor(pet.speciesId).flatMap(rule => rule.conditions).find(c => c.kind === 'affection');
  return (
    <Card className="pet-interaction-panel">
      <CardHead title={`${individualLabel(pet, pets)} · Lv.${pet.level}`}
        meta={<Tag tone="quiet">回响碎片 {game.cores}</Tag>}
        action={<Button size="sm" variant="quiet" onClick={onBack}>返回</Button>} />
      <div className="pet-care__body">
        <div className="pet-care__friend">
          <span className="pet-care__portrait" data-shiny={pet.shiny || undefined}>
            <SpeciesPortrait speciesId={pet.speciesId} />
          </span>
          <div>
            <strong>亲密度 {affection}/{BOND_MAX} · {progress.tier.label}</strong>
            <progress max={BOND_MAX} value={affection} aria-label="野外伙伴亲密度" />
            <p>{condition ? affection >= condition.minAffection ? '心意相通，已可前往进化。'
              : `再增加 ${condition.minAffection - affection} 点亲密度可结伴进化。` : '出战获胜也能增加 1 点亲密度。'}</p>
          </div>
        </div>
        {onVisitPet && <VisitControl pets={[pet]} onVisitPet={onVisitPet} />}
        {(['touch', 'feed', 'gift'] as const).map(kind => (
          <section key={kind} aria-label={CARE_LABELS[kind]}>
            <strong>{CARE_LABELS[kind]} · 今日剩余 {FIELD_CARE_LIMITS[kind] - daily[kind]} 次</strong>
            <div className="pet-care__options">
              {options.filter(option => option.kind === kind).map(option => (
                <Button key={option.id} size="sm" variant="subtle" disabled={!!option.reason}
                  onClick={() => {
                    const gesture = kind === 'touch' ? 'pet' : kind;
                    if (check(gesture, kind)) respond(careForRosterPet(pet.uid, option.id), gesture, kind);
                  }}>
                  <span>{option.name}{!option.reason && ` +${option.gain}`}
                    <small>{option.reason || (option.stock ? `库存 ${option.stock} 份`
                      : option.cost ? `${option.cost} 碎片` : '不消耗碎片')}</small>
                  </span>
                </Button>
              ))}
            </div>
            <CareFeedback response={response} section={kind}>
              <SpeciesPortrait speciesId={pet.speciesId}/>
            </CareFeedback>
          </section>
        ))}
      </div>
    </Card>
  );
}
