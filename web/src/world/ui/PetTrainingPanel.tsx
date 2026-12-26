import { useMemo, useState } from 'react';
import { Button, Card, CardHead, Stat, Tag } from '@/ui/components';
import { cx } from '@/shared/utils';
import { EV_MAX_PER_STAT, EV_TOTAL_MAX, STAT_KEYS, STAT_LABELS, type EVs } from '../rpg/petStats';
import { petLabel, type PetInstance } from '../rpg/petBreeding';
import {
  TRAININGS, TRAIN_DAILY_LIMIT, TRAIN_STAMINA_MAX,
  canTrain, getTrainingMeta, trainPet,
} from '../rpg/petTraining';
import './pet-care.css';

/**
 * 宠物特训面板：选择伙伴 → 查看努力值分布 → 进行单项特训。
 * 实例本体由调用方持有（pets prop），训练结果通过 onPetUpdated 回传保存。
 */
export function PetTrainingPanel({
  pets,
  onPetUpdated,
  onBack,
}: {
  pets: readonly PetInstance[];
  onPetUpdated?: (pet: PetInstance) => void;
  onBack?: () => void;
}) {
  const [selectedUid, setSelectedUid] = useState<string>(() => pets[0]?.uid ?? '');
  const [tick, setTick] = useState(0);
  const [message, setMessage] = useState('');

  const pet = pets.find((candidate) => candidate.uid === selectedUid) ?? pets[0];

  const view = useMemo(() => {
    if (!pet) return null;
    const meta = getTrainingMeta(pet.uid);
    return { meta, evs: pet.evs as EVs };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pet, tick]);

  if (pets.length === 0 || !pet || !view) {
    return (
      <Card className="pet-training-panel">
        <CardHead title="能力特训" action={onBack ? <Button size="sm" variant="quiet" onClick={onBack}>返回</Button> : undefined} />
        <p style={{ padding: 12, margin: 0 }}>还没有可以特训的伙伴，先去培育屋孵一只吧。</p>
      </Card>
    );
  }

  const totalEv = STAT_KEYS.reduce((sum, key) => sum + (view.evs[key] ?? 0), 0);

  return (
    <Card className="pet-training-panel">
      <CardHead
        title={`${petLabel(pet)} · 能力特训`}
        meta={<Tag tone="quiet">Lv.{pet.level}</Tag>}
        action={onBack ? <Button size="sm" variant="quiet" onClick={onBack}>返回</Button> : undefined}
      />

      <div style={{ display: 'grid', gap: 12, padding: 12 }}>
        <section aria-label="选择伙伴">
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {pets.map((candidate) => (
              <Button key={candidate.uid} size="sm"
                variant={candidate.uid === pet.uid ? 'primary' : 'subtle'}
                onClick={() => { setSelectedUid(candidate.uid); setMessage(''); }}>
                {petLabel(candidate)}
              </Button>
            ))}
          </div>
        </section>

        <section aria-label="训练体力">
          <Stat label="训练体力" value={view.meta.stamina} unit={`/${TRAIN_STAMINA_MAX}`}
            hint={`今日特训 ${view.meta.dayCount}/${TRAIN_DAILY_LIMIT} 次 · 累计 ${view.meta.totalSessions} 次 · 每日回满`} />
          <div className="pet-care__meter">
            <div
              className={cx('pet-care__meter-fill', view.meta.stamina < 25 && 'is-low')}
              style={{ width: `${Math.round(100 * view.meta.stamina / TRAIN_STAMINA_MAX)}%` }}
            />
          </div>
        </section>

        <section aria-label="努力值分布">
          <strong style={{ fontSize: 13 }}>努力值（单项 {EV_MAX_PER_STAT} / 总和 {EV_TOTAL_MAX} 封顶 · 当前总和 {totalEv}）</strong>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: 8, marginTop: 6 }}>
            {STAT_KEYS.map((key) => (
              <Stat key={key} label={STAT_LABELS[key]} value={view.evs[key] ?? 0} unit={`/${EV_MAX_PER_STAT}`} />
            ))}
          </div>
        </section>

        <section aria-label="训练项目">
          <strong style={{ fontSize: 13 }}>训练项目</strong>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8, marginTop: 6 }}>
            {TRAININGS.map((def) => {
              const check = canTrain(pet, def, view.meta);
              return (
                <Button key={def.id} size="sm" variant={check.ok ? 'ghost' : 'quiet'}
                  disabled={!check.ok} title={check.ok ? def.desc : check.reason}
                  onClick={() => {
                    const outcome = trainPet(pet, def.id);
                    setMessage(outcome.message);
                    if (outcome.ok && outcome.pet) onPetUpdated?.(outcome.pet);
                    setTick((value) => value + 1);
                  }}>
                  {def.name} · {check.ok ? `${STAT_LABELS[def.stat]} +${check.gain} · 耗 ${def.staminaCost}` : check.reason}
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
