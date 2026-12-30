import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Dialog } from '@/ui/components';
import { playtest } from '@/app/playtest';
import { toast } from '@/app/toast';
import { refreshGameState, type GameSnapshot } from '@/app/gameState';
import {
  PLAYTEST_REFILL, SHOP_CURRENCY_LABEL, buyItem, listFullStacks, listSellable, listShop,
  refillPlaytestSupplies, sellFromFullStack, sellItem, supplyRoom,
} from '../state/inventory';
import { countItem, ITEMS, ITEM_STACK_MAX, ITEM_TYPE_LABELS, type ItemEntry, type ItemId } from '../state/items';
import { craftItem, fulfillOrder, getWorkshop } from '../state/workshop';
import { ItemArt } from './ItemArt';
import { BatchPicker, MarketMark, Materials, Price, StockRelief, type ReliefOffer } from './MerchantParts';
import './merchant.css';

export interface ShopPanelProps {
  game: GameSnapshot;
  onClose: () => void;
  initialShopId?: string;
  onFindMaterial?: (id: ItemId) => void;
}

const sections = {
  buy: { name: playtest ? '领取' : '买入', heading: '行旅市集' },
  sell: { name: playtest ? '移出' : '出售', heading: '行囊回收' },
  craft: { name: '药剂台', heading: '杜衡的药剂台' },
  orders: { name: '委托单', heading: '市集委托' },
} as const;

type Mode = keyof typeof sections;
type Workshop = ReturnType<typeof getWorkshop>;
type Entry = {
  key: string;
  item: ItemEntry;
  owned: number;
  price: number;
  max: number;
  blocked?: string;
} & (
  | { mode: 'buy'; shopId: string }
  | { mode: 'sell' }
  | { mode: 'craft'; recipe: Workshop['recipes'][number] }
  | { mode: 'orders'; order: Workshop['orders'][number] }
);

type Trail = { mode: Mode; key: string; quantity: number };
const sellVerb = playtest ? '移出' : '卖出';
const buyVerb = playtest ? '领取' : '购买';

// Read once per transaction, never on pointer motion or quantity adjustments.
// Limits here drive the preview. The economy layer rechecks every transaction.
function readCounter(game: GameSnapshot) {
  const shops = listShop();
  const stacks = listFullStacks();
  const workshop = getWorkshop();
  const buy: Entry[] = shops.flatMap(({ shop, listings }) => listings.map(({ item, price, owned }): Entry => {
    const room = playtest ? Math.max(1, supplyRoom(owned)) : ITEM_STACK_MAX - owned;
    const limit = price && !playtest ? Math.floor(game.cores / price) : room;
    return { mode: 'buy', key: shop.id + '/' + item.id, shopId: shop.id, item, owned,
      price: playtest ? 0 : price, max: Math.min(room, limit),
      blocked: !room ? '已满' : !limit ? '碎片不足' : undefined };
  }));
  const sell: Entry[] = listSellable().map(({ item, owned, unitPrice }) => ({
    mode: 'sell', key: 'sell/' + item.id, item, owned, price: unitPrice, max: owned,
  }));
  const craft: Entry[] = workshop.recipes.map(recipe => {
    const id = recipe.itemId;
    const owned = countItem(game.inventory, id);
    const blocked = playtest ? undefined : workshop.reputation < recipe.reputation ? `需声望 ${recipe.reputation}`
      : owned + recipe.count > ITEM_STACK_MAX ? '行囊空间不足'
      : recipe.needs.some(need => countItem(game.inventory, need.itemId) < need.count) ? '材料不足'
      : game.cores < recipe.fee ? '碎片不足' : recipe.max < 1 ? '材料不足' : undefined;
    return { mode: 'craft', key: 'craft/' + recipe.id, item: { id, ...ITEMS[id] }, owned,
      price: recipe.fee, max: playtest ? Math.max(1, Math.floor(supplyRoom(owned) / recipe.count)) : recipe.max,
      blocked, recipe };
  });
  const orders: Entry[] = workshop.orders.map(order => {
    const id = order.needs[0].itemId;
    return { mode: 'orders', key: order.id, item: { id, ...ITEMS[id] }, owned: 0, order,
      price: order.cores, max: order.ready && !order.done ? 1 : 0,
      blocked: order.done ? '已交付' : !order.ready ? '待准备' : undefined };
  });
  return { shops, stacks, workshop, buy, sell, craft, orders };
}

function EntryButton({ row, active, onSelect }: {
  row: Entry; active: boolean; onSelect: (row: Entry) => void;
}) {
  const label = row.mode === 'orders' ? row.order.title : row.item.name;
  return <button type="button" className="mr-entry" data-item={row.item.id} data-kind={row.item.type}
    aria-label={`查看${label}`} aria-pressed={active} onClick={() => onSelect(row)}>
    <span className="mr-mini"><ItemArt id={row.item.id} size={50} /></span>
    <span className="mr-line">
      <strong>{label}</strong>
      {row.mode === 'orders' ? <small>{row.order.resident} · {row.blocked ?? '可交付'}</small>
        : row.mode === 'craft' ? <small>{playtest ? '免材料调制' : row.blocked ?? `可调制 ${row.max} 份`}</small>
        : <small>{row.blocked ?? `持有 ${row.owned}`}</small>}
    </span>
    {row.mode === 'orders' && row.order.done ? <MarketMark name="tick" />
      : row.mode === 'craft' && row.blocked?.startsWith('需声望') ? <MarketMark name="lock" />
      : <Price value={row.price} />}
  </button>;
}

export function ShopPanel({ game, onClose, initialShopId, onFindMaterial }: ShopPanelProps) {
  const [revision, setRevision] = useState(0);
  const counter = useMemo(() => readCounter(game), [game, revision]);
  const [mode, setMode] = useState<Mode>('buy');
  const [shopId, setShopId] = useState(() =>
    counter.shops.some(({ shop }) => shop.id === initialShopId) ? initialShopId : undefined);
  const [selection, setSelection] = useState<{ key: string; owned?: number }>();
  const [peek, setPeek] = useState(false);
  const [trail, setTrail] = useState<Trail[]>([]);
  const [quantity, setQuantity] = useState(1);
  const [review, setReview] = useState<{ key: string; owned: number; amount: number }>();
  const [offer, setOffer] = useState<ReliefOffer>();
  const [notice, setNotice] = useState<{ ok: boolean; message: string }>();
  const shelf = useRef<HTMLDivElement>(null);
  const receipt = useRef<HTMLElement>(null);
  const restore = useRef(false);
  const back = useRef<HTMLButtonElement>(null);
  const { shops, stacks, workshop } = counter;
  const entries = mode === 'buy' && shopId
    ? counter.buy.filter(row => row.mode === 'buy' && row.shopId === shopId)
    : counter[mode];
  const selected = entries.find(row => row.key === selection?.key);
  const row = selected ?? entries[0];
  const readyToConfirm = review && review.key === row?.key;
  const stale = selected && selection?.owned !== undefined && selected.owned !== selection.owned;
  const amount = Math.max(1, Math.min(quantity, row?.max ?? 1));
  const total = (row?.price ?? 0) * amount;
  const stocked = playtest && (row?.mode === 'buy' || row?.mode === 'craft') && supplyRoom(row.owned) === 0;
  const ownedAfter = row && row.owned + (stocked ? 0 : amount * (row.mode === 'craft' ? row.recipe.count : row.mode === 'sell' ? -1 : 1));
  const sourceShop = row?.mode === 'buy' ? shops.find(({ shop }) => shop.id === row.shopId)?.shop : undefined;
  const canTrade = row && row.max > 0 && !row.blocked;
  const status = row?.mode === 'orders' ? row.order.done ? '已交付' : '交付'
    : row?.mode === 'buy' ? buyVerb : row?.mode === 'sell' ? sellVerb : '调制';
  const name = row?.mode === 'orders' ? row.order.title : row?.item.name;

  // On a narrow screen the catalogue stays mounted so Back restores its scroll position.
  useLayoutEffect(() => {
    if (receipt.current) receipt.current.scrollTop = 0;
    if (restore.current) {
      shelf.current?.querySelector<HTMLButtonElement>('.mr-entry[aria-pressed=true]')?.focus();
      restore.current = false;
    } else if (peek && selected) {
      const focusTarget = back.current?.offsetWidth ? back.current : receipt.current;
      focusTarget?.focus({ preventScroll: true });
    }
  }, [selected?.key, mode, shopId, peek]);

  function reset() {
    setOffer(undefined);
    setReview(undefined);
    setNotice(undefined);
    setQuantity(1);
  }

  function switchTo(next: Mode, filter?: string) {
    reset();
    setPeek(false);
    setMode(next);
    setShopId(filter);
    setTrail([]);
    setSelection(undefined);
    if (shelf.current) shelf.current.scrollTop = 0;
  }

  function openEntry(entry: Entry, fromSource = false) {
    reset();
    setTrail(fromSource && row ? [...trail, { mode, key: row.key, quantity: amount }] : []);
    setPeek(true);
    setMode(entry.mode);
    if (fromSource && entry.mode === 'buy') setShopId(entry.shopId);
    setSelection({ key: entry.key, owned: entry.owned });
  }

  function goBack() {
    reset();
    const origin = trail.at(-1);
    if (origin) {
      setMode(origin.mode);
      setTrail(trail.slice(0, -1));
      setSelection({ key: origin.key });
      setQuantity(origin.quantity);
      return;
    }
    restore.current = true;
    setPeek(false);
  }

  function recheck() {
    setRevision(n => n + 1);
    refreshGameState();
  }

  function cancel() {
    reset();
    setSelection(selected ? { key: selected.key } : undefined);
    recheck();
  }

  function finish(ok: boolean, message: string) {
    reset();
    setNotice({ ok, message });
    setSelection(selected ? { key: selected.key } : undefined);
    toast(message, ok ? 'success' : 'warning');
    // Successful writes already publish a fresh GameSnapshot.
    if (ok) setRevision(value => value + 1);
    else recheck();
  }

  function confirmRelief() {
    if (!offer) return;
    const result = sellFromFullStack(offer.id, offer.count);
    const message = result.ok
      ? `已腾出 ${offer.count} 个空位${result.earned ? '，回响碎片 +' + result.earned : ''}。`
      : result.reason;
    finish(result.ok, message);
  }

  function commit() {
    if (!row || !canTrade) return;
    if (stale || (readyToConfirm && (review.amount !== amount || review.owned !== row.owned))) {
      finish(false, '持有数量已变化，请重新确认。');
      return;
    }
    const expectedOwned = selection?.key === row.key ? selection.owned ?? row.owned : row.owned;
    if (row.mode === 'buy') {
      const result = buyItem(row.shopId, row.item.id, amount, expectedOwned);
      const message = playtest ? result.received ? `试玩领取「${name}」×${result.received}` : `「${name}」库存充足，未增加数量。`
        : `购入「${name}」×${amount}，花费${SHOP_CURRENCY_LABEL} ×${total}`;
      finish(result.ok, result.ok ? message : result.reason ?? '购买失败');
      return;
    }
    if (playtest && (row.mode === 'craft' || row.mode === 'orders')) {
      const result = row.mode === 'craft' ? craftItem(row.recipe.id, amount, expectedOwned) : fulfillOrder(row.order.id);
      finish(result.ok, result.message);
      return;
    }
    if (!review || !readyToConfirm) {
      setOffer(undefined);
      setNotice(undefined);
      setReview({ key: row.key, amount, owned: expectedOwned });
      return;
    }
    const result = row.mode === 'craft' ? craftItem(row.recipe.id, amount, review.owned)
      : row.mode === 'sell' ? sellItem(row.item.id, amount, review.owned)
      : fulfillOrder(row.order.id);
    finish(result.ok, result.message);
  }

  function source(id: ItemId) {
    if (mode === 'orders') {
      const recipe = counter.craft.find(entry => entry.item.id === id);
      if (recipe && recipe.mode === 'craft' && recipe.recipe.reputation <= workshop.reputation) return { verb: '调制', go: () => openEntry(recipe, true) };
    }
    const listing = counter.buy.find(entry => entry.item.id === id);
    if (listing) return { verb: buyVerb, go: () => openEntry(listing, true) };
    if (ITEMS[id].type === 'material' && onFindMaterial) return { verb: '寻材', go: () => onFindMaterial(id) };
  }

  const needs = row?.mode === 'craft' ? row.recipe.needs : row?.mode === 'orders' ? row.order.needs : undefined;
  const reason = row?.mode === 'craft' ? row.recipe.reason : row?.mode === 'orders' ? row.order.reason
    : row?.blocked === '已满' ? '行囊已满。可先在货架上方整理行囊。'
    : row?.blocked ? `还差 ${row.price - game.cores} 枚回响碎片。` : undefined;
  const action = readyToConfirm ? `确认${status}` : status;
  const subtitle = row?.mode === 'orders' ? row.order.resident
    : row ? ITEM_TYPE_LABELS[row.item.type] + (sourceShop ? ' · ' + sourceShop.npcName : '') : '';
  const completed = workshop.orders.filter(order => order.done).length;
  const prior = trail.at(-1);
  const returnLabel = prior ? '返回' + sections[prior.mode].name : '返回列表';

  return (
    <Dialog open onClose={onClose} wide bodyScroll title="商店"
      eyebrow={<span className="mr-hero">
        <strong>{sections[mode].heading}</strong>
        <span className="mr-wallet">
          <span>{playtest ? '自由试玩 · 免费补给' : <><MarketMark name="gem" />{SHOP_CURRENCY_LABEL} <b>{game.cores}</b></>}</span>
          {!playtest && <span><MarketMark name="fame" />声望 <b>{workshop.reputation}</b></span>}
        </span>
      </span>}>
      <div className="merchant" data-mode={mode} data-preview={Boolean(peek && selected)}
        onKeyDown={event => {
          if (event.key !== 'Escape') return;
          if (offer || review) cancel();
          else if (back.current?.offsetWidth) goBack();
          else return;
          event.stopPropagation();
          event.preventDefault();
        }}>
        <nav className="mr-nav" aria-label="市集">
          {(Object.keys(sections) as Mode[]).map(key =>
            <button type="button" key={key} aria-pressed={key === mode} onClick={() => switchTo(key, shopId)}>
              <MarketMark name={key} />{sections[key].name}
            </button>)}
        </nav>

        <div className="mr-counter">
          <div className="mr-catalog">
            {mode === 'buy' ? <div className="mr-filter" role="group" aria-label="选择店铺">
              <button type="button" aria-pressed={!shopId} onClick={() => switchTo('buy')}>全部</button>
              {shops.map(({ shop }) => <button type="button" key={shop.id} title={shop.hint}
                aria-label={shop.title} aria-pressed={shop.id === shopId} onClick={() => switchTo('buy', shop.id)}>
                {shop.npcName.split(' · ')[0]}
              </button>)}
            </div> : <div className="mr-guide">
              {mode === 'orders' ? playtest ? <><strong>试玩委托</strong><span>不限次数，不消耗物品</span></>
                : <><strong>今日委托 · {completed} / {workshop.orders.length}</strong><span>每日更新</span></>
                : mode === 'craft' ? <><strong>配方 · {entries.length}</strong><span>{playtest ? '全部开放，免材料和工费' : '交付委托可解锁新配方'}</span></>
                : <><strong>{playtest ? '可移出' : '可出售'} · {entries.length}</strong><span>{playtest ? '试玩移出不返还碎片' : '稀有物品已保护'}</span></>}
            </div>}

            <div ref={shelf} className="mr-shelf">
              {playtest && mode === 'buy' && <div className="mr-grid">
                <button type="button" className="mr-entry" data-kind="evolution" onClick={() => {
                  const result = refillPlaytestSupplies();
                  finish(result.ok, result.message);
                }}>
                  <span className="mr-mini"><ItemArt id="sky-plume" size={50} /></span>
                  <span className="mr-line">
                    <strong>一键补给 · 每种补至 {PLAYTEST_REFILL} 件</strong>
                    <small>含进化道具、星尘和技能碎片</small>
                  </span>
                  <MarketMark name="buy" />
                </button>
              </div>}
              {stacks.length > 0 && (mode === 'buy' || mode === 'sell') &&
                <StockRelief stacks={stacks} offer={offer} confirm={confirmRelief} choose={next => {
                  if (!next) return cancel();
                  setReview(undefined);
                  setNotice(undefined);
                  setOffer(next);
                }} />}
              {mode === 'buy' ? shops.filter(({ shop }) => !shopId || shop.id === shopId).map(({ shop }) =>
                <section className="mr-vendor" aria-label={shop.title} key={shop.id}>
                  <h3>{shop.title}<span>{shop.npcName}</span></h3>
                  <div className="mr-grid">
                    {entries.filter(entry => entry.mode === 'buy' && entry.shopId === shop.id).map(entry =>
                      <EntryButton key={entry.key} row={entry} active={entry === row} onSelect={openEntry} />)}
                  </div>
                </section>)
                : entries.length ? <div className="mr-grid">
                  {entries.map(entry => <EntryButton key={entry.key} row={entry} active={entry === row} onSelect={openEntry} />)}
                </div>
                : <div className="mr-empty"><MarketMark name="sell" /><strong>{playtest ? '暂无可移出的物品' : '行囊里暂无可出售的物品'}</strong>
                  <p>稀有道具会自动保留。装满 {ITEM_STACK_MAX} 件后，可在整理行囊中腾出空位。</p>
                  <button type="button" onClick={() => switchTo('buy')}>去市集看看</button>
                </div>}
            </div>
          </div>

          {row && <section ref={receipt} tabIndex={-1} className="mr-receipt" aria-label="交易预览">
            <button type="button" ref={back} className="mr-back" data-trail={trail.length > 0}
              onClick={goBack}><MarketMark name="back" />{returnLabel}</button>
            <div className="mr-detail" key={row.key} data-kind={row.item.type}>
              <div className="mr-feature">
                <span className="mr-stage">
                  <ItemArt id={row.item.id} size={96} />
                  {row.mode === 'orders' && <span className="mr-seal"><MarketMark name={row.order.done ? 'tick' : 'orders'} /></span>}
                </span>
                <div>
                  <small>{subtitle}</small>
                  <h3>{name}</h3>
                  {row.mode === 'orders' ? <b>{row.order.done ? '已交付' : '今日委托'}</b>
                    : <span>持有 {row.owned} / {ITEM_STACK_MAX}</span>}
                </div>
              </div>
              <p>{row.mode === 'orders' ? row.order.story : row.item.desc}</p>
              {row.mode === 'buy' && row.item.type === 'material' && onFindMaterial &&
                <button type="button" className="mr-find" aria-label={`寻材${row.item.name}`}
                  onClick={() => onFindMaterial(row.item.id)}><MarketMark name="compass" />前往采集</button>}
              {row.mode === 'orders' && row.order.done &&
                <p className="mr-stamped"><MarketMark name="tick" />已收取酬谢</p>}
              {needs && !(row.mode === 'orders' && row.order.done) && <div className="mr-list">
                <div><strong>{row.mode === 'orders' ? '交付清单' : stocked ? '调制演示' : row.mode === 'craft' ? `预计产出 ${amount * row.recipe.count} 件` : '配方'}</strong><span>{playtest ? '试玩免消耗' : '持有 / 所需'}</span></div>
                <Materials inventory={game.inventory} needs={needs} quantity={amount} source={source}
                  findMaterial={onFindMaterial} />
              </div>}
              {row.mode === 'sell' && <small>确认后立即{sellVerb}，无法撤销。{playtest && '试玩移出不返还碎片。'}</small>}
            </div>

            <div className="mr-checkout" data-review={!!readyToConfirm}>
              {notice && <p key={revision} className="mr-notice" role="status" data-ok={notice.ok}>
                {notice.ok && <MarketMark name="tick" />}{notice.message}</p>}
              {stale ? <button type="button" className="mr-primary" onClick={cancel}>持有数量已变化，重新查看</button>
                : <>
                  {stocked && <p className="mr-notice" data-ok>库存充足，试玩不再增加数量。</p>}
                  {canTrade && !stocked && !readyToConfirm && row.mode !== 'orders' &&
                    <BatchPicker value={amount} max={row.max} unit={row.mode === 'craft' ? '份' : '件'}
                      onChange={value => { setNotice(undefined); setOffer(undefined); setQuantity(value); }} />}
                  {reason && <p className="mr-reason">{reason}</p>}
                  {readyToConfirm && <p className="mr-review" role="status">
                    {row.mode === 'orders' ? `按清单交付「${name}」所需的物品？`
                      : row.mode === 'craft' ? `使用清单中的材料，调制「${name}」×${row.recipe.count * amount}？`
                      : `${sellVerb}「${name}」${amount} 件后还剩 ${ownedAfter} 件，无法撤销。`}
                  </p>}
                  <div className="mr-ledger">
                    <span>{row.mode === 'orders' ? playtest ? '可重复交付' : `声望 +${row.order.reputation}`
                      : canTrade ? `持有 ${row.owned} → ${ownedAfter}` : `持有 ${row.owned}`}</span>
                    <strong>{row.mode === 'craft' ? '工费' : row.mode === 'orders' ? '酬金' : row.mode === 'sell' ? '收入' : '合计'}
                      <Price value={total} /></strong>
                  </div>
                  <div className="mr-actions">
                    {readyToConfirm && <button type="button" onClick={cancel}>取消</button>}
                    <button type="button" className="mr-primary" disabled={!canTrade}
                      aria-label={`${action}${name}`} onClick={commit}>
                      <MarketMark name={readyToConfirm || (row.mode === 'orders' && row.order.done) ? 'tick' : mode} />
                      {row.blocked ?? action}{canTrade && row.mode !== 'orders' && ` ×${amount}`}
                    </button>
                  </div>
                </>}
            </div>
          </section>}
        </div>
      </div>
    </Dialog>
  );
}

export default ShopPanel;
