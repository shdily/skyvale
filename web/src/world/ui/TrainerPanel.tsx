import { useEffect, useState, type CSSProperties } from 'react';
import { Dialog } from '@/ui/components';
import { toast } from '@/app/toast';
import { recordBattleLoss, recordTrainerVictory, refreshGameState, useGameState } from '@/app/gameState';
import { weakTo, species } from '../combat/petBattle';
import { healthAfter, trainerMatch } from '../combat/actionMatches';
import type { ActionResult, ActionStart } from '../combat/actionTypes';
import { createActionRequest, recordAction } from '../rpg/battleRecord';
import { companionById } from '../rpg/modelCompanions';
import { recordBattleWear } from '../rpg/petPark';
import {
  TRAINERS, activeFoe, activePet, trainerRewards,
  type TrainerBattle, type TrainerDef,
} from '../rpg/trainerBattle';
import {
  beginTrainerBattleExtended, rematchScale, strategyFor, trainerUnlock,
} from '../rpg/trainerAI';
import { VoyageIcon, type VoyageMark } from './VoyageIcon';
import './trainer-panel.css';

type Props = {
  onClose: () => void;
  onAction: ActionStart;
};

interface Settlement {
  firstWin: boolean;
  coresGained: number;
  badgeGranted: string | null;
  title: string | null;
}

const elementIcon = (element: string): VoyageMark =>
  element === '风' ? 'flight' : element === '潮' ? 'sail' : 'evade';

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

export function TrainerPanel({ onClose, onAction }: Props) {
  const game = useGameState();
  const [battle, setBattle] = useState<TrainerBattle | null>(null);
  const [settlement, setSettlement] = useState<Settlement | null>(null);
  const [report, setReport] = useState<ActionResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [request] = useState(createActionRequest);
  useEffect(() => request.cancel, [request]);

  const defeatedCount = TRAINERS.filter(trainer => game.defeatedEnemies[trainer.id]).length;
  function challenge(trainerId: string) {
    if (request.busy) return;
    const rematch = game.defeatedEnemies[trainerId] ? 1 : 0;
    const next = beginTrainerBattleExtended(trainerId, game, rematch);
    if (!next) {
      setError('这场挑战暂时无法开始，请重新打开面板或稍后再试。');
      return;
    }
    const startedAt = Date.now();
    setRunning(true);
    setError(null);
    const accepted = request.start(onAction, trainerMatch(next), result => {
      setRunning(false);
      if (result.outcome === 'fled') {
        backToList();
        return;
      }
      const completed: TrainerBattle = {
        ...next, playerActive: result.active, active: result.enemy, result: result.outcome,
        team: healthAfter(next.team, result.team), roster: healthAfter(next.roster, result.foes),
      };
      recordAction('trainer', next.trainer.name, startedAt, result);
      settle(completed);
      setReport(result);
      setBattle(completed);
    });
    if (!accepted) {
      setRunning(false);
      setError('暂时无法进入场地，请稍后再试。');
    }
  }

  function settle(battle: TrainerBattle) {
    const rewards = trainerRewards(battle);
    // 战斗疲劳：按各出战宠物损失体力登记（栖风牧原未解锁时 recordBattleWear 静默跳过）。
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
        title: victory.firstWin && rewards.title ? titleName(rewards.title) : null,
      });
      toast(
        `击败了${battle.trainer.name}！回响碎片 +${victory.coresGained}` +
        (victory.badgeGranted ? ' · 星曜徽章收入囊中' : '') +
        (victory.firstWin && rewards.title ? ` · 称号「${titleName(rewards.title)}」` : ''),
        'success',
      );
    } else {
      // 与试炼庭败北同口径：显式清零野外连胜。
      recordBattleLoss();
      setSettlement(null);
      toast(`惜败于${battle.trainer.name}。整顿伙伴再来挑战。`, 'warning');
    }
    refreshGameState();
  }

  function backToList() {
    setBattle(null);
    setSettlement(null);
    setReport(null);
    setError(null);
  }

  if (running) return null;
  /* ------------------------------------------------------------- 列表视图 */
  if (!battle || !report) {
    return (
      <Dialog open onClose={onClose} wide bodyScroll title="旅人切磋"
        eyebrow={`已击败 ${defeatedCount}/${TRAINERS.length} · 小队前三位出战 · 首胜解锁称号`}>
        <div className="trn">
          {error && <p className="trn__error" role="alert">{error}</p>}
          <div className="trn__regions">
            {REGION_GROUPS.map(group => (
              <section key={group.region} className="trn__region" aria-label={group.regionName}>
                <h3>{group.regionName}<small>{group.trainers.length} 位训练师</small></h3>
                <div className="trn__grid">
                  {group.trainers.map(trainer => {
                    const defeated = Boolean(game.defeatedEnemies[trainer.id]);
                    const access = trainerUnlock(trainer, game);
                    const badgeId = trainer.rewards.badge;
                    const badgeOwned = badgeId ? Boolean(game.gymBadges?.[badgeId]) : false;
                    const lead = companionById(trainer.team[0]?.speciesId);
                    const opening = lead && species[lead.id][0];
                    const weakness = opening && weakTo(opening);
                    return (
                      <article key={trainer.id} className="trn-card" data-type={trainer.type}
                        style={{ '--trn-accent': trainer.accent } as CSSProperties}>
                        <header>
                          <strong>{trainer.name}</strong>
                          <span className="trn-card__type">{{ aggressive: '强攻', defensive: '守御', balanced: '均衡' }[strategyFor(trainer).strategy]}</span>
                          <span className="trn-card__element">{trainer.element}系</span>
                        </header>
                        <p className="trn-card__title">{trainer.title}{opening && ` · 首发${opening}系，弱${weakness}`}</p>
                        <p className="trn-card__dialogue">「{trainer.dialogue.greet}」</p>
                        <ul className="trn-card__team" aria-label="训练师队伍">
                          {trainer.team.map(member => (
                            <li key={member.speciesId}>
                              {companionById(member.speciesId)?.name ?? '神秘伙伴'} · {member.rank} 阶
                            </li>
                          ))}
                        </ul>
                        <footer>
                          <span className="trn-card__rewards">
                            碎片 ×{defeated ? Math.round(trainer.rewards.cores * 0.35) : trainer.rewards.cores}
                            {badgeId && (badgeOwned ? ' · 徽章已收集' : ' · 徽章')}
                            {trainer.rewards.title && ` · ${defeated ? '已获得' : '称号'}「${titleName(trainer.rewards.title)}」`}
                          </span>
                          <button type="button" disabled={!access.unlocked} title={access.unlocked ? undefined : access.reason}
                            onClick={() => challenge(trainer.id)}>
                            {defeated ? '再次挑战' : access.unlocked ? '发起挑战' : '未解锁'}
                          </button>
                        </footer>
                        {!access.unlocked && <small className="trn-card__rewards">{access.reason}</small>}
                        {defeated && <small className="trn-card__record">再战强度 ×{rematchScale(1)} · 碎片按 35% 结算</small>}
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
  /* ------------------------------------------------------------- 战报 */
  const trainer = battle.trainer;
  const foe = activeFoe(battle);
  const pet = activePet(battle);
  const won = battle.result === 'won';
  const retry = () => challenge(trainer.id);

  return (
    <Dialog open onClose={onClose} wide bodyScroll
      title={'旅人切磋 · ' + trainer.name}
      eyebrow={trainer.title + ' · ' + trainer.element + '系 · 用时 ' + report.seconds.toFixed(2) + ' 秒'}>
      <div className="trn trn--battle" style={{ '--trn-accent': trainer.accent } as CSSProperties}>
        {error && <p className="trn__error" role="alert">{error}</p>}
        <div className="trn__arena">
          <div className="trn-side">
            <div className="trn-side__name">
              <VoyageIcon name={elementIcon(pet.element)} />
              <strong>{pet.name}</strong>
              <span>{pet.element}系 · {pet.rank} 阶</span>
            </div>
            <HpBar hp={pet.hp} max={pet.max} />
            <div className="trn-side__meta">
              <span>{pet.hp} / {pet.max}</span>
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
        <p className="trn__report" role="status">
          最高连击 {report.bestCombo} · 精准闪避 {report.perfect} 次 · 伤害 {report.damage}
        </p>
        <div className="trn__outcome" data-outcome={battle.result}>
          {won ? (
            <>
              <strong>击败了 {trainer.name}！</strong>
              <p className="trn__dialogue">「{trainer.dialogue.defeat}」</p>
              {settlement ? (
                <ul className="trn__rewards">
                  <li>回响碎片 +{settlement.coresGained}{settlement.firstWin ? '' : '（重复挑战折算）'}</li>
                  {settlement.badgeGranted && <li>星曜徽章收入囊中</li>}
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
      </div>
    </Dialog>
  );
}

export default TrainerPanel;
