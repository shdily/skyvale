import { expandedSpeciesById } from '../rpg/petStats';
import { FieldRig, type RoamingModel } from './roamingRig';
import { bird, butterfly } from './roamingFlight';
import { flower, golem } from './roamingGarden';
import { frog, snail } from './roamingPools';
import { shell, crab, jelly } from './roamingCoast';
import { fox, mouse } from './roamingWoodland';

export type { RoamingModel } from './roamingRig';

export function createRoamingModel(id:string,compact=false):RoamingModel {
  const species=expandedSpeciesById(id);
  if(!species)throw new Error('Missing field species '+id);
  const m=new FieldRig(species,compact);
  switch(species.shape) {
    case 'bird': bird(m); break;
    case 'bug': butterfly(m); break;
    case 'sprout': case 'wisp': flower(m); break;
    case 'golem': golem(m); break;
    case 'frog': frog(m); break;
    case 'snail': snail(m); break;
    case 'crab': crab(m); break;
    case 'jelly': jelly(m); break;
    case 'shell': shell(m); break;
    case 'fox': fox(m); break;
    case 'mouse': case 'crystal': mouse(m); break;
    default: throw new Error('Unknown field silhouette '+species.shape);
  }
  return m.finish();
}
