import { createRequire } from 'node:module';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import ts from 'typescript';
import { manifest } from './manifest.mjs';
import { publishedSource } from './published-source.mjs';
import { historyEvidence } from './history-evidence.mjs';
import { productionPack } from './production-pack.mjs';

export function auditManifest() {
  const expected = [
    ...readdirSync('scripts/qa').filter(s => s !== 'run-regressions.mjs' && /\.(?:[cm]?js|py)$/.test(s)).map(s => 'scripts/qa/' + s),
    ...readdirSync('scripts').filter(s => /^(?:(?:verify|qa)-.*|final-review(?:-.*)?|.*Qa)\.(?:[cm]?js|py)$/.test(s)).map(s => 'scripts/' + s),
    ...['../docs/contracts/verify-contracts.mjs','scripts/world-frame-matrix.mjs'].filter(f => existsSync(f)),
  ];
  const registered = new Set(manifest.filter(j => !j.internal).map(j => j.file));
  const missing = [...registered].filter(f => !expected.includes(f));
  const unknown = expected.filter(f => !registered.has(f));
  if (new Set(manifest.map(j => j.id)).size !== manifest.length) throw Error('Duplicate QA case ID');
  return { files: expected.length, registered: registered.size, missing, unknown };
}

export function normalizedUrl(value, name) {
  if (!value) return undefined;
  const url = new URL(value);
  if (!['127.0.0.1', 'localhost'].includes(url.hostname) || !['http:', 'https:'].includes(url.protocol)
    || url.username || url.password || url.search || url.hash) {
    throw Error('--' + name + ' must be a plain loopback server URL, without credentials, query or hash');
  }
  if (!url.pathname.endsWith('/')) url.pathname += '/';
  return url.href;
}

export function inputKeys(options) {
  const base = normalizedUrl(options.url, 'url');
  const play = normalizedUrl(options['play-url'], 'play-url') || base;
  const previous = normalizedUrl(options['previous-url'], 'previous-url');
  const instrumented = normalizedUrl(options['instrumented-url'], 'instrumented-url');
  if (base && [previous, instrumented].includes(base)) throw Error('Reference and instrumented builds need separate URLs');
  const dev = normalizedUrl(options['dev-url'], 'dev-url');
  if (dev && !/^http:\/\/127\.0\.0\.1:\d+\/$/.test(dev)) throw Error('league-panels requires --dev-url http://127.0.0.1:PORT/');
  return {
    url: base, 'play-url': play && play + '?playtest=1', 'dev-port': dev && new URL(dev).port,
    'previous-url': previous, 'instrumented-url': instrumented,
    pack: productionPack(process.cwd(), options.pack),
    historyRoot: options['history-root'] && resolve(options['history-root']),
  };
}

const modules = new Map();
function dependency(name) {
  if (!modules.has(name)) {
    try { modules.set(name, createRequire(resolve('scripts/qa/run-regressions.mjs')).resolve(name)); }
    catch { modules.set(name, null); }
  }
  return modules.get(name);
}

export async function auditInput(job, vars, problems, check) {
  if (job.group === 'material' || job.group === 'support') return;
  if (!existsSync(job.file)) return;
  const evidence = {};
  const contents = readFileSync(job.file, 'utf8');
  const trace = historyEvidence(job,vars,contents,problems);
  if (trace) evidence.source = trace;
  const replay = job.id === 'painterly-port';
  if (replay && !dependency('playwright')) problems.push('Missing dependency playwright');
  if (job.published) {
    try { publishedSource(job.published); }
    catch (error) { problems.push('Published Git reference unavailable: ' + error.message.split('\n')[0]); }
  }
  if (job.args.includes('$pack') && (!vars.pack || !existsSync(resolve(vars.pack,'pack-manifest.json')))) {
    problems.push('Missing production pack-manifest.json in --pack');
  }
  if (job.file.endsWith('/world-frame-budget.mjs')) {
    const mode = job.args[2], baseline = vars['baseline-' + mode];
    if (baseline && existsSync(baseline)) {
      const expected = mode === 'touch' ? [932, 430] : [1920, 1080];
      let d;
      try { d = JSON.parse(readFileSync(baseline, 'utf8')); } catch {}
      if (!d || d.mode !== mode || d.viewport?.width !== expected[0] || d.viewport?.height !== expected[1]
        || !Array.isArray(d.buffer) || d.buffer.length !== 3 || !d.buffer.every(Number.isFinite)) {
        problems.push('Invalid Wave 0 ' + mode + ' baseline: ' + baseline);
      }
    }
  }
  if (job.group !== 'cpu' && process.platform === 'win32' && !job.args.includes('webkit')
      && (replay || /channel\s*:\s*['"]chrome['"]|channel\s*=\s*['"]chrome['"]/.test(contents))) {
    const roots = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA];
    if (!roots.some(r => r && existsSync(resolve(r, 'Google/Chrome/Application/chrome.exe')))) {
      problems.push('Google Chrome channel unavailable');
    }
  }
  if (job.args.includes('webkit') && dependency('playwright')) {
    const { webkit } = await import('playwright');
    // no-capture.mjs also passes the explicitly requested executable to
    // older fixtures that call webkit.launch() without any options.
    const expected = webkit.executablePath();
    const executable = process.env.PLAYWRIGHT_WEBKIT_EXECUTABLE_PATH || expected;
    evidence.webkit = { executable, expected, custom: resolve(executable) !== resolve(expected) };
    if (!existsSync(executable)) problems.push('WebKit executable unavailable: ' + executable);
  }
  for (const key of ['dist', 'hd-dist']) {
    if (job.args.includes('$' + key) && vars[key] && !existsSync(resolve(vars[key], 'index.html'))) {
      problems.push('Build requires ' + key + '/index.html');
    }
  }
  if (/\/(?:pure-adventure-mode|world-source-current)\.mjs$/.test(job.file)) {
    const build = vars[job.args[0].slice(1)];
    if (build) {
      const index = resolve(build, '../.cache/adventure', basename(build) + '.json');
      if (!existsSync(index)) problems.push('Missing build module index: ' + index);
    }
  }
  if (job.args.includes('$hd-dist') && vars['hd-dist']
    && !existsSync(resolve(vars['hd-dist'], 'hd-pack/pack-manifest.json'))) {
    problems.push('Missing hd-pack/pack-manifest.json inside --hd-dist');
  }
  if (job.file.endsWith('.py')) {
    if (/\.screenshot\s*\(|\b(toDataURL|record_video_dir|startScreencast|captureScreenshot)\b/.test(contents)) problems.push('Unclassified Python media operation');
    return;
  }
  // Check actual imports, including multiline statements. A string that writes
  // a fixture (e.g. hd-only-gate's generated ./plugin.mjs) isn't an import.
  for (const { fileName: name } of ts.preProcessFile(contents, true, true).importedFiles) {
    if (name.startsWith('.') && name.endsWith('.mjs') && !existsSync(resolve(job.file, '..', name))) {
      problems.push('Missing helper ' + name);
    }
    if (name.startsWith('@/')) {
      const base = resolve('src', name.slice(2));
      if (!['', '.ts', '.tsx', '.js', '/index.ts', '/index.tsx'].some(s => existsSync(base + s))) problems.push('Missing source ' + name);
    } else if (/^[a-z@][\w./@-]*$/.test(name) && !dependency(name)) {
      problems.push('Missing dependency ' + name);
    }
  }
  if (job.group === 'cpu') {
    // The optional --save and URL paths use Playwright lazily. The runtime
    // loader still rejects an attempted browser import from either CPU path.
    const conditional = job.id === 'names' && !job.args.length
      && /process\.argv\.includes\('--save'\)\s*\?\s*await checkSave\(\)\s*:\s*undefined/.test(contents)
      || job.id === 'world-assembly.anchors' && job.args.length === 1 && job.args[0] === '--check'
      && contents.includes("if(target==='--build'||target==='--check')")
      && /else\s*\{\s*const\s*\{chromium\}=await import\('playwright'\)/.test(contents)
      || ['twin-city-campaign.self-test','adventure-campaign.self-test','partner-actions-live.self-test','partner-care-live.self-test','guest-live.self-test','secret-live.self-test','region-palette.self-test','wayside-live.self-test'].includes(job.id)
      && job.args[0] === '--self-test' && contents.includes('--self-test') && !/\bfrom\s*['"]playwright/.test(contents)
      || job.id === 'supply-live.self-test' && job.args.join(' ') === '--self-test --json $report'
      && contents.includes("const cpu = !!values['self-test'];")
      && /if\s*\(cpu\)\s*await selfTest\(\);\s*else\s*\{[^{}]*const\s*\{\s*chromium\s*\}\s*=\s*await import\('playwright'\)/.test(contents)
      && !/\bfrom\s*['"]playwright/.test(contents)
      || job.id === 'passage-art-live.self-test' && job.args.join(' ') === '--self-test --json $report'
      && /if\s*\(values\['self-test'\]\)\s*selfTest\(\);\s*else\s*\{[^{}]*const\s*\{\s*chromium\s*\}\s*=\s*await import\('playwright'\)/.test(contents)
      && !/\bfrom\s*['"]playwright/.test(contents)
      || job.id === 'pure-adventure-mode.self-test' && job.args.join(' ') === '--self-test'
      && contents.includes("if(args.includes('--self-test')) {selfTest();process.exit(0);}")
      && !/\bfrom\s*['"]playwright/.test(contents)
      || job.id === 'checkpoint-recovery.cpu' && job.args.length === 1 && job.args[0] === '--self-test'
      && contents.includes("if (process.argv.length === 3 && process.argv[2] === '--self-test') await selfTest();")
      && contents.includes('else await run(process.argv.slice(2));') && !/\bfrom\s*['"]playwright/.test(contents)
      || job.id === 'painterly-current.cpu' && job.args.includes('--cpu-only')
      && contents.includes('--cpu-only') && /if\s*\(!cpuOnly\)\s*await webGL\(\)/.test(contents)
      && !/\bfrom\s*['"]playwright/.test(contents);
    if (!conditional && /(?:\bfrom\s*|\b(?:require|import)\s*\(\s*)['"](?:playwright(?:-core)?|puppeteer)(?:\/[^'"]*)?['"]/.test(contents)) {
      problems.push('Browser import in CPU suite');
    }
  } else if (job.id === 'names.save' && !dependency('playwright-core')) {
    problems.push('Missing dependency playwright-core');
  } else if (check && job.group !== 'build') {
    const { prepareSource } = await import('./no-capture.mjs');
    const result = prepareSource(job.file, contents);
    const inspected = new Set([resolve(job.file)]);
    let helperSites = 0;
    function checkHelpers(file, source) {
      for (const {fileName: name} of ts.preProcessFile(source, true, true).importedFiles) {
        if (!name.startsWith('.') || !name.endsWith('.mjs')) continue;
        const path = resolve(file,'..',name);
        if (inspected.has(path) || !existsSync(path)) continue;
        inspected.add(path);
        const helper = readFileSync(path,'utf8');
        helperSites += prepareSource(path, helper).captureSites;
        checkHelpers(path,helper);
      }
    }
    checkHelpers(job.file,contents);
    // The historical port imports the original harness by URL computed at runtime.
    if (replay) {
      const harness = resolve('scripts/qa/painterly-output.mjs');
      if (existsSync(harness)) {
        inspected.add(harness);
        const source = readFileSync(harness,'utf8');
        helperSites += prepareSource(harness,source).captureSites;
        checkHelpers(harness,source);
      }
    }
    return { ...evidence, captureSites: result.captureSites,
      helpers:inspected.size-1, helperSites };
  }
  if (Object.keys(evidence).length) return evidence;
}
