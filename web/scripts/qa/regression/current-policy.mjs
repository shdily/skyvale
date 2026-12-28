import ts from 'typescript';

const page = 'src/world/WorldPage.tsx';
const flags = new Set(['compact','lowSpec','softwareRendering','lowCapacity']);
const updates = new Set(['ridgeWaterfalls','roads','gates','commons','heroLandmarks',
  'grandLandmarks','sanctuaryPortals','arenas','groves']);
const required = [
  'SanctuaryStage','WeatherSystem','MacroContinentTerrain','PineAndCrystalGroves',
  'GorgeRockRims','GorgeWater','GrandWorldLandmarks','AdventureCommons','SanctuaryPortals',
  'GrandWorldLandmarks.bridgeLamp', ...Array.from(updates,key=>'world.' + key + '.update'),
];

// The supported handheld profile is selected at the device boundary. Keep
// software/low-capacity signals out of the scene's constructor and update
// arguments, including constructors whose historical flag name is misleading.
export function scenePolicy() {
  const constructors = new Map(), calls = [], roots = [], bindings = [];
  function collect(script, file) {
    const text = n => n?.getText(script);
    const line = n => script.getLineAndCharacterOfPosition(n.getStart(script)).line + 1;
    function visit(node) {
      if (ts.isVariableDeclaration(node) && text(node.name) === 'compact' && node.initializer) {
        const binding = { file, line:line(node), value:text(node.initializer),
          constant: !!(node.parent?.flags & ts.NodeFlags.Const) };
        if (file === page) roots.push(binding);
        else bindings.push(binding);
      }
      if (ts.isClassDeclaration(node) && node.name) {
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
        if (fixed >= 0 || ts.isNewExpression(node)) {
          const owner = ts.isParameter(node.parent) && ts.isConstructorDeclaration(node.parent.parent)
            ? node.parent.parent.parent.name?.text : undefined;
          calls.push({file, line:line(node), name, fixed, owner, args:node.arguments?.map(text) ?? []});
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
    for (const {file,line,name,fixed,args,owner} of calls) {
      if (!live.has(file)) continue;
      const params = fixed < 0 ? constructors.get(name) : [{index:fixed,name:'simplify'}];
      for (const p of params ?? []) {
        const arg = args[p.index] ?? p.fallback;
        const direct = file === page && root && (arg === 'compact' ||
          name === 'SanctuaryStage' && arg === 'handheldSurface()');
        // A constructor's default can pass a flag on to a helper. All
        // active calls into that constructor are independently checked.
        const parameter = owner && constructors.get(owner)?.some(flag => flag.name === arg)
          && calls.some(c => live.has(c.file) && c.name === owner);
        const forwarded = file !== page && root &&
          (parameter || /^(?:(?:this|scene|c)\.)?compact$/.test(arg));
        const profile = arg === 'false' ? 'full' : direct ? 'device' : forwarded ? 'forwarded' : 'unknown';
        quality.push({file,line,name,flag:p.name,arg,profile});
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
