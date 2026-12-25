import { useMemo, useState } from 'react';
import { readSaveRecord } from '@/app/appSave';
import { Button, Card, CardHead, Stat, Tag } from '@/ui/components';
import { companionById } from '../rpg/modelCompanions';
import { getParkState, BOND_MAX } from '../rpg/petPark';
import {
  bondTierProgress, bondDecayNotice, bondBattleBonus, bondSkillOf,
  BOND_EVENTS,
} from '../rpg/bondSystem';
import { getPetStatus, washPet, offerSnack, SNACK_COST, SNACK_DAILY_LIMIT, STATUS_MAX } from '../rpg/petStatus';
import {
  TOUCHES, GIFTS, TOUCH_DAILY_LIMIT, GIFT_DAILY_LIMIT, HUG_MIN_BOND,
  touchPet, giftPet, talkToPet, triggerBondEvent, petExpression, bondMetaFor,
  readInteractionState,
} from '../rpg/petInteraction';
import './pet-care.css';

/**
 * 宠物互动面板：状态四维 + 表情 + 触摸/对话/礼物 + 亲密度事件。
 * 所有动作走 rpg 层纯函数 + 持久化入口，面板只负责展示与刷新。
 */
export function PetInteractionPanel({ petId, onBack }: { petId: string; onBack?: () => void }) {
  const [tick, setTick] = useState(0);
  const [message, setMessage] = useState('');
  const refresh = () => setTick((value) => value + 1);
  const run = (result: { ok: boolean; message: string }) => {
    setMessage(result.message);
    refresh();
  };

  const data = useMemo(() => {
    const park = getParkState();
    const pet = park.pets[petId] ?? { bond: 0, stamina: 100, mood: 60, tired: false };
    const status = getPetStatus(petId);
    const meta = bondMetaFor(petId);
    const record = (readSaveRecord('game') ?? {}) as Record<string, unknown>;
    const interaction = readInteractionState((record as { petInteraction?: unknown }).petInteraction);
    const daily = interaction.daily[petId];
    const cores = typeof (record as { cores?: number }).cores === 'number' ? (record as { cores: number }).cores : 0;
    return {
      pet, status, meta, cores,
      touchesLeft: Math.max(0, TOUCH_DAILY_LIMIT - (daily?.touches ?? 0)),
      giftsLeft: Math.max(0, GIFT_DAILY_LIMIT - (daily?.gifts ?? 0)),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [petId, tick]);

  const pet = companionById(petId);
  const progress = bondTierProgress(data.pet.bond);
  const bonus = bondBattleBonus(data.pet.bond);
  const skill = bondSkillOf(data.pet.bond);
  const expression = petExpression(data.status);
  const notice = bondDecayNotice(data.pet.bond, data.meta.lastTouch, Date.now());

  return (
    <Card className="pet-interaction-panel">
      <CardHead
        title={`${pet?.name ?? '伙伴'} · 互动`}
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
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <Button size="sm" variant="ghost" onClick={() => run(washPet(petId))}>洗香香</Button>
            <Button size="sm" variant="ghost" onClick={() => run(offerSnack(petId))}>
              喂小食（{SNACK_COST} 碎片 · 每日限 {SNACK_DAILY_LIMIT} 次）
            </Button>
          </div>
        </section>

        <section aria-label="亲密度">
          <Stat
            label={`亲密度 · ${progress.tier.label}`}
            value={Math.round(data.pet.bond)}
            unit={`/${BOND_MAX}`}
            hint={progress.next ? `距「${progress.next.label}」还差 ${progress.nextAt - progress.intoNext} 点` : '已达到最高等级'}
          />
          <p style={{ margin: '4px 0', fontSize: 12 }}>{progress.tier.desc}</p>
          <p style={{ margin: 0, fontSize: 12 }}><Tag tone="quiet">{bonus.note}</Tag>{skill ? <Tag tone="accent"> 羁绊技：{skill.name}</Tag> : null}</p>
          {notice && <p className="pet-care__notice">{notice}</p>}
        </section>

        <section aria-label="触摸互动">
          <strong style={{ fontSize: 13 }}>触摸互动（今日剩 {data.touchesLeft} 次）</strong>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 6 }}>
            {TOUCHES.map((touch) => {
              const locked = touch.id === 'hug' && data.pet.bond < HUG_MIN_BOND;
              return (
                <Button key={touch.id} size="sm" variant="subtle" disabled={locked || data.touchesLeft <= 0}
                  title={locked ? `亲密度需达 ${HUG_MIN_BOND}` : touch.note}
                  onClick={() => run(touchPet(petId, touch.id))}>
                  {touch.name}{locked ? ' 🔒' : ''}
                </Button>
              );
            })}
            <Button size="sm" variant="ghost" onClick={() => run(talkToPet(petId))}>说说话</Button>
          </div>
        </section>

        <section aria-label="礼物">
          <strong style={{ fontSize: 13 }}>赠送礼物（今日剩 {data.giftsLeft} 份 · 持有 {data.cores} 碎片）</strong>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 6 }}>
            {GIFTS.map((gift) => (
              <Button key={gift.id} size="sm" variant="subtle" title={gift.note}
                disabled={data.giftsLeft <= 0 || data.cores < gift.cost}
                onClick={() => run(giftPet(petId, gift.id))}>
                {gift.name}（{gift.cost}）
              </Button>
            ))}
          </div>
        </section>

        <section aria-label="亲密度事件">
          <strong style={{ fontSize: 13 }}>特殊时刻</strong>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 6 }}>
            {BOND_EVENTS.map((event) => {
              const used = event.once && data.meta.seenEvents.includes(event.id);
              return (
                <Button key={event.id} size="sm" variant={used ? 'quiet' : 'ghost'} disabled={used}
                  title={event.desc} onClick={() => run(triggerBondEvent(petId, event.id))}>
                  {event.name}{used ? '（已珍藏）' : ''}
                </Button>
              );
            })}
          </div>
        </section>

        {message && <p role="status" style={{ margin: 0, fontSize: 13 }}>{message}</p>}
      </div>
    </Card>
  );
}