import { FRONTIER_SITES } from '../graph/outerRanges';
import { speciesRegion } from '../rpg/wildEncounter';

/** A dry patch beside a trail. The chart, encounter and 3D guide use the
 * same world-space coordinates, even for an oblique approach to an island. */
export interface RoamingSpot {
  readonly id: string;
  readonly siteId: string;
  readonly speciesId: string;
  readonly regionId: string;
  readonly x: number;
  readonly z: number;
  readonly facing: number;
}

function haunt(siteId:string, speciesId:string, across:number, along:number):RoamingSpot {
  const site=FRONTIER_SITES.find(p=>p.id===siteId);
  const regionId=speciesRegion(speciesId);
  if (!site || !regionId) throw new Error(`Unknown field guide entry ${siteId} / ${speciesId}`);
  const c=Math.cos(site.yaw),s=Math.sin(site.yaw);
  return {
    id:siteId+':'+speciesId,siteId,speciesId,regionId,
    facing:site.yaw,
    x:site.x+across*c+along*s,z:site.z+along*c-across*s,
  };
}

// The first and last few metres on every trail remain free of solid scenery.
// Day/night-exclusive species still belong to the game's timed encounters.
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
];
