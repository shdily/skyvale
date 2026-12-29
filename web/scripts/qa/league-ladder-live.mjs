// From web/ against a local release: node scripts/qa/league-ladder-live.mjs --url http://127.0.0.1:4173/ [--json report.json]
// A single, explicitly labelled legacy party fixture enters a fresh context.
// No badges, rival results or ranking data are supplied. After boot, all
// progression comes from real controls. No application modules are injected.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { committed } from './adventure-save.mjs';
import { installPartnerProbe } from './partner-actions-probe.mjs';
import { actionDecision, actionPanel, chargeResonance, playAction } from './action-campaign.mjs';

const { values: args, positionals } = parseArgs({ allowPositionals: true, options: {
  url: { type: 'string' }, json: { type: 'string' }, headed: { type: 'boolean' },
  'executable-path': { type: 'string' },
} });
assert.ok(positionals.length <= 1 && !(positionals.length && args.url));
const url = new URL(args.url ?? positionals[0] ?? 'http://127.0.0.1:4173/');
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) && /^https?:$/.test(url.protocol));
assert.ok(!url.username && !url.password && (!url.hash || url.hash === '#/world'));
assert.ok([...url.searchParams].every(([k, v]) => k === 'playtest' && v === '0'));
url.search = '?playtest=0';
url.hash = '/world';
const catalog = async name => JSON.parse(await readFile(new URL('../../src/world/rpg/' + name + '.json', import.meta.url), 'utf8'));
const { gyms, badgeOrder } = await catalog('gymLeaders');
const { trainers } = await catalog('trainerContent');
assert.equal(gyms.length, 8);
assert.deepEqual(gyms.map(gym => gym.badge), badgeOrder);
assert.equal(trainers.length, 6);
assert.equal(trainers.filter(t => t.type === 'wanderer').length, 3);

const fixture = {
  xp: 5200, cores: 100, litRuins: {}, travellerId: 'rowan',
  upgrades: { cannon: 4, shield: 4, thruster: 0, radar: 0 },
  companions: { foundation: 3, moss: 3, echo: 3, tide: 2, kite: 2, swift: 2 },
  activeCompanion: 'foundation', battleOrder: ['foundation', 'moss', 'echo', 'tide', 'kite', 'swift'],
};
const report = {
  route: 'fixture · trained party, no badges or victories', mode: 'adventure',
  stage: 'launch', clicks: 0, skills: 0, dodges: 0, swaps: 0, casts: 0,
  gyms: [], trainers: [], matches: [], demonstrated: [], errors: [], passed: false,
};
const forbidden = /合体|答题|做题|知识试炼|选择答案|正确答案|提交答案|答对|答错|题目解析/;
const normalize = s => s.replace(/\s+/g, ' ').trim();
const yes = flags => Object.keys(flags ?? {}).filter(key => flags[key]).sort();
const same = (a, b, note) => assert.deepEqual(a, b, note);
const phase = stage => { report.stage = stage; console.log('League', stage); };

function ladderState() {
  return {
    profile: JSON.parse(localStorage.getItem('mtlab.pvp.profile.v1')),
    records: JSON.parse(localStorage.getItem('mtlab.pvp.records.v1'))?.records ?? [],
  };
}

async function play(page) {
  const el = selector => page.locator(selector);
  const button = (root, name) => root.getByRole('button', { name, exact: true });
  const hit = async target => { await target.click(); report.clicks++; };
  const wait = (test, arg = null, timeout = 22000) => page.waitForFunction(test, arg, { timeout });
  const panel = el('.world.world--adventure[data-game-mode=adventure]');
  const clear = async () => {
    assert.doesNotMatch(await el('body').innerText(), forbidden, report.stage);
    same(await el('[role=dialog]:visible, dialog:visible').evaluateAll(dialogs => dialogs.flatMap(dialog =>
      [...dialog.querySelectorAll('[aria-label],[title]')].map(n =>
        (n.getAttribute('aria-label') ?? '') + (n.getAttribute('title') ?? ''))
        .filter(value => /合体|答题|做题|知识试炼|答案/.test(value)))), []);
    assert.equal(await el('.knowledge-trial:visible,.quiz-panel:visible,.question-panel:visible').count(), 0);
    same(report.errors, []);
  };
  const saved = async check => {
    const until = Date.now() + 18000;
    do {
      const slot = await page.evaluate(committed);
      if (slot && check(slot.game)) {
        assert.equal(slot.schema, 1);
        assert.ok(!slot.game.legacyLearningPath && !slot.game.legacyGateAccess);
        same(yes(slot.game.quizSolved), []);
        return slot;
      }
      await page.waitForTimeout(130);
    } while (Date.now() < until);
    throw Error('Missing committed progress for ' + report.stage);
  };
  const boot = async reload => {
    if (reload) await page.reload({ waitUntil: 'domcontentloaded' });
    else await page.goto(url.href, { waitUntil: 'domcontentloaded' });
    await panel.waitFor({ timeout: 140000 });
    await wait(() => window.__worldShaderWarmupDone && window.__worldPerf?.active > 0 &&
      window.__THREE_DEVTOOLS__.partners.frames > 0 && !document.querySelector('.world__loading'), null, 150000);
    await el('.sea-passage').first().waitFor({ state: 'hidden', timeout: 90000 });
    assert.notEqual(await panel.getAttribute('data-playtest'), 'true');
    const tier = await panel.getAttribute('data-asset-tier');
    assert.ok(['oss', 'hd-only'].includes(tier));
    if (reload) assert.equal(tier, report.tier);
    report.tier = tier;
    const gl = await page.evaluate(() => {
      const { gpu, gl } = window.__THREE_DEVTOOLS__.partners;
      return { gpu, gl };
    });
    assert.match(gl.gl, /^WebGL 2/);
    assert.ok(gl.gpu && !/swiftshader|llvmpipe|software|basic render|warp|lavapipe/i.test(gl.gpu), 'Hardware WebGL2 required');
    report.gpu = gl.gpu;
    await clear();
  };
  const openHud = async selector => {
    const tools = el('#world-travel-actions');
    const item = tools.locator(selector);
    const toggle = el('.world__travel-toggle').first();
    if (await toggle.isVisible() && await toggle.getAttribute('aria-expanded') !== 'true') {
      await hit(toggle);
      await el('.world__travel-toggle[aria-expanded=true]').first().waitFor();
    }
    await hit(item);
  };
  const tab = id => el('.pc__bar button[data-page="' + id + '"]');
  const openCenter = async () => {
    await openHud('button[aria-label^="伙伴中心"]');
    await tab('gym').waitFor();
  };
  const back = async () => {
    await page.keyboard.press('Escape');
    await tab('gym').waitFor();
  };
  // In the partner center, the gym and badge panels share the dialog's
  // visible close control. Their own embedded header buttons are hidden.
  const closeSection = async id => {
    const section = el('.pc[data-page="' + id + '"]');
    const dialog = el('.dialog[role=dialog]').filter({ has: section });
    const close = button(dialog.locator('.dialog__head'), '关闭');
    assert.equal(await close.count(), 1, id + ' dialog close control');
    assert.ok(await close.isVisible() && await close.isEnabled());
    await hit(close);
    await section.waitFor({ state: 'detached' });
    await tab(id).waitFor();
    assert.ok(await tab('gym').isVisible());
  };
  const idle = () => wait(() => {
    const p = window.__worldPerf;
    return p.partnerId === null && p.partnerUid === null && !p.partnerAbility && !p.partnerAction &&
      p.companionVisible && p.travellerVisible && !p.gliding;
  });
  const together = (id, action) => wait(({ id, action }) => {
    const p = window.__worldPerf;
    return p.partnerId === id && p.partnerUid === null && p.travellerVisible && p.companionVisible &&
      !!p.partnerAbility && (!action || p.partnerAction === action);
  }, { id, action });
  const glErrors = async () => same(await page.evaluate(() => {
    const probe = window.__THREE_DEVTOOLS__.partners;
    probe.flush();
    return probe.errors;
  }), []);

  async function fight(mode, { demonstrate = false, rotate = false, locked = false, sealed = false } = {}) {
    const battleMode = mode === 'arena' ? 'pvp' : mode;
    const arena = el(actionPanel);
    const finish = el({gym:'.gym-outcome', trainer:'.trn__outcome', arena:'.prk-panel summary'}[mode]);
    const key = name => arena.locator('[data-action="'+name+'"]');
    const arts = {};
    let openingDodge = false;
    let charged = false;
    const live = await playAction(page, {
      mode: battleMode, requireWin: false,
      async onLive(s) {
        const active = s.player.team[s.player.active];
        await together(active.id);
        for (const pet of s.player.team) arts[pet.id] = pet.skills[3].name;
        same(active.skills.slice(0, 4).map(move => move.id), ['pulse','signature','shelter','resonance']);
        const buttons = await key('skill').evaluateAll(nodes => nodes.map(node => [
          Number(node.dataset.index), node.querySelector('span').textContent, node.getAttribute('aria-keyshortcuts'),
          node.querySelector('kbd').textContent, node.querySelector('i[data-read]').dataset.read,
        ]));
        const skills = active.skills.slice(1);
        assert.ok(skills.length >= 3 && skills.length <= 7);
        same(buttons, skills.map((move,i) => [i+1, move.name, String(i+1), String(i+1), 'skill'+(i+1)]));
        assert.ok(active.energy < active.skills[3].cost);
        assert.equal(await key('dodge').getAttribute('aria-keyshortcuts'), 'Space');
        assert.equal(await key('swap').isDisabled(), locked);
        assert.equal(await key('bag').isDisabled(), sealed || mode === 'arena');
        if (locked) {
          assert.match(await key('swap').innerText(), /禁换/);
          assert.equal(await arena.locator('[data-action=partner]:enabled').count(), 0);
        }
        await clear();
        if (rotate) {
          const ally = s.player.team[(s.player.active+1)%s.player.team.length];
          await page.keyboard.press('q');
          await wait(id => {
            const a = window.__worldPerf.actionState;
            return a?.swapCd > 0 && a.player.team[a.player.active].id === id;
          }, ally.id);
          await together(ally.id);
          assert.equal(await arena.getAttribute('data-active-id'), ally.id);
          report.swaps++;
        }
      },
      decide(s) {
        const pet = s.player.team[s.player.active];
        // Include a real opponent hit in each persisted battle log. Don't
        // accidentally test a one-sided replay when every strike was dodged.
        if (mode !== 'gym' && s.time < 5 && s.player.team.every(p => p.hp === p.max)) {
          return {direction:{x:0,z:0}};
        }
        if (!openingDodge && !s.player.stun && !s.dodgeCd) {
          openingDodge = true;
          return {direction:{x:0,z:1},dodge:true};
        }
        if (pet.cooldowns[3] > 0) charged = true;
        if (demonstrate && !charged && s.time < 10) return chargeResonance(s);
        return actionDecision(s);
      },
      async beforeFinish(row) {
        assert.ok(row.movement>0 && row.dodges>0, 'No movement or dodge in '+report.stage);
        assert.ok(row.moves.some(move=>move!=='pulse'), 'No skill in '+report.stage);
        if (demonstrate && row.outcome === 'won') {
          assert.ok(row.moves.includes('resonance'), 'Missing charged skill in '+mode);
          assert.ok(row.perfect > 0, 'No precise dodge during '+mode+' charge');
          report.demonstrated.push(mode);
        }
        await clear();
      },
    });
    const casts = live.moves.filter(id => id === 'resonance').length;
    report.casts += casts;
    report.dodges += live.dodges;
    report.skills += live.moves.filter(id => id !== 'pulse').length;
    await finish.waitFor();
    const won = mode === 'gym' ? await finish.getAttribute('data-outcome') === 'victory'
      : mode === 'trainer' ? await finish.getAttribute('data-outcome') === 'won'
      : await el('.prk-panel').getByText('胜利！', { exact:true }).isVisible();
    assert.equal(won, live.outcome === 'won');
    await clear();
    await idle();
    return { ...live, won, casts, arts };
  }

  function verifyTimedReplay(record, battle) {
    assert.equal(record.turns, undefined);
    assert.equal(record.seconds, battle.seconds);
    let time = 0;
    for (const step of record.steps) {
      assert.equal(step.turn, undefined);
      assert.ok(Number.isFinite(step.seconds) && step.seconds >= time && step.seconds <= record.seconds);
      time = step.seconds;
      assert.ok(step.actor && step.text);
      if (step.side === 'player') assert.ok(record.teamIds.includes(step.actor));
      else assert.equal(step.side, 'rival');
    }
    assert.equal(time, record.seconds, 'last removal must correspond to the end of combat');
    assert.ok(record.steps.some(step => step.side === 'player' && step.damage > 0));
    assert.ok(record.steps.some(step => step.side === 'rival' && step.damage > 0));
    const player = record.steps.filter(step => step.side === 'player' && !step.damage);
    assert.equal(player.filter(step => step.text.endsWith(' · ' + battle.arts[step.actor])).length, battle.casts);
    assert.equal(player.filter(step => step.text.includes('精准闪避')).length, battle.perfect);
  }
  const replayText = step => normalize(step.seconds.toFixed(1) + ' 秒 · ' +
    (step.side === 'player' ? '我方' : '对方') + ' · ' + step.text);

  async function badgeWall(count) {
    await hit(tab('badge'));
    const wall = el('.badge-wall');
    await wall.waitFor();
    assert.equal(await wall.locator('.badge-slot').count(), 8);
    assert.equal(await wall.locator('.badge-slot[data-owned=true]').count(), count);
    assert.ok((await wall.innerText()).includes('已收集 ' + count + '/8'));
    if (count === 8) {
      same(await wall.locator('.badge-slot__name').allTextContents(), gyms.map(g => g.badgeName));
      assert.ok((await wall.locator('.badge-slot__effect').allTextContents()).every(s => s && !s.includes('挑战对应')));
      assert.ok(await wall.locator('.badge-wall__effects li').count() > 0);
      assert.ok(await wall.locator('.badge-wall__sets [data-active=true]').count() > 0);
      assert.equal(await wall.locator('.badge-wall__sets [data-active=false]').count(), 0);
    }
    await clear();
    await closeSection('badge');
  }
  const ledger = game => ({
    badges: game.gymBadges, progress: game.gymProgress, defeats: game.defeatedEnemies,
    xp: game.xp, cores: game.cores, shards: game.inventory?.['skill-shard'],
    active: game.activeCompanion, order: game.battleOrder,
  });
  phase('empty badge fixture');
  await boot(false);
  let save = await saved(game => game.xp === fixture.xp && game.activeCompanion === fixture.activeCompanion);
  same(yes(save.game.gymBadges), []);
  same(yes(save.game.defeatedEnemies), []);
  same(save.game.battleOrder, fixture.battleOrder);
  same(await page.evaluate(ladderState), { profile: null, records: [] });
  const startShards = save.game.inventory?.['skill-shard'] ?? 0;
  await openCenter();
  await badgeWall(0);
  await hit(tab('gym'));
  const cards = el('.gym-card');
  await cards.first().waitFor();
  assert.equal(await cards.count(), 8);

  for (const [index, gym] of gyms.entries()) {
    phase('gym/' + gym.id);
    const card = cards.nth(index);
    assert.equal(await card.locator('header strong').innerText(), gym.name);
    assert.equal(await card.getAttribute('data-locked'), 'false');
    assert.equal(await el('.gym-card[data-locked=true] button:disabled').count(), 7 - index);
    assert.equal(await el('.gym-card[data-owned=true]').count(), index);
    assert.ok((await card.locator('.gym-card__rule').innerText()).length > 8);
    const before = save;
    await hit(button(card, '发起挑战'));
    for (let attempt = 1; attempt <= 3; attempt++) {
      const intro = el('.gym-panel--intro');
      await intro.waitFor();
      assert.ok((await intro.innerText()).includes(gym.leader.name));
      assert.ok((await intro.innerText()).includes('出战顺序'));
      await hit(el('.gym-intro__start'));
      const battle = await fight('gym', {
        demonstrate: index === 0, rotate: index === 1 && attempt === 1,
        sealed: ['gym-gale', 'gym-tide'].includes(gym.id),
        locked: ['gym-leaf', 'gym-tide'].includes(gym.id),
      });
      if (!battle.won) {
        const failed = await saved(game => game.gymProgress?.[gym.id]?.defeats === attempt);
        same(yes(failed.game.gymBadges), yes(before.game.gymBadges));
        assert.equal(failed.game.cores, before.game.cores);
        assert.ok(attempt < 3, gym.name + ' failed three times');
        await hit(button(el('.gym-outcome'), '重整旗鼓，再试一次'));
        continue;
      }
      const rewards = el('.gym-outcome__rewards');
      await rewards.waitFor();
      const shards = 2 * (index + 2);
      const text = normalize(await rewards.innerText());
      for (const part of ['首次通关', gym.badgeName, '获得称号「' + gym.reward.title + '」', '获得 ' + gym.reward.cores + ' 枚回响碎片',
        '获得 ' + shards + ' 枚技能碎片', '最快通关 ' + battle.seconds.toFixed(2) + ' 秒']) assert.ok(text.includes(part), text);
      assert.ok((await el('.gym-panel--battle h2').innerText()).includes('用时 ' + battle.seconds.toFixed(2) + ' 秒'));
      save = await saved(game => game.gymBadges?.[gym.badge] && game.gymProgress?.[gym.id]?.clears === 1 &&
        game.inventory?.['skill-shard'] === (before.game.inventory?.['skill-shard'] ?? 0) + shards);
      assert.ok(save.revision > before.revision);
      assert.equal(save.game.defeatedEnemies[gym.id], true);
      assert.equal(save.game.cores, before.game.cores + gym.reward.cores);
      assert.equal(save.game.xp, before.game.xp + 40);
      same(yes(save.game.gymBadges), badgeOrder.slice(0, index + 1).sort());
      const stats = save.game.gymProgress[gym.id];
      assert.equal(stats.attempts, attempt);
      assert.equal(stats.defeats, attempt - 1);
      assert.equal(stats.bestTurns, undefined);
      assert.equal(stats.bestSeconds, battle.seconds);
      assert.ok(stats.firstClearAt > 0 && stats.lastClearAt >= stats.firstClearAt);
      report.gyms.push({ id: gym.id, badge: gym.badge, attempt, ...battle, shards, revision: save.revision });
      await hit(button(el('.gym-outcome'), '返回试炼庭列表'));
      await card.locator('.gym-card__owned').waitFor();
      assert.equal(await card.locator('.gym-card__owned').getAttribute('title'), gym.badgeName);
      break;
    }
  }
  assert.equal(save.game.inventory['skill-shard'] - startShards, 88);
  await closeSection('gym');
  await badgeWall(8);
  await page.keyboard.press('Escape');
  await el('.pc__bar').waitFor({ state: 'hidden' });
  await openHud('button[aria-label="旅人切磋"]');
  const trainerCards = el('.trn-card');
  await trainerCards.first().waitFor();
  assert.equal(await trainerCards.count(), trainers.length);
  let ladder = await page.evaluate(ladderState);
  same(ladder, { profile: null, records: [] }, 'Gym victories do not create trainer or rated matches');
  async function checkTrainerLog(trainer, battle) {
    const previous = ladder;
    ladder = await page.evaluate(ladderState);
    assert.equal(ladder.profile, null);
    assert.equal(ladder.records.length, previous.records.length + 1);
    same(ladder.records.slice(0, -1), previous.records);
    const record = ladder.records.at(-1);
    assert.equal(record.mode, 'trainer');
    assert.equal(record.opponent, trainer.name);
    assert.equal(record.won, battle.won);
    verifyTimedReplay(record, battle);
    assert.equal(record.ratingDelta, undefined);
    same(record.teamIds, fixture.battleOrder.slice(0, 3));
    assert.ok(record.endedAt >= record.startedAt && record.startedAt > 0);
  }
  for (const [index, trainer] of trainers.entries()) {
    phase('traveller/' + trainer.id);
    const card = trainerCards.filter({ has: page.getByText(trainer.name, { exact: true }) });
    assert.equal(await card.count(), 1);
    assert.equal(await card.getAttribute('data-type'), trainer.type);
    assert.equal(await card.locator('.trn-card__team li').count(), trainer.team.length);
    assert.ok((await card.locator('.trn-card__dialogue').innerText()).includes(trainer.dialogue.greet));
    const before = save;
    await hit(button(card, '发起挑战'));
    let battle = await fight('trainer', { demonstrate: trainer.id === 'wanderer-start' });
    await checkTrainerLog(trainer, battle);
    if (!battle.won) {
      await hit(button(el('.trn__outcome'), '重整旗鼓，再试一次'));
      battle = await fight('trainer', { demonstrate: trainer.id === 'wanderer-start' });
      await checkTrainerLog(trainer, battle);
    }
    assert.ok(battle.won, trainer.name);
    await el('.trn__first').waitFor();
    assert.ok((await el('.trn__outcome').innerText()).includes(trainer.name));
    assert.ok((await el('.trn__rewards').innerText()).includes('回响碎片 +' + trainer.rewards.cores));
    save = await saved(game => game.defeatedEnemies?.[trainer.id]);
    assert.ok(save.revision > before.revision);
    assert.equal(save.game.cores, before.game.cores + trainer.rewards.cores);
    assert.equal(save.game.xp, before.game.xp + 40);
    same(save.game.gymBadges, before.game.gymBadges);
    same(save.game.gymProgress, before.game.gymProgress);
    report.trainers.push({ id: trainer.id, type: trainer.type, ...battle, revision: save.revision });
    if (index === trainers.length - 1) await hit(button(el('.trn__outcome'), '返回世界'));
    else {
      await hit(button(el('.trn__outcome'), '返回训练师列表'));
      await card.locator('.trn-card__record').waitFor();
      assert.ok(await button(card, '再次挑战').isEnabled());
    }
  }
  await el('.trn').waitFor({ state: 'hidden' });
  same(yes(save.game.defeatedEnemies), [...gyms, ...trainers].map(e => e.id).sort());
  const earned = ledger(save.game);

  phase('arena/formation');
  await openCenter();
  await hit(tab('pvp'));
  const arena = el('.prk-panel');
  assert.match(await arena.locator('.prk-head').innerText(), /1200 分 · 0胜0负/);
  await hit(button(arena, '开始匹配'));
  const enter = button(arena, '进入对战');
  await enter.waitFor();
  const opponent = await arena.locator('p b').first().innerText();
  const selected = arena.locator('.prk-chip--on');
  const order = await selected.allTextContents();
  assert.equal(order.length, 3);
  const reserve = order[2].split(' · ')[1];
  assert.ok(reserve);
  const toggleBan = arena.locator('.prk-chip').filter({ hasText: '禁用 ' + reserve });
  const member = arena.locator('.prk-chip').filter({ hasText: reserve }).filter({ hasNotText: '禁用' });
  await hit(toggleBan);
  assert.ok(await member.isDisabled());
  assert.equal(await selected.count(), 2);
  await hit(toggleBan);
  assert.ok(await member.isEnabled());
  await hit(member);
  same(await selected.allTextContents(), order);
  await hit(enter);

  const trainerRecords = ladder.records;
  assert.equal(trainerRecords.filter(record => record.won).length, trainers.length);
  for (let attempt = 1; attempt <= 3; attempt++) {
    phase('arena/rated-' + attempt);
    const battle = await fight('arena', { demonstrate: true });
    const previous = ladder;
    ladder = await page.evaluate(ladderState);
    const { profile, records } = ladder;
    assert.equal(profile.games, attempt);
    assert.equal(profile.wins, previous.records.filter(r => r.mode === 'pvp' && r.won).length + Number(battle.won));
    assert.equal(profile.losses, attempt - profile.wins);
    assert.equal(records.length, trainerRecords.length + attempt);
    assert.equal(records.filter(record => record.mode === 'pvp').length, attempt);
    same(records.slice(0, trainerRecords.length), trainerRecords);
    same(records.slice(0, -1), previous.records);
    const record = records.at(-1);
    assert.equal(record.mode, 'pvp');
    assert.equal(record.opponent, opponent);
    assert.equal(record.won, battle.won);
    verifyTimedReplay(record, battle);
    same(record.teamIds, fixture.battleOrder.slice(0, 3));
    assert.ok(record.endedAt >= record.startedAt && record.startedAt > 0);
    assert.equal(profile.mmr, (previous.profile?.mmr ?? 1200) + record.ratingDelta);
    assert.ok(battle.won ? record.ratingDelta > 0 : record.ratingDelta < 0);
    const summary = normalize(await arena.innerText());
    assert.ok(summary.includes('用时 ' + record.seconds.toFixed(2) + ' 秒 · 排位分 ' + (record.ratingDelta >= 0 ? '+' : '') + record.ratingDelta));
    assert.ok(summary.includes('排位赛不发放回响碎片'));
    await hit(arena.locator('summary'));
    same((await arena.locator('details .prk-log > div').allTextContents()).map(normalize),
      record.steps.map(replayText));
    report.matches.push({ ...battle, opponent, delta: record.ratingDelta, mmr: profile.mmr, steps: record.steps.length });
    if (battle.won) break;
    assert.ok(attempt < 3, 'The arena must include a real win');
    await hit(button(arena, '再战一场'));
  }
  await hit(button(arena, '返回大厅'));
  await button(arena, '开始匹配').waitFor();
  await back();
  await page.keyboard.press('Escape');
  await el('.pc__bar').waitFor({ state: 'hidden' });
  await idle();
  await glErrors();

  phase('reload/medals-and-records');
  await boot(true);
  const restored = await saved(game => game.gymProgress?.[gyms.at(-1).id]?.clears === 1);
  assert.ok(restored.revision >= save.revision);
  same(ledger(restored.game), earned, 'The arena must not change adventure progress or rewards');
  same(await page.evaluate(ladderState), ladder);
  await openCenter();
  await badgeWall(8);
  await hit(tab('gym'));
  await cards.first().waitFor();
  assert.equal(await el('.gym-card[data-owned=true] button:enabled').count(), 8);
  for (const [index, result] of report.gyms.entries()) {
    assert.equal(normalize(await cards.nth(index).locator('.gym-card__record').innerText()),
      '通关 1 次 · 最快 ' + result.seconds.toFixed(2) + ' 秒');
  }
  await closeSection('gym');
  await hit(tab('ranking'));
  const ranking = el('.prk-panel--rank');
  await ranking.waitFor();
  assert.ok((await ranking.innerText()).includes(ladder.profile.mmr + ' 分'));
  assert.ok((await ranking.innerText()).includes('定级赛 ' + ladder.profile.games + '/5'));
  assert.ok(normalize(await ranking.innerText()).includes('PVP ' + ladder.profile.games + ' / 训练师 ' + trainerRecords.length));
  const latest = ladder.records.at(-1);
  const replay = ranking.locator('.prk-replay').first();
  assert.ok((await replay.innerText()).includes('对手 ' + latest.opponent));
  await hit(replay.locator('.prk-replay__toggle'));
  for (const [index, step] of latest.steps.entries()) {
    const advance = replay.locator('.prk-replay__steps button');
    assert.ok((await advance.innerText()).includes(index + '/' + latest.steps.length));
    await hit(advance);
    const line = replay.locator('.prk-replay__steps > div').nth(index);
    assert.equal(normalize(await line.innerText()), replayText(step));
    assert.ok((await line.getAttribute('class')).includes(step.side === 'player' ? 'prk-log__ally' : 'prk-log__foe'));
  }
  await replay.getByText(/回放完毕/).waitFor();
  same(await page.evaluate(ladderState), ladder);
  await clear();
  await back();
  await page.keyboard.press('Escape');
  await el('.pc__bar').waitFor({ state: 'hidden' });
  await openHud('button[aria-label="旅人切磋"]');
  await trainerCards.first().waitFor();
  assert.equal(await el('.trn-card__record').count(), trainers.length);
  assert.equal(await el('.trn-card').getByRole('button', { name: '再次挑战', exact: true }).count(), trainers.length);
  await page.keyboard.press('Escape');
  await el('.trn').waitFor({ state: 'hidden' });
  await idle();
  await glErrors();
  await clear();
  report.save = { schema: restored.schema, revision: restored.revision, badges: yes(earned.badges),
    shards: earned.shards - startShards, verifiedReplay: latest.steps.length };
  same(report.demonstrated, ['gym', 'trainer', 'arena']);
  assert.ok(report.skills >= 15 && report.dodges >= 15);
  assert.equal(report.gyms.length, 8);
  assert.equal(report.trainers.length, 6);
  assert.ok(report.swaps > 0 && report.casts >= 3 && report.matches.some(m => m.won));
}

const executablePath = args['executable-path'] ?? process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
const browser = await chromium.launch({
  headless: !args.headed, ...(executablePath ? { executablePath } : { channel: 'chrome' }),
});
let page;
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 }, locale: 'zh-CN', reducedMotion: 'no-preference',
    storageState: { cookies: [], origins: [{ origin: url.origin, localStorage: [
      { name: 'mtlab.game.v1', value: JSON.stringify(fixture) },
    ] }] },
  });
  page = await context.newPage();
  page.setDefaultTimeout(22000);
  page.setDefaultNavigationTimeout(120000);
  page.on('pageerror', error => report.errors.push(report.stage + ' ' + error.message));
  page.on('console', msg => {
    if (msg.type() === 'error' || /GL_INVALID|GL_OUT_OF_MEMORY|context lost/i.test(msg.text()))
      report.errors.push(report.stage + ' ' + msg.text().slice(0, 350));
  });
  await page.addInitScript(installPartnerProbe);
  await play(page);
  report.passed = true;
  console.log('PASS league ladder', JSON.stringify(report));
} catch (error) {
  report.failure = String(error);
  if (page && !page.isClosed()) {
    report.visible = await page.locator('body').innerText({ timeout: 3000 }).then(s => s.slice(-1200), () => '');
  }
  console.error('FAIL league ladder', JSON.stringify(report));
  throw error;
} finally {
  await browser.close();
  if (args.json) await writeFile(args.json, JSON.stringify(report, null, 2) + '\n');
}
