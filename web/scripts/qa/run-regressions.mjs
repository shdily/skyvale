// Run from web/. CPU is the only default. See --help for full usage.
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve, join, relative, delimiter } from 'node:path';
import { spawnSync } from 'node:child_process';
import { manifest } from './regression/manifest.mjs';
import { classify, runChild } from './regression/execute.mjs';
import { auditManifest, auditInput, inputKeys } from './regression/preflight.mjs';

const runnerRoot = fileURLToPath(new URL('../../', import.meta.url));
process.chdir(runnerRoot);
const args = Object.fromEntries('group only out url play-url play-dist dev-url previous-url instrumented-url dist probes checkpoint save landmarks reference stations timeout python hd-dist pack mapping baseline-dir atlas check-root history-root'.split(' ').map(k => [k, { type: 'string' }]));
const { values: flags } = parseArgs({ options: { ...args, help: { type: 'boolean' }, list: { type: 'boolean' }, check: { type: 'boolean' }, attest: { type: 'boolean' }, 'require-pack': { type: 'boolean' } } });
if (flags.help) {
  console.log([
    '在 web 目录使用 Node 24 运行。默认只运行 CPU，所有子进程逐个执行。',
    'node scripts/qa/run-regressions.mjs --group all --list',
    'node scripts/qa/run-regressions.mjs --group all --check --dist dist --url http://127.0.0.1:4287/',
    'node scripts/qa/run-regressions.mjs --only battle-flow,cruise-clearance',
    '',
    '--group 可选 cpu、build、browser、render、hd、study、legacy、performance、material、support 或 all。',
    '--list 列出参数。--check 只核对清单、代码、依赖和本地文件，不启动浏览器或探测服务器。',
    '--attest 在实跑批次前后分别核对本机源码、依赖、产物和指定预览响应。核对失败仅标为未确认，保留原始测试结果。',
    '--check-root 仅配合 --check 或 --list 使用，指定集成后的 web 目录。报告仍写入运行器所在工作区。',
    '全量执行前须有独占的浏览器测试时段。先启动 OSS 本地预览，然后沿用预检命令并移除 --check。',
    '--url 指定 OSS 预览。--play-url 可单独指定试玩构建，默认使用同站的 ?playtest=1。',
    '--play-dist 配合 --attest 指定试玩预览自己的构建目录，省略时仍按 --dist 进行比对。',
    '--dist 指向 OSS 构建目录。--hd-dist 指向生产精模构建。全套会对两者分别运行纯净度、数值和双端帧率测试。',
    'world-source-current 和 world-source-current.hd 在内存重建当前版本。world-source-audit 单列为旧版打包检查。',
    'field-journey 分别检查 OSS 和精模包的桌面、触屏任务。四项均要求真实硬件和独占的浏览器时段。',
    '--group cpu 只运行 hd-only-gate --cpu-only。--group build 的 hd-only-gate.full 校验生产精模包并运行构建。',
    '--pack、--mapping 和 --require-pack 会传给 hd-only-gate.full。所有输入路径均相对 web 解析。',
    '--baseline-dir 默认 ../.cache/baseline，内含 wave0-desktop.json 和 wave0-touch.json。',
    '--atlas 可传入与当前代码匹配的 continent-height-*.bin，用于 meadow-root-seating。',
    '--dev-url 是 Vite 开发服务器。--previous-url 是早期构建。--instrumented-url 是插桩构建。',
    '--reference 指向 v2.2.1 渲染器源目录。--landmarks 可另传原始几何基准目录。',
    '--stations、--probes、--checkpoint、--save 可指定未改动的测试报告或测试存档。全套优先复用同次成功输出。',
    '--python 指定 Python 解释器，MICROGRAD_PATH 指向含 micrograd/ 的本地包目录。',
    '--history-root 指向包含原提交 feb1442 和 1a0d49e 的旧 Web Git 仓库，只用于原始几何比对。',
    '可显式指定 PLAYWRIGHT_WEBKIT_EXECUTABLE_PATH，报告会记录与 Playwright 默认路径的差异。',
    '--timeout 覆盖单项超时秒数。--out 必须是新目录，默认写入 .cache/qa-runs/ 下的时间戳目录。',
    'summary.json 和 summary.tsv 随每项刷新，子目录含 run.log。材料与辅助文件只列为 Review，不计通过。',
    '退出码 1 表示测试失败，2 表示缺少依赖或清单不全，130 表示中断。',
  ].join('\n'));
  process.exit(0);
}
if (flags['check-root']) {
  if (!flags.check && !flags.list) throw Error('--check-root requires --check or --list');
  process.chdir(resolve(flags['check-root']));
}
const group = flags.group || 'cpu';
const only = flags.only?.split(',');
const groups = [...new Set(manifest.map(job => job.group))];
if (!['all', ...groups].includes(group)) throw Error('Expected --group all or ' + groups.join(', '));
if (only?.some(id => !manifest.some(job => job.id === id))) throw Error('Unknown case in --only ' + flags.only);
if (flags.timeout && !/^[1-9]\d{0,4}$/.test(flags.timeout)) throw Error('--timeout must be seconds (1..99999)');
const providers = {
  probes: ['gorge-probes', 'report.json'],
  stations: ['station-instruments', 'report.json'],
  save: ['campaign-opening', 'after-ending.json'],
  checkpoint: ['campaign-opening', 'after-architecture.json'],
};
const selected = manifest.filter(job => (group === 'all' || job.group === group) && (!only || only.includes(job.id)));
// The current route produces authentic unedited IndexedDB records without
// depending on the optional historical teaching campaign.
if (selected.some(j => j.id === 'adventure-campaign')) {
  providers.save = ['adventure-campaign', 'after-ending.json'];
  providers.checkpoint = ['adventure-campaign', 'before-final-boss.json'];
}
if (only && selected.length !== new Set(only).size) {
  throw Error('Some requested cases are outside --group ' + group + '. Use --group all --only ' + flags.only);
}
if (selected.some(j => j.id === 'hd-only-gate') && !selected.some(j => j.id === 'hd-only-gate.full')
    && (flags.pack || flags.mapping || flags['require-pack'] || flags['hd-dist'])) {
  throw Error('Production pack options require --group build --only hd-only-gate.full or --group all');
}
const dependencies = job => Object.keys(providers).filter(key => !flags[key] && job.args.includes('$' + key)
  && selected.some(producer => producer.id === providers[key][0]));
// Use the actual campaign and renderer outputs. A failed producer cannot
// quietly supply a partial or stale save to a dependent test.
const jobs = [...selected.filter(j => !dependencies(j).length), ...selected.filter(j => dependencies(j).length)];
const audit = auditManifest();
if (!jobs.length) throw Error('No matching cases');
if (flags.list) {
  console.log('Inventory', audit);
  for (const job of jobs) console.log(job.group, job.story ?? 'adventure', job.id, ...job.args, job.note ?? '');
  process.exit(0);
}
const started = Date.now();
const destination = resolve(runnerRoot, flags.out || ('.cache/qa-runs/' + new Date(started).toISOString().replace(/[:.]/g, '-')));
mkdirSync(resolve(destination, '..'), { recursive: true });
mkdirSync(destination); // refuse stale output or accidental overwrites
const run = {
  started: new Date(started).toISOString(), root: process.cwd(), node: process.version,
  invocation: process.argv.slice(2), serial: true, screenshots: false,
  group, preflight: !!flags.check, selected: jobs.length, inventory: audit, results: [],
};
const abort = new AbortController();
for (const name of ['SIGINT', 'SIGTERM']) process.once(name, () => abort.abort());
const python = flags.python || 'python';
const baseEnv = { ...process.env };
for (const key of Object.keys(baseEnv)) if (/^(ECHO_|SKYVALE_SCREENSHOTS|PWDEBUG|NODE_OPTIONS)/i.test(key)) delete baseEnv[key];
Object.assign(baseEnv, {
  SKYVALE_SCREENSHOTS: '0', ECHO_JOURNEY: '0', PYTHONDONTWRITEBYTECODE: '1', PYTHONUTF8: '1',
  GOMAXPROCS: '1', RAYON_NUM_THREADS: '1', UV_THREADPOOL_SIZE: '1', OPENBLAS_NUM_THREADS: '1', OMP_NUM_THREADS: '1',
});
const at = file => file ? resolve(file) : undefined;
const baseline = resolve(flags['baseline-dir'] || '../.cache/baseline');
const shared = {
  ...inputKeys(flags),
  'baseline-desktop': join(baseline, 'wave0-desktop.json'),
  'baseline-touch': join(baseline, 'wave0-touch.json'),
  atlas: at(flags.atlas),
  'hd-dist': at(flags['hd-dist']),
  'play-dist': at(flags['play-dist']),
  dist: resolve(flags.dist || 'dist'), probes: at(flags.probes), checkpoint: at(flags.checkpoint),
  save: at(flags.save), reference: at(flags.reference), landmarks: at(flags.landmarks),
};
function save() {
  run.elapsedMs = Date.now() - started;
  run.counts = Object.fromEntries(['Pass','Fail','Blocked','Review'].map(s => [s, run.results.filter(r => r.status === s).length]));
  run.complete = run.results.length === jobs.length && !abort.signal.aborted && run.attestation?.state !== 'pending';
  run.nonTestItems = run.results.filter(r => r.excluded).length;
  run.hasUnknownScripts = !!(audit.missing.length || audit.unknown.length);
  writeFileSync(join(destination, 'summary.json'), JSON.stringify(run, null, 2) + '\n');
  const table = ['status\tgroup\tstory\tcase\tms\tlog\treason\targuments'];
  for (const x of run.results) table.push([x.status, x.group, x.story, x.id, x.elapsedMs, x.log, x.reason, JSON.stringify(x.args)].join('\t'));
  writeFileSync(join(destination, 'summary.tsv'), table.join('\n') + '\n');
}
console.log('Output', destination);
save();
// Keep both input scans entirely outside case timers and all frame probes.
let finishAttestation;
if (flags.attest && !flags.check) {
  try {
    const {beginAttestation}=await import('./regression/attestation.mjs');
    finishAttestation=await beginAttestation({web:runnerRoot,jobs,shared,flags,run});
  } catch { run.attestation={state:'unverified',reason:'before-scan'}; }
  save();
}
for (const job of jobs) {
  if (abort.signal.aborted) break;
  const start = Date.now(), dir = join(destination, job.id), log = join(dir, 'run.log');
  mkdirSync(dir);
  const vars = { ...shared, dir, report: join(dir, 'report.json') };
  const problems = [];
  const pending = dependencies(job);
  for (const key of pending) {
    const [id, name] = providers[key];
    if (!flags.check && !run.results.some(row => row.id === id && row.status === 'Pass')) {
      problems.push('Required test did not pass: ' + id);
    }
    vars[key] = join(destination, id, name);
  }
  const subst = key => {
    if (!key.startsWith('$')) return key;
    const token = key.slice(1), value = vars[token];
    const isPath = !token.endsWith('url') && token !== 'dev-port';
    const scheduled = flags.check && pending.includes(token);
    if (!value || isPath && token !== 'report' && !scheduled && !existsSync(value)) {
      const flag = token === 'dev-port' ? 'dev-url' : token.startsWith('baseline-') ? 'baseline-dir' : token;
      problems.push('Missing --' + flag + (value ? ': ' + value : ''));
    }
    return value || key;
  };
  const py = job.file.endsWith('.py');
  const command = py ? python : process.execPath;
  const argv = py ? ['-B', '-X', 'utf8'] : ['--v8-pool-size=1', '--import', './scripts/qa/regression/preload.mjs'];
  if (job.nodeArgs) argv.unshift(...job.nodeArgs);
  if (job.group === 'cpu' && !py) argv.unshift('--single-threaded');
  argv.push(job.file, ...job.args.map(subst));
  if (job.id === 'meadow-root-seating' && flags.atlas) argv.push(subst('$atlas'));
  if (job.id === 'hd-only-gate.full') {
    for (const [key, name] of [['pack', '--pack'], ['hd-dist', '--dist'], ['mapping', '--mapping']]) {
      if (flags[key]) argv.push(name, resolve(flags[key]));
    }
    argv.push('--require-pack');
    const pack = shared.pack;
    if (!existsSync(join(pack, 'pack-manifest.json'))) problems.push('Missing production pack-manifest.json in --pack');
    if (!flags['hd-dist']) problems.push('Missing --hd-dist for the production output check');
    for (const key of ['hd-dist', 'pack', 'mapping']) {
      if (flags[key] && !existsSync(resolve(flags[key]))) problems.push('Missing --' + key + ' path');
    }
  }
  if (job.id === 'landmark-stream' && flags.landmarks) argv.push(subst('$landmarks'));
  const extra = Object.fromEntries(Object.entries(job.env || {}).map(([k, v]) => [k, subst(v)]));
  if (job.file.endsWith('/world-source-current.mjs')) {
    extra.QA_PYTHON = python;
    if (job.id === 'world-source-current.hd') {
      const pack = shared.pack;
      if (!existsSync(join(pack,'pack-manifest.json'))) problems.push('Missing production pack-manifest.json in --pack');
      if (flags.pack) extra.SKYVALE_ASSET_PACK_DIR = pack;
    }
  }
  if (job.git && flags['history-root']) {
    const history = spawnSync('git', ['-C', resolve(flags['history-root']), 'rev-parse', '--absolute-git-dir'], {
      env: baseEnv, windowsHide: true, encoding: 'utf8',
    });
    if (history.status === 0 && history.stdout.trim()) extra.GIT_DIR = history.stdout.trim();
    else problems.push('Missing Git repository at --history-root');
  }
  if (job.id === 'training-gradient') {
    const local = resolve('基座架构/micrograd');
    const source = baseEnv.MICROGRAD_PATH || (existsSync(join(local, 'micrograd/engine.py')) && local);
    if (source && !existsSync(resolve(source, 'micrograd/engine.py'))) problems.push('MICROGRAD_PATH must contain micrograd/engine.py');
    if (source) extra.PYTHONPATH = [resolve(source), baseEnv.PYTHONPATH].filter(Boolean).join(delimiter);
  }
  const env = { ...baseEnv, ...extra, QA_CASE_DIR: dir, QA_CASE_GROUP: job.group, QA_STORY: job.story || 'adventure' };
  env.QA_FIXTURE_MODE = job.mode || (job.story === 'study' ? 'study' : 'adventure');
  const seconds = Number(flags.timeout || job.timeout || (job.group === 'cpu' ? 300 : 600));
  const item = {
    id: job.id, file: job.file, group: job.group, story: env.QA_STORY, note: job.note,
    prerequisites: pending.map(key => providers[key][0]),
    command, args: argv, env: extra, fixtureMode: env.QA_FIXTURE_MODE, timeoutSec: seconds, log: relative(destination, log),
    started: new Date(start).toISOString(),
  };
  let status, reason;
  try {
    if (!existsSync(job.file)) problems.push('Script is missing: ' + job.file);
    item.audit = await auditInput(job, vars, problems, env.QA_FIXTURE_MODE, flags.check);
    for (const input of job.inputs || []) if (!existsSync(input)) problems.push('Missing input: ' + input);
    for (const object of job.git || []) {
      const test = spawnSync('git', ['cat-file', '-e', object], { env, windowsHide: true, stdio: 'ignore' });
      if (test.status !== 0) {
        problems.push('Original Git object unavailable (use --history-root): ' + object);
        break;
      }
    }
    if (job.python) {
      const probe = job.id === 'training-gradient' ? 'from micrograd.engine import Value' : 'import ' + job.python.join(',');
      const test = spawnSync(python, ['-B', '-c', probe], { env, windowsHide: true, encoding: 'utf8' });
      if (test.status !== 0) problems.push('Python modules unavailable: ' + job.python.join(', '));
    }
    if (problems.length) {
      [status, reason] = ['Blocked', [...new Set(problems)].join(' | ')];
    } else if (job.group === 'support' || job.group === 'material') {
      [status, reason] = ['Review', job.note];
      item.excluded = true;
    } else if (flags.check) {
      [status, reason] = ['Review', 'Prerequisites available, test has not run'];
    } else {
      console.log('Starting', job.id);
      const result = await runChild(command, argv, log, env, seconds, abort.signal);
      Object.assign(item, result);
      [status, reason] = classify(job, result, dir, abort.signal);
    }
  } catch (error) {
    [status, reason] = ['Fail', String(error.message).replace(/\s+/g, ' ')];
  }
  if (!existsSync(log)) writeFileSync(log, reason + '\n');
  Object.assign(item, { status, reason, elapsedMs: Date.now() - start });
  run.results.push(item);
  console.log(status, item.id, item.elapsedMs + 'ms', reason);
  save();
}
if (finishAttestation) {
  try { run.attestation=abort.signal.aborted ? {state:'unverified',reason:'interrupted'} : await finishAttestation(); }
  catch { run.attestation={state:'unverified',reason:'after-scan'}; }
  save();
}
if (run.attestation) console.log('Attestation',run.attestation.state,run.attestation.count||0);
console.log('Summary', run.counts, 'elapsed', run.elapsedMs + 'ms');
const incompleteInventory = (audit.missing.length || audit.unknown.length) && group === 'all' && !only;
if (incompleteInventory) console.error('Incomplete inventory', audit);
process.exitCode = !run.complete ? 130 : run.counts.Fail ? 1 : run.counts.Blocked || incompleteInventory ? 2 : 0;
