import { SKY_BRIDGES, SKY_ISLANDS, skyBridgeHeight, type SkyIslandId } from '../graph/skyCapital';

/** A wind lamp is mounted beside a walking line. The interaction follows the
 * deck under the player, independently of the visual lantern over the rail. */
export interface SkyTrailVisit {
  readonly id: string;
  readonly bit: number;
  readonly name: string;
  readonly action: '接风灯';
  readonly kind: 'lookout';
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly reach: number;
  readonly anchorX: number;
  readonly anchorY: number;
  readonly anchorZ: number;
  readonly yaw: number;
  readonly island?: SkyIslandId;
  readonly bridge?: string;
}

type Landing = readonly [bearing:number, name:string, clue:string];
// Directions are relative to world +Z in steps of 15 degrees. Leave a clear
// central arrival point and avoid the spokes, tree crowns and carved halls.
const landings: Record<SkyIslandId, Landing> = {
  relay: [3, '归帆', '渡口东侧有一盏归灯。站回风环中央，就能乘云返回地面。'],
  jade: [11, '翠羽', '去岛心西北找折光的棱镜。再沿西面的桥去悬泉花园。'],
  garden: [15, '悬泉', '花园东南的云瀑边有跃鲤。往南是天空之城，西南通往回声钟台。'],
  capital: [5, '云冠', '从王城向北去花园，向西北去钟台，向南去果园。'],
  bells: [20, '和鸣', '沿岛心走向北缘听风铃，南边的云桥通到巨树云庭。'],
  tree: [7, '叶影', '在巨树东南追随蝶影。向东南过桥，便到晨露果园。'],
  orchard: [0, '晨露', '岛心西侧留着一串足印。沿北面的云桥就能回到天空之城。'],
};

type Lamp = Omit<SkyTrailVisit, 'bit'|'action'|'kind'|'yaw'>;
function createVisits(): readonly SkyTrailVisit[] {
  const list: SkyTrailVisit[] = [];
  function add(lamp: Lamp) {
    list.push({
      ...lamp, kind: 'lookout', action: '接风灯', bit: 1 << list.length,
      yaw: Math.atan2(lamp.x - lamp.anchorX, lamp.z - lamp.anchorZ),
    });
  }
  for (const island of SKY_ISLANDS) {
    const [step, name, text] = landings[island.id];
    const angle = step * Math.PI / 12;
    const { x, y, z } = island;
    add({
      island: island.id, id: 'wind-lamp-' + island.id, name: name + '灯', text,
      // The centre of the first plaza is the return lift. Place the player
      // a few steps toward the jade bridge while keeping the pendant fixed.
      x: island.id === 'relay' ? x + 1.8 : x, y, z: island.id === 'relay' ? z - 3.4 : z,
      reach: 6.8, anchorX: x + Math.sin(angle) * 5.5, anchorY: y, anchorZ: z + Math.cos(angle) * 5.5,
    });
  }
  for (const span of SKY_BRIDGES) {
    const bridge = span.from + '-' + span.to;
    for (const index of [1, 2]) {
      const d = Math.max(span.start + 3, Math.min(span.end - 3, span.length * index / 3));
      const x = span.a.x + span.ux * d, z = span.a.z + span.uz * d;
      const y = skyBridgeHeight(span, d), side = (span.half + .96) * (index === 1 ? 1 : -1);
      const near = index === 1 ? span.a : span.b;
      const far = index === 1 ? span.b : span.a;
      add({
        id: 'wind-lamp-' + bridge + '-' + index, bridge, name: near.name + ' · 桥灯',
        text: '这头通往' + near.name + '，另一头是' + far.name + '。' + landings[near.id][2],
        x, y, z, reach: 6.8, anchorX: x - span.uz * side, anchorY: y, anchorZ: z + span.ux * side,
      });
    }
  }
  return list;
}

export const SKY_TRAIL_VISITS = createVisits();

/** Only call for a grounded traveller in the upper layer, after checking the
 * return lift and secret sites. A previous success never disables a lamp. */
export function nearbySkyTrailVisit(feet: { x:number; y:number; z:number }): SkyTrailVisit|undefined {
  if (!(feet.y >= 719 && feet.y <= 815)) return;
  let best: SkyTrailVisit|undefined, nearest = Infinity;
  for (const site of SKY_TRAIL_VISITS) {
    const dx = feet.x - site.x, dz = feet.z - site.z;
    if (Math.abs(dx) > site.reach || Math.abs(feet.y - site.y) > 2.65) continue;
    const d = dx * dx + dz * dz;
    if (d <= site.reach * site.reach && d < nearest) {
      best = site;
      nearest = d;
    }
  }
  return best;
}
