// From web/ run node --single-threaded scripts/qa/region-palette.mjs --self-test
// Real build: node scripts/qa/region-palette.mjs --url http://127.0.0.1:4173/ --json audit.json [--touch]
// Diagnostic only. Run separately from timing tests. Only statistics leave the page.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {dirname} from 'node:path';
import {parseArgs} from 'node:util';

const {values:args}=parseArgs({options:{
  url:{type:'string'},json:{type:'string'},touch:{type:'boolean'},
  'executable-path':{type:'string'},'self-test':{type:'boolean'},
}});
const mark=(region,id,weather,x,z,yaw,tilt,zoom)=>({region,id,weather,pose:[x,z,yaw,tilt,zoom]});
const references=[
  mark('harbor','dusk-harbor','sunset',-65,-18,1.51,-.15,9.7),
  mark('shore','sunset-tower','sunset',-49,553,3.14,-.12,15),
  mark('whale','cloud-whale','snow',231,-554,-.063,-.16,12),
];
// The same viewpoints in clear weather separate a change of illumination
// from a change of location. Sky islands use the upper walking layer.
const routes=[
  ...references.flatMap(r=>[r,{...r,id:r.id+'-clear',weather:'clear',controlFor:r.id}]),
  mark('harbor','camp-pines','clear',-22.35,40.5,0,.13,6),
  mark('harbor','wheat-ridge','clear',-51.14,215.76,1.09,-.04,14),
  mark('falls','rain-bridge','rain',154.5,78,-Math.PI/2,.11,10),
  mark('falls','lake','clear',224,-41.5,-.19,.11,7),
  mark('falls','falls-overlook','rain',195.88,217.13,1.93,-.02,15),
  mark('orchard','market','clear',-331,124,0,.13,6.5),
  mark('orchard','orchard-slope','sunset',-319.32,256.71,2.79,-.05,14),
  mark('orchard','terraces','clear',-407.75,387.75,-2.42,.06,9),
  mark('dunes','caravan','clear',422.48,99.8,1.31,.11,6.5),
  mark('dunes','red-walls','clear',452.19,216.68,1.45,.03,10),
  mark('dunes','agate-cape','sunset',509.97,328.26,-3.1,-.08,16),
  mark('whale','frost-wood','snow',-304.55,-520.95,2.7,.11,7),
  mark('whale','crystal-crest','clear',176.5,-435,-.63,.04,10),
  mark('shore','lotus-lights','clear',217.58,536.12,1.57,.12,6.5),
  mark('shore','red-sails','storm',628.74,545.36,1.57,-.02,10),
  mark('crown','city-street','clear',747,-61,0,.14,6),
  mark('crown','south-gate','clear',747,12,0,-.1,10),
  mark('crown','dome-ridge','sunset',794.5,80,.28,-.09,16),
  mark('sky','cloud-pier','clear',276,-243,1.57,-.12,15),
  mark('sky','garden','sunset',234,-351,1.1,.1,7),
  mark('sky','bells','clear',101,-285,-2,.02,10),
];

const protocol={
  scope:'Production 3D canvas after final tone mapping. HUD excluded. No performance or aesthetic verdict.',
  light:'sRGB decoded to linear Rec.709 Y. OKLab L, C and centroid. ΔE = 100 × Euclidean OKLab distance.',
  sampling:'One presented frame per stop. Uniform centres on a 192-column grid. Local ΔE compares horizontal and vertical neighbours within a band.',
  bands:'View-axis metres from resolved depth: near <25, mid 25–100, far >=100. Sky = unwritten depth. Upper sky = sky in top third. Translucent objects may share background depth.',
  distribution:'Y and chroma p05, median, p95. Whole-view histograms count 16 Y bins over [0,1], 16 chroma bins over [0,.4], and 12 hue bins of 30° (C>=.02).',
  fractions:'Y<=.01 shadow, Y>=.95 bright, all channels>=250 nearWhite, any channel=255 clipped, HSV S>=.85 with C>=.14 and L>=.4 vivid.',
  sky:'Purple proxy hue [285°,340°) and C>=.02. Muted purple subset C<=.105 and L in [.28,.78]. Ratios are per band.',
  contrast:'RMS = standard deviation of Y. Ratios and centroid comparisons are null with <32 samples, <16 neighbour pairs where applicable, or zero denominator.',
  interpretation:'Rankings suggest places for art review. Snow, sunlight, clouds and atmospheric perspective can legitimately produce extreme values.',
};

// Self-contained so Playwright can inject it before Three creates a renderer.
// The CPU path shares all colour, histogram and distance calculations.
function install(live) {
  const require=(condition,message)=>{if(!condition)throw Error(message);};
  const rounded=n=>Math.round(n*1e6)/1e6;
  const linear=Array.from({length:256},(_,i)=>{
    const v=i/255;
    return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;
  });
  function colour(r,g,b) {
    const R=linear[r],G=linear[g],B=linear[b];
    const l=Math.cbrt(.4122214708*R+.5363325363*G+.0514459929*B);
    const m=Math.cbrt(.2119034982*R+.6806995451*G+.1073969566*B);
    const s=Math.cbrt(.0883024619*R+.2817188376*G+.6299787005*B);
    const L=.2104542553*l+.793617785*m-.0040720468*s;
    const a=1.9779984951*l-2.428592205*m+.4505937099*s;
    const z=.0259040371*l+.7827717662*m-.808675766*s;
    const C=Math.hypot(a,z),hue=(Math.atan2(z,a)*180/Math.PI+360)%360;
    const Y=.2126*R+.7152*G+.0722*B;
    const max=Math.max(r,g,b),min=Math.min(r,g,b),sat=max?(max-min)/max:0;
    const purple=hue>=285 && hue<340 && C>=.02;
    return {Y,L,a,z,C,hue,sat,shadow:Y<=.01,bright:Y>=.95,nearWhite:min>=250,clipped:max===255,
      vivid:sat>=.85&&C>=.14&&L>=.4,purple,mutedPurple:purple&&C<=.105&&L>=.28&&L<=.78};
  }
  const names=['all','near','mid','far','sky','upperSky'];
  const keys=['Y','L','a','z','C','sat','shadow','bright','nearWhite','clipped','vivid','purple','mutedPurple'];
  const index=(i,n,size)=>Math.floor((2*i+1)*size/(2*n));
  function accumulate(width,height,nx,ny,classes,readRow) {
    require(width>=nx && height>=ny && nx*ny===classes.length,'Mismatched sampling grid');
    const stats=names.map(()=>({n:0,edges:0,delta:0,y2:0,sum:Object.fromEntries(keys.map(k=>[k,0])),
      y:new Uint32Array(1024),c:new Uint32Array(1024),h:new Uint32Array(12)}));
    function add(i,t,left,down) {
      const p=stats[i];
      p.n++; p.y2+=t.Y*t.Y;
      for(const k of keys)p.sum[k]+=Number(t[k]);
      p.y[Math.min(1023,Math.floor(t.Y*1024))]++;
      p.c[Math.min(1023,Math.floor(t.C*2560))]++;
      if(t.C>=.02)p.h[Math.floor(t.hue/30)]++;
      for(const ref of [left,down])if(ref && (!i || (i===5?ref.upper:ref.band===i))){
        p.edges++;p.delta+=100*Math.hypot(t.L-ref.L,t.a-ref.a,t.z-ref.z);
      }
    }
    // One scratch scanline, never a bitmap. Keep just the previous line's
    // colour features for vertical contrast. Erase scratch even on errors.
    const row=new Uint8Array(width*4),previous=new Array(nx);
    try {
      for(let line=0;line<ny;line++){
        const y=index(line,ny,height);
        readRow(y,row);
        let left;
        for(let col=0;col<nx;col++){
          const k=4*index(col,nx,width),band=classes[line*nx+col];
          require(band>=1&&band<=4,'Missing depth classification');
          const t=colour(row[k],row[k+1],row[k+2]);
          t.band=band;t.upper=band===4 && (y+.5)*3>=height*2;
          add(0,t,left,previous[col]);
          add(band,t,left,previous[col]);
          if(t.upper)add(5,t,left,previous[col]);
          previous[col]=left=t;
        }
        row.fill(0);
      }
    }finally{row.fill(0);previous.fill(null);classes.fill(0);}
    function bins(values){
      return Array.from({length:16},(_,i)=>values.subarray(64*i,64*(i+1)).reduce((a,b)=>a+b,0));
    }
    function quantiles(values,n,scale){
      return [.05,.5,.95].map(q=>{
        let sum=0;
        for(let i=0;i<values.length;i++)if((sum+=values[i])>=n*q)return rounded((i+.5)/scale);
        throw Error('Incomplete histogram');
      });
    }
    const summary=({n,edges,delta,sum,y2,y,c})=>n?{
      n,edges,localDeltaE:edges>=16?rounded(delta/edges):null,
      meanY:rounded(sum.Y/n),rms:rounded(Math.sqrt(Math.max(0,y2/n-(sum.Y/n)**2))),
      meanC:rounded(sum.C/n),meanS:rounded(sum.sat/n),
      lab:[sum.L,sum.a,sum.z].map(v=>rounded(v/n)),
      Y:quantiles(y,n,1024),C:quantiles(c,n,2560),
      ...Object.fromEntries(keys.slice(6).map(k=>[k,rounded(sum[k]/n)])),
    }:{n:0};
    const bands=Object.fromEntries(stats.map((s,i)=>[names[i],summary(s)]));
    return {bands,histogram:{Y:bins(stats[0].y),C:bins(stats[0].c),hue:[...stats[0].h]}};
  }

  const settled=(perf,weather)=>perf?.weather===weather && Number.isFinite(perf.skyDelta) && perf.skyDelta<.03;
  if(!live)return {colour,index,accumulate,settled};

  // readPixels(DEPTH_COMPONENT, ...) is not a portable WebGL2 operation.
  // Read the same resolved sampler as the film pass via transform feedback.
  // Discard rasterisation and emit only a band ID. No framebuffer writes.
  function depths(gl,texture,near,far,nx,ny) {
    const get=k=>gl.getParameter(k);
    require(texture && gl.isTexture(texture) && near>0 && far>100,'Missing main depth');
    require(!get(gl.TRANSFORM_FEEDBACK_ACTIVE) && !gl.isEnabled(gl.RASTERIZER_DISCARD),'Active transform feedback');
    const active=get(gl.ACTIVE_TEXTURE),program=get(gl.CURRENT_PROGRAM),array=get(gl.VERTEX_ARRAY_BINDING);
    const tf=get(gl.TRANSFORM_FEEDBACK_BINDING),buffer=get(gl.TRANSFORM_FEEDBACK_BUFFER_BINDING);
    gl.activeTexture(gl.TEXTURE0);
    const binding=get(gl.TEXTURE_BINDING_2D),sampler=get(gl.SAMPLER_BINDING);
    const out=new Uint32Array(nx*ny);
    const p=gl.createProgram(),vao=gl.createVertexArray(),feedback=gl.createTransformFeedback(),b=gl.createBuffer();
    const shaders=[];
    function shader(kind,source) {
      const s=gl.createShader(kind);
      shaders.push(s);gl.shaderSource(s,source);gl.compileShader(s);
      require(gl.getShaderParameter(s,gl.COMPILE_STATUS),'Depth classifier compilation failed');
      gl.attachShader(p,s);
    }
    try{
      shader(gl.VERTEX_SHADER,'#version 300 es\n'+
        'precision highp float; precision highp int; uniform highp sampler2D depthMap;\n'+
        'uniform ivec2 grid; uniform vec2 clip; flat out uint band;\n'+
        'void main(){ivec2 cell=ivec2(gl_VertexID%grid.x, gl_VertexID/grid.x);\n'+
        'ivec2 xy=((2*cell+1)*textureSize(depthMap,0))/(2*grid);\n'+
        'float d=texelFetch(depthMap,xy,0).r; float metres=clip.x/mix(1.,clip.x/clip.y,d);\n'+
        'band=d>=1.?4u:(metres<25.?1u:(metres<100.?2u:3u));\n'+
        'gl_Position=vec4(0.,0.,0.,1.);gl_PointSize=1.;}');
      shader(gl.FRAGMENT_SHADER,'#version 300 es\nprecision highp float;out vec4 unused;void main(){unused=vec4(0.);}');
      gl.transformFeedbackVaryings(p,['band'],gl.INTERLEAVED_ATTRIBS);
      gl.linkProgram(p);
      require(gl.getProgramParameter(p,gl.LINK_STATUS),'Depth classifier link failed');
      gl.useProgram(p);gl.bindVertexArray(vao);
      gl.bindTexture(gl.TEXTURE_2D,texture);gl.bindSampler(0,null);
      gl.uniform1i(gl.getUniformLocation(p,'depthMap'),0);
      gl.uniform2i(gl.getUniformLocation(p,'grid'),nx,ny);
      gl.uniform2f(gl.getUniformLocation(p,'clip'),near,far);
      gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,feedback);
      gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER,b);
      gl.bufferData(gl.TRANSFORM_FEEDBACK_BUFFER,out.byteLength,gl.STREAM_READ);
      gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER,0,b);
      gl.enable(gl.RASTERIZER_DISCARD);
      gl.beginTransformFeedback(gl.POINTS);
      try{gl.drawArrays(gl.POINTS,0,out.length);}finally{gl.endTransformFeedback();}
      gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER,0,null);
      gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER,b);
      gl.getBufferSubData(gl.TRANSFORM_FEEDBACK_BUFFER,0,out);
      return out;
    }finally{
      gl.disable(gl.RASTERIZER_DISCARD);
      gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,tf);
      gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER,buffer);
      gl.bindTexture(gl.TEXTURE_2D,binding);gl.bindSampler(0,sampler);
      gl.activeTexture(active);gl.useProgram(program);gl.bindVertexArray(array);
      gl.deleteBuffer(b);gl.deleteTransformFeedback(feedback);gl.deleteVertexArray(vao);
      gl.deleteProgram(p);for(const s of shaders)gl.deleteShader(s);
    }
  }

  window.__THREE_DEVTOOLS__=new EventTarget();
  window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r})=>{
    if(!r?.isWebGLRenderer)return;
    const render=r.render;
    let meter,pending,request;
    r.render=function(scene,camera){
      if(!meter && !r.domElement.matches('.world__canvas canvas'))return render.apply(this,arguments);
      if(!meter){
        const gl=r.getContext(),debug=gl.getExtension('WEBGL_debug_renderer_info');
        const errors=[],getError=gl.getError.bind(gl);
        gl.getError=()=>{
          const e=getError();
          if(e!==gl.NO_ERROR && errors.length<32)errors.push(e);
          return e;
        };
        r.domElement.addEventListener('webglcontextlost',()=>errors.push('context lost'));
        meter=window.__paletteAudit={
          frames:0,errors,
          gpu:gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL??gl.RENDERER),
          version:gl.getParameter(gl.VERSION),
          take:expectedWeather=>new Promise((resolve,reject)=>{
            require(!request,'Concurrent palette read');
            const timer=setTimeout(()=>{request=null;reject(Error('No presented film frame'));},16000);
            let deferredFrames=0;
            request=function sample(view){
              // A region can change the lighting target after waitForFunction
              // returns. Check the presented frame before any readback. Keep
              // the original deadline, error history and all pose assertions.
              if(!settled(window.__worldPerf,expectedWeather) ||
                  document.querySelector('.world__loading,.world__crossing,.world__context-note')){
                deferredFrames++;
                request=sample;
                return;
              }
              clearTimeout(timer);
              try{
                const {rt,cam}=view;
                const width=gl.drawingBufferWidth,height=gl.drawingBufferHeight;
                const nx=192,ny=Math.round(height*nx/width);
                require(width===rt.width && height===rt.height && ny>=32,'Invalid main target dimensions');
                require(!rt.samples || rt.resolveDepthBuffer,'Unresolved multisample depth');
                require((gl.drawingBufferColorSpace??'srgb')==='srgb','Unexpected display transfer');
                require(!gl.getParameter(gl.READ_FRAMEBUFFER_BINDING) && gl.getParameter(gl.READ_BUFFER)===gl.BACK,
                  'Expected displayed back buffer');
                for(const key of [gl.PIXEL_PACK_BUFFER_BINDING,gl.PACK_SKIP_ROWS,gl.PACK_SKIP_PIXELS,gl.PACK_ROW_LENGTH])
                  require(!gl.getParameter(key),'Unexpected pack state');
                require(gl.getParameter(gl.PACK_ALIGNMENT)<=4 || width%2===0,'Unexpected pack alignment');
                const bands=depths(gl,r.properties.get(rt.depthTexture).__webglTexture,cam.near,cam.far,nx,ny);
                const stats=accumulate(width,height,nx,ny,bands,(y,out)=>{
                  gl.readPixels(0,y,width,1,gl.RGBA,gl.UNSIGNED_BYTE,out);
                });
                require(gl.getError()===gl.NO_ERROR && !errors.length && !gl.isContextLost(),'WebGL error during audit');
                const {x,y,z,heading,skyHigh,weather,skyDelta}=window.__worldPerf;
                const eye=cam.matrixWorld.elements.slice(12,15);
                resolve({frame:meter.frames,deferredFrames,buffer:[width,height],grid:[nx,ny],position:[x,y,z],
                  heading,skyHigh,weather,skyDelta,eye,fov:cam.fov,...stats});
              }catch(error){reject(error);}
            };
          }),
        };
      }
      const rt=r.getRenderTarget();
      if(rt?.texture.type===1016 && rt.depthTexture && camera.isPerspectiveCamera &&
          rt.width===r.domElement.width && rt.height===r.domElement.height)pending={cam:camera,rt};
      const result=render.apply(this,arguments);
      const uniforms=!rt && pending && scene.children[0]?.material?.uniforms;
      if(uniforms && uniforms.tDrawn?.value===pending.rt.texture && uniforms.tDepth?.value===pending.rt.depthTexture){
        meter.frames++;
        const done=request;request=null;
        if(done)done(pending);
        pending=null;
      }
      return result;
    };
  });
}

const round=n=>Math.round(n*1e5)/1e5;
const supported=b=>b.n>=32;
const contrast=(a,b,key)=>supported(a)&&supported(b)&&Number.isFinite(a[key])&&b[key]>0?round(a[key]/b[key]):null;
const difference=(a,b)=>supported(a)&&supported(b)?round(100*Math.hypot(...a.lab.map((v,i)=>v-b.lab[i]))):null;
function relative({near,mid,far,upperSky}) {
  return {farNearRms:contrast(far,near,'rms'),farMidRms:contrast(far,mid,'rms'),
    farNearLocal:contrast(far,near,'localDeltaE'),farMidLocal:contrast(far,mid,'localDeltaE'),
    farNearDeltaE:difference(far,near),farSkyDeltaE:difference(far,upperSky)};
}
function validateStats({bands:b,histogram:h,grid:[nx,ny]}) {
  const count=nx*ny;
  assert(count>0 && b.all.n===count && b.near.n+b.mid.n+b.far.n+b.sky.n===count);
  assert(b.upperSky.n<=b.sky.n);
  assert(b.all.rms>0,'Uniform display cannot establish a sample');
  for(const key of ['Y','C'])assert.equal(h[key].reduce((a,v)=>a+v,0),count);
  for(const v of Object.values(b))if(v.n){
    assert(v.lab.every(Number.isFinite));
    assert(v.Y.every(Number.isFinite) && v.C.every(Number.isFinite));
    for(const k of ['meanY','meanC','meanS','shadow','bright','nearWhite','clipped','vivid','purple','mutedPurple'])
      assert(Number.isFinite(v[k]) && v[k]>=0 && v[k]<=1,k);
    assert(v.mutedPurple<=v.purple);
  }
}
function checkPose(route,sample) {
  const {pose:[x,z,yaw],weather,region}=route;
  const dx=Math.hypot(sample.position[0]-x,sample.position[2]-z);
  assert(sample.position.every(Number.isFinite) && sample.eye.every(Number.isFinite));
  assert(dx<=(references.some(r=>r.id===route.id||r.id===route.controlFor)?2:6),'Relocated from requested stop');
  assert(Math.cos(sample.heading-yaw)>.999,'Unexpected heading');
  assert.equal(sample.skyHigh,region==='sky');
  assert.equal(sample.weather,weather);
  assert(sample.skyDelta<.03,'Lighting still changing');
}
function summarize(views) {
  const adequate=key=>views.filter(v=>supported(v.bands[key])).length;
  const coverage=Object.fromEntries(['near','mid','far','sky','upperSky'].map(key=>[key,adequate(key)]));
  coverage.farNear=views.filter(v=>v.relative.farNearLocal!=null).length;
  const controls=references.map(r=>{
    const a=views.find(v=>v.id===r.id),b=views.find(v=>v.controlFor===r.id);
    assert(a&&b && b.weather==='clear');
    assert.deepEqual(a.pose,b.pose);
    return {id:a.id,against:b.id,eyeOffset:round(Math.hypot(...a.eye.map((v,i)=>v-b.eye[i]))),
      deltaE:Object.fromEntries(Object.keys(a.bands).map(k=>[k,difference(a.bands[k],b.bands[k])])),
      meanYChange:round(a.bands.all.meanY-b.bands.all.meanY),
      meanCChange:round(a.bands.all.meanC-b.bands.all.meanC)};
  });
  function rank(metric,direction=-1) {
    return views.map(v=>({id:v.id,value:metric(v)})).filter(v=>Number.isFinite(v.value))
      .sort((a,b)=>direction*(a.value-b.value)).slice(0,4);
  }
  const review={highChroma:rank(v=>v.bands.all.C[2]),vivid:rank(v=>v.bands.all.vivid),
    bright:rank(v=>v.bands.all.bright),channelClip:rank(v=>v.bands.all.clipped),
    mutedUpperPurple:rank(v=>supported(v.bands.upperSky)?v.bands.upperSky.mutedPurple:null),
    lowFarContrast:rank(v=>v.relative.farNearLocal,1),highFarContrast:rank(v=>v.relative.farNearLocal)};
  return {coverage,controls,review};
}

function selfTest(){
  const {colour,index,accumulate,settled}=install(false);
  // Crystal crest crossed the previous readiness gate, then presented a
  // frame with a fresh local lighting target. Never sample that transition.
  const clear=skyDelta=>settled({weather:'clear',skyDelta},'clear');
  assert.deepEqual([0,.17679083841727103,.03,.029,NaN].map(clear),[true,false,false,true,false]);
  assert(!settled({weather:'snow',skyDelta:0},'clear'));
  assert.equal(routes.length,27);
  assert.equal(new Set(routes.map(r=>r.id)).size,routes.length);
  for(const id of ['harbor','shore','whale','falls','orchard','dunes','crown','sky']){
    const group=routes.filter(r=>r.region===id);
    assert.equal(new Set(group.map(r=>r.pose.slice(0,2).join())).size,3);
    assert(group.every(r=>r.pose.every(Number.isFinite)));
  }
  assert.deepEqual(references.map(r=>r.pose),[[-65,-18,1.51,-.15,9.7],[-49,553,3.14,-.12,15],[231,-554,-.063,-.16,12]]);
  assert.deepEqual(references.map(r=>r.weather),['sunset','sunset','snow']);
  for(const size of [1920,2197,2796]){
    const columns=Array.from({length:192},(_,i)=>index(i,192,size));
    assert.equal(new Set(columns).size,192);assert(columns[0]>=0&&columns.at(-1)<size);
  }
  assert(colour(0,0,0).shadow && !colour(0,0,0).vivid);
  assert(colour(255,255,255).nearWhite && colour(255,255,255).bright);
  assert(colour(255,0,0).vivid && colour(255,0,0).clipped && !colour(255,0,0).bright);
  assert(Math.abs(colour(128,128,128).Y-.21586)<.00001);
  assert(Math.abs(colour(255,0,0).L-.627955)<.00001);
  assert(colour(130,104,143).mutedPurple && !colour(110,160,240).mutedPurple);
  assert(!colour(130,130,130).purple && !colour(255,0,255).mutedPurple);

  const grid=[32,16],depth=new Uint32Array(512);
  // Four strips, seen bottom up. Top sky is muted purple. Far ground
  // alternates between very similar greys. Near ground has strong edges.
  for(let i=0;i<depth.length;i++)depth[i]=Math.floor(i/128)+1;
  let scratch;
  const s={grid,...accumulate(32,16,...grid,depth,(y,row)=>{
    assert(row.every(v=>v===0));scratch=row;
    for(let x=0;x<32;x++){
      const n=x%2;
      const value=y<4?20+n*180:y<8?100+n*50:138+n*2;
      row.set(y<4 && n?[255,0,0,255]:y>=12?[130,104,143,255]:[value,value,value,255],4*x);
    }
  })};
  validateStats(s);
  assert(!depth.some(Boolean)&&!scratch.some(Boolean));
  assert.equal(s.bands.upperSky.n,128);
  assert.equal(s.bands.upperSky.mutedPurple,1);
  assert.equal(s.bands.near.vivid,.5);
  assert.equal(s.bands.all.vivid,.125);
  const ratios=relative(s.bands);
  assert(ratios.farNearLocal>0 && ratios.farNearLocal<.1);
  assert(ratios.farNearRms>0 && ratios.farNearRms<1);
  assert.equal(contrast(s.bands.near,s.bands.sky,'rms'),null);
  assert.equal(difference(s.bands.far,{n:0}),null);
  assert.equal(difference(s.bands.near,s.bands.near),0);
  assert.throws(()=>accumulate(2,2,2,2,new Uint32Array(4),()=>{}),/depth classification/);
  const view={...s,relative:ratios,position:[-65,0,-18],heading:1.51,eye:[1,2,3],
    skyHigh:false,skyDelta:0,weather:'sunset'};
  checkPose(references[0],view);
  assert.throws(()=>checkPose(references[0],{...view,position:[0,0,0]}),/Relocated/);
  assert.throws(()=>checkPose(references[0],{...view,heading:0}),/heading/);
  assert.throws(()=>checkPose(references[0],{...view,weather:'rain'}));
  const synthetic=summarize(routes.map(r=>({...view,...r})));
  assert.equal(synthetic.coverage.farNear,routes.length);
  assert.equal(synthetic.controls.length,3);
  assert(synthetic.controls.every(c=>c.deltaE.all===0));
  return {ok:true,profile:'self-test',planned:routes.length,locations:24,controls:3,syntheticSamples:512};
}

async function run() {
  const touch=!!args.touch;
  const viewport=touch?{width:932,height:430}:{width:1920,height:1080};
  const report={started:new Date().toISOString(),ok:false,profile:touch?'touch':'desktop',
    viewport,protocol,views:[],errors:[],glErrors:[],invalidViews:[],stage:'startup'};
  let browser,page;
  try {
    const url=new URL(args.url);
    assert(['http:','https:'].includes(url.protocol)&&['127.0.0.1','localhost','[::1]'].includes(url.hostname)
      && !url.username && !url.password && !url.search && (!url.hash || url.hash==='#/world'),
      'Expected an unmodified loopback production URL');
    url.hash='/world';
    const {chromium}=await import('playwright');
    const executablePath=args['executable-path']??process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
    browser=await chromium.launch(executablePath?{executablePath}:{channel:'chrome'});
    page=await browser.newPage({viewport,screen:viewport,isMobile:touch,hasTouch:touch,
      deviceScaleFactor:touch?3:1,locale:'zh-CN'});
    const fail=message=>{if(report.errors.length<24)report.errors.push(message.slice(0,210));};
    page.on('pageerror',e=>fail(e.message));
    page.on('console',m=>{
      if(m.type()==='error'||/GL_INVALID|GL_OUT_OF_MEMORY|context lost/i.test(m.text()))fail(m.text());
    });
    await page.addInitScript(install,true);
    await page.goto(url.href,{waitUntil:'domcontentloaded',timeout:120000});
    const wait=async (f,param,timeout)=>{
      const handle=await page.waitForFunction(f,param,{timeout});
      await handle.dispose();
    };
    await wait(()=>window.__worldShaderWarmupDone && window.__worldPerf?.active>0 &&
      window.__paletteAudit?.frames>0 && !document.querySelector('.world__loading,.world__crossing'),null,160000);
    const session=await page.evaluate(()=>{
      const root=document.querySelector('.world.world--adventure');
      const {gpu,version}=window.__paletteAudit;
      return {gpu,version,tier:root?.dataset.assetTier,mode:root?.dataset.gameMode,coarse:matchMedia('(pointer:coarse)').matches,
        playtest:root?.dataset.playtest==='true',dpr:devicePixelRatio,
        built:[...document.scripts].some(s=>s.type==='module' && /\/assets\/[^/]+\.js$/.test(s.src)) &&
          ![...document.scripts].some(s=>s.src.includes('/@vite/client'))};
    });
    Object.assign(report,session,{chrome:browser.version()});
    assert(session.built && session.mode==='adventure'&&!session.playtest&&['oss','hd-only'].includes(session.tier),
      'Production adventure build required');
    assert.equal(session.coarse,touch,'Wrong input profile');
    assert(/^WebGL 2/.test(session.version) && /nvidia|intel|radeon|amd|apple|adreno|mali|powervr/i.test(session.gpu)
      && !/swiftshader|llvmpipe|software|basic render|warp|lavapipe/i.test(session.gpu),'Hardware WebGL2 required');
    for(const route of routes) {
      report.stage=route.id;
      const frame=await page.evaluate(({weather,pose,region})=>{
        window.__worldPlacePlayer(...pose,region==='sky');
        window.__worldSetWeather(weather,true);
        return window.__paletteAudit.frames;
      },route);
      await page.waitForTimeout(1300);
      await wait(({frame,weather})=>window.__paletteAudit.frames>=frame+6 &&
        window.__worldPerf.weather===weather && window.__worldPerf.skyDelta<.03 &&
        !document.querySelector('.world__loading,.world__crossing,.world__context-note'),
        {frame,weather:route.weather},20000);
      const sample=await page.evaluate(weather=>window.__paletteAudit.take(weather),route.weather);
      const view={...route,...sample,relative:relative(sample.bands)};
      report.views.push(view);
      assert(sample.frame>frame);
      // A relocated or blank view invalidates this audit, but still visit
      // the other regions. Never rank or compare an invalid sample.
      try{checkPose(route,sample);validateStats(sample);}
      catch(error){report.invalidViews.push({id:route.id,reason:error.message});}
      assert.equal(report.errors.length,0,'Runtime errors');
    }
    assert.equal(report.invalidViews.length,0,'Invalid stops, see invalidViews');
    Object.assign(report,summarize(report.views));
    assert(Object.values(report.coverage).every(n=>n>0),'Missing depth or sky coverage');
    assert.equal(report.views.length,routes.length);
    report.stage='done';
  }catch(error){
    report.failure=String(error.message).slice(0,400);
  }finally{
    if(page&&!page.isClosed())report.glErrors=await page.evaluate(()=>window.__paletteAudit?.errors??[]).catch(()=>['context unavailable']);
    await browser?.close();
  }
  report.ok=report.stage==='done' && !report.errors.length && !report.glErrors.length;
  report.finished=new Date().toISOString();
  return report;
}

const report=args['self-test']?selfTest():await run();
const json=JSON.stringify(report);
if(args.json && args.json!=='-'){
  await mkdir(dirname(args.json),{recursive:true});
  await writeFile(args.json,json+'\n');
  console.log(JSON.stringify({ok:report.ok,profile:report.profile,stage:report.stage,
    views:report.views?.length,coverage:report.coverage,failure:report.failure}));
}else console.log(json);
if(!report.ok)process.exitCode=1;
