import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { chromium } from 'playwright';

const base = process.env.ECHO_QA_URL ?? 'http://127.0.0.1:5184/';
const output = process.env.ECHO_QA_REPORT ?? '.ui-review/2026-12-08-knowledge/applied-practices.json';
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
const report = { paths: [], curriculum: null, freezeInteraction: null, hardExampleInteraction: null, errors: [], engines: null };
const viewport = { width: 844, height: 390 };

try {
  const page = await browser.newPage({ viewport, hasTouch: true });
  page.setDefaultTimeout(60000);
  page.on('pageerror', error => report.errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') report.errors.push(message.text()); });
  for (const [id, name] of [
    ['1.1', '五步，转一圈'], ['1.2', '切换分类损失'], ['1.3', '步子大了会扯着'],
    ['1.4', '数据采样与切分'], ['1.5', '评估、泛化与过拟合'],
    ['2.1', '信号往前，误差往回'], ['2.2', '特征，一层层长出来'],
    ['2.3', 'Transformer 的因果注意力'], ['2.4', '框住目标，检查 IoU'], ['2.5', '预测潮汐'],
    ['2.6', '为数据选模型'], ['2.7', '优化器赛跑'], ['metrics', '混淆矩阵急诊'],
    ['3.1', '增强翻牌与错误画廊'], ['3.2', '增强翻牌与错误画廊'], ['3.3', '正则化与早停'],
    ['3.4', '冻结特征层与全量微调'], ['3.5', '低秩微调'], ['3.6', '多模态配对与对齐'],
    ['3.7', '持续学习 · 从预训练到部署'], ['pretraining-alignment', '先见世面再上岗'],
    ['3.8', '训练诊断'], ['3.9', '学习率 × 批量对照'],
    ['moe-frontier', '专家分诊'], ['rlhf', '偏好排序与行为变化'],
    ['retrieval-augmentation', '从档案找证据'], ['distributed-training', '同步两个训练节点'],
  ]) {
    await page.goto(new URL(`#/chapter/${id}`, base).href, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.getByRole('heading', { name, exact: true }).waitFor();
    report.paths.push(id);
  }

  report.curriculum = await page.evaluate(async () => {
    const { ATLAS_CHAPTERS, ATLAS_CONCEPTS } = await import('/src/features/atlas/atlasData.ts');
    const { KNOWLEDGE_NODES, evaluateTrial, initialTrialValues } = await import('/src/world/learning/knowledge.ts');
    const { FIELD_STUDIES } = await import('/src/world/learning/fieldStudies.ts');
    const { MAIN_QUESTS, WORLD_NPCS } = await import('/src/world/rpg/rpgContent.ts');
    const { WORLD_SECTORS } = await import('/src/world/graph/worldContent.ts');
    const { MODEL_COMPANIONS } = await import('/src/world/rpg/modelCompanions.ts');
    const { TRAINING_FAMILIES, simulateCompanionTraining } = await import('/src/world/learning/companionTraining.ts');
    const { graphCourseById } = await import('/src/features/chapter/GraphCourse.tsx');
    const ids = new Set(ATLAS_CHAPTERS.map(chapter => chapter.id));
    const solutions = Object.fromEntries(KNOWLEDGE_NODES.map(node => {
      let values = [{}];
      for (const control of node.controls) {
        const options = control.kind === 'choice' ? control.options.map((_, i) => i)
          : Array.from({ length: Math.round((control.max - control.min) / control.step) + 1 },
            (_, i) => control.min + i * control.step);
        values = values.flatMap(value => options.map(option => ({ ...value, [control.id]: option })));
      }
      return [node.id, values.find(value => evaluateTrial(node.id, value).passed)];
    }));
    const companionForms = Object.keys(TRAINING_FAMILIES).map(family => {
      const outcomes = new Set();
      const knowledge = { data: true, training: true, evaluation: true, regularization: true };
      for (const datasetId of ['single-site', 'unchecked', 'verified']) {
        for (const learningRate of [0.02, 0.2, 0.32, 0.6, 1.2, 1.6]) {
          const result = simulateCompanionTraining({ datasetId, learningRate, batchSize: 8, l2: 0, earlyStop: false },
            knowledge, family);
          outcomes.add(result.summary.quality);
        }
      }
      return { family, forms: [...outcomes], recruited: MODEL_COMPANIONS.some(pet => pet.shape === family) };
    });
    return {
      chapters: ATLAS_CHAPTERS.map(chapter => ({
        ...chapter,
        content: ATLAS_CONCEPTS.find(concept => concept.id === chapter.conceptId)?.sections.length ?? 0,
      })),
      quests: MAIN_QUESTS.map(quest => ({ id: quest.id, theme: quest.theme, chapter: quest.trialChapter,
        valid: ids.has(quest.trialChapter) && KNOWLEDGE_NODES.some(node => node.id === quest.theme) })),
      nodes: await Promise.all(KNOWLEDGE_NODES.map(async node => {
        const course = await fetch(`/content/courses/${node.stationChapter}.json`).then(response => response.json());
        return { id: node.id, mentor: node.mentorId, mentorTeaches: WORLD_NPCS.some(npc =>
          npc.id === node.mentorId && npc.chapters.includes(node.stationChapter)),
          course: course.knowledgeNode === node.id && (node.id === 'training' || Boolean(graphCourseById(course.id))),
          before: evaluateTrial(node.id, initialTrialValues(node.id)).passed, solution: solutions[node.id] };
      })),
      mentorship: WORLD_SECTORS.map(sector => ({ id: sector.id, mentors: WORLD_NPCS.filter(npc =>
        npc.sectorId === sector.id && KNOWLEDGE_NODES.some(node => node.mentorId === npc.id)).map(npc => npc.id) })),
      incidents: FIELD_STUDIES.filter(study => study.incident).map(study => ({
        id: study.id, before: evaluateTrial(study.source, study.incident.initial),
        after: evaluateTrial(study.source, solutions[study.source]),
      })),
      lora: evaluateTrial('finetuning', solutions.finetuning),
      companionForms,
    };
  });
  assert.equal(report.curriculum.chapters.length, 21);
  assert.ok(report.curriculum.chapters.every(chapter => chapter.content > 0 && chapter.labStatus === 'interactive'));
  assert.ok(report.curriculum.chapters.every(chapter => report.paths.includes(chapter.id)));
  assert.equal(report.curriculum.quests.length, 14);
  assert.ok(report.curriculum.quests.every(quest => quest.valid));
  assert.equal(report.curriculum.nodes.length, 7);
  assert.ok(report.curriculum.nodes.every(node => node.course && node.mentorTeaches && !node.before && node.solution));
  assert.ok(report.curriculum.mentorship.every(sector => sector.mentors.length > 0));
  assert.ok(report.curriculum.incidents.length >= 4);
  assert.ok(report.curriculum.incidents.every(incident => !incident.before.passed && incident.after.passed));
  const loraLoss = report.curriculum.lora.series[0].values;
  assert.ok(report.curriculum.lora.passed && loraLoss.at(-1) < loraLoss[0]);
  assert.ok(report.curriculum.companionForms.length >= 6);
  assert.ok(report.curriculum.companionForms.every(family => family.recruited &&
    ['converged', 'overfit', 'underfit'].every(form => family.forms.includes(form))));

  await page.goto(new URL('#/atlas/3.4', base).href, { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: '打开应用试炼' }).click();
  await page.getByLabel('预测末步最佳').selectOption({ label: '更新全部参数' });
  await page.getByRole('button', { name: '运行对照' }).click();
  const answer = page.getByLabel('按实测选最佳');
  await answer.waitFor({ timeout: 120000 });
  const scores = await page.getByRole('list', { name: '最新验证准确率' }).getByRole('listitem').allTextContents();
  const ordered = scores.map(score => {
    const [label, accuracy] = score.split(' ');
    return { label, accuracy: parseFloat(accuracy) };
  }).sort((left, right) => right.accuracy - left.accuracy);
  await answer.selectOption({ label: ordered[0].label });
  await page.getByRole('button', { name: '提交分析' }).click();
  await page.getByText(/已通过实测选择/).waitFor();
  await page.getByRole('button', { name: '返回知识卡' }).click();
  await page.getByText('✓ 已掌握 · 星站已点亮').waitFor();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByText('✓ 已掌握 · 星站已点亮').waitFor();
  report.freezeInteraction = { scores, retainedAfterReload: true };

  await page.goto(new URL('#/chapter/3.2', base).href, { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: '运行原始训练' }).click();
  const intervene = page.getByRole('button', { name: '加入选定增强重跑' });
  await intervene.waitFor({ timeout: 120000 });
  assert.ok(await intervene.isDisabled());
  const sample = page.getByRole('button', { name: /\d → \d · \d+\.\d%/ }).first();
  await sample.click();
  const selectedError = await sample.textContent();
  await intervene.click();
  const affectedMetric = page.getByText(/干预后验证准确率/);
  await affectedMetric.waitFor({ timeout: 120000 });
  report.hardExampleInteraction = { selectedError, outcome: await affectedMetric.textContent() };
  await page.getByLabel('小角度旋转').uncheck();
  assert.equal(await affectedMetric.count(), 0);

  report.engines = await page.evaluate(async () => {
    const { evaluateDetection, fitTide, compareModels } = await import('/src/train/appliedExperiments.ts');
    const { fitPreferences, distributedStep, retrieveArchive } = await import('/src/train/modernPractices.ts');
    const { DIAGNOSES, diagnoseTraining } = await import('/src/train/diagnosticPractice.ts');
    const { trainExperts, routeDigits } = await import('/src/train/expertRouting.ts');
    const { runMnistComparison } = await import('/src/train/mnistComparison.ts');
    const { MNIST_LOSSES, MNIST_OPTIMIZERS, MNIST_ABLATION, freezeRuns, transferRuns } = await import('/src/train/mnistPracticeSpecs.ts');
    const { loadMnistLite, filterDigits } = await import('/src/train/mnist.ts');
    const { augmentDigits } = await import('/src/train/mnistAugmentation.ts');
    const signal = new AbortController().signal;
    const mnist = await loadMnistLite();
    const actual = [{ x: 0, y: 0, w: 10, h: 10 }, { x: 20, y: 0, w: 10, h: 10 }];
    const predicted = [actual[0], { ...actual[0] }, { ...actual[1], x: 23 }];
    const cases = DIAGNOSES.map(({ id }) => {
      const before = diagnoseTraining(id, false);
      const after = diagnoseTraining(id, true);
      return { id, before: before.validation.at(-1), after: after.validation.at(-1),
        beforeEvidence: before.evidence, afterEvidence: after.evidence };
    });

    const sampleConfig = { lr: 0.003, batch: 24, steps: 120 };
    async function run(runs, opts = {}) {
      let result;
      await runMnistComparison(runs, { ...sampleConfig, ...opts }, signal, rows => { result = rows; });
      return result;
    }
    const stats = (rows) => rows.map(row => ({
      label: row.label, accuracy: row.accuracy.at(-1), macroF1: row.macroF1,
      confusions: row.confusion.flat().reduce((sum, value) => sum + value, 0),
      errors: row.predictions.filter(prediction => !prediction.correct).length,
    }));
    const baseline = await run([{ label: '原始' }], { steps: 100 });
    const hardest = baseline[0].confusion.flatMap((row, actual) => row.flatMap((count, predicted) =>
      actual === predicted ? [] : [{ actual, predicted, count }])).sort((a, b) => b.count - a.count)[0];
    const metrics = stats([...baseline, ...await run([
      { label: '重采样', replay: filterDigits(mnist.train, [hardest.actual, hardest.predicted]) },
      { label: '增强', trainOverride: augmentDigits(mnist.train, 17, 32) },
    ], { steps: 100 })]);
    const losses = stats(await run(MNIST_LOSSES));
    const optimizers = stats(await run(MNIST_OPTIMIZERS, { lr: 0.01 }));
    const transfer = stats(await run(transferRuns(mnist), { steps: 50 }));
    const frozenRuns = await run(freezeRuns(mnist), { steps: 50 });
    const frozen = { rows: stats(frozenRuns), sameBase: frozenRuns[0].accuracy[0] === frozenRuns[1].accuracy[0] };
    const ablation = stats(await run(MNIST_ABLATION, { steps: 70 }));
    const experts = await trainExperts(signal);
    const active = routeDigits(experts, 1, -1);
    const disabled = routeDigits(experts, 1, 0);
    return {
      detection50: evaluateDetection(predicted, actual, 0.5), detection75: evaluateDetection(predicted, actual, 0.75),
      tide: [2, 6, 12, 24].map(window => ({ window, mae: fitTide(window).mae })),
      models: ['table', 'images', 'curved'].map(kind => ({ kind, ...compareModels(kind) })), cases,
      metrics, hardest, losses, optimizers, transfer, frozen, ablation,
      routing: { active: active.accuracy, disabled: disabled.accuracy, firstExpert: disabled.groups[0] },
      preferences: { good: fitPreferences([0, 1, 0], 0.8), bad: fitPreferences([1, 0, 1], 0.8) },
      retrieval: { irrelevant: retrieveArchive('潮汐路标', 1).answer?.id, sourced: retrieveArchive('圣殿进门条件', 1).answer?.id },
      distributed: { mean: distributedStep(1, false), weighted: distributedStep(1, true) },
    };
  });
  const outputValues = report.engines;
  assert.deepEqual(report.errors, []);
  assert.deepEqual([outputValues.detection50.tp, outputValues.detection50.fp, outputValues.detection50.fn], [2, 1, 0]);
  assert.deepEqual([outputValues.detection75.tp, outputValues.detection75.fp, outputValues.detection75.fn], [1, 2, 1]);
  assert.ok(outputValues.detection50.ap > outputValues.detection75.ap);
  assert.equal(new Set(outputValues.tide.map(result => result.mae)).size, 4);
  assert.equal(outputValues.models[1].count, 100_000);
  assert.equal(outputValues.cases.length, 6);
  assert.ok(outputValues.cases.every(result => Number.isFinite(result.before) && Number.isFinite(result.after)));
  assert.ok(outputValues.cases.every(result => result.id === 'leak'
    ? result.after > result.before : result.after < result.before));
  assert.ok([...outputValues.metrics, ...outputValues.losses, ...outputValues.optimizers,
    ...outputValues.transfer, ...outputValues.frozen.rows, ...outputValues.ablation].every(row => row.confusions === 300));
  assert.ok(outputValues.frozen.sameBase);
  assert.equal(outputValues.optimizers.length, 4);
  assert.equal(outputValues.ablation.length, 9);
  assert.equal(outputValues.routing.firstExpert.hits, 0);
  assert.ok(outputValues.routing.active > outputValues.routing.disabled);
  assert.ok(outputValues.preferences.good.after[0] > outputValues.preferences.good.before[0]);
  assert.ok(outputValues.preferences.bad.after[0] < outputValues.preferences.bad.before[0]);
  assert.equal(outputValues.retrieval.irrelevant, undefined);
  assert.equal(outputValues.retrieval.sourced, '渡门档案 A');
  assert.equal(outputValues.distributed.mean.correct, false);
  assert.equal(outputValues.distributed.weighted.correct, true);
  console.log(`Verified ${report.paths.length} chapter routes and measured practice outcomes`);
} finally {
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, JSON.stringify(report, null, 2));
  await browser.close();
}
