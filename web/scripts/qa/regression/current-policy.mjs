import ts from 'typescript';

const page = 'src/world/WorldPage.tsx';
const flags = new Set(['compact','lowSpec','softwareRendering','lowCapacity']);
const updates = new Set(['ridgeWaterfalls','roads','gates','commons','heroLandmarks',
  'grandLandmarks','sanctuaryPortals','arenas','groves']);
const required = [
  'ActionArena','SanctuaryStage','WeatherSystem','MacroContinentTerrain','PineAndCrystalGroves',
  'GorgeRockRims','GorgeWater','GrandWorldLandmarks','AdventureCommons','SanctuaryPortals',
  'GrandWorldLandmarks.bridgeLamp', ...Array.from(updates,key=>'world.' + key + '.update'),
];

// A streamed scene now has two entry points. Identify the actual stage
// selected by WorldPage, then prove each handoff to its consuming generator.
const streaming = new Map([
  ['AdventureCommons', ['AdventureCommons', 'softwareRendering', 'populate', 'build']],
  ['GrandWorldLandmarks', ['GrandWorldLandmarks', 'softwareRendering', 'construct', 'populate']],
  ['GorgeRockRims', ['GorgeRockRims', 'compact', 'populate', 'build']],
  ['PineAndCrystalGroves', ['macroTerrain', 'softwareRendering', 'populate', 'build']],
  ['SkyCapital', ['SkyCapital', 'compact', 'populate']],
  ['LakeLanding', ['lakeLanding', 'compact', 'build']],
  ['FrontierLandmarks', ['FrontierLandmarks', 'compact', 'populate', 'buildSites']],
  ['StreetMargins', ['StreetMargins', 'compact', 'build']],
]);
const unique = nodes => nodes.length === 1 ? nodes[0] : undefined;

function traceFactory(node, file, script) {
  const name = node.name.text;
  const [module, flag, ...steps] = streaming.get(name);
  const grove = name === 'PineAndCrystalGroves';
  const text = n => n?.getText(script);
  const trusted = [];
  if (file !== 'src/world/render/' + module + '.ts') return;
  if (grove) {
    const tuple = unique(script.statements.filter(s => ts.isTypeAliasDeclaration(s) && s.name.text === 'GroveInputs'));
    const head = tuple && ts.isTupleTypeNode(tuple.type) && tuple.type.elements[0];
    if (!head || !ts.isNamedTupleMember(head) || text(head.name) !== flag || text(head.type) !== 'boolean') return;
  }
  const methods = ['assemble', ...steps].map(key => unique(node.members.filter(m =>
    ts.isMethodDeclaration(m) && text(m.name) === key)));
  const slots = [];
  for (const [i, method] of methods.entries()) {
    if (!method?.body || !method.asteriskToken || !!method.modifiers?.some(m =>
        m.kind === ts.SyntaxKind.StaticKeyword) !== (i === 0)) return;
    const p = grove ? method.parameters[0] : unique(method.parameters.filter(a => text(a.name) === flag));
    if (!p || p.initializer && text(p.initializer) !== 'false') return;
    if (grove) {
      if (method.parameters.length !== 1 || !p.dotDotDotToken || text(p.type) !== 'GroveInputs') return;
      if (i === methods.length - 1) {
        const first = ts.isArrayBindingPattern(p.name) && p.name.elements[0];
        if (!first || text(first.name) !== flag || text(first.initializer) !== 'false') return;
      } else if (text(p.name) !== 'args') return;
    }
    slots.push(method.parameters.indexOf(p));
  }
  for (const [i, method] of methods.entries()) {
    const creations = [], calls = [], lamps = [], aliases = [];
    const binding = grove && i < steps.length ? 'args' : flag;
    let changed = false, receiver = 'this';
    function inspect(n) {
      if (ts.isVariableDeclaration(n) && text(n.name) === 'compact') aliases.push(n);
      if (ts.isNewExpression(n) && text(n.expression) === name) creations.push(n);
      if (ts.isCallExpression(n)) {
        if (ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === steps[i]) calls.push(n);
        if (text(n.expression) === 'GrandWorldLandmarks.bridgeLamp') lamps.push(n);
      }
      if ((ts.isParameter(n) || ts.isVariableDeclaration(n) || ts.isBindingElement(n)) && text(n.name) === binding) changed = true;
      if (ts.isBinaryExpression(n) && n.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
          n.operatorToken.kind <= ts.SyntaxKind.LastAssignment &&
          (text(n.left) === binding || binding === 'args' && text(n.left).startsWith('args['))) changed = true;
      ts.forEachChild(n, inspect);
    }
    inspect(method.body);
    if (changed) return;
    if (i === steps.length && (grove || name === 'GrandWorldLandmarks')) {
      const local = unique(aliases);
      if (!local || !(local.parent.flags & ts.NodeFlags.Const) || text(local.initializer) !== flag) return;
    }
    if (i === 0) {
      const creation = unique(creations);
      if (!creation || !ts.isVariableDeclaration(creation.parent) ||
          !(creation.parent.parent.flags & ts.NodeFlags.Const)) return;
      receiver = text(creation.parent.name);
      if (grove) {
        if (creation.arguments?.length !== 1 || text(creation.arguments[0]) !== 'DEFER_GROVES') return;
      } else if (name !== 'LakeLanding') {
        const ctor = unique(node.members.filter(ts.isConstructorDeclaration));
        const index = ctor?.parameters.findIndex(p => text(p.name) === flag);
        if (!(index >= 0) || text(creation.arguments?.[index]) !== flag) return;
        trusted.push(creation.getStart(script));
      }
    }
    if (i < steps.length) {
      const call = unique(calls);
      if (!call || text(call.expression.expression) !== receiver ||
          !ts.isYieldExpression(call.parent) || !call.parent.asteriskToken ||
          text(call.arguments[slots[i+1]]) !== (grove ? '...args' : flag)) return;
    }
    if (name === 'GrandWorldLandmarks' && text(method.name) === 'construct') {
      const lamp = unique(lamps);
      if (!lamp || text(lamp.arguments[0]) !== flag) return;
      trusted.push(lamp.getStart(script));
    }
  }
  return {file, index:slots[0], name:flag, trusted, steps:methods.map(m => text(m.name))};
}

// The supported handheld profile is selected at the device boundary. Keep
// software/low-capacity signals out of the scene's constructor and update
// arguments, including constructors whose historical flag name is misleading.
export function scenePolicy() {
  const factories = new Map(), imports = new Map();
  let handheldExport = false, detector = false, shadowed = false;
  const constructors = new Map(), calls = [], roots = [], bindings = [];
  function collect(script, file) {
    const text = n => n?.getText(script);
    const line = n => script.getLineAndCharacterOfPosition(n.getStart(script)).line + 1;
    function visit(node) {
      if (file === page && (ts.isParameter(node) || ts.isVariableDeclaration(node) || ts.isBindingElement(node) ||
          ts.isFunctionDeclaration(node)) && node.name && ts.isIdentifier(node.name)) {
        const id = node.name.text;
        if (id === 'handheldSurface' || id === 'ActionArena' || streaming.has(id) ||
            id === 'compact' && !ts.isVariableDeclaration(node)) shadowed = true;
      }
      if (file === page && ts.isImportDeclaration(node)) {
        const names = node.importClause?.namedBindings;
        if (names && ts.isNamedImports(names)) for (const spec of names.elements) {
          if (spec.propertyName || spec.isTypeOnly || node.importClause.isTypeOnly) continue;
          imports.set(spec.name.text, node.moduleSpecifier.text.replace(/^@\/world\//,'./'));
        }
      }
      if (file === 'src/world/render/painterly/handheld.ts' && ts.isExportDeclaration(node)
          && node.moduleSpecifier?.text === '../../../scene3d/manager/MobileRenderScale'
          && node.exportClause && ts.isNamedExports(node.exportClause)) {
        handheldExport = node.exportClause.elements.some(s => !s.propertyName && s.name.text === 'handheldSurface');
      }
      if (file === 'src/scene3d/manager/MobileRenderScale.ts' && ts.isFunctionDeclaration(node)
          && node.name?.text === 'handheldSurface' && !node.parameters.length && node.body &&
          node.modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword)) detector = true;
      if (ts.isVariableDeclaration(node) && text(node.name) === 'compact' && node.initializer) {
        const binding = { file, line:line(node), value:text(node.initializer),
          constant: !!(node.parent?.flags & ts.NodeFlags.Const) };
        if (file === page) roots.push(binding);
        else bindings.push(binding);
      }
      if (ts.isClassDeclaration(node) && node.name) {
        const name = node.name.text;
        if (streaming.has(name)) {
          factories.set(name, factories.has(name) ? undefined : traceFactory(node,file,script));
        }
        const ctor = node.members.find(ts.isConstructorDeclaration);
        const params = ctor?.parameters.flatMap((p,i) => flags.has(text(p.name))
          ? [{index:i, name:text(p.name), fallback:text(p.initializer)}] : []);
        if (params?.length) constructors.set(node.name.text, params);
      }
      if (ts.isNewExpression(node) || ts.isCallExpression(node)) {
        const name = text(node.expression);
        const update = /^world\.(\w+)\.update$/.exec(name);
        const fixed = name === 'GrandWorldLandmarks.bridgeLamp' ? 0 :
          update && updates.has(update[1]) ? (['commons','heroLandmarks'].includes(update[1]) ? 1 : 2) : -1;
        const entry = ts.isCallExpression(node) && /^(\w+)\.assemble$/.exec(name)?.[1];
        const factory = entry && streaming.has(entry) ? entry : undefined;
        if (fixed >= 0 || factory || ts.isNewExpression(node)) {
          const owner = ts.isParameter(node.parent) && ts.isConstructorDeclaration(node.parent.parent)
            ? node.parent.parent.parent.name?.text : undefined;
          calls.push({file, line:line(node), name:factory || name, factory, fixed, owner,
            pos:node.getStart(script), yielded:ts.isYieldExpression(node.parent) && !!node.parent.asteriskToken,
            args:node.arguments?.map(text) ?? []});
        }
      }
      ts.forEachChild(node,visit);
    }
    visit(script);
  }
  function evaluate(live) {
    const issues = [], quality = [];
    const root = roots.length === 1 && roots[0].constant && roots[0].value === 'handheldSurface()';
    if (!root) issues.push('WorldPage must derive its single constant compact profile from handheldSurface()');
    const trusted = new Set();
    const device = root && !shadowed && imports.get('handheldSurface') === './render/painterly/handheld' &&
      handheldExport && detector && live.has('src/world/render/painterly/handheld.ts') &&
      live.has('src/scene3d/manager/MobileRenderScale.ts');
    if (!device) issues.push('Missing live handheldSurface device binding');
    for (const [name,[module]] of streaming) {
      const factory = factories.get(name);
      const entries = calls.filter(c => c.factory === name && live.has(c.file));
      const call = entries[0];
      if (!factory || !live.has(factory.file) || imports.get(name) !== './render/' + module ||
          entries.length !== 1 || call.file !== page || !call.yielded || call.args[factory.index] !== 'compact' || !device) {
        issues.push('Unverified device profile for ' + name + '.assemble');
        continue;
      }
      for (const pos of factory.trusted) trusted.add(factory.file + ':' + pos);
    }
    const profileFiles = new Set(calls.filter(c => live.has(c.file) && c.args.includes('compact')
      && (c.fixed >= 0 || constructors.has(c.name))).map(c => c.file));
    for (const binding of bindings) {
      if (!profileFiles.has(binding.file)) continue;
      const forwarded = binding.value === 'softwareRendering' &&
        ['src/world/render/GrandWorldLandmarks.ts','src/world/render/macroTerrain.ts'].includes(binding.file);
      if (!binding.constant || !(forwarded || binding.value === 'false')) {
        issues.push(binding.file + ':' + binding.line + ' unknown compact source');
      }
    }
    for (const {file,line,name,fixed,args,owner,factory,pos} of calls) {
      if (!live.has(file)) continue;
      const route = factory && factories.get(factory);
      const params = factory ? (route ? [route] : []) : fixed < 0 ? constructors.get(name) : [{index:fixed,name:'simplify'}];
      for (const p of params ?? []) {
        const arg = args[p.index] ?? p.fallback;
        const direct = file === page && root && (arg === 'compact' ||
          arg === 'handheldSurface()' && (name === 'SanctuaryStage' ||
            name === 'ActionArena' && device && imports.get('ActionArena') === './combat/ActionArena' &&
            live.has('src/world/combat/ActionArena.ts') && p.name === 'compact'));
        // A constructor's default can pass a flag on to a helper. All
        // active calls into that constructor are independently checked.
        const parameter = owner && constructors.get(owner)?.some(flag => flag.name === arg)
          && calls.some(c => live.has(c.file) && c.name === owner);
        const forwarded = file !== page && root &&
          (trusted.has(file + ':' + pos) || parameter || /^(?:(?:this|scene|c)\.)?compact$/.test(arg));
        const profile = arg === 'false' ? 'full' : direct ? 'device' : forwarded ? 'forwarded' : 'unknown';
        quality.push({file,line,name,flag:p.name,arg,profile, ...(route && {via:route.steps})});
        if (profile === 'unknown') issues.push(file + ':' + line + ' recheck quality flag ' + name + '.' + p.name);
      }
    }
    for (const name of required) {
      if (!quality.some(q => q.name === name && q.file === page)) issues.push('Missing scene policy evidence for ' + name);
    }
    return { issues, quality, roots };
  }
  return { collect, evaluate };
}
