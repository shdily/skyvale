// Start on the approach side of a portal. Only earlier regions may have
// earned a seal. Leave the destination unclaimed for its first-clear checks.
export function portalProgress(destination) {
  if (destination === 'dawn-cavern') return {};
  const ruins = ['1.1', '1.2', '1.4'];
  const sanctuaries = {'dawn-cavern': {cleared:true, clears:1}};
  const relics = {'relic-cavern-core':true};
  if (destination === 'mirror-illusion') ruins.push('2.1', '2.2');
  if (destination === 'tide-echo-ruins') {
    ruins.push('2.1', '2.2', '2.4', '2.5');
    sanctuaries['waterfall-grotto'] = {cleared:true, clears:1};
    relics['relic-foam-wings'] = true;
  }
  const litRuins = Object.fromEntries(ruins.map(id => [id, true]));
  return {discovered:{...litRuins}, litRuins, sanctuaries, relics};
}
