import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { chromium } from 'playwright';

const url = process.env.ECHO_QA_URL ?? 'http://127.0.0.1:5184/';
const output = process.env.ECHO_QA_REPORT ?? '.ui-review/2026-12-08-knowledge/forgetting.json';
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
const errors = [];
try {
  const page = await browser.newPage();
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto(new URL('#/atlas/continual-learning', url).href);
  const runs = await page.evaluate(async () => {
    const { ForgettingTrialSession } = await import('/src/train/forgettingTrial.ts');
    const runs = [];
    for (const seed of [42, 1337, 2026]) {
      const session = await ForgettingTrialSession.create(seed);
      const advance = async () => {
        while (!session.done) {
          session.advance(8);
          await new Promise(resolve => setTimeout(resolve, 0));
        }
      };
      const curves = {};
      try {
        await advance();
        curves.pretrain = session.history.slice();
        session.startWitness();
        await advance();
        curves.control = session.history.filter(point => point.phase === 'witness-B');
        for (const [strategy, lambda] of [['freeze', 0], ['replay', 0], ['anchor', 0], ['anchor', 0.3], ['anchor', 1]]) {
          session.startStrategy(strategy, lambda);
          await advance();
          curves[strategy === 'anchor' ? `anchor-${lambda}` : strategy] = session.history.filter(point => point.phase === 'intervene');
        }
        runs.push({ seed, results: session.results, curves });
      } finally {
        session.dispose();
      }
    }
    return runs;
  });
  const failures = [];
  for (const { seed, results } of runs) {
    const [control, freeze, replay, anchorZero, , anchorStrong] = results;
    const thresholds = {
      baseline: control.accBefore >= 0.9,
      control: control.delta >= 0.15,
      freeze: freeze.delta <= 0.05 && freeze.accB >= 0.85,
      replay: replay.delta <= 0.08 + 1e-9 && replay.accB >= 0.80,
      anchor: control.accB - anchorStrong.accB >= 0.10,
      anchorZero: control.accAfter === anchorZero.accAfter && control.accB === anchorZero.accB,
    };
    for (const [check, passed] of Object.entries(thresholds)) if (!passed) failures.push({ seed, check });
    console.log(`Seed ${seed}`, JSON.stringify({ results, thresholds }));
  }
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, JSON.stringify({ runs, failures, errors }, null, 2));
  assert.deepEqual(errors, [], 'Browser and WebGL errors');
  assert.deepEqual(failures, [], 'Handoff thresholds');
} finally {
  await browser.close();
}
