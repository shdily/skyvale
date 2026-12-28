// Run from web after changing a traveller mesh, costume, camera or studio light.
// The UI needs five still thumbnails. Bake them from the actual game actors so
// opening the picker only builds the one animated model in view.
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const out = resolve('public/art/travellers');
const bundle = await build({
  write: false, bundle: true, alias: { '@': resolve('src') },
  define: { 'import.meta.env.DEV': 'false', 'import.meta.url': '""' },
  stdin: { resolveDir: process.cwd(), contents: `
    import * as THREE from 'three';
    import { PlayerAdventurer } from './src/world/nodes/PlayerAdventurer';
    import { prepareTraveller } from './src/world/nodes/art/travellerMesh';
    import { TRAVELLERS } from './src/world/rpg/travellers';
    import { lightPortrait, dressPortrait } from './src/world/render/painterly/studioLight';
    const renderer = new THREE.WebGLRenderer({alpha:true, antialias:true});
    renderer.setSize(224,224,false);
    const scene = new THREE.Scene();
    lightPortrait(renderer, scene);
    const camera = new THREE.OrthographicCamera(-1,1,1,-1,.1,16);
    const pose = {speed:0, boosting:false, strafe:0, yawRate:0, flying:false, climb:0};
    window.portraits = (async () => {
      const portraits = {};
      for (const {id} of TRAVELLERS) {
        await prepareTraveller(id);
        const actor = new PlayerAdventurer(false, id);
        dressPortrait(actor.group, new Map());
        actor.updateGround(0, new THREE.Vector3(), -.09, pose);
        const tall = ['dusk','reef','alder'].includes(id);
        camera.position.set(0, tall ? id === 'dusk' ? 1.887 : 1.807 : 1.902, 5);
        camera.zoom = tall ? 2.58 : id === 'clover' ? 1.485 : 1.671;
        camera.updateProjectionMatrix();
        scene.add(actor.group);
        renderer.render(scene, camera);
        portraits[id] = renderer.domElement.toDataURL('image/webp', .94);
        scene.remove(actor.group);
        actor.dispose();
      }
      return portraits;
    })();
  ` },
});
const browser = await chromium.launch({channel:'chrome'});
try {
  const page = await browser.newPage();
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  const portraits = await page.evaluate(() => window.portraits);
  await mkdir(out, {recursive:true});
  for (const [id,data] of Object.entries(portraits)) {
    if (!data.startsWith('data:image/webp;base64,')) throw new Error('Missing WebP for ' + id);
    await writeFile(resolve(out,id+'.webp'),Buffer.from(data.split(',')[1],'base64'));
  }
} finally { await browser.close(); }
