import { playtest } from '@/app/playtest';
import { isProtectedItem, type listFullStacks, type SaleQuantity } from '../state/inventory';
import { countItem, ITEMS, ITEM_STACK_MAX, type Inventory, type ItemId } from '../state/items';
import { ItemArt } from './ItemArt';

const marks = {
  buy: 'M3 10h18l-2 10H5L3 10Zm3 0 4-7m8 7-4-7M2 10h20M9 14l.4 3m5.6-3-.4 3',
  sell: 'M12 4v16m-4 0h8M3 7l9-2 9 2M5 7l-3 7h6L5 7Zm14 0-3 7h6l-3-7ZM2 14q3 5 6 0m8 0q3 5 6 0M11 3h2',
  craft: 'M9 3h6m-5 0v6l-6 9q-1 3 2 3h12q3 0 2-3l-6-9V3M7 14c4-3 6 3 10 0m-7 3h.1m4 1h.1M18 7h4m-2-2v4',
  orders: 'M5 4h12q3 0 3 3v10l-3 4H4q-3 0-2-4l1-2h12l-1 3q0 3 3 3M5 15V4q-1-2-3 0v3h3m4 1h7m-7 4h4',
  gem: 'M12 2 4 9l8 13 8-13-8-7ZM4 9h16M12 2 9 9l3 13 3-13-3-7Z',
  fame: 'm7 14-2 8 5-3 2 2 2-2 5 3-2-8M12 2l3 2 3 .5.5 3 1.5 2.5-2 3-.5 2.5-3 .5-2.5 2-2.5-2-3-.5L6 13l-2-3 1.5-2.5.5-3L9 4l3-2Zm0 4 1.3 3L16 10l-2.7 1L12 14l-1.3-3L8 10l2.7-1L12 6Z',
  back: 'M20 12H4l7-7m-7 7 7 7',
  next: 'm9 5 7 7-7 7',
  tick: 'm4 12 5 6L20 6',
  lock: 'M5 10h14v11H5Zm3 0V7a4 4 0 0 1 8 0v3m-4 4v3',
  compass: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-5-4-3 5-5 3 3-5 5-3ZM12 1v3m0 16v3M1 12h3m16 0h3',
};

export function MarketMark({ name }: { name: keyof typeof marks }) {
  return <svg className="mr-mark" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65"
    strokeLinejoin="round" strokeLinecap="round" aria-hidden="true" focusable="false">
    <path d={marks[name]} />
  </svg>;
}

export function Price({ value }: { value: number }) {
  return <span className="mr-price" title="回响碎片"><MarketMark name="gem" />{value}</span>;
}

export type ReliefOffer = { id: ItemId; count: SaleQuantity };

export function StockRelief({ stacks, offer, choose, confirm }: {
  stacks: ReturnType<typeof listFullStacks>;
  offer?: ReliefOffer;
  choose: (offer?: ReliefOffer) => void;
  confirm: () => void;
}) {
  const verb = playtest ? '移出' : '卖出';
  return <section className="mr-relief ec-section" aria-label="整理行囊">
    <header><strong>整理行囊</strong><span>已满 {stacks.length} 种</span></header>
    <p>{playtest ? '试玩可按需整理，移出物品不会获得碎片。' : '腾出空位后可再领奖。穿环奖励需要重新飞完航线。'}</p>
    {stacks.map(({ item, unitPrice }) => {
      const count = offer?.id === item.id ? offer.count : undefined;
      const rare = isProtectedItem(item.id);
      return <article className="ec-row" key={item.id}>
        <ItemArt id={item.id} size={40} />
        <div className="ec-row__main">
          <strong>{item.name} ×{ITEM_STACK_MAX}</strong>
          <small>{rare && '稀有 · '}{playtest ? '移出后不返还碎片' : `每件可换 ${unitPrice} 回响碎片`}</small>
        </div>
        <div className="ec-row__side">
          {([1, 10] as const).map(n => <button key={n} type="button" className="ec-btn"
            aria-label={`${verb}${item.name} ${n} 件`} aria-pressed={count === n}
            onClick={() => choose({ id: item.id, count: n })}>{verb} {n} 件</button>)}
        </div>
        {count && <div className="mr-offer">
          <span role="status">{rare && '稀有物品，建议只腾出所需空位。'}{verb}「{item.name}」{count} 件后还剩 {ITEM_STACK_MAX - count} 件
            {playtest ? '，无法撤销。' : `，得 ${count * unitPrice} 回响碎片。`}</span>
          <div className="ec-row__side">
            <button type="button" className="ec-btn" onClick={() => choose()}>取消</button>
            <button type="button" className="ec-btn" aria-label={`确认${verb}${item.name} ${count} 件`}
              onClick={confirm}>确认{verb}</button>
          </div>
        </div>}
      </article>;
    })}
  </section>;
}

export function BatchPicker({ value, max, unit, onChange }: {
  value: number; max: number; unit: string; onChange: (n: number) => void;
}) {
  return <div className="mr-picker" role="group" aria-label="交易数量">
    <button type="button" aria-label="减少数量" disabled={value <= 1} onClick={() => onChange(value - 1)}>−</button>
    <output aria-live="polite">{value} {unit}</output>
    <button type="button" aria-label="增加数量" disabled={value >= max} onClick={() => onChange(value + 1)}>＋</button>
    <button type="button" disabled={value >= max} onClick={() => onChange(Math.min(max, value + 5))}>+5</button>
    <button type="button" disabled={value >= max} onClick={() => onChange(max)}>最多</button>
  </div>;
}

export function Materials({ inventory, needs, quantity, source, findMaterial }: {
  inventory?: Inventory;
  needs: readonly { itemId: ItemId; count: number }[];
  quantity: number;
  findMaterial?: (id: ItemId) => void;
  source: (id: ItemId) => { verb: string; go: () => void } | undefined;
}) {
  return <ul className="mr-needs" aria-label="所需物品">
    {needs.map(({ itemId, count }) => {
      const item = ITEMS[itemId];
      const have = countItem(inventory, itemId);
      const need = count * quantity;
      const route = source(itemId);
      return <li key={itemId} data-short={!playtest && have < need}>
        <ItemArt id={itemId} size={33} />
        <span>{item.name}</span>
        {playtest ? <strong aria-label={`配方用量 ${need}，试玩免消耗`}>×{need}</strong>
          : <strong aria-label={`持有 ${have}，需要 ${need}`}>{have} / {need}
            {have < need && <small>缺 {need - have}</small>}</strong>}
        {findMaterial && item.type === 'material' && route?.verb !== '寻材' &&
          <button type="button" aria-label={'寻材' + item.name} title={'寻材' + item.name}
            onClick={() => findMaterial(itemId)}><MarketMark name="compass" /><span>寻材</span></button>}
        {route && <button type="button" aria-label={route.verb + item.name} onClick={route.go}>
          {route.verb === '寻材' && <MarketMark name="compass" />}{route.verb}
        </button>}
      </li>;
    })}
  </ul>;
}
