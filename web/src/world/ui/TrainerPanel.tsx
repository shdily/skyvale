import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { Dialog } from '@/ui/components';
import { toast } from '@/app/toast';
import { recordBattleLoss, recordTrainerVictory, refreshGameState, useGameState } from '@/app/gameState';
import { knowledgeById } from '../learning/knowledge';
import { skills as coreSkills } from '../combat/petBattle';
import { challengeMoveReady, challengeMoves, type ChallengeSkill } from '../rpg/challengeMoves';
import { ChallengeFusion, useChallengeFusion, useChallengeFocus, type ChallengeFusionChange } from './ChallengeFusion';
import { companionById } from '../rpg/modelCompanions';
import { recordBattleWear } from '../rpg/petPark';
import {
  TRAINERS, activeFoe, activePet, beginTrainerBattle, playTrainerTurn, trainerRewards,
  type TrainerBattle, type TrainerBeat, type TrainerDef,
} from '../rpg/trainerBattle';
import { VoyageIcon, type VoyageMark } from './VoyageIcon';
import './trainer-panel.css';

/**
 * 晴岚物语 · 训练师挑战面板（任务 16）。
 *
 * 青岚式「训练师列表 → 回合挑战 → 奖励结算」入口：消费 trainerBattle 纯函数引擎
 * （beginTrainerBattle / playTrainerTurn / trainerRewards），beat 回放约定与
 * WorldBattlePanel 同构（onBeat(beat, impact, finish) 由调用方驱动节奏；缺省走内部定时器）。
 *
 * 设计要点：
 * · 出战队伍按知识伙伴出战顺序取前 3 只，
 *   面板只渲染不干预；玩家宠物倒下时引擎自动补位，playTrainerTurn 不提供主动换宠，
 *   故 UI 不放换宠按钮（队伍状态以 pips 展示）。
 * · 剩余次数和共鸣由挑战引擎更新，招式与引擎使用同一份说明。
 * · 结算全部在面板内完成（与 GymChallengePanel 同模式）：胜利 → trainerRewards →
 *   recordTrainerVictory（碎片/徽章落盘 + notify）；败北 → recordBattleLoss（清零连胜）。
 *   出战宠物按损失体力登记疲劳（recordBattleWear，宠物公园未解锁时内部静默跳过）。
 * · 确定性：UI 不引入 Math.random / Date.now；节拍定时器为固定步长。
 */

type Props = {
  onClose: () => void;
  onFusionChange?: ChallengeFusionChange;
  /** 可选：调用方（WorldPage）接管节拍节奏并接 audio；调用方负责驱动 impact/finish。 */
  onBeat?: (beat: TrainerBeat, impact: () => void, finish: () => void) => void;
};

interface Settlement {
  firstWin: boolean;
  coresGained: number;
  badgeGranted: string | null;
  title: string | null;
}

const elementIcon = (element: string): VoyageMark =>
  element === '风' ? 'flight' : element === '潮' ? 'sail' : 'evade';

const skillIcon = (pet: { element: string }, id: string): VoyageMark =>
  id === 'shelter' ? 'guard' : id === 'resonance' ? 'assist' : id === 'pulse' ? 'call' : elementIcon(pet.element);

/** 训练师按分区归组（保持 trainerContent.json 的出场顺序）。 */
function groupByRegion(trainers: readonly TrainerDef[]) {
  const groups: { region: string; regionName: string; trainers: TrainerDef[] }[] = [];
  for (const trainer of trainers) {
    const group = groups.find(entry => entry.region === trainer.region);
    if (group) group.trainers.push(trainer);
    else groups.push({ region: trainer.region, regionName: trainer.regionName, trainers: [trainer] });
  }
  return groups;
}

const REGION_GROUPS = groupByRegion(TRAINERS);
const titleName = (title: string) => title.replace(' challenger', '挑战者').replace('observer', '观察员');

function HpBar({ hp, max, foe = false }: { hp: number; max: number; foe?: boolean }) {
  const percent = max > 0 ? Math.max(0, Math.min(100, (hp / max) * 100)) : 0;
  return (
    <div className={'trn-hp' + (foe ? ' trn-hp--foe' : '')} role="meter" aria-label="体力"
      aria-valuemin={0} aria-valuemax={max} aria-valuenow={hp}>
      <i style={{ width: percent + '%', backgroundColor: percent < 25 && !foe ? '#ff9072' : undefined }} />
    </div>
  );
}

export function TrainerPanel({ onClose, onBeat, onFusionChange }: Props) {
  const game = useGameState();
  const [battle, setBattle] = useState<TrainerBattle | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [settlement, setSettlement] = useState<Settlement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const locked = useRef(false);
  const settledRef = useRef(false);
  const beatTimer = useRef<number | null>(null);
  const commandFocus = useChallengeFocus<HTMLDivElement>();
  useChallengeFusion(battle?.result === 'choose' ? activePet(battle).id : null, onFusionChange);

  useEffect(() => () => {
    if (beatTimer.current) window.clearTimeout(beatTimer.current);
  }, []);

  const defeatedCount = TRAINERS.filter(trainer => game.defeatedEnemies[trainer.id]).length;

  const challenge = useCallback((trainerId: string) => {
    const next = beginTrainerBattle(trainerId, game);
    if (!next) {
      // beginTrainerBattle 仅在训练师数据缺失或队伍构造失败时返回 null（ companions 恒有基底伙伴）。
      setError('这场挑战暂时无法开始，请重新打开面板或稍后再试。');
      return;
    }
    settledRef.current = false;
    setSettlement(null);
    setError(null);
    setMessage(`你与${activePet(next).name}合体！「${next.trainer.dialogue.preBattle}」`);
    setBattle(next);
  }, [game]);

  // 结算（一次性）：终拍落盘后 battle.result 变为 won/lost，此处登记奖励与疲劳。
  useEffect(() => {
    if (!battle || battle.result === 'choose' || settledRef.current) return;
    settledRef.current = true;
    const rewards = trainerRewards(battle);
    // 战斗疲劳：按各出战宠物损失体力登记（宠物公园未解锁时 recordBattleWear 静默跳过）。
    for (const pet of battle.team) {
      const lost = pet.max - pet.hp;
      if (lost > 0) recordBattleWear(pet.id, lost);
    }
    if (battle.result === 'won') {
      const victory = recordTrainerVictory(
        battle.trainer.id, battle.trainer.type === 'gym', rewards.cores, rewards.badge ?? undefined,
      );
      setSettlement({
        firstWin: victory.firstWin,
        coresGained: victory.coresGained,
        badgeGranted: victory.badgeGranted,
        title: rewards.title && titleName(rewards.title),
      });
      toast(
        `击败了${battle.trainer.name}！回响碎片 +${victory.coresGained}` +
        (victory.badgeGranted ? ' · 道馆徽章收入囊中' : '') +
        (rewards.title ? ` · 称号「${titleName(rewards.title)}」` : ''),
        'success',
      );
    } else {
      // 与道馆败北同口径：显式清零野外连胜。
      recordBattleLoss();
      setSettlement(null);
      toast(`惜败于${battle.trainer.name}。整顿伙伴再来挑战。`, 'warning');
    }
    refreshGameState();
  }, [battle]);

  /** 一个回合：玩家选技能 → 引擎产出不可变 beat 序列 → 逐拍回放（busy 锁）。 */
  const choose = (skill: ChallengeSkill) => {
    if (!battle || locked.current || battle.result !== 'choose') return;
    const beats = playTrainerTurn(battle, skill);
    if (!beats.length) return;
    locked.current = true;
    setBusy(true);
    const show = (index: number) => {
      const beat = beats[index];
      if (!beat) {
        locked.current = false;
        setBusy(false);
        return;
      }
      setMessage(beat.text);
      const impact = () => { setBattle(beat.state); setMessage(beat.text); };
      const finish = () => show(index + 1);
      if (onBeat) { onBeat(beat, impact, finish); return; }
      beatTimer.current = window.setTimeout(() => {
        impact();
        beatTimer.current = window.setTimeout(() => {
          beatTimer.current = null;
          finish();
        }, 360);
      }, 280);
    };
    show(0);
  };

  const retry = () => {
    if (battle) challenge(battle.trainer.id);
  };

  const backToList = () => {
    setBattle(null);
    setSettlement(null);
    setMessage('');
    setError(null);
  };

  /* ------------------------------------------------------------- 列表视图 */
  if (!battle) {
    return (
      <Dialog open onClose={onClose} wide bodyScroll title="训练师挑战"
        eyebrow={`已击败 ${defeatedCount}/${TRAINERS.length} · 知识伙伴前三位出战 · 首胜解锁称号`}>
        <div className="trn">
          {error && <p className="trn__error" role="alert">{error}</p>}
          <div className="trn__regions">
            {REGION_GROUPS.map(group => (
              <section key={group.region} className="trn__region" aria-label={group.regionName}>
                <h3>{group.regionName}<small>{group.trainers.length} 位训练师</small></h3>
                <div className="trn__grid">
                  {group.trainers.map(trainer => {
                    const defeated = Boolean(game.defeatedEnemies[trainer.id]);
                    const badgeId = trainer.rewards.badge;
                    const badgeOwned = badgeId ? Boolean(game.gymBadges?.[badgeId]) : false;
                    const theme = knowledgeById(trainer.knowledgeTheme)?.title ?? trainer.knowledgeTheme;
                    return (
                      <article key={trainer.id} className="trn-card" data-type={trainer.type}
                        style={{ '--trn-accent': trainer.accent } as CSSProperties}>
                        <header>
                          <strong>{trainer.name}</strong>
                          <span className="trn-card__type">{trainer.type === 'gym' ? '道馆' : '流浪'}</span>
                          <span className="trn-card__element">{trainer.element}系</span>
                        </header>
                        <p className="trn-card__title">{trainer.title} · 知识主题「{theme}」</p>
                        <p className="trn-card__dialogue">「{trainer.dialogue.greet}」</p>
                        <ul className="trn-card__team" aria-label="训练师队伍">
                          {trainer.team.map(member => (
                            <li key={member.speciesId}>
                              {companionById(member.speciesId)?.name ?? member.speciesId} · {member.rank} 阶
                            </li>
                          ))}
                        </ul>
                        <footer>
                          <span className="trn-card__rewards">
                            碎片 ×{defeated ? Math.round(trainer.rewards.cores * 0.35) : trainer.rewards.cores}
                            {badgeId && (badgeOwned ? ' · 徽章已收集' : ' · 徽章')}
                            {trainer.rewards.title && ` · ${defeated ? '已获得' : '称号'}「${titleName(trainer.rewards.title)}」`}
                          </span>
                          <button type="button" onClick={() => challenge(trainer.id)}>
                            {defeated ? '再次挑战' : '发起挑战'}
                          </button>
                        </footer>
                        {defeated && <small className="trn-card__record">已击败 · 重复挑战碎片折算</small>}
                      </article>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        </div>
      </Dialog>
    );
  }

  /* ------------------------------------------------------------- 战斗视图 */
  const trainer = battle.trainer;
  const foe = activeFoe(battle);
  const pet = activePet(battle);
  const won = battle.result === 'won';
  const lost = battle.result === 'lost';
  const finished = won || lost;

  return (
    <Dialog open onClose={onClose} wide bodyScroll dismissible={!busy} closeOnBackdrop={!busy}
      title={`训练师挑战 · ${trainer.name}`}
      eyebrow={`${trainer.title} · ${trainer.element}系 · 第 ${battle.turn - Number(finished)} 回合`}>
      <div {...commandFocus} className="trn trn--battle" style={{ '--trn-accent': trainer.accent } as CSSProperties}>
        <div className="trn__arena">
          <div className="trn-side">
            <div className="trn-side__name">
              <VoyageIcon name={elementIcon(pet.element)} />
              <strong>{pet.name}</strong>
              <span>{pet.element}系 · {pet.rank} 阶</span>
            </div>
            <HpBar hp={pet.hp} max={pet.max} />
            <div className="trn-side__meta">
              <span>{pet.hp} / {pet.max} · 共鸣 {pet.charge}/3</span>
              <div className="trn-pips" aria-label="我方队伍">
                {battle.team.map((member, index) => (
                  <i key={member.id} data-alive={member.hp > 0 ? 'true' : 'false'}
                    data-active={index === battle.playerActive ? 'true' : 'false'}
                    title={`${member.name} ${member.hp}/${member.max}`} />
                ))}
              </div>
            </div>
          </div>
          <div className="trn__vs" aria-hidden="true">VS</div>
          <div className="trn-side trn-side--foe">
            <div className="trn-side__name">
              <VoyageIcon name={elementIcon(foe.element)} />
              <strong>{foe.name}</strong>
              <span>{foe.element}系 · {foe.rank} 阶</span>
            </div>
            <HpBar hp={foe.hp} max={foe.max} foe />
            <div className="trn-side__meta">
              <span>{foe.hp} / {foe.max}</span>
              <div className="trn-pips" aria-label="训练师队伍">
                {battle.roster.map((unit, index) => (
                  <i key={`${unit.id}-${index}`} data-alive={unit.hp > 0 ? 'true' : 'false'}
                    data-active={index === battle.active ? 'true' : 'false'}
                    title={`${unit.name} ${unit.hp}/${unit.max}`} />
                ))}
              </div>
            </div>
          </div>
        </div>

        <p className="trn__report" role="status" aria-live="polite">
          <strong>{busy ? message
            : won ? '挑战成功！'
            : lost ? '挑战失败…'
            : message || `「${trainer.dialogue.preBattle}」`}</strong>
        </p>

        {!finished && <ChallengeFusion pet={pet} busy={busy} onCast={() => choose('fusion')} />}
        {!finished && (
          <div className="trn__moves" role="group" aria-label="选择技能">
            {coreSkills.map(id => {
              const move = challengeMoves[id];
              return (
                <button key={id} type="button" data-skill={id} disabled={busy || !challengeMoveReady(pet, id)} onClick={() => choose(id)}>
                  <VoyageIcon name={skillIcon(pet, id)} />
                  <span><b>{id === 'signature' ? pet.signature : move.name}</b><small>{move.note}</small></span>
                  <em>{id === 'pulse' ? '∞' : pet.uses[id]}</em>
                </button>
              );
            })}
          </div>
        )}

        {finished && !busy && (
          <div className="trn__outcome" data-outcome={battle.result}>
            {won ? (
              <>
                <strong>击败了 {trainer.name}！</strong>
                <p className="trn__dialogue">「{trainer.dialogue.defeat}」</p>
                {settlement ? (
                  <ul className="trn__rewards">
                    <li>回响碎片 +{settlement.coresGained}{settlement.firstWin ? '' : '（重复挑战折算）'}</li>
                    {settlement.badgeGranted && <li>道馆徽章收入囊中</li>}
                    {settlement.title && <li>获得称号「{settlement.title}」</li>}
                    {settlement.firstWin && <li className="trn__first">首次击败！额外经验入账</li>}
                  </ul>
                ) : <p>结算中…</p>}
                <div className="trn__actions">
                  <button type="button" onClick={retry}>再次挑战</button>
                  <button type="button" onClick={backToList}>返回训练师列表</button>
                  <button type="button" onClick={onClose}>返回世界</button>
                </div>
              </>
            ) : (
              <>
                <strong>败给了 {trainer.name}…</strong>
                <p className="trn__dialogue">「{trainer.dialogue.victory}」</p>
                <div className="trn__actions">
                  <button type="button" onClick={retry}>重整旗鼓，再试一次</button>
                  <button type="button" onClick={backToList}>返回训练师列表</button>
                  <button type="button" onClick={onClose}>暂时撤退</button>
                </div>
              </>
            )}
          </div>
        )}

        {!finished && (
          <div className="trn__tools">
            <small>风克潮 · 潮克岩 · 岩克风 · 体力耗尽后自动与下一位伙伴合体</small>
            <button type="button" disabled={busy} onClick={onClose}>
              <VoyageIcon name="exit" />离开
            </button>
          </div>
        )}
      </div>
    </Dialog>
  );
}

export default TrainerPanel;
