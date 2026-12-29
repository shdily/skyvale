import { Group, MathUtils } from 'three';
import { companionById, type CompanionId } from '../rpg/modelCompanions';
import { enemyById } from '../rpg/rpgContent';
import { SANCTUARIES } from '../rpg/sanctuaries';
import { WILD_HABITATS } from '../rpg/wildHabitats';
import { underLodge } from '../render/lodgeSites';
import { insideHall } from '../render/strongholdSites';
import type { CompanionRange } from './CompanionRoam';
import { FoundationCompanion } from './FoundationCompanion';
import { ModelCompanion } from './ModelCompanion';

type Feet = { readonly x: number; readonly y: number; readonly z: number };
type Ground = (x: number, z: number) => number;
type Family = 'meadow' | 'water' | 'ridge' | 'snow';
type Owned = Readonly<Record<string, number>>;

export interface WanderingFriend {
  readonly id: string;
  readonly petId: CompanionId;
  readonly name: string;
  readonly known: boolean;
  readonly x: number;
  readonly z: number;
}

// One shuffled deck per habitat, independent of the order in which roads
// are visited. Each species has a home even on a fully completed save.
const visitors: Record<Family, readonly CompanionId[]> = {
  meadow: ['foundation', 'moss', 'echo', 'seedbell', 'swift'],
  water: ['mirror', 'shale', 'tide', 'foam-fin', 'prism-moth'],
  ridge: ['kite', 'cavern-spark', 'astral-echo', 'moss', 'swift'],
  snow: ['prism-moth', 'foundation', 'echo', 'kite', 'astral-echo'],
};

// Last two coordinates are the open approach on the actual trail. Clearings
// have at least four metres for turning and are over 140 m apart.
function clearing(id: string, family: Family, x: number, z: number, roadX: number, roadZ: number) {
  return { id, family, x, z, roadX, roadZ };
}
export const FRIEND_CLEARINGS = [
  clearing('heath', 'meadow', -48, 82, -48, 71),
  clearing('wheat', 'meadow', -6.97, 311.44, -11, 305),
  clearing('west', 'meadow', -470.29, 117.73, -466, 124),
  clearing('petals', 'meadow', -401.57, 297.96, -396, 296),
  clearing('glow', 'meadow', -382.1, 517.6, -388, 517.6),
  clearing('spray', 'water', 184.4, 132, 192, 132),
  clearing('windmill', 'water', 225.77, 367.22, 220, 366),
  clearing('whale', 'water', 224.1, -538.6, 230, -538.6),
  clearing('bluff', 'water', -72.75, 438.36, -68.38, 442.32),
  clearing('sails', 'water', 624.52, 428.09, 617, 427),
  clearing('ochre', 'ridge', 430.74, 131.91, 436.57, 131),
  clearing('agate', 'ridge', 449.73, 304.28, 455.55, 303.31),
  clearing('crystal', 'ridge', 855.58, 235.2, 852.19, 240.03),
  clearing('dawn', 'ridge', 847.55, 91.45, 844.04, 86.71),
  clearing('wall', 'ridge', 903.2, -82.9, 903.2, -77),
  clearing('snow', 'snow', -324.92, -318.78, -330.67, -320.11),
  clearing('frost', 'snow', -398.1, -544.6, -404, -544.6),
  clearing('ice', 'snow', 275.78, -320.79, 269.96, -321.76),
  clearing('summit', 'snow', 737.6, -545.6, 730, -545.6),
  clearing('saddle', 'snow', 688.9, -246.8, 683, -246.8),
] as const;
type Clearing = typeof FRIEND_CLEARINGS[number];

export function friendItinerary(fieldSeed: number) {
  let state = fieldSeed >>> 0;
  const decks = new Map<Family, CompanionId[]>();
  return FRIEND_CLEARINGS.map(spot => {
    let deck = decks.get(spot.family);
    if (!deck?.length) {
      deck = [...visitors[spot.family]];
      decks.set(spot.family, deck);
    }
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const [petId] = deck.splice(Math.floor(state / 4294967296 * deck.length), 1);
    const family = visitors[spot.family];
    const alternate = family[(family.indexOf(petId) + 1) % family.length];
    return { spot, petId, alternate, phase: state / 4294967296 * Math.PI * 2 };
  });
}

const welcome: Record<CompanionId, string> = {
  foundation: '摇了摇长尾，低下头来蹭你的手。',
  echo: '哼了两声，等你把曲子接下去。',
  moss: '把壳上刚冒出的两片嫩芽给你看。',
  kite: '抖了抖翅尖，招呼你去追风。',
  mirror: '把一束碎光送到你的掌心。',
  tide: '用鳞片敲出了潮水的节拍。',
  seedbell: '轻摇叶铃，奏起你们初见时的旋律。',
  shale: '朝你点点头，慢慢把脖子伸出石甲。',
  swift: '清脆地叫了一声，朝来风的方向歪了歪头。',
  'cavern-spark': '亮起晶核，像洞窟里为你引路的灯。',
  'foam-fin': '舒展开双鳍，朝你送来一阵凉风。',
  'prism-moth': '朝你轻轻振翅，抖落一点月色。',
  'astral-echo': '回应了你的呼唤，周围响起低低的星鸣。',
};

function greeting(friend: WanderingFriend) {
  const { petId, name } = friend;
  if (friend.known || petId === 'foundation') return name + welcome[petId];
  const habitat = WILD_HABITATS.find(h => h.petId === petId);
  if (habitat) return name + '回应了你。到' + habitat.name + '，' + habitat.cue + '。';
  const place = SANCTUARIES.find(s => s.exclusiveCompanionId === petId);
  if (place) return name + '向你招手。通关「' + place.name + '」就能与它结伴。';
  const source = enemyById(companionById(petId)!.source)!;
  return name + '停下来望着你。净化「' + source.name + '」后，再与它共鸣结伴。';
}

// Reuse the original metre-scale rigs and their foot placement. The world
// anchor already moves the animal, so suppress the owner's shoulder offset.
const independent: CompanionRange = {
  canExploreWithPet: false,
  petPathClear: () => false,
  fitCompanionSlot(_owner, local) {
    local.x = local.z = 0;
    return true;
  },
};

const LOAD = 64, RELEASE = 77, REVEAL = 14, REACH = 4.6;
type Plan = ReturnType<typeof friendItinerary>[number];
interface Visitor {
  actor: FoundationCompanion | ModelCompanion;
  spot: Clearing;
  target: { -readonly [K in keyof WanderingFriend]: WanderingFriend[K] };
  phase: number;
  attentive: boolean;
  greetingTime: number;
  sidestep: number;
}

/** An outdoor encounter is a greeting, never a second recruitment path.
 * No ownership, party, quest, combat or inventory state is mutated here. */
export class WanderingFriends {
  readonly group = new Group();
  private readonly pivot = new Group();
  private readonly surface: { sampleVisualGround: Ground };
  private readonly compact: boolean;
  private readonly plan: ReturnType<typeof friendItinerary>;
  private visitor?: Visitor;
  private wait = 1.5;
  private enabled = false;
  private closed = false;

  constructor(sampleFeet: Ground, compact: boolean, fieldSeed = Math.random() * 4294967296) {
    this.group.name = 'wandering-friends';
    this.compact = compact;
    this.surface = { sampleVisualGround: sampleFeet };
    this.plan = friendItinerary(fieldSeed);
    this.pivot.visible = false;
    this.group.add(this.pivot);
  }

  private enter(plan: Plan, active: string | undefined, owned: Owned) {
    const { spot, phase } = plan;
    const petId = active === plan.petId ? plan.alternate : plan.petId;
    const pet = companionById(petId)!;
    const y = this.surface.sampleVisualGround(spot.x, spot.z);
    if (!Number.isFinite(y)) return;
    const actor = petId === 'foundation' ? new FoundationCompanion(this.compact) : new ModelCompanion();
    if (actor instanceof ModelCompanion) actor.setSpecies(pet);
    actor.hd?.setGroundSampler(this.surface.sampleVisualGround);
    this.pivot.add(actor.group);
    this.pivot.name = 'wandering-' + petId;
    this.pivot.position.set(spot.x, y, spot.z);
    this.pivot.rotation.y = Math.atan2(spot.roadX - spot.x, spot.roadZ - spot.z);
    this.visitor = {
      actor, spot, phase, attentive: false, greetingTime: 0, sidestep: NaN,
      target: { id: 'friend-' + spot.id + '-' + petId, petId, name: pet.name,
        known: !!owned[petId], x: spot.x, z: spot.z },
    };
  }

  private leave() {
    this.pivot.visible = false;
    this.visitor?.actor.dispose();
    this.visitor = undefined;
    this.wait = .55;
  }

  update(dt: number, feet: Feet, reduceMotion: boolean, activeId: string | undefined,
         owned: Owned, canGreet = true): void {
    this.enabled = false;
    if (this.closed) return;
    if (this.visitor && this.visitor.target.petId === activeId) this.leave();
    if (!this.group.visible || !(dt > 0) || !Number.isFinite(feet.x + feet.y + feet.z)) return;
    dt = Math.min(dt, .08);
    if (this.visitor) {
      const { x, z } = this.visitor.spot;
      if ((x - feet.x) ** 2 + (z - feet.z) ** 2 > RELEASE ** 2) this.leave();
    }
    const available = canGreet && !underLodge(feet.x, feet.z) && !insideHall(feet.x, feet.z);
    if (!this.visitor) {
      this.wait -= dt;
      if (!available || this.wait > 0) return;
      this.wait = .24;
      for (const plan of this.plan) {
        const { x, z } = plan.spot;
        const d2 = (x - feet.x) ** 2 + (z - feet.z) ** 2;
        if (d2 > LOAD ** 2 || d2 < REVEAL ** 2) continue;
        this.enter(plan, activeId, owned);
        break;
      }
    }
    const v = this.visitor;
    if (!v) return;
    const { actor, spot, target } = v;
    const root = this.pivot;
    const distance = Math.hypot(feet.x - target.x, feet.z - target.z);
    // No surprise materialisation if an HD load finishes under the camera.
    // A prepared actor first enters sight on an open stretch of the trail.
    if (!root.visible) {
      if (!available || distance < REVEAL || (actor.hd && !actor.hd.root.visible)) return;
      root.visible = true;
    }
    target.known = !!owned[target.petId];
    this.enabled = available;
    v.greetingTime = Math.max(0, v.greetingTime - dt);
    const dx = feet.x - target.x, dz = feet.z - target.z;
    const attentive = available && Math.abs(feet.y - root.position.y) < 3
      && distance < (v.attentive ? 10 : 8);
    if (attentive && !v.attentive && !reduceMotion) actor.playAction('startle', .42);
    v.attentive = attentive;

    // Pause the small foraging loop to greet the walker. Blend to a clear
    // flank when someone crosses the patch, without moving the player.
    if (!attentive && !reduceMotion) v.phase += dt * .77;
    const u = Math.sin(v.phase), w = Math.cos(v.phase);
    let ox = .96 * u, oz = .36 * Math.sin(2 * v.phase);
    const separation = actor instanceof FoundationCompanion ? 2.8 : 1.55;
    if (distance < separation && !Number.isFinite(v.sidestep)) {
      v.sidestep = Math.atan2(dx, dz) + Math.PI / 2;
    }
    if (Math.hypot(feet.x - spot.x, feet.z - spot.z) > separation + 1.4) v.sidestep = NaN;
    if (Number.isFinite(v.sidestep)) {
      ox = 1.58 * Math.sin(v.sidestep);
      oz = 1.58 * Math.cos(v.sidestep);
    }
    const mx = spot.x + ox - target.x, mz = spot.z + oz - target.z;
    const follow = Math.min(1 - Math.exp(-dt * 9), dt * 2.8 / Math.max(.001, Math.hypot(mx,mz)));
    target.x += mx * follow;
    target.z += mz * follow;
    root.position.set(target.x, this.surface.sampleVisualGround(target.x, target.z), target.z);
    const pose = attentive ? Math.atan2(dx, dz) : Math.atan2(.96 * w, .72 * Math.cos(2 * v.phase));
    const wave = reduceMotion ? 0 : Math.sin(v.greetingTime * 2 * Math.PI) * .15;
    const delta = pose + wave - root.rotation.y;
    root.rotation.y += MathUtils.clamp(Math.atan2(Math.sin(delta), Math.cos(delta)), -3.4*dt, 3.4*dt);
    const speed = Math.hypot(mx, mz) * follow / dt;
    if (actor instanceof FoundationCompanion) {
      actor.update(dt, true, false, false, speed, reduceMotion, this.surface, 0, independent);
    } else {
      actor.update(dt, false, reduceMotion, false, independent, speed, this.surface);
    }
  }

  nearby(feet: Feet): WanderingFriend | null {
    const v = this.visitor;
    if (!v || !this.enabled || !this.group.visible || !this.pivot.visible ||
        !v.actor.group.visible || (v.actor.hd && !v.actor.hd.root.visible)) return null;
    const {x,y,z} = this.pivot.position;
    return Math.abs(feet.y - y) <= 1.65 && (feet.x - x) ** 2 + (feet.z - z) ** 2 <= REACH ** 2
      ? v.target : null;
  }

  greet(friend: WanderingFriend, feet: Feet): string | null {
    const v = this.visitor;
    if (!v || v.greetingTime > 0 || this.nearby(feet) !== friend) return null;
    v.greetingTime = 1;
    v.actor.playAction('shake', .84);
    return greeting(v.target);
  }

  dispose(): void {
    if (this.closed) return;
    this.closed = true;
    this.leave();
    this.group.clear();
    this.group.removeFromParent();
  }
}
