import { FRONTIER_SITES } from '../graph/outerRanges';
import { habitatHint, speciesRegion, speciesSlot, type TimeSlotId, type WildSky } from '../rpg/wildEncounter';

export const WILD_BIOMES = {
  harbor:'晨岚碧原', forest:'银叶秘林', terraces:'归帆集', dunes:'砾金古漠',
  frost:'霜穹雪原', reef:'绯霞海岸', crown:'云冠王城',
} as const;
export type WildBiome = keyof typeof WILD_BIOMES;
type Sector = (typeof FRONTIER_SITES)[number]['sectorId'];

const frontierBiomes: Record<string, WildBiome> = {
  'tide-pools':'reef', 'coral-fan':'reef', 'shell-bay':'reef', 'opal-reef':'reef',
  'cedar-saddle':'forest', 'white-comb':'frost', 'copper-crown':'terraces',
  'north-sky':'frost', sunfield:'terraces', 'mist-summit':'forest', 'agate-fork':'dunes',
  'poppy-pass':'dunes', 'violet-shelf':'crown', 'west-light':'harbor', orchard:'terraces',
  'cloud-dial':'frost', 'glass-hill':'frost', 'sun-hill':'forest', 'red-quarry':'dunes',
  'glacier-beacon':'frost', 'snow-lanterns':'frost', 'polar-orbit':'frost', 'whale-fjord':'frost',
  'ice-arch':'frost', 'glow-cap':'forest', 'silk-pagoda':'reef', 'lotus-bay':'reef', 'red-sails':'reef',
};

/** A dry patch beside a trail. The chart, encounter and 3D guide use the
 * same world-space coordinates, even for an oblique approach to an island. */
export interface RoamingSpot {
  readonly id: string;
  readonly siteId: string;
  readonly speciesId: string;
  readonly regionId: string;
  readonly biome: WildBiome;
  readonly sectorId: Sector;
  readonly placeName: string;
  readonly hint: string;
  readonly slots: readonly TimeSlotId[] | null;
  readonly skies: readonly WildSky[] | null;
  readonly x: number;
  readonly z: number;
  readonly facing: number;
}

/** A field's geography is independent of dex regions and traveller gates.
 * Keep stable spot IDs on the map even while a nocturnal animal sleeps. */
function field(siteId:string, placeName:string, biome:WildBiome, sectorId:Sector, speciesId:string,
  x:number, z:number, facing=0):RoamingSpot {
  const regionId=speciesRegion(speciesId), slot=speciesSlot(speciesId);
  if(!slot || !regionId || !biome) throw new Error('Missing habitat for '+siteId+' / '+speciesId);
  return { id:siteId+':'+speciesId, siteId, placeName, biome, sectorId, speciesId, regionId, x, z, facing,
    slots:slot.slots, skies:slot.skies, hint:WILD_BIOMES[biome]+' · '+habitatHint(slot) };
}

function haunt(siteId:string, speciesId:string, across:number, along:number):RoamingSpot {
  const site=FRONTIER_SITES.find(p=>p.id===siteId);
  if (!site) throw new Error('Missing landmark '+siteId);
  const c=Math.cos(site.yaw),s=Math.sin(site.yaw);
  return field(siteId,site.name,frontierBiomes[siteId],site.sectorId,speciesId,
    site.x+across*c+along*s,site.z+along*c-across*s,site.yaw);
}

// The first and last few metres on every trail remain free of solid scenery.
// The species is a habitat clue, never a fixed reservation at this spot.
export const ROAMING_SPOTS:readonly RoamingSpot[] = [
  haunt('silk-pagoda','mist-fox',2.41,1.42),
  haunt('snow-lanterns','fluff-sparrow',-2.67,1.66),
  haunt('polar-orbit','glint-mouse',2.27,1.22),
  haunt('whale-fjord','gale-falcon',-2.73,1.63),
  haunt('ice-arch','cloud-fox',2.57,1.63),
  haunt('glow-cap','prism-butterfly',2.47,1.35),
  haunt('lotus-bay','lily-sprite',2.79,1.97),
  haunt('red-sails','sand-crab',-2.95,2.03),

  haunt('tide-pools','bubble-toad',2.24,0.97),
  haunt('coral-fan','mirage-jelly',2.55,1.52),
  haunt('shell-bay','pearl-shell',2.21,1.01),
  haunt('opal-reef','iron-claw',2.29,0.93),
  haunt('cedar-saddle','dew-snail',2.18,1.12),
  haunt('white-comb','pebble-dumpling',-2.64,1.52),
  haunt('copper-crown','moss-idol',2.68,1.68),
  haunt('north-sky','chime-bud',-2.69,1.51),
  haunt('sunfield','fluff-sparrow',2.45,1.32),
  haunt('mist-summit','vale-wind',-2.71,1.67),
  haunt('agate-fork','radi-mouse',2.69,1.73),
  haunt('poppy-pass','ember-loam',-2.77,1.74),
  haunt('violet-shelf','prism-butterfly',2.43,1.25),
  haunt('west-light','sand-gull',2.62,1.49),
  haunt('orchard','lily-sprite',2.55,1.51),
  haunt('cloud-dial','moss-golem',2.85,2.07),
  haunt('glass-hill','glint-mouse',-2.73,1.56),
  haunt('sun-hill','chime-bud',2.37,1.23),
  haunt('red-quarry','molten-core',-2.68,1.69),
  haunt('glacier-beacon','thunder-swallow',2.68,1.64),

  // Side paths reward walking past the first sighting rather than warping out.
  haunt('glow-cap','fog-snail',3.52,-6.15),
  haunt('lotus-bay','wave-toad',-4.73,-1.14),
  haunt('red-sails','shell-pebble',5.1,1.06),
  haunt('silk-pagoda','dew-snail',-1.84,-10.12),
  haunt('snow-lanterns','mist-fox',3.25,-9.2),
  haunt('polar-orbit','thunder-swallow',-5.7,-16.5),
  haunt('whale-fjord','cloud-fox',2.25,-8.47),
  haunt('ice-arch','radi-mouse',-2.58,-8.2),
  haunt('glow-cap','mist-butterfly',-4,-4.5),

  // The short walk from the harbour gives an early sighting before any gate.
  field('dawn-grass','朝岚花坡','harbor','sector-start','mist-butterfly',-64,-28,.52),
  field('dawn-grass','朝岚花坡','harbor','sector-start','fluff-sparrow',-57,-34),
  field('quay-field','港湾花径','harbor','sector-start','chime-bud',-46,3),
  field('harbor-shoal','落日浅洲','harbor','sector-start','scale-fry',-146,25,Math.PI),
  field('sunset-point','落日湾','harbor','sector-start','bolt-swallow',-135,10,1.05),

  // Perches along the rainy cascades are on the bank, facing back towards
  // stable landing points. The swimming arc runs out over the water.
  field('fern-brook','银叶雨林','forest','sector-arch','veil-snail',146,128),
  field('mirror-inlet','飞瀑上潭','forest','sector-arch','abyss-toad',232,174,-1.05),
  field('mirror-lower','镜湖下滩','forest','sector-arch','brocade-carp',235,213,2.62),
  field('mirror-middle','镜湖中潭','forest','sector-arch','dragon-carp',240,186,-1.05),

  field('orchard-moon','杏花梯田西','terraces','sector-start','dream-moth',-425,391),
  field('market-garden','归帆花田','terraces','sector-start','glint-mouse',-321,205),
  field('market-slope','铃花坡','terraces','sector-start','chime-bud',-357,272),
  field('north-orchard','青杏小径','terraces','sector-start','dew-snail',-369,329),

  field('dune-turtle','风蚀沙脊','dunes','sector-deep','bulwark-tortoise',405,121),
  field('dune-titan','古漠石台','dunes','sector-deep','titan-rock',420,159),
  field('red-wall','千层壁','dunes','sector-deep','prism-beast',791,70),
  field('cinnabar-cave','朱砂岭东','dunes','sector-deep','magma-titan',904,338),

  field('white-pass','北溟冰原','frost','sector-start','mountain-warden',-14,-178),
  field('snow-glen','霜林幽谷','frost','sector-start','nine-mists',-8,-190),

  field('amber-cove','琥珀浅滩西','reef','sector-start','whirl-gull',-199,-7),
  field('moonpool','月贝湾东','reef','sector-start','jelly-mini',-272,11,Math.PI),
  field('porcelain-shelf','青瓷外礁','reef','sector-start','reef-tyrant',-371,-61,-1.05),
  field('lotus-lights','莲灯湾西','reef','sector-arch','lantern-abyss',205,551,.52),
  field('lotus-mist','莲灯湾东','reef','sector-arch','mist-shark',243,560,Math.PI),
  field('sail-inlet','赤帆西岸','reef','sector-deep','wave-shark',617,558,.52),
  field('pagoda-tide','绯霞塔东岸','reef','sector-start','tide-shark',-20,531,Math.PI),
  field('storm-gull','潮汐雷岬','reef','sector-deep','storm-plume',454,-102),
  field('storm-hunt','雷云崖','reef','sector-deep','violet-falcon',490,-106),
  field('storm-crown','熔潮海崖','reef','sector-deep','tide-tyrant',547,-138),

  field('star-ledge','紫晶台南','crown','sector-deep','azure-plume',779,155),
  field('star-approach','王城风廊','crown','sector-deep','vale-wind',742,45),
];
