// Evaluate the shipped optical-distance function in WebGL2, including
// weather blends and the outdoor -> interior -> outdoor uniform lifecycle.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const out = process.argv[2];
assert.ok(out, 'air-column.mjs OUT.json');
const { outputFiles } = await build({
  stdin:{contents:`
    export { createPainterlyAir, EVENING } from './src/world/render/painterly/air';
    export { computeLook } from './src/world/render/look';
    export { DirectionalLight } from 'three';
  `, resolveDir:process.cwd()},
  format:'iife', globalName:'fixture', bundle:true, write:false,
});
const browser = await chromium.launch({channel:'chrome'});
try {
  const page = await browser.newPage();
  await page.addScriptTag({content:outputFiles[0].text});
  const rows = await page.evaluate(() => {
    const {createPainterlyAir, computeLook, EVENING, DirectionalLight} = fixture;
    const look = weather => computeLook('light','start',weather);
    const air = createPainterlyAir(look('clear'));
    const canvas = document.createElement('canvas');
    canvas.width = 513;
    canvas.height = 1;
    const gl = canvas.getContext('webgl2');
    if (!gl?.getExtension('EXT_color_buffer_float')) throw Error('Need float framebuffer');
    const program = gl.createProgram();
    function shader(type, code) {
      const s = gl.createShader(type);
      gl.shaderSource(s, '#version 300 es\nprecision highp float;\n'+code);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
      gl.attachShader(program,s);
    }
    shader(gl.VERTEX_SHADER,`
      void main() {
        gl_Position=vec4(gl_VertexID==1?3.:-1., gl_VertexID==2?3.:-1.,0.,1.);
      }`);
    shader(gl.FRAGMENT_SHADER,`
      uniform vec3 cameraPosition;
      ${EVENING}
      out vec4 result;
      void main() {
        result=vec4(airDistance(gl_FragCoord.x-.5,cameraPosition.y),0.,0.,1.);
      }`);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA32F,canvas.width,1);
    gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer());
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,
      gl.getParameter(gl.TEXTURE_BINDING_2D),0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE) throw Error('Framebuffer');
    const data = new Float32Array(canvas.width*4);
    const rows = [];
    function sample(name) {
      for (const key of ['uClearDay','uHighland'])
        gl.uniform1f(gl.getUniformLocation(program,key),air.uniforms[key].value);
      for (const y of [0,30,50,73,120]) {
        gl.uniform3f(gl.getUniformLocation(program,'cameraPosition'),0,y,0);
        gl.drawArrays(gl.TRIANGLES,0,3);
        gl.readPixels(0,0,canvas.width,1,gl.RGBA,gl.FLOAT,data);
        if (gl.getError()) throw Error('Readback failed');
        rows.push({name,y,clear:air.uniforms.uClearDay.value,column:Array.from(data.filter((_,i)=>!(i%4)))});
      }
    }
    sample('clear');
    for (const weather of ['rain','snow','storm','sunset']) {
      air.applyLook(look(weather));
      sample(weather);
    }
    const blend = look('rain');
    blend.cloudLayers.multiplyScalar(.5);
    air.applyLook(blend);
    sample('blend');
    air.setInterior(new DirectionalLight());
    air.applyLook(look('clear'));
    sample('room');
    air.setInterior(null);
    sample('return');
    return rows;
  });
  await writeFile(out,JSON.stringify(rows));
  for (const {name,y,clear,column} of rows) {
    assert.equal(clear,name==='clear'||name==='return'?1:name==='blend'?.5:0);
    assert.equal(column[0],0);
    assert.ok(column.slice(1).every((v,i)=>Number.isFinite(v) && v>column[i]),name+' '+y);
    if (name==='room') assert.ok(column.every((v,i)=>v===i));
    if (name==='return') assert.deepEqual(column,rows.find(r=>r.name==='clear'&&r.y===y).column);
  }
  console.log(rows.length, 'profiles', rows[0].column.length, 'distances each');
} finally { await browser.close(); }
