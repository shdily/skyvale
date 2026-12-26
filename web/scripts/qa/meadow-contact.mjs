// Evaluate the shipped meadow placement function with the live terrain data.
// Transform feedback uses a separate WebGL2 context and never mutates game GL.
import {chromium} from 'playwright';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import assert from 'node:assert/strict';

const [url,out]=process.argv.slice(2);
assert.ok(['localhost','127.0.0.1'].includes(new URL(url).hostname));
const report={errors:[],runs:[]};
await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome'});
try{
  for(const compact of [false,true]){
    const page=await browser.newPage({viewport:compact?{width:844,height:390}:{width:1920,height:1080}});
    page.on('pageerror',e=>report.errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text().slice(0,480))});
    await page.addInitScript(compact=>{
      if(compact){
        Object.defineProperty(navigator,'deviceMemory',{get:()=>2});
        Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>4});
      }
      window.__THREE_DEVTOOLS__=new EventTarget();
      window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r})=>{
        if(!r.isWebGLRenderer)return;
        const render=r.render;
        r.render=function(scene,camera){
          if(camera.isPerspectiveCamera && r.getRenderTarget()?.depthTexture)window.view={scene,r};
          return render.apply(this,arguments);
        };
      });
    },compact);
    await page.goto(url+'#/world');
    await page.waitForFunction(()=>window.__worldShaderWarmupDone && window.view && window.__worldPerf?.active>0);
    await page.evaluate(()=>{window.__worldSetWeather('rain',true);window.__worldPlacePlayer(166,102,0,.11,10)});
    await page.waitForTimeout(750);
    if (process.env.SKYVALE_SCREENSHOTS==='1') await page.screenshot({path:join(out,compact?'compact.png':'desktop.png')});
    const run=await page.evaluate(()=>{
      const {scene,r}=window.view;
      const field=scene.getObjectByName('painterly-grass');
      const land=field.parent.children.find(o=>o.material?.userData.painterlyGround);
      const {texture,map}=land.material.userData.painterlyGround;
      const {tCells,tAxes,uAxisMap}=texture.userData.surfaceUniforms;
      const layers=[];
      let shader;
      field.traverse(o=>{
        if(!o.isMesh)return;
        const props=r.properties.get(o.material);
        const source=props.currentProgram?.vertexShader;
        const text=source && r.getContext().getShaderSource(source);
        if(!text?.includes('meadowHeight(gW)')||props.uniforms.tCells?.value!==tCells.value||
          props.uniforms.tAxes?.value!==tAxes.value)throw Error('Missing live height lookup on '+o.name);
        shader=text.slice(text.indexOf('uniform highp sampler2D tAxes'),text.indexOf('}',text.indexOf('float meadowHeight('))+1);
        layers.push([o.name||'grass',o.geometry.instanceCount]);
      });
      const gl=document.createElement('canvas').getContext('webgl2');
      const program=gl.createProgram();
      function attach(type,src){
        const s=gl.createShader(type);
        gl.shaderSource(s,'#version 300 es\nprecision highp float;\n'+src);
        gl.compileShader(s);
        if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));
        gl.attachShader(program,s);
      }
      attach(gl.VERTEX_SHADER,shader+'\nlayout(location=0) in vec2 pt; out float y; void main(){y=meadowHeight(pt);gl_Position=vec4(0.,0.,0.,1.);}');
      attach(gl.FRAGMENT_SHADER,'out vec4 c; void main(){c=vec4(1.);}');
      gl.transformFeedbackVaryings(program,['y'],gl.INTERLEAVED_ATTRIBS);
      gl.linkProgram(program);
      if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
      gl.useProgram(program);
      for(const [name,uniform,n] of [['tAxes',tAxes,0],['tCells',tCells,1]]){
        const {width,height,data}=uniform.value.image;
        gl.activeTexture(gl.TEXTURE0+n);
        gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA32F,width,height,0,gl.RGBA,gl.FLOAT,data);
        gl.uniform1i(gl.getUniformLocation(program,name),n);
      }
      gl.uniform4fv(gl.getUniformLocation(program,'uAxisMap'),uAxisMap.value.toArray());
      const pos=land.geometry.attributes.position,idx=land.geometry.index.array;
      const samples=[],heights=[];
      for(let i=0;i<idx.length;i+=3){
        const a=idx[i],b=idx[i+1],c=idx[i+2];
        const mean=k=>(pos[k](a)+pos[k](b)+pos[k](c))/3;
        samples.push(mean('getX'),mean('getZ'));
        heights.push(mean('getY'));
      }
      gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(samples),gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0,2,gl.FLOAT,false,0,0);
      const ys=new Float32Array(heights.length);
      const target=gl.TRANSFORM_FEEDBACK_BUFFER;
      gl.bindBufferBase(target,0,gl.createBuffer());
      gl.bufferData(target,ys.byteLength,gl.STREAM_READ);
      gl.enable(gl.RASTERIZER_DISCARD);
      gl.beginTransformFeedback(gl.POINTS);
      gl.drawArrays(gl.POINTS,0,ys.length);
      gl.endTransformFeedback();
      gl.getBufferSubData(target,0,ys);
      if(gl.getError()!==gl.NO_ERROR)throw Error('Transform feedback failed');
      const {data,width}=texture.image;
      const errors=[],bank=[],old=[];
      for(let i=0;i<ys.length;i++){
        const x=samples[2*i],z=samples[2*i+1],err=Math.abs(heights[i]-ys[i]);
        if(!Number.isFinite(err))throw Error('Non-finite meadow height');
        errors.push(err);
        if(x<151||x>181||z<60||z>106)continue;
        const u=(x-map.x)*map.z*width-.5,v=(z-map.y)*map.z*width-.5;
        const a=Math.floor(u),b=Math.floor(v);
        const row=j=>data[4*(j*width+a)]*(1-u+a)+data[4*(j*width+a+1)]*(u-a);
        old.push(Math.abs(row(b)*(1-v+b)+row(b+1)*(v-b)-heights[i]));
        bank.push(err);
      }
      function stats(a){
        a.sort((x,y)=>x-y);
        return {count:a.length,p95:a[Math.floor(a.length*.95)],max:a.at(-1)};
      }
      return {layers,all:stats(errors),bank:stats(bank),interpolatedBank:stats(old),
        bytes:tAxes.value.image.data.byteLength+tCells.value.image.data.byteLength};
    });
    console.log(compact,JSON.stringify(run));
    report.runs.push({compact,...run});
    await page.close();
  }
}finally{
  await browser.close();
  await writeFile(join(out,'contact.json'),JSON.stringify(report,null,2));
}
assert.deepEqual(report.errors,[]);
assert.ok(report.runs.every(v=>v.layers.length===6 && v.all.count>10000 && v.bank.count>20 && v.all.max<.002));
