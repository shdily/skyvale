import { useState } from 'react';
import { Button, Card, CardHead, Tag } from '@/ui/components';
import { EV_MAX_PER_STAT, EV_TOTAL_MAX, STAT_KEYS, STAT_LABELS, expProgress } from '../rpg/petStats';
import { petLabel, type PetInstance } from '../rpg/petBreeding';
import {
  TRAININGS, TRAIN_DAILY_LIMIT, TRAIN_STAMINA_MAX,
  canTrain, chimeProgress, getTrainingMeta, trainingChimes, trainPet,
  type TrainingDef, type TrainingOutcome,
} from '../rpg/petTraining';
import { getPetSkills } from '../state/rosterState';
import { pendingPrompts } from '../rpg/skillLearning';
import './pet-care.css';

interface Relay {
  def: TrainingDef;
  pattern: readonly number[];
  taps: number[];
}

const chimes = ['左铃', '中铃', '右铃'];

export function PetTrainingPanel({ pets, onTrain, onPetUpdated, onBack }: {
  pets: readonly PetInstance[];
  onTrain?: (uid: string, trainingId: string, taps?: readonly number[]) => TrainingOutcome;
  onPetUpdated?: (pet: PetInstance) => void;
  onBack?: () => void;
}) {
  const [selectedUid, setSelectedUid] = useState<string>(() => pets[0]?.uid ?? '');
  const [message, setMessage] = useState('');
  const [challenge, setChallenge] = useState(false);
  const [relay, setRelay] = useState<Relay | null>(null);
  const pet = pets.find(candidate => candidate.uid === selectedUid) ?? pets[0];
  const back = onBack ? <Button size="sm" variant="quiet" onClick={onBack}>返回</Button> : undefined;
  if (!pet) {
    return (
      <Card className="pet-training-panel">
        <CardHead title="灵能研习" action={back} />
        <p className="pet-care__body">去野外收服伙伴，或在巡野营地的灵脉共育孵出一只伙伴吧。</p>
      </Card>
    );
  }

  const meta = getTrainingMeta(pet.uid);
  const total = STAT_KEYS.reduce((sum, key) => sum + (pet.evs[key] ?? 0), 0);
  const exp = expProgress(pet.exp);
  const skills = getPetSkills(pet.uid);
  const prompts = pendingPrompts(skills.book, { level: pet.level, unlockedNodes: skills.tree.unlocked });
  const progress = relay && chimeProgress(relay.pattern, relay.taps);
  const train = (def: TrainingDef, taps?: number[]) => {
    const result = onTrain ? onTrain(pet.uid, def.id, taps) : trainPet(pet, def.id, taps);
    if (!onTrain && result.ok && result.pet) onPetUpdated?.(result.pet);
    setRelay(null);
    setMessage(result.message.replace('努力 +', '努力值 +'));
  };
  const ring = (index: number) => {
    if (!relay) return;
    const taps = [...relay.taps, index];
    const { hits, misses } = chimeProgress(relay.pattern, taps);
    if (misses > 3) {
      setRelay(null);
      setMessage('风铃暂时安静了。体力和次数都保留了，可以再试一次。');
    } else if (hits === relay.pattern.length) {
      train(relay.def, taps);
    } else {
      setRelay({ ...relay, taps });
    }
  };

  return (
    <Card className="pet-training-panel">
      <CardHead title={`${petLabel(pet)} · 灵能研习`} meta={<Tag tone="quiet">Lv.{pet.level}</Tag>} action={back} />
      <div className="pet-care__body">
        <label className="pet-care__select">选择伙伴
          <select value={pet.uid} onChange={event => {
            setSelectedUid(event.target.value); setRelay(null); setMessage('');
          }}>
            {pets.map((candidate, i) => <option key={candidate.uid} value={candidate.uid}>
              #{i + 1} {petLabel(candidate)} · Lv.{candidate.level}
            </option>)}
          </select>
        </label>
        <section className="pet-care__bars" aria-label="研习进度">
          <label>训练体力 {meta.stamina}/{TRAIN_STAMINA_MAX} · 今日 {meta.dayCount}/{TRAIN_DAILY_LIMIT} 次
            <progress value={meta.stamina} max={TRAIN_STAMINA_MAX} />
          </label>
          <label>{exp.nextAt ? `升级经验 ${exp.intoNext}/${exp.nextAt} · 还差 ${exp.nextAt - exp.intoNext}` : '已满级'}
            <progress value={exp.nextAt ? exp.intoNext : 1} max={exp.nextAt || 1} />
          </label>
        </section>
        {message && <output className="pet-care__message" role="status">{message}</output>}
        {prompts.length > 0 && <p>前往伙伴中心的「技能」页领悟「{prompts[0].name}」{prompts.length > 1 && `等 ${prompts.length} 项技能`}。</p>}
        {relay && progress ? (
          <section className="pet-care__relay" aria-label="风铃接力">
            <div className="pet-care__actions">
              <strong>{relay.def.name} · 风铃接力</strong>
              <Button size="sm" variant="quiet" onClick={() => setRelay(null)}>退出接力</Button>
            </div>
            <p role="status">敲响{chimes[relay.pattern[progress.hits]]} · 已接 {progress.hits}/5 · 失误 {progress.misses}/3</p>
            <ol className="pet-care__notes" aria-label="风铃顺序">
              {relay.pattern.map((key, i) => <li key={i} aria-current={i === progress.hits ? 'step' : undefined}
                data-hit={i < progress.hits || undefined}>{i < progress.hits ? '✓ ' : ''}{chimes[key]}</li>)}
            </ol>
            <div className="pet-care__chimes">
              {chimes.map((name, i) => {
                const active = relay.pattern[progress.hits] === i;
                return <Button key={name} variant={active ? 'primary' : 'ghost'} onClick={() => ring(i)}>
                  <svg aria-hidden="true" viewBox="0 0 32 32" width="32" height="32" fill="none" stroke="currentColor" strokeWidth="1.75">
                    <path d="M16 2v4m-8 9c0-11 16-11 16 0l2 6H6Zm8 0v11l3 2-3 2-3-2 3-2" />
                    {active && <path d="M2 15q0-5 3-8m22 0q3 3 3 8" />}
                  </svg>
                  {name}
                </Button>;
              })}
            </div>
            <p>按亮起的顺序敲完五响即可获得额外经验。全对时奖励翻倍，退出不消耗体力。</p>
          </section>
        ) : (
          <section aria-label="训练项目">
            <div className="pet-care__actions">
              <Button size="sm" aria-pressed={!challenge} variant={!challenge ? 'primary' : 'ghost'}
                onClick={() => setChallenge(false)}>普通研习</Button>
              <Button size="sm" aria-pressed={challenge} variant={challenge ? 'primary' : 'ghost'}
                onClick={() => setChallenge(true)}>风铃接力 · 额外经验</Button>
            </div>
            <p>努力值 {total}/{EV_TOTAL_MAX} · 单项上限 {EV_MAX_PER_STAT} · 每日回满体力</p>
            <div className="pet-care__options">
              {TRAININGS.map(def => {
                const check = canTrain(pet, def, meta);
                return <Button key={def.id} size="sm" variant={check.ok ? 'subtle' : 'quiet'}
                  disabled={!check.ok} title={check.ok ? def.desc : check.reason}
                  onClick={() => {
                    if (!challenge) return train(def);
                    setMessage('');
                    setRelay({ def, pattern: trainingChimes(pet.uid, def.id, meta), taps: [] });
                  }}>
                  <span>{def.name} · {STAT_LABELS[def.stat]} {pet.evs[def.stat] ?? 0}
                    <small>{check.ok ? `努力值 +${check.gain} · 体力 −${def.staminaCost}` : check.reason}</small>
                  </span>
                </Button>;
              })}
            </div>
          </section>
        )}
      </div>
    </Card>
  );
}
