import { TRAVELLERS } from '../src/world/rpg/travellers';
import residents from '../src/world/rpg/residents.json';
import enemies from '../src/world/rpg/adversaries.json';
import companions from '../src/world/rpg/companionSpecies.json';
import species from '../src/world/rpg/petSpeciesExpanded.json';
import sanctuaries from '../src/world/rpg/sanctuaryContent.json';
import { ROAMING_SPOTS } from '../src/world/render/roamingCatalog';

/** Catalog IDs only. Which IDs the private pack actually covers is never checked in. */
export function organicGaps(covered: ReadonlySet<string>): string[] {
  const gaps = new Set<string>();
  function add(id: string) {
    if (!covered.has(id)) gaps.add(id);
  }
  for (const { id } of TRAVELLERS) add(id);
  for (const { id } of [...residents, ...enemies]) add(id);
  for (const id of Object.keys(companions.species)) add(id);
  for (const id of Object.keys(species.species)) add(id);
  for (const { speciesId } of ROAMING_SPOTS) add(speciesId);
  for (const { eliteEnemy } of sanctuaries) add(eliteEnemy.id);
  add('sky-whale');
  return [...gaps].sort();
}

const costumes: Record<string, string> = {
  ranger: 'alder', leafDrake: 'alder', lunar: 'dusk', navigator: 'reef', pets: 'foundation',
};
// Archetypes select shared coarse parts. Only an exact actor ID selects an HD replacement.
const bosses = enemies.filter(e => e.isBoss).map(({ id, archetype }) => ({
  id, prefix: archetype === 'overlord-boss' ? 'owl' : archetype.split('-')[0],
}));
const styles = ['rowan', 'reef', 'clover', 'dusk'];
type Part = { data?: string; albedo?: string };
type Mesh = Record<string, Part>;

/** Exclude assembly code only when no remaining actor uses it. Keys are source
 * module basenames, values are the export needed by the runtime failure stub. */
export function coarseExclusions(covered: ReadonlySet<string>) {
  const modules = new Map<string, string>();
  const markers = new Set<string>();
  const previews = new Set<string>();
  for (const { id } of TRAVELLERS) {
    if (covered.has(id)) previews.add('art/travellers/' + id + '.webp');
  }
  if (covered.has('sky-whale')) modules.set('coarseSkyWhale', 'skyWhale');
  if (covered.has(costumes.pets)) {
    modules.set('coarseFoundation', 'default');
    modules.set('coarseStarterPortrait', 'starterPortrait');
    for (const name of ['starter-contact', 'starter-saddle', 'starter-head', 'starter-mask', 'cubBody', 'cubHead']) {
      markers.add(name);
    }
  }
  const needed = bosses.filter(({ id }) => !covered.has(id));
  if (!needed.length) modules.set('coarseBossRig', 'buildBossRig');
  for (const { prefix } of bosses) {
    if (needed.some(actor => actor.prefix === prefix)) continue;
    modules.set('coarseBoss' + prefix[0].toUpperCase() + prefix.slice(1), 'default');
    markers.add(prefix + 'Body');
    markers.add(prefix + 'Head');
  }
  return { modules, markers, previews };
}

export function filterCoarseMesh(name: string, mesh: Mesh, style: string | null, covered: ReadonlySet<string>): Mesh {
  if (style !== null && (name !== 'travellers' || !styles.includes(style))) {
    throw new Error('Unsupported coarse mesh style ' + style);
  }
  if (Object.hasOwn(costumes, name)) return covered.has(costumes[name]) ? {} : mesh;
  const keep = (test: (key: string) => boolean) => Object.fromEntries(Object.entries(mesh).filter(([key]) => test(key)));
  switch (name) {
    case 'travellers': {
      const needed = styles.filter(id => (!style || style === id) && !covered.has(id));
      if (!needed.length) return {};
      return keep(key => {
        const owner = styles.find(id => key.startsWith(id + '_'));
        return !owner || needed.includes(owner);
      });
    }
    case 'boss': {
      const needed = bosses.filter(({ id }) => !covered.has(id));
      if (!needed.length) return {};
      return keep(key => key === 'heart' || needed.some(({ prefix }) => key.startsWith(prefix)));
    }
    case 'familiars': {
      const rig = mesh.rig as Record<string, unknown>;
      const entries = Object.entries(rig).filter(([id]) => !covered.has(id));
      if (!entries.length) return {};
      const out: Mesh = { rig: Object.fromEntries(entries) };
      for (const [id] of entries) {
        for (const suffix of ['', 'Vest', 'Wing', 'Tail']) out[id + suffix] = mesh[id + suffix];
      }
      return out;
    }
    default:
      // Single-entity packs can use their stable ID as the basename.
      return covered.has(name) ? {} : mesh;
  }
}

/** Return only private-to-an-entity payloads. Shared hand geometry, for example, may still be required. */
export function removedCoarsePayloads(mesh: Mesh, kept: Mesh): string[] {
  const blobs = (source: Mesh) => Object.values(source).flatMap(p => [p.data, p.albedo])
    .filter((s): s is string => typeof s === 'string' && s.length > 32);
  const shared = new Set(blobs(kept));
  return blobs(mesh).filter(bytes => !shared.has(bytes));
}
