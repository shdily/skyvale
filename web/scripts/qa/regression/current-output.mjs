// Pure helpers for the current release audit. No Vite build is started here.
import { createHash } from 'node:crypto';
import ts from 'typescript';
import { isDeepStrictEqual } from 'node:util';

export const digest = bytes => createHash('sha256').update(bytes).digest('hex');

export function compareFiles(expected, actual) {
  const issues = [];
  for (const [name, hash] of expected) {
    if (!actual.has(name)) issues.push('Missing artifact ' + name);
    else if (actual.get(name) !== hash) issues.push('Stale artifact ' + name);
  }
  for (const name of actual.keys()) {
    if (!expected.has(name)) issues.push('Unexpected artifact ' + name);
  }
  return issues;
}

// write:false skips adventureGuard.writeBundle. Reconstruct its manifest from
// the actual Rollup chunks and compare it with the external release index.
// Check source paths as well as Rollup modules. A retired route must not
// survive as an orphaned file, a lazy chunk, a worker, or a copied dataset.
const study = /\/(?:src\/(?:app\/(?:StudyRoutes|LinkageBus|TimelineController|nav|studyActions|studyProgress|urlState|useResolvedTheme|useTimeline)\.|features\/|train\/|world\/(?:learning\/|lessons\/|theater\/|state\/quests\.|nodes\/(?:CockpitNode|LossIslandNode)\.)|scene3d\/(?:scenes\/|manager\/CameraDirector\.|shared\/studyPaint\.)|i18n\/index\.|shared\/atlas\.|ui\/(?:ReadingNav\.|ResumeBanner\.|TopBar\.|components\/(?:HelpChip|ParamEffect|param-effect)\.|layout\/index\.|styles\/readingNav\.))|shared\/content\/|(?:public\/)?datasets\/mnist-lite\.json(?:$|[?#]))/;
const training = /(?:^|\/)@tensorflow\//;
export function isStudyInput(path) {
  const id = '/' + path.replaceAll('\\','/');
  return study.test(id) || training.test(id);
}

export function studyDependencies(file, pkg) {
  const names = file === 'package-lock.json'
    ? Object.keys(pkg.packages ?? {})
    : ['dependencies','devDependencies','optionalDependencies','peerDependencies'].flatMap(
      section => Object.entries(pkg[section] ?? {}).flat());
  return names.filter(name => training.test(name.replace(/^npm:/,'')));
}

export function inspectChunks(items, persisted, tier) {
  const issues = [], chunks = new Map(), entry = [];
  for (const item of items) {
    if (isStudyInput(item.fileName)) issues.push('Retired asset ' + item.fileName);
    if (item.type !== 'chunk') continue;
    const name = item.fileName;
    const paths = Object.entries(item.modules).filter(([,meta]) => meta.renderedLength > 0)
      .map(([id]) => id.replaceAll('\\','/'));
    if (item.isEntry || paths.some(id => id.endsWith('/world/WorldPage.tsx'))) entry.push(name);
    const row = {
      imports: item.imports, study: paths.filter(id => study.test(id)).length,
      tf: paths.filter(id => training.test(id)).length, hash: digest(item.code),
    };
    if (Object.keys(item.modules).some(isStudyInput)) issues.push('Study or TensorFlow module in ' + name);
    if (chunks.has(name)) issues.push('Duplicate chunk ' + name);
    chunks.set(name, row);
    if (!isDeepStrictEqual(persisted?.chunks?.[name], row)) issues.push('Stale or missing adventure index entry ' + name);
    // The HD contract validates a file extension. Permit only that predicate,
    // never a path, URL, embedded model or unlisted download.
    const source = tier === 'hd-only' && paths.some(id => id.endsWith('/world/nodes/hdContract.ts'))
      ? item.code.replace(/\.endsWith\((["'])\.glb\1\)/g, '') : item.code;
    if (/低配降级|已自动降低画质|\u4f59\u54cd\u7fa4\u5c9b|\.glb\b|\.gltf\b|\.hdr\b|\.exr\b|\.serviceWorker\.register\(/i.test(source)) {
      issues.push('Obsolete UI, model/lighting download or unexpected worker in ' + name);
    }
  }
  for (const name of Object.keys(persisted?.chunks ?? {})) {
    if (!chunks.has(name)) issues.push('Unexpected adventure index entry ' + name);
  }
  if (!entry.length || !Array.isArray(persisted?.entry) ||
      !isDeepStrictEqual(entry.toSorted(), persisted.entry.toSorted())) issues.push('Entry graph mismatch');
  for (const item of items) {
    if (item.type !== 'chunk') continue;
    for (const name of [...item.imports, ...item.dynamicImports]) {
      if (!chunks.has(name)) issues.push('Missing chunk ' + name);
    }
  }
  const reachable = new Set(entry);
  for (const name of reachable) {
    const chunk = chunks.get(name);
    if (!chunk) continue;
    for (const next of chunk.imports) reachable.add(next);
  }
  const rows = [...chunks.values()];
  return { issues, entries: entry, chunks: chunks.size, staticChunks: reachable.size,
    study: rows.reduce((n,c) => n+c.study,0), tf: rows.reduce((n,c) => n+c.tf,0) };
}

// The save keys still name the 5, 7 and 9 ruins of the three sectors.
// Compare actual object literals, not occurrences of IDs inside strings.
const stationKeys = [5,7,9].flatMap((count,sector) =>
  Array.from({length:count},(_,i) => (sector+1) + '.' + (i+1)));

function readStations(text, compiled) {
  const tree = ts.createSourceFile(compiled ? 'output.js' : 'worldContent.ts',
    text, ts.ScriptTarget.Latest, false);
  const charts = [];
  function positionNumber(n) {
    const neg = ts.isPrefixUnaryExpression(n) && n.operator === ts.SyntaxKind.MinusToken;
    const value = neg ? n.operand : n;
    return ts.isNumericLiteral(value) ? Number(value.text) * (neg ? -1 : 1) : NaN;
  }
  function station(node) {
    if (!ts.isObjectLiteralExpression(node)) return null;
    const fields = new Map();
    for (const p of node.properties) {
      if (!ts.isPropertyAssignment(p) || !p.name.text || fields.has(p.name.text)) return null;
      fields.set(p.name.text,p.initializer);
    }
    const values = ['chapterId','stationName','kind'].map(key => fields.get(key));
    if (!values.every(v => v && ts.isStringLiteral(v) && v.text.trim())) return null;
    const location = fields.get('position');
    if (!location || !ts.isArrayLiteralExpression(location) || location.elements.length !== 3) return null;
    const position = location.elements.map(positionNumber);
    if (!position.every(Number.isFinite)) return null;
    const [chapterId, stationName, kind] = values.map(n => n.text);
    return {chapterId, stationName, kind, position};
  }
  function visit(node) {
    if (ts.isArrayLiteralExpression(node) && node.elements.length === stationKeys.length) {
      const rows = node.elements.map(station);
      if (rows.every(Boolean)) charts.push(rows);
    }
    ts.forEachChild(node,visit);
  }
  if (compiled) visit(tree);
  else for (const stmt of tree.statements) if (ts.isVariableStatement(stmt)) {
    for (const decl of stmt.declarationList.declarations) {
      if (decl.name.text === 'RUINS' && decl.initializer) visit(decl.initializer);
    }
  }
  if (tree.parseDiagnostics.length || charts.length !== 1) return null;
  const [rows] = charts;
  if (rows.some((r,i) => r.chapterId !== stationKeys[i])
      || new Set(rows.map(r => r.stationName)).size !== stationKeys.length
      || new Set(rows.map(r => r.position[0] + ',' + r.position[2])).size !== stationKeys.length) return null;
  return rows;
}

export function inspectLandmarks(source, code) {
  const baseline = readStations(source,false);
  const landmarks = readStations(code,true);
  const issues = [];
  if (!baseline) issues.push('Invalid source ruin roster or save keys');
  if (!landmarks) issues.push('Invalid emitted ruin roster or save keys');
  if (baseline && landmarks && !isDeepStrictEqual(baseline,landmarks)) issues.push('Emitted ruins differ from source');
  return {issues, landmarks: landmarks ?? []};
}
