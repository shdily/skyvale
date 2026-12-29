// Runs only inside the optional Playwright WebGL2 probe. Return numbers only.
export async function probe({board,regions,weather,exposure}) {
  const T = await import('three');
  const {computeLook} = await import('/src/world/render/look');
  const {painterlyAir,MEADOW,NOISE_2D} = await import('/src/world/render/painterly/air');
  const {createPainterlyOutput} = await import('/src/world/render/painterly/tone');
  const {createPainterlySkyMaterial,applyPainterlySkyLook} = await import('/src/world/render/painterly/sky');
  const {worldUniforms} = await import('/src/world/render/painterly/worldUniforms');
  const renderer = new T.WebGLRenderer({antialias:false,preserveDrawingBuffer:true});
  renderer.toneMappingExposure = exposure;
  const gl = renderer.getContext();
  const result = {};
  const air = painterlyAir(), u = worldUniforms();
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(62,16/9,.5,1500);
  const sun = new T.Vector3(0,0,-1), back = new T.Vector3(0,0,1);
  const clear = computeLook('light','start','clear');
  air.applyLook(clear);
  const plane = new T.PlaneGeometry(2,2);
  function flat(fragmentShader,uniforms={}) {
    return new T.ShaderMaterial({uniforms,depthTest:false,depthWrite:false,toneMapped:false,
      vertexShader:'varying vec2 coord; void main(){coord=uv; gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader:'varying vec2 coord;\n'+fragmentShader});
  }
  const size = (w,h)=>renderer.setSize(w,h,false);
  function read(w=gl.drawingBufferWidth,h=gl.drawingBufferHeight) {
    const p = new Uint8Array(w*h*4);
    gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,p);
    return p;
  }
  function pixel(data,x,y,width=gl.drawingBufferWidth) {
    const k = 4*(Math.floor(x)+Math.floor(y)*width);
    return Array.from(data.subarray(k,k+3));
  }
  const regionMat = flat(`
    uniform vec3 uG1, uG2, uG3, uG4;
    uniform vec2 sites[${regions.length}];
    ${NOISE_2D}
    ${MEADOW}
    void main(){
      vec2 site = sites[int(gl_FragCoord.x)];
      vec3 root,tip;
      meadow(site,root,tip);
      gl_FragColor=vec4(gl_FragCoord.y<1.?meadowRegions(site):gl_FragCoord.y<2.?root:tip,1.);
    }`,{...u,sites:{value:regions.map(([xy])=>new T.Vector2(...xy))}});
  const screen = new T.Mesh(plane,regionMat);
  screen.frustumCulled=false;
  scene.add(screen);
  size(regions.length,3);
  renderer.render(scene,camera);
  const sites = read();
  result.regions = regions.map(([xy],i)=>({xy,weights:pixel(sites,i,0),root:pixel(sites,i,1),tip:pixel(sites,i,2)}));
  regionMat.dispose();

  // Linear HDR patches bypass scene lighting. Only the actual product display
  // pass, MSAA target, resolve and post filters convert them to display RGB.
  const chart = flat(`
    uniform vec3 rgb[16];
    uniform int mode;
    uniform float cover;
    void main(){
      ivec2 tile=ivec2(floor(coord*4.));
      vec3 c=rgb[tile.x+4*tile.y];
      if(mode!=0) c=vec3(.04,.07,.11);
      if(mode==2 && abs(gl_FragCoord.x-320.)<8.) c=vec3(.04,4.,6.);
      gl_FragColor=vec4(c,cover);
    }`,{rgb:{value:board.map(rgb=>new T.Vector3(...rgb))},mode:{value:0},cover:{value:0}});
  screen.material=chart;
  screen.renderOrder=-1;
  const w=1920,h=1080;
  size(w,h);
  const output = createPainterlyOutput(renderer,scene,camera,back,screen);
  const render = renderer.render.bind(renderer);
  let main, display, passes=[];
  renderer.render = (world,eye)=>{
    const target=renderer.getRenderTarget();
    if (target?.depthTexture && world===scene) main=target;
    if (target?.texture.name) passes.push(target.texture.name);
    if (!target && world.children[0]?.material.uniforms?.tDrawn) display=world.children[0].material.uniforms;
    return render(world,eye);
  };
  function frame(glow,dir=back,look=clear,wet=0) {
    air.applyLook(look);
    u.uWetnessAmount.value=wet;
    output.setSun(dir,look.cloudLayers,look.moonlight);
    output.glowEnabled=glow;
    passes=[];
    output.render();
    return read();
  }
  result.patches={};
  const x=i=>w*((i%4)+.5)/4,y=i=>h*(Math.floor(i/4)+.5)/4;
  result.radius=board.map((_,i)=>((x(i)+.5)/w-.5)**2+((y(i)+.5)/h-.5)**2);
  for (const key of ['plain','clear','sunset','wet']) {
    const pixels=frame(key!=='plain',back,key==='sunset'?computeLook('light','start','sunset'):clear,key==='wet'?1:0);
    result.patches[key]={bloom:display.uBloom.value.toArray(),rgb:board.map((_,i)=>pixel(pixels,x(i),y(i)))};
  }
  result.hdr=main.texture.type===T.HalfFloatType && main.depthTexture.type===T.UnsignedIntType;
  result.samples=main.samples;
  const counts=fmt=>Array.from(gl.getInternalformatParameter(gl.RENDERBUFFER,fmt,gl.SAMPLES)??[]);
  const depthSamples=counts(gl.DEPTH_COMPONENT24);
  result.supported=Math.max(0,...counts(gl.RGBA16F).filter(n=>n<=4 && depthSamples.includes(n)));
  result.bloomPasses=passes;
  size(640,360);
  output.setSize();
  chart.uniforms.mode.value=1;
  const center = data=>pixel(data,320,180);
  const transmission={back:center(frame(false))};
  for (const [key,opacity] of [['open',0],['partial',.5],['blocked',1]]) {
    chart.uniforms.cover.value=opacity;
    transmission[key]=center(frame(false,sun));
  }
  chart.uniforms.cover.value=0;
  // This solid slab has the same radiance as the clear background. Its only
  // difference is its depth and coverage, beyond the solar footprint.
  const slab = flat('void main(){gl_FragColor=vec4(.04,.07,.11,1.);}');
  slab.depthWrite=true;
  slab.depthTest=true;
  slab.vertexShader='uniform float edge; void main(){ gl_Position=vec4(mix(edge,1.,uv.x),position.y,.5,1.); }';
  slab.uniforms={edge:{value:.2}};
  const blocker = new T.Mesh(plane,slab);
  blocker.frustumCulled=false;
  scene.add(blocker);
  const depth=frame(false,sun);
  transmission.far=pixel(depth,160,180);
  transmission.near=pixel(depth,479,180);
  result.transmission=transmission;
  result.rayPasses=passes;
  chart.uniforms.mode.value=2;
  slab.uniforms.edge.value=8/320;
  const dark=frame(false), bright=frame(true);
  const lift=x=>Math.max(...pixel(bright,x,180).map((v,i)=>v-pixel(dark,x,180)[i]));
  result.halo={open:lift(309),covered:lift(330)};
  scene.remove(blocker);
  slab.dispose();

  // Real sky material, live weather and production post processing. Decode
  // the resolved HDR alpha separately as a diagnostic, without changing it.
  const domeMat=createPainterlySkyMaterial(clear);
  const dome=new T.SphereGeometry(500,48,24);
  screen.geometry=dome;
  screen.material=domeMat;
  const alpha=flat('uniform sampler2D t; void main(){gl_FragColor=vec4(texture2D(t,coord).aaa,1.);}',{t:{value:main.texture}});
  const view=new T.Scene();
  const inspect=new T.Mesh(plane,alpha);
  inspect.frustumCulled=false;
  view.add(inspect);
  function stats(rgb,a) {
    const n=rgb.length/4,mean=[0,0,0],hist=new Uint32Array(256);
    let white=0,black=0,min=255,max=0,partial=0;
    for(let i=0;i<rgb.length;i+=4) {
      for (let j=0;j<3;j++) mean[j]+=rgb[i+j];
      const y=Math.round(.2126*rgb[i]+.7152*rgb[i+1]+.0722*rgb[i+2]);
      hist[y]++;
      if(y>=254) white++;
      if(y<=1) black++;
      min=Math.min(min,a[i]); max=Math.max(max,a[i]);
      if(a[i]>8 && a[i]<247) partial++;
    }
    function percentile(p) {
      let count=0;
      for(let i=0;i<256;i++) if ((count+=hist[i])>=p*n) return i;
    }
    return {mean:mean.map(x=>x/n),p05:percentile(.05),p50:percentile(.50),p95:percentile(.95),
      white:white/n,black:black/n,alpha:{min,max,partial:partial/n}};
  }
  result.sky={};
  camera.lookAt(-.5,.44,-.82);
  for(const w of [...weather,'flash']) {
    const look=computeLook('light','start',w==='flash'?'storm':w);
    applyPainterlySkyLook(domeMat,look);
    domeMat.uniforms.uTime.value=14;
    domeMat.uniforms.uLightningFlash.value=Number(w==='flash');
    domeMat.uniforms.uStrike.value.copy(camera.getWorldDirection(new T.Vector3()));
    const rgb=frame(true,look.sunDir,look,Number(['rain','storm','flash'].includes(w)));
    render(view,camera);
    result.sky[w]=stats(rgb,read());
  }
  result.glError=gl.getError();
  result.contextLost=gl.isContextLost();
  output.dispose();
  for(const resource of [domeMat,dome,plane,chart,alpha,renderer]) resource.dispose();
  return result;
}
