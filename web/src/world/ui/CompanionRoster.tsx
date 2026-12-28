import { useFieldLayout } from './FieldParty';
import { PartnerAlbum } from './PartnerAlbum';
import { PartnerMark } from './PartnerMark';
import { forwardRef, memo, useEffect, useId, useImperativeHandle, useState, type CSSProperties } from 'react';
import { hasLowRenderingCapacity } from '@/app/settings';
import { Button, Dialog } from '@/ui/components';
import { evolutionStageView } from '../rpg/evolution';
import { formPreview, growthAction } from './albumUtils';
import { battleParty, PARTY_SIZE, placeInParty } from '../rpg/battleParty';
import type { CompanionId } from '../rpg/modelCompanions';
import { species, type PetFighter } from '../combat/petBattle';
import './companion-roster.css';
import './battle-party.css';

interface CompanionRosterEntry {
  id: CompanionId;
  fighter: PetFighter;
  name: string;
  role: string;
  description: string;
  accent: string;
  shape?: string;
  stage?: number;
  bond?: number;
  rank: number;
  rankCap: number;
  nextCost: number;
  abilityLabel: string;
  nextUnlock: string | null;
  /** Legacy display labels are accepted but deliberately ignored. */
  trainingLabel?: string;
}

export interface CompanionRosterProps {
  owned: readonly CompanionRosterEntry[];
  activeId: string | null;
  order?: readonly CompanionId[];
  onArrange: (order: readonly CompanionId[] | null) => void;
  cores: number;
  onEquip: (id: string) => void;
  onTrain: (id: string) => void;
  onGestures?: () => void;
  onClose: () => void;
}

export interface CompanionRosterControls { setOpen(open: boolean): void }

type LineupProps = Pick<CompanionRosterProps, 'owned' | 'activeId' | 'order' | 'onArrange'>;

function PartyEditor({owned, activeId, order, onArrange, onReturn}:LineupProps & {onReturn:()=>void}) {
  const [slot,setSlot] = useState(0);
  const [feedback,setFeedback] = useState('');
  const ranks = Object.fromEntries(owned.map(p=>[p.id,p.rank]));
  const ids = battleParty(ranks,activeId,order);
  const selected = Math.min(slot,ids.length-1);
  const find = (id: CompanionId) => owned.find(p=>p.id===id)!;
  const place = (i:number) => i===0 ? '首发' : '后备 '+i;
  const header = feedback || (order ? '首发与同行独立' : '自动 · 同行优先');
  const choose = (p: CompanionRosterEntry) => {
    const oldSlot = ids.indexOf(p.id);
    onArrange(placeInParty(ids,selected,p.id));
    setFeedback(p.name+' · '+place(selected)+(oldSlot>=0 && oldSlot!==selected?'已交换':'已设定'));
  };
  return <>
    <div className="companion-roster__summary">
      <Button size="sm" className="party-toggle" onClick={onReturn}>返回名册</Button>
      <span className="party__rule">风克潮 · 潮克岩 · 岩克风</span>
      <Button size="sm" variant="ghost" className="party-reset" disabled={!order}
        onClick={()=>{onArrange(null);setSlot(0);setFeedback('已恢复 · 同行优先');}}>恢复自动</Button>
    </div>
    <section className="party" aria-label="出战编队">
      <div className="party__line" role="group" aria-label="选择出战位置">
        <div className="party__caption"><strong>出战队伍</strong><span>{ids.length} / {PARTY_SIZE}</span></div>
        <div className="party__slots">
          {ids.map((id,i)=>{
            const p=find(id);
            return <button type="button" className="party__slot" key={i} data-slot={i} data-pet={id}
              style={{'--pet':p.accent} as CSSProperties} aria-pressed={i===selected}
              aria-label={place(i)+' · '+p.name} onClick={()=>{setSlot(i);setFeedback('');}}>
              <PartnerMark id={p.id}/>
              <span><small>{place(i)}</small><b>{p.name}</b></span>
            </button>;
          })}
        </div>
        {ids.length<PARTY_SIZE && <p className="party__empty">结伴后自动补入空位</p>}
      </div>
      <div className="party__bench">
        <div className="party__caption">
          <strong>安排{place(selected)}</strong><span>{owned.length===1?'当前仅一位伙伴':'点选替换 · 队内互换'}</span>
        </div>
        <div className="party__choices" role="group" aria-label="选择伙伴">
          {owned.map(p=>{
            const member=ids.indexOf(p.id);
            const [element,signature]=species[p.id];
            return <button type="button" key={p.id} className="party__choice" data-pet={p.id}
              data-element={element} data-member={member>=0} style={{'--pet':p.accent} as CSSProperties}
              aria-pressed={member===selected} aria-label={p.name+' · '+element+'系 · '+signature+' · '+(member<0?'未上阵':place(member))}
              onClick={()=>choose(p)}>
              <PartnerMark id={p.id}/><span><b>{p.name}</b><small>{element}系 · {p.rank} 阶</small></span>
              {member>=0 && <i aria-hidden="true">{member===0?'★':member}</i>}
            </button>;
          })}
        </div>
      </div>
      <div className="party__foot">
        <span role="status">{header}</span>
        <span>{owned.length>6?'上下滑动 · 共 '+owned.length+' 位伙伴':'同行 · '+owned.find(p=>p.id===activeId)?.name}</span>
      </div>
    </section>
  </>;
}

const CompanionCard = memo(function CompanionCard({ entry, active, cores, onEquip, onTrain, onGestures }: {
  entry: CompanionRosterEntry;
  active: boolean;
  cores: number;
  onEquip: (id: string) => void;
  onTrain: (id: string) => void;
  onGestures?: () => void;
}) {
  const growthHintId = useId();
  const maxRank = entry.rank >= entry.rankCap;
  const shortfall = maxRank ? 0 : Math.max(0, entry.nextCost - cores);
  const form = evolutionStageView(entry.id, entry.stage ?? 0);
  const preview = formPreview(entry.id, entry.stage);
  const action = growthAction(entry.rank, entry.rankCap, entry.nextCost);

  return (
    <article className="companion-roster__card" data-active={active}
      style={{'--pet-ink':form.formAccent} as CSSProperties}>
      <div
        className="companion-roster__portrait"
        style={{ '--companion-accent': form.formAccent } as CSSProperties}
        aria-hidden="true"
      >
        <PartnerMark id={entry.id} />
      </div>
      <div className="companion-roster__bio">
        <h3>{form.formName}</h3>
        <p>{entry.role} · {entry.rank}/{entry.rankCap} 阶</p>
        <p>亲密度 {entry.bond ?? 0}/10</p>
      </div>
      <div className="companion-roster__ability">
        <strong>{entry.abilityLabel}</strong>
        <p>{entry.description}</p>
        {preview && <p className="companion-roster__evolution">进化 · {preview}</p>}
        {entry.nextUnlock && !maxRank && <p className="companion-roster__unlock">{entry.nextUnlock}</p>}
      </div>
      <div className="companion-roster__actions">
        <Button
          size="sm"
          variant={active ? 'subtle' : 'primary'}
          data-open-gestures={active && onGestures ? true : undefined}
          aria-label={`${form.formName}${active && onGestures ? ' · 互动' : active ? ' · 同行中' : ' · 设为同行'}`}
          onClick={() => active ? onGestures?.() : onEquip(entry.id)}
        >
          {active && onGestures ? '互动' : active ? '同行中' : '设为同行'}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          aria-label={`${form.formName} · ${action}`}
          aria-describedby={shortfall > 0 ? growthHintId : undefined}
          onClick={() => onTrain(entry.id)}
        >
          {action}
        </Button>
        {shortfall > 0 && (
          <p className="companion-roster__shortfall" id={growthHintId}>升阶还差 {shortfall} 枚回响碎片</p>
        )}
      </div>
    </article>
  );
});

export const CompanionRoster = memo(forwardRef<CompanionRosterControls, CompanionRosterProps>(function CompanionRoster(
  { owned, activeId, order, onArrange, cores, onEquip, onTrain, onGestures, onClose }, ref,
) {
  const field = useFieldLayout();
  const active = owned.find((entry) => entry.id === activeId);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  useImperativeHandle(ref, () => ({ setOpen(value) { setOpen(value); if (!value) setEditing(false); } }), []);
  const [prepared, setPrepared] = useState(false);
  useEffect(() => {
    if (!hasLowRenderingCapacity()) return;
    const prepare = () => setPrepared(true);
    if (typeof window.requestIdleCallback === 'function') {
      // In a busy 3D scene the browser can go several seconds without an idle grant.
      const handle = window.requestIdleCallback(prepare, { timeout: 700 });
      return () => window.cancelIdleCallback(handle);
    }
    const timer = window.setTimeout(prepare, 700);
    return () => window.clearTimeout(timer);
  }, []);
  if (!prepared && !open) return null;

  return (
    <Dialog open={open} keepMounted={prepared} wide bodyScroll title={editing ? '出战编队' : '伙伴名册'} onClose={onClose}>
      <div className="companion-roster" data-editing={editing} data-album={(field && !editing && owned.length>0) || undefined}>
        {!editing && <div className="companion-roster__summary">
          <p role="status">{active ? `${evolutionStageView(active.id, active.stage ?? 0).formName} · ${active.rank} 阶 · 同行中` : '尚无同行伙伴'}</p>
          <span><b>{cores.toLocaleString()}</b> 回响碎片</span>
          {owned.length>0 && <Button size="sm" className="party-toggle" onClick={()=>setEditing(true)}>
            出战编队
          </Button>}
        </div>}
        {editing && owned.length ? (
          <PartyEditor onReturn={()=>setEditing(false)} owned={owned} activeId={activeId} order={order} onArrange={onArrange}/>
        ) : field && owned.length ? (
          open && <PartnerAlbum owned={owned} activeId={activeId} cores={cores} onEquip={onEquip} onTrain={onTrain} onGestures={onGestures}/>
        ) : owned.length ? (
          <ul className="companion-roster__grid" aria-label="已收服伙伴">
            {owned.map((entry) => (
              <li key={entry.id}>
                <CompanionCard entry={entry} active={entry.id === activeId} cores={cores}
                  onEquip={onEquip} onTrain={onTrain} onGestures={onGestures} />
              </li>
            ))}
          </ul>
        ) : (
          <div className="companion-roster__empty">
            <span className="companion-roster__empty-seal" aria-hidden="true" />
            <div>
              <strong>等待第一位伙伴</strong>
              <p>到营地附近寻找野生伙伴，也可净化异象收服回响。</p>
            </div>
          </div>
        )}
      </div>
    </Dialog>
  );
}));
