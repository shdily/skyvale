import { useCallback, useMemo, useState } from 'react';
import { Dialog } from '@/ui/components';
import { playtest } from '@/app/playtest';
import { toast } from '@/app/toast';
import { refreshGameState, type GameSnapshot } from '@/app/gameState';
import {
  SHOP_CURRENCY_LABEL, buyItem, listShop,
} from '../state/inventory';
import { ITEM_TYPE_LABELS } from '../state/items';
import './econ-panels.css';

/**
 * 晴岚物语 · 商店面板（经济线修复 P1-3 的 UI 接线）。
 *
 * 消费 inventory.ts 的 listShop / buyItem（shopContent.json 价目表），
 * 货币为回响碎片（game.cores）。购买成功后 refreshGameState 刷新快照；
 * playtest 模式下 buyItem 免费（引擎内建口径，本面板不重复实现）。
 *
 * 渲染约定：货架「渲染时现读」（listShop 同步读档 + 持有数），
 * game 快照或本地 version 变化即重算；无定时器、无每帧分配。
 */

export interface ShopPanelProps {
  /** gameState 快照（提供 cores 余额展示）。 */
  game: GameSnapshot;
  onClose: () => void;
}

export function ShopPanel({ game, onClose }: ShopPanelProps) {
  /** 购买后本地兜底刷新（refreshGameState 通常已触发快照更新，双保险）。 */
  const [version, setVersion] = useState(0);

  const shops = useMemo(() => listShop(), [game, version]);

  const handleBuy = useCallback((shopId: string, itemId: string, itemName: string, price: number) => {
    const result = buyItem(shopId, itemId);
    if (!result.ok) {
      toast(result.reason ?? '购买失败', 'warning');
      return;
    }
    toast(playtest ? `试玩领取「${itemName}」` : `购入「${itemName}」，花费${SHOP_CURRENCY_LABEL} ×${price}`, 'success');
    refreshGameState();
    setVersion((value) => value + 1);
  }, []);

  return (
    <Dialog open onClose={onClose} wide bodyScroll title="商店"
      eyebrow={playtest ? '自由试玩 · 补给不消耗碎片' : `我的${SHOP_CURRENCY_LABEL} ${game.cores}`}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {shops.map(({ shop, listings }) => (
          <section key={shop.id} className="ec-section" aria-label={shop.title}>
            <header className="ec-section__head">
              <div className="ec-shop-head" style={{ flex: 1 }}>
                <strong>{shop.title}</strong>
                <span>{shop.npcName}</span>
              </div>
            </header>
            <p className="ec-section__hint">{shop.hint}</p>
            <div className="ec-list">
              {listings.map((listing) => {
                const affordable = playtest || game.cores >= listing.price;
                return (
                  <article key={listing.item.id} className="ec-row">
                    <div className="ec-row__main">
                      <strong>{listing.item.name}</strong>
                      <small>{listing.item.desc}</small>
                    </div>
                    <div className="ec-row__side">
                      <span className="ec-tag">{ITEM_TYPE_LABELS[listing.item.type]}</span>
                      <span className="ec-owned">持有 {listing.owned}</span>
                      <span className="ec-price">{listing.price} 碎片</span>
                      <button type="button" className="ec-btn" disabled={!affordable}
                        aria-label={`${playtest ? '领取' : '购买'}${listing.item.name}`}
                        onClick={() => handleBuy(shop.id, listing.item.id, listing.item.name, listing.price)}>
                        {playtest ? '领取' : affordable ? '购买' : '碎片不足'}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </Dialog>
  );
}

export default ShopPanel;