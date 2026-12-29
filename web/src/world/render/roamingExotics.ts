import type { FieldRig } from './roamingRig';
import { beetle, pollinator, scorpion, weaver } from './roamingExoticInsects';
import { lizard, python, tortoise, vineSnail } from './roamingExoticReptiles';
import { iceSeal, otter } from './roamingExoticShore';
import { dryad, iceFlame, monarch, sentinel, tempest } from './roamingExoticSpirits';

/** The encounter shape controls locomotion. Individuals sharing it can have
 * very different skeletons, silhouettes, surface treatments and signals. */
export function buildExotics(m:FieldRig):boolean {
  switch (m.id) {
    case 'vine-snail': vineSnail(m); break;
    case 'mushroom-turtle': tortoise(m,true); break;
    case 'petal-moth': pollinator(m,'moth'); break;
    case 'firefly-lamp': pollinator(m,'firefly'); break;
    case 'beetle-knight': beetle(m); break;
    case 'silk-weaver': weaver(m); break;
    case 'dryas-fairy': dryad(m); break;
    case 'sand-scorpion': scorpion(m); break;
    case 'dune-lizard': lizard(m); break;
    case 'rock-tortoise': tortoise(m,false); break;
    case 'amber-bee': pollinator(m,'bee'); break;
    case 'clay-golem': sentinel(m,'clay'); break;
    case 'sand-wraith': tempest(m,false); break;
    case 'dune-serpent': python(m); break;
    case 'golem-king': sentinel(m,'sandstone'); break;
    case 'ice-seal': iceSeal(m); break;
    case 'snow-otter': otter(m); break;
    case 'ice-wisp': iceFlame(m); break;
    case 'frost-titan': sentinel(m,'glacier'); break;
    case 'blizzard-spirit': tempest(m,true); break;
    case 'frost-monarch': monarch(m); break;
    default: return false;
  }
  return true;
}
