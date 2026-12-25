// Run after ECHO_REVIEW_BLOCKERS=1 capture of world-canyon-dawn.
// Inspect the first visible triangle, so an occluder cannot hide a failed rim.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const report = JSON.parse(await readFile(process.argv[2], 'utf8'));
const shot = report['world-canyon-dawn'];
assert.equal(shot.errors?.length ?? 0, 0);
const samples = shot.probes?.samples;
assert.equal(samples?.length, 7, 'Missing dawn overlook probes');
const spans = samples.map(({ hits }, index) => {
  const hit = hits[0];
  assert.ok(hit?.path.includes('golden-rim-beds-and-faults'), 'Rim occluded at probe ' + index);
  assert.equal(hit.points.length, 3);
  assert.ok(Math.abs(Math.hypot(...hit.normal) - 1) < .002, 'Degenerate face ' + hit.face);
  const x = hit.points.map(point => point[1]);
  return Math.max(...x) - Math.min(...x);
});
console.log('Across-bed spans (m)', spans.map(span => span.toFixed(3)).join(' '));
// The old wedges each spanned at least 10 m across the whole bed. Allow
// movement of the joints, while requiring more than one intermediate cut.
assert.ok(spans.every(span => span < 5), 'A broad diagonal has returned to the ledge');
