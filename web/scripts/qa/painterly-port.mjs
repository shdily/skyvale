// Independent historical run only. The current renderer still has its own
// unchanged painterly-output.mjs comparison and its own failure report.
// In web: node --single-threaded scripts/qa/painterly-port.mjs <v2.2.1 src> <ab5ea05.json>
// Use --cpu-only instead of a report for the original weather and meadow checks.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { isAbsolute, posix, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const revision='ab5ea051afeac899fa8742c4e61079fe5f091597';
const harness=new URL('./painterly-output.mjs',import.meta.url);
const read=url=>readFileSync(url,'utf8');
const fromGit=path=>execFileSync('git',['--no-optional-locks','show',revision+':web/'+path],{encoding:'utf8'});
const sources=new Map();
function locate(id,from='') {
  const local=isAbsolute(id) ? relative(process.cwd(),id) : id;
  const name=posix.normalize(posix.join(posix.dirname(from),local.replaceAll('\\','/')));
  assert.ok(name.startsWith('src/world/render/'),'unexpected historical source '+name);
  return name.endsWith('.ts') ? name : name+'.ts';
}
function historic(name) {
  if (!sources.has(name)) sources.set(name,fromGit(name));
  return sources.get(name);
}

// Change only the input provider for the existing harness. All resolution is
// closed over the same commit. A missing Git object fails instead of silently
// falling back to today's working tree. Use the real esbuild in GPU mode.
export async function build(options) {
  const bundler=await import('esbuild');
  return bundler.build({...options,plugins:[{
    name:'small-magic-port-ab5ea05',
    setup(ctx) {
      ctx.onResolve({filter:/.*/},({path,importer})=>path==='three'
        ? {path,external:true} : {path:locate(path,importer),namespace:'ab5ea05'});
      ctx.onLoad({filter:/.*/,namespace:'ab5ea05'},({path})=>({contents:historic(path),loader:'ts'}));
    },
  }]});
}

if (!new URL(import.meta.url).search) {
  const cpu=process.argv.includes('--cpu-only');
  const [dir,file]=process.argv.slice(2).filter(a=>a!=='--cpu-only');
  assert.ok(dir && (cpu || file),'Pass the v2.2.1 src directory and a separate ab5ea05.json or --cpu-only');
  const ref=pathToFileURL(resolve(dir,'air.js'));
  const three=import.meta.resolve('three');
  const tag='const browser = await chromium.launch';
  function assertions(s) {
    assert.ok(s.includes(tag));
    return s.slice(s.indexOf(tag)).replaceAll('\r\n','\n');
  }
  assert.equal(assertions(read(harness)),assertions(fromGit('scripts/qa/painterly-output.mjs')),
    'port replay requires the original browser fixture and assertions');
  assert.equal(JSON.parse(read('node_modules/three/package.json')).version,
    JSON.parse(fromGit('package-lock.json')).packages['node_modules/three'].version);
  const root='painterly-port:/';
  registerHooks({
    resolve(id,ctx,next) {
      if (id==='esbuild' && ctx.parentURL===harness.href) return {url:import.meta.url+'?provider',shortCircuit:true};
      if (id==='three') return {url:three,shortCircuit:true};
      if (id.startsWith(root) || ctx.parentURL?.startsWith(root)) {
        const name=id.startsWith(root)?locate(id.slice(root.length)):locate(id,ctx.parentURL.slice(root.length));
        return {url:root+name,shortCircuit:true};
      }
      return next(id,ctx);
    },
    load(url,ctx,next) {
      if (url.startsWith(root)) return {format:'module',shortCircuit:true,
        source:stripTypeScriptTypes(historic(url.slice(root.length)),{mode:'transform'})};
      if (url===ref.href || url===new URL('sigil.js',ref).href)
        return {format:'module',shortCircuit:true,source:read(new URL(url))};
      return next(url,ctx);
    },
  });
  const {computeLook}=await import(root+'src/world/render/look');
  const {createPainterlyAir,MEADOW}=await import(root+'src/world/render/painterly/air');
  await import(root+'src/world/render/painterly/tone');
  const original=await import(ref.href);
  const air=createPainterlyAir(computeLook('light','start','clear'));
  const expected=original.createAir().uniforms;
  const val=u=>u.value.toArray?.()??u.value;
  for(const w of ['clear','rain','snow','sunset','storm']) {
    air.applyLook(computeLook('light','start',w));
    for (const k of ['uSunCol','uSkyCol','uHaze','uHazeSun','uAirK','uG1','uG2','uG3','uG4']) {
      assert.equal(JSON.stringify(val(air.uniforms[k])),JSON.stringify(val(expected[k])),w+' '+k);
    }
  }
  assert.ok(original.GROUND.includes(MEADOW.trim()),'original meadow');
  console.log('Historical source only',{revision,modules:sources.size,weather:'45/45',meadow:true,webGL:cpu?'UNTESTED':'pending'});
  if (!cpu) {
    assert.ok(!existsSync(file),'choose a fresh path for the historical result');
    await import(harness.href);
  }
}
