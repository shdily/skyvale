import { SKY_ISLANDS, SKY_PLOTS, SKY_TREES, type SkyIslandId } from '../graph/skyCapital';
import type { TrailVisit } from './trailVisits';

type Feet = { x:number; y:number; z:number };
type View = readonly [name:string, text:string];
const halls: Record<string,View> = {
  palace:['云宫重檐','主殿的三层青瓦越收越窄，最上面一层有十二道檐角。'],
  northHall:['北庭翠瓦','北殿的两层碧瓦各有八面。绕回岛心，北桥通向悬泉花园。'],
  southHall:['南庭紫檐','南殿的紫檐分成六瓣。从岛心往南过桥，去果园西边找足印。'],
  relayGate:['乘云门楼','门楼只有一层六角蓝檐。回到渡口，向东找给云海回信的灯。'],
  jadeHall:['翡翠双檐','绿檐一大一小，层层托起尖顶。岛心西北有一块映虹的棱镜。'],
  gardenCourt:['紫檐花庭','花庭的紫色屋檐围了八面。往岛心东南走，留意云瀑边的跃鲤。'],
  belfry:['钟楼高阁','蓝檐之间留了半层空隙，正好容下大钟。去北缘应一声风铃。'],
  orchardHouse:['果园暖阁','果园的六角小屋披着橘红色的瓦。西边的林间有一串脚印。'],
};
const foliage: Record<SkyIslandId,View> = {
  relay:['渡口树影','树荫在渡口南边。穿过岛心的风环，可以沿原路回到地面。'],
  jade:['翠屿枝影','枝叶把树冠分成好几簇。在岛心往西北走，找找草地上的光棱。'],
  garden:['花庭树荫','花园里的几棵树围出一片空地。向东南去听云瀑的水声。'],
  capital:['云宫庭树','庭树都在主殿西边，沿着树荫向西北走，就能接上钟台的桥。'],
  bells:['钟台银枝','树梢的银色越往枝头越浅。向北走到草地边，试着拨响风铃。'],
  tree:['云庭巨树','巨树的根像一圈扶壁。绕向岛心东南，找一找树荫外的蝶影。'],
  orchard:['果园枝梢','果树沿着岛心两边散开，向西走几步就能寻到露水里的足印。'],
};

const features = [...SKY_PLOTS, ...SKY_TREES];
const districts = SKY_ISLANDS.map(island => {
  const objects = features.filter(p=>p.island===island.id).map(p=>{
    const [name,text] = halls[p.id] ?? foliage[island.id];
    const view: TrailVisit = {
      id:'sky-view-'+p.id, name, text, kind:'lookout', action:'观景',
      x:p.x, z:p.z, reach:island.r*2,
    };
    return {p,view};
  });
  // Lane width is an angular window rather than a trigger over an entire
  // island. Approaching a bridge, a wind lamp or a secret always takes priority.
  const count = Math.ceil(2*Math.PI*island.r/45);
  const aperture = 2*Math.PI/count;
  return {island,objects,aperture};
});

type Feature = (typeof features)[number];
function visible(feet: Feet, target: Feature, district: (typeof districts)[number]) {
  const dx=target.x-feet.x, dz=target.z-feet.z, d2=dx*dx+dz*dz;
  if (d2 <= target.radius*target.radius) return false;
  // Sight to the near face at eye level. Test the same trunk and masonry
  // cylinders as the upper walking layer, stopping short of the subject.
  const end=1-target.radius/Math.sqrt(d2);
  for (const {p} of district.objects) {
    if (p===target) continue;
    const x=p.x-feet.x, z=p.z-feet.z;
    const t=Math.max(0,Math.min(end,(x*dx+z*dz)/d2));
    if ((x-t*dx)**2+(z-t*dz)**2 <= (p.radius+.05)**2) return false;
  }
  return true;
}

/** Upper-deck views point at existing scenery. No extra geometry, changes
 * to the journal or invented collectibles are needed on a return walk. */
export function nearbySkyLookout(feet: Feet): TrailVisit|undefined {
  for (const district of districts) {
    const {island,objects,aperture}=district;
    if (!(Math.abs(feet.y-island.y)<.35)) continue;
    const x=feet.x-island.x,z=feet.z-island.z,d=x*x+z*z;
    if (d>island.r**2 || d<6.8**2) continue;
    const ray=Math.atan2(z,x)/aperture;
    if (Math.abs(ray-Math.round(ray))>.13) continue;
    let best: TrailVisit|undefined, nearest=Infinity;
    for (const {p,view} of objects) {
      const distance=Math.hypot(p.x-feet.x,p.z-feet.z)-p.radius;
      if (distance<nearest && visible(feet,p,district)) {
        best=view;
        nearest=distance;
      }
    }
    return best;
  }
}
