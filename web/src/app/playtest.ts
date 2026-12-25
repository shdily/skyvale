// A build can be handed to testers without changing release saves or writing a
// "finished" campaign. Query overrides are per URL and survive route changes.
const override = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('playtest');
export const playtest = override === '1' || (override !== '0' &&
  (import.meta.env?.MODE === 'playtest' || import.meta.env?.DEV === true));

export function switchPlayMode() {
  const url = new URL(location.href);
  url.searchParams.set('playtest', playtest ? '0' : '1');
  url.hash = '/world';
  location.assign(url);
}
