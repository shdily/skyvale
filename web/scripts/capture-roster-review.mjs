// 宠物与人物花名册特写：1920×1080。
// 宠物：13 个物种各两张（左右两个方位），用 window.__worldShowPet(id) 换出并返回世界坐标。
// NPC：6 位导师各一张。敌人（adversaries.json）只计数，不靠近拍摄以免触发战斗。
// 用法：ECHO_REVIEW_URL=http://127.0.0.1:<端口>/ ECHO_REVIEW_OUT=<目录> node scripts/capture-roster-review.mjs [组名]
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const base = process.env.ECHO_REVIEW_URL ?? 'http://127.0.0.1:5184/';
const out = process.env.ECHO_REVIEW_OUT ?? '.ui-review/2026-12-11-roster';
const width = 1920;
const height = 1080;
const readyTimeout = 240_000;
// 开阔草地：峡谷晨景机位附近
const place = { x: -53, z: 227, yaw: 0.36 };
const SPECIES = [
  'foundation', 'echo', 'moss', 'kite', 'mirror', 'tide', 'seedbell',
  'shale', 'swift', 'cavern-spark', 'foam-fin', 'prism-moth', 'astral-echo',
];
const NPCS = [
  { id: 'npc-turing', x: -24, z: 28 },
  { id: 'npc-neumann', x: 26, z: -34 },
  { id: 'npc-hebb', x: 192, z: 26 },
  { id: 'npc-shannon', x: 268, z: -34 },
  { id: 'npc-ada', x: 406, z: 62 },
  { id: 'npc-zero', x: 478, z: 26 },
];
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
const context = await browser.newContext({
  viewport: { width, height }, screen: { width, height }, deviceScaleFactor: 1,
  reducedMotion: 'reduce',
});
const page = await context.newPage();
const capture = await context.newCDPSession(page);
const errors = [];
page.on('pageerror', error => errors.push(error.message));
page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
const frame = (eye, target) => page.evaluate(
  ({ eye, target }) => window.__worldFrameCamera(eye, target), { eye, target },
);
const shot = async (name) => {
  await page.waitForTimeout(650);
  const png = Buffer.from((await capture.send('Page.captureScreenshot', {
    format: 'png', fromSurface: true, optimizeForSpeed: true,
  })).data, 'base64');
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [width, height], 'unexpected PNG dimensions');
  await writeFile(`${out}/${name}-1080p.png`, png);
  console.log(name, JSON.stringify({ errors: errors.splice(0) }));
};
try {
  await mkdir(out, { recursive: true });
  await page.goto(base + '#/world', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => {
    const perf = window.__worldPerf;
    return perf && perf.active + perf.dormant > 0 && window.__worldPlacePlayer
      && document.querySelector('.world__canvas canvas');
  }, null, { timeout: readyTimeout });
  await page.waitForFunction(() => window.__worldShaderWarmupDone === true, null, { timeout: 300_000 });
  await page.addStyleTag({ content: '.world--adventure > :not(.world__canvas), .toast-stack { visibility: hidden !important; }' });
  await page.evaluate(({ x, z, yaw }) => window.__worldPlacePlayer(x, z, yaw, 0.05, 10), place);
  await page.waitForFunction(({ x, z }) => {
    const p = window.__worldPerf;
    return p && Math.hypot(p.x - x, p.z - z) < 2;
  }, place, { timeout: readyTimeout });
  await page.waitForTimeout(1200);
  const player = await page.evaluate(() => {
    const p = window.__worldPerf;
    return { x: p.x, y: p.y, z: p.z };
  });

  const group = process.argv[2] ?? 'pets';
  if (group === 'pets' || group === 'all') {
    for (const id of SPECIES) {
      const centre = await page.evaluate(pid => window.__worldShowPet(pid), id);
      if (!centre) { console.log(id, 'MISSING'); continue; }
      const [cx, cy, cz] = centre;
      const away = [cx - player.x, cz - player.z];
      const len = Math.hypot(away[0], away[1]) || 1;
      const dir = [away[0] / len, away[1] / len];
      // 两个方位：与「玩家→宠物」方向成 +60° 与 -60°
      for (const [tag, sign] of [['a', 1], ['b', -1]]) {
        const rot = [dir[0] * 0.5 - sign * dir[1] * 0.866, sign * dir[0] * 0.866 + dir[1] * 0.5];
        const dist = id === 'foundation' ? 3.1 : 2.4;
        await frame(
          [cx + rot[0] * dist, cy + 0.22, cz + rot[1] * dist],
          [cx, cy + 0.1, cz],
        );
        await shot(`pet-${id}-${tag}`);
      }
    }
    await page.evaluate(() => window.__worldShowPet('foundation'));
  }
  if (group === 'npcs' || group === 'all') {
    for (const npc of NPCS) {
      await page.evaluate(({ x, z }) => window.__worldPlacePlayer(x, z, 0, 0.05, 10),
        { x: npc.x + 2.6, z: npc.z + 2.6, yaw: 0 });
      await page.waitForFunction(({ x, z }) => {
        const p = window.__worldPerf;
        return p && Math.hypot(p.x - x, p.z - z) < 2;
      }, { x: npc.x + 2.6, z: npc.z + 2.6 }, { timeout: readyTimeout }).catch(() => {});
      await page.waitForTimeout(900);
      const ground = await page.evaluate(() => window.__worldPerf.y);
      await frame(
        [npc.x + 2.2, ground + 2.1, npc.z + 2.0],
        [npc.x, ground + 1.55, npc.z],
      );
      await shot(`npc-${npc.id}`);
    }
  }
  await writeFile(`${out}/report-${group}.json`, JSON.stringify({ place, player, group, errors }, null, 2));
  assert.deepEqual(errors, []);
} catch (error) {
  console.error('Capture stopped', JSON.stringify({ errors }));
  throw error;
} finally {
  await browser.close();
}
