import { useMemo, useState } from 'react';
import { Button, Card, CardHead, Tag } from '@/ui/components';
import { toast } from '@/app/toast';
import { refreshGameState, useGameState } from '@/app/gameState';
import { playtest } from '@/app/playtest';
import { cx } from '@/shared/utils';
import { PartnerMark } from './PartnerMark';
import { CareFeedback, CarePose, useCareResponse, VisitControl, type CareGesture, type CareProps } from './CareResponse';
import type { PetInstance } from '../rpg/petBreeding';
import { companionById, MODEL_COMPANIONS, type CompanionId } from '../rpg/modelCompanions';
import {
  BOND_MAX,
  CATCH_DAILY_LIMIT,
  CATCH_LANES,
  CATCH_THROWS,
  FEED_DAILY_LIMIT,
  FOODS,
  PLAY_DAILY_LIMIT,
  REST_DAILY_LIMIT,
  TOYS,
  bondCritChance,
  bondTier,
  buyFood,
  canVisitPark,
  cancelCatchGame,
  catchRound,
  emptyParkState,
  feedPet,
  finishCatchGame,
  parkRemaining,
  parkUnlockHint,
  playWithPet,
  restPet,
  startCatchGame,
  unlockPark,
  type CatchRound,
} from '../rpg/petPark';
import './pet-park.css';

/**
 * 苍岚之境 · 栖风牧原面板（群岛式公园互动入口）。
 *
 * - petId 命名空间 = 旅途伙伴 CompanionId（petPark 内部以 companionById 校验，
 *   与野外精灵 uid 是两套 id 空间，绝不混排）。
 * - 落盘机制：feedPet/buyFood/playWithPet/restPet/startCatchGame/finishCatchGame
 *   内部都直接 commit → writeSaveRecord('game')（内存即时生效），但不会通知
 *   gameState 订阅者；因此每次互动后必须 refreshGameState() 重建快照，
 *   本面板通过 useGameState 订阅自动重渲染，状态展示一律读快照 game.petPark。
 * - 接球小游戏是确定性玩法：startCatchGame 落盘 seed，catchRound(seed) 可完整
 *   重建路线（含跨会话续局）；UI 不引入任何 Math.random / Date.now。
 *   玩法为「记忆飞行路线 → 依次选道」：peek 展示整条路线，收起后逐球选道，
 *   选满 CATCH_THROWS 球自动 finishCatchGame 结算（命中数换回响碎片 + 亲密度）。
 * - 每日上限（喂养/玩耍/休息/接球）由逻辑层裁决；UI 在达上限时禁用按钮并提示，
 *   其余失败原因（体力不足/库存不足等）走 toast 透传逻辑层 message。
 * - 事件驱动渲染，无每帧分配；R5：面板卸载即随伙伴中心 Dialog 一起销毁。
 */

const LANE_LABELS = ['左道', '中道', '右道'] as const;
const LANE_ICONS = ['←', '↑', '→'] as const;
const FOOD_STOCK_CAP = 9;

export function PetParkPanel({ onClose, onCareAction, onCareCheck, onVisitPet, pets = [] }: CareProps & {
  onClose: () => void; pets?: readonly PetInstance[];
}) {
  const game = useGameState();
  const [chosen, setChosen] = useState<CompanionId | null>(() => companionById(game.petPark?.pendingCatch?.petId)?.id ?? null);
  /** 接球对局已提交的选道（0..2）；对局持久化在 pendingCatch，选道仅存内存。 */
  const [picks, setPicks] = useState<readonly number[]>([]);
  /** 接球「偷看飞行路线」阶段开关。 */
  const [peek, setPeek] = useState(false);

  const park = useMemo(() => game.petPark ?? emptyParkState(), [game.petPark]);
  const pending = park.pendingCatch;
  // A resumed round belongs to the original player, even if the dialog was closed mid-game.
  const selected = companionById(pending?.petId)?.id ?? chosen;
  const { response, respond, check, clear } = useCareResponse(selected ?? '', onCareAction, undefined, onCareCheck);
  const feedback = (section: string) => <CareFeedback response={response} section={section}>
    {selected && <PartnerMark id={selected}/>}
  </CareFeedback>;
  /** 确定性重建进行中/上一局的路线（seed 随对局落盘，选道不落地）。 */
  const round: CatchRound | null = useMemo(
    () => (pending ? catchRound(pending.seed) : null),
    [pending],
  );
  const caught = picks.length > 0 && round?.throws[picks.length - 1]?.lane === picks[picks.length - 1];

  const feedsLeft = parkRemaining(park.daily.feeds, FEED_DAILY_LIMIT);
  const playsLeft = parkRemaining(park.daily.plays, PLAY_DAILY_LIMIT);
  const restsLeft = parkRemaining(park.daily.rests, REST_DAILY_LIMIT);
  const gamesLeft = parkRemaining(park.daily.games, CATCH_DAILY_LIMIT);

  const run = (result: { ok: boolean; message: string }, gesture?: CareGesture, section = '') => {
    toast(result.message, result.ok ? 'success' : 'warning');
    refreshGameState();
    respond(result, gesture, section);
  };

  const handleFeed = (foodId: string) => {
    if (selected && check('feed', 'food')) run(feedPet(selected, foodId), 'feed', 'food');
  };
  const handlePlay = (toyId: string) => {
    const gesture = toyId === 'bounce-ball' ? 'ball' : toyId === 'breeze-kite' ? 'kite' : 'feather';
    if (selected && check(gesture, 'play')) run(playWithPet(selected, toyId), gesture, 'play');
  };
  const handleRest = () => {
    if (selected && check('nap', 'rest')) run(restPet(selected), 'nap', 'rest');
  };

  const handleStartCatch = () => {
    if (!selected || pending || !check('ball', 'catch')) return;
    const result = startCatchGame(selected);
    run(result, undefined, 'catch');
    if (!result.ok) return;
    setPicks([]);
    setPeek(false);
  };
  const handlePick = (lane: number) => {
    if (!round || !pending || peek || picks.length >= round.throws.length) return;
    const next = [...picks, lane];
    setPeek(false);
    if (next.length === round.throws.length) {
      if (next.some((pick, i) => pick === round.throws[i].lane) && !check('ball', 'catch')) return;
      const result = finishCatchGame(next);
      run(result, result.hits ? 'ball' : undefined, 'catch');
      setPicks([]);
    } else {
      setPicks(next);
    }
  };
  const handleCancelCatch = () => {
    run(cancelCatchGame(), undefined, 'catch');
    setPicks([]);
    setPeek(false);
  };

  const petDef = selected ? companionById(selected) : null;
  const petState = selected
    ? park.pets[selected] ?? { bond: 0, stamina: BOND_MAX, mood: 60, tired: false }
    : null;
  const tier = petState ? bondTier(petState.bond) : null;

  return (
    <Card className="park">
      <CardHead
        title="栖风牧原"
        meta={<Tag tone="quiet">安全区 · 不会遇到野外异象</Tag>}
        action={<Button size="sm" variant="quiet" onClick={onClose}>离开牧原</Button>}
      />

      <div className="park__body">
        {!canVisitPark(park) ? (
          <section className="park__locked" aria-label="牧原尚未开放">
            <p className="park__locked-title">牧原的大门还紧闭着</p>
            <p className="park__locked-hint">{parkUnlockHint()}</p>
            <Button variant="primary" onClick={() => run(unlockPark())}>打开牧原大门</Button>
          </section>
        ) : (
          <>
            <section className="park__section" aria-label="选择伙伴">
              <div className="park__head">
                <h4>我的伙伴</h4>
                {pending ? <Tag tone="quiet">接球结束后可换伙伴</Tag> : selected && (
                  <Button size="sm" variant="quiet" onClick={() => { setChosen(null); clear(); }}>重选伙伴</Button>
                )}
              </div>
              <div className="park__chips">
                {MODEL_COMPANIONS.map((pet) => {
                  const owned = (game.companions[pet.id] ?? 0) >= 1;
                  const bond = park.pets[pet.id]?.bond ?? 0;
                  return (
                    <button
                      key={pet.id}
                      type="button"
                      className={cx('park__chip', selected === pet.id && 'is-on')}
                      disabled={!owned || !!pending}
                      title={owned ? pet.role : '尚未收服——去野外交朋友吧'}
                      onClick={() => { setChosen(pet.id); clear(); setPicks([]); setPeek(false); }}
                    >
                      {pet.name}
                      {owned && bond > 0 && <em>亲密 {bond}</em>}
                    </button>
                  );
                })}
              </div>
              {!selected && <p className="park__hint">选择一位伙伴开始照料：喂食、玩耍、休息或玩接球小游戏。</p>}
              {!pending && onVisitPet && pets.length > 0 && <VisitControl pets={pets} onVisitPet={onVisitPet} />}
            </section>

            {selected && petDef && petState && tier && (
              <>
                <section className="park__section" aria-label="伙伴状态">
                  <div className="park__head">
                    <h4>{petDef.name} · 状态</h4>
                    {petState.tired && <Tag tone="danger">疲乏</Tag>}
                    <Tag tone={tier.label === '心有灵犀' ? 'accent' : 'default'}>{tier.label}</Tag>
                  </div>
                  <div className="park__stats">
                    <div className="park__stat">
                      <span className="park__stat-label">
                        亲密度 {Math.round(petState.bond)}/{BOND_MAX}
                        <em>暴击加成 +{(bondCritChance(petState.bond) * 100).toFixed(1)}%</em>
                      </span>
                      <div className="park__meter">
                        <div className="park__meter-fill is-bond" style={{ width: `${petState.bond}%` }} />
                      </div>
                    </div>
                    <div className="park__stat">
                      <span className="park__stat-label">体力 {Math.round(petState.stamina)}/{BOND_MAX}</span>
                      <div className="park__meter">
                        <div
                          className={cx('park__meter-fill', 'is-stamina', petState.stamina < 35 && 'is-low')}
                          style={{ width: `${petState.stamina}%` }}
                        />
                      </div>
                    </div>
                    <div className="park__stat">
                      <span className="park__stat-label">心情 {Math.round(petState.mood)}/{BOND_MAX}</span>
                      <div className="park__meter">
                        <div className="park__meter-fill is-mood" style={{ width: `${petState.mood}%` }} />
                      </div>
                    </div>
                  </div>
                  <div className="park__daily">
                    <Tag tone="quiet">喂食剩 {feedsLeft}/{FEED_DAILY_LIMIT}</Tag>
                    <Tag tone="quiet">玩耍剩 {playsLeft}/{PLAY_DAILY_LIMIT}</Tag>
                    <Tag tone="quiet">休息剩 {restsLeft}/{REST_DAILY_LIMIT}</Tag>
                    <Tag tone="quiet">接球剩 {gamesLeft}/{CATCH_DAILY_LIMIT}</Tag>
                  </div>
                </section>

                <div className="park__grid">
                  <section className="park__section" aria-label="喂食">
                    <div className="park__head">
                      <h4>喂食</h4>
                      <span className="park__head-note">
                        {playtest ? '试玩不限次数 · 免费补给' : feedsLeft > 0 ? `今日剩 ${feedsLeft} 次 · 回响碎片 ${game.cores}` : '今日已达上限'}
                      </span>
                    </div>
                    {FOODS.map((food) => {
                      const stock = park.food[food.id] ?? 0;
                      return (
                        <div key={food.id} className="park__item">
                          <div className="park__item-main">
                            <span className="park__item-name">{food.name}<em>库存 ×{stock}</em></span>
                            <span className="park__item-note">{food.note}</span>
                            <span className="park__item-fx">
                              亲密 +{food.bond} · 体力 +{food.stamina} · 心情 +{food.mood}
                            </span>
                          </div>
                          <div className="park__item-actions">
                            <Button
                              size="sm"
                              variant="subtle"
                              disabled={feedsLeft <= 0 || stock <= 0}
                              title={feedsLeft <= 0 ? '今日已达上限，明天再来' : stock <= 0 ? '库存不足，先购买一份' : `喂${food.name}`}
                              onClick={() => handleFeed(food.id)}
                            >
                              喂食
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={stock >= FOOD_STOCK_CAP || (!playtest && game.cores < food.cost)}
                              title={stock >= FOOD_STOCK_CAP ? `库存已满（每种最多 ${FOOD_STOCK_CAP} 份）` : playtest ? '免费领取一份' : `用回响碎片购买（${food.cost} 枚）`}
                              onClick={() => run(buyFood(food.id), undefined, 'food')}
                            >
                              {playtest ? '领取' : `购买 · ${food.cost}`}
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                    {feedback('food')}
                  </section>

                  <section className="park__section" aria-label="玩耍">
                    <div className="park__head">
                      <h4>玩耍</h4>
                      <span className="park__head-note">
                        {playtest ? '试玩不限次数' : playsLeft > 0 ? `今日剩 ${playsLeft} 次（接球也占次数）` : '今日已达上限'}
                      </span>
                    </div>
                    {TOYS.map((toy) => (
                      <div key={toy.id} className="park__item">
                        <div className="park__item-main">
                          <span className="park__item-name">{toy.name}</span>
                          <span className="park__item-note">{toy.note}</span>
                          <span className="park__item-fx">
                            心情 +{toy.mood} · 亲密 +{toy.bond} · 体力 -{toy.cost}
                          </span>
                        </div>
                        <div className="park__item-actions">
                          <Button
                            size="sm"
                            variant="subtle"
                            disabled={playsLeft <= 0}
                            title={playsLeft <= 0 ? '今日已达上限，明天再来' : `和${petDef.name}一起玩${toy.name}`}
                            onClick={() => handlePlay(toy.id)}
                          >
                            一起玩
                          </Button>
                        </div>
                      </div>
                    ))}
                    {feedback('play')}
                  </section>

                  <section className="park__section" aria-label="休息">
                    <div className="park__head">
                      <h4>休息</h4>
                      <span className="park__head-note">
                        {playtest ? '试玩不限次数' : restsLeft > 0 ? `今日剩 ${restsLeft} 次` : '今日已达上限'}
                      </span>
                    </div>
                    <div className="park__item">
                      <div className="park__item-main">
                        <span className="park__item-name">宠物窝小睡</span>
                        <span className="park__item-note">恢复满体力并解除疲乏，战斗后最好用到</span>
                      </div>
                      <div className="park__item-actions">
                        <Button
                          size="sm"
                          variant="subtle"
                          disabled={restsLeft <= 0}
                          title={restsLeft <= 0 ? '今日已达上限，明天再来' : '让伙伴好好睡一觉'}
                          onClick={handleRest}
                        >
                          休息
                        </Button>
                      </div>
                    </div>
                    {feedback('rest')}
                  </section>

                  <section className="park__section" aria-label="接球小游戏">
                    <div className="park__head">
                      <h4>接球小游戏</h4>
                      <span className="park__head-note">
                        最佳 {park.bestCatch}/{CATCH_THROWS} ·{' '}
                        {playtest ? '试玩不限局数' : gamesLeft > 0 ? `今日剩 ${gamesLeft} 局` : '今日已达上限'}
                      </span>
                    </div>
                    {round && pending ? (
                      <div className="park__catch">
                        <div className="care-catch">
                          <CarePose response={{ serial: picks.length, gesture: caught ? 'ball' : undefined }}>
                            <PartnerMark id={selected}/>
                          </CarePose>
                          <p className="park__catch-note" role="status">
                            {petDef.name} 的接球 · 第 {Math.min(picks.length + 1, round.throws.length)}/{round.throws.length} 球
                            {picks.length > 0 && <><br/>{caught ? '接住了！' : '差一点，再试一球。'}</>}
                          </p>
                        </div>
                        {peek ? (
                          <>
                            <div className="park__seq">
                              {round.throws.map((throw_, index) => (
                                <span key={index} className="park__seq-item">
                                  {LANE_ICONS[throw_.lane]}
                                  {LANE_LABELS[throw_.lane]}
                                </span>
                              ))}
                            </div>
                            <p className="park__catch-note">记住飞行路线，然后收起路线开始接球！</p>
                            <Button size="sm" variant="ghost" onClick={() => setPeek(false)}>
                              收起路线，开始接球
                            </Button>
                          </>
                        ) : (
                          <>
                            <div className="park__dots" aria-hidden="true">
                              {Array.from({ length: round.throws.length }, (_, index) => (
                                <span key={index} className={cx('park__dot', index < picks.length && 'is-done')} />
                              ))}
                            </div>
                            <div className="park__lanes">
                              {Array.from({ length: CATCH_LANES }, (_, lane) => (
                                <Button
                                  key={lane}
                                  size="sm"
                                  variant="subtle"
                                  className="park__lane"
                                  onClick={() => handlePick(lane)}
                                >
                                  {LANE_ICONS[lane]} {LANE_LABELS[lane]}
                                </Button>
                              ))}
                            </div>
                            <Button size="sm" variant="ghost" onClick={() => setPeek(true)}>偷看飞行路线</Button>
                            <Button size="sm" variant="quiet" onClick={handleCancelCatch}>放弃本局{!playtest && '（不返还次数）'}</Button>
                          </>
                        )}
                      </div>
                    ) : (
                      <>
                        <p className="park__catch-note">
                          玩具会飞过三条跑道：先偷看并记住整条飞行路线，再凭记忆依次选道接住它。
                          每局 {CATCH_THROWS} 球，命中越多回响碎片越多，全对还有完美奖励。
                        </p>
                        <Button
                          size="sm"
                          variant="primary"
                          disabled={gamesLeft <= 0 || playsLeft <= 0}
                          title={gamesLeft <= 0 || playsLeft <= 0
                            ? '今日已达上限（接球占用玩耍与小游戏次数），明天再来'
                            : `开始一局接球（占用 1 次玩耍 + 1 次小游戏额度）`}
                          onClick={handleStartCatch}
                        >
                          开始接球
                        </Button>
                      </>
                    )}
                    {feedback('catch')}
                  </section>
                </div>
              </>
            )}

            {response?.section === '' && <p className="park__status" role="status">{response.message}</p>}
          </>
        )}
      </div>
    </Card>
  );
}
