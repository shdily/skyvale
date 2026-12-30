import * as THREE from 'three';
import { patchPainterlyAir } from '../render/painterly/globalAir';
import { PinkGuide } from './pinkGuide';
import { painterlyAir } from '../render/painterly/air';
import { createRosePalace, setPalaceDaylight } from '../render/rosePalace';
import { PinkPalaceVisibility } from './pinkPalaceVisibility';
import { assemblePinkMarket } from './pinkMarket';
import { PinkBuskers } from './pinkBuskers';
import { PinkCrowd } from './pinkCrowd';
import { PinkSky } from './pinkSky';
import { PinkPlaza } from './pinkPlaza';
import { PinkPrince } from './pinkPrince';
import { PinkFireworks, fireHeight, fireRise, type FireworkKind } from './pinkFireworks';
import { BALL, MOON, THRONE, sites, type Show } from './pinkRules';
import { PinkPoise } from './pinkPoise';
import { PinkPortrait } from './pinkPortrait';
import { PinkWarmup } from './pinkWarmup';
import { PinkSight } from './pinkSight';
import { PinkBeds } from './pinkBeds';
import { createPinkGarlands } from './pinkGarlands';
import { createPinkBallroom } from './pinkBallroom';
import { createPinkGallery } from './pinkGallery';
import { createPinkThrone, THRONE_CHAIR_X, THRONE_CHAIR_Z } from './pinkThrone';
import { PinkMosaic } from './pinkMosaic';
import { PinkVoyage } from './pinkVoyage';
import { PinkZodiac } from './pinkZodiac';
import { pinkTravel } from './pinkTravel';
import { pinkHallTravel } from './pinkHallTravel';
import { PinkCoiffure } from './pinkCoiffure';
import { PinkGown } from './pinkGown';
import { PinkMagic } from './pinkMagic';
import { PinkGifts } from './pinkGifts';
import { PinkWelcome } from './pinkWelcome';
import { PinkParade } from './pinkParade';
import { createPinkBower } from './pinkBower';
import { PinkPost } from './pinkPost';
import { PinkCanal } from './pinkCanal';
import type { WorldRefs } from '../WorldPage';
import type { AdventureAudio } from '../adventureAudio';

interface Court {
  gown:PinkGown;
  coiffure:PinkCoiffure;
  magic:PinkMagic;
  gifts:PinkGifts;
  welcome:PinkWelcome;
  parade:PinkParade;
  bower:THREE.Group;
  post:PinkPost;
  canal:PinkCanal;
  beds:PinkBeds;
  vines:THREE.Group;
  walls:THREE.Group;
  stair:THREE.Group;
  throne:THREE.Group;
  drapes:THREE.Group;
  mosaic:PinkMosaic;
  voyage:PinkVoyage;
  zodiac:PinkZodiac;
}

const smooth=(t:number)=>THREE.MathUtils.smoothstep(t,0,1);
const BALL_Z=-25;
const THRONE_PHOTO_Z=4.2;
const overture:FireworkKind[]=['rose','star','peony','heart','saturn','butterfly','cascade','bunny','willow','crown','rainbow','promise'];
const nextPaint=()=>new Promise<void>(done=>requestAnimationFrame(()=>done()));

function yieldInput(){
  const browser=globalThis as typeof globalThis & {scheduler?:{yield?:()=>Promise<void>}};
  return browser.scheduler?.yield?.()??new Promise<void>(done=>setTimeout(done,0));
}

function releaseStructure(root:THREE.Group) {
  const geometries=new Set<THREE.BufferGeometry>(),materials=new Set<THREE.Material>();
  root.traverse(m=>{
    if(!(m instanceof THREE.Mesh))return;
    if(m instanceof THREE.InstancedMesh)m.dispose();
    geometries.add(m.geometry);
    if(Array.isArray(m.material))m.material.forEach(a=>materials.add(a));
    else materials.add(m.material);
  });
  geometries.forEach(g=>g.dispose());
  materials.forEach(m=>m.dispose());
  root.removeFromParent();
}

// A separate room shares the live traveller, companion, camera and render target.
// There is no world coordinate, chart site or persisted indoor checkpoint.
export class PinkStage {
  readonly group=new THREE.Group();
  readonly haze=new THREE.Color('#f9dfe5');
  private readonly dayHaze=new THREE.Color(0xf9dfe5);
  private readonly sun=new THREE.Color(0xfff0de);
  private readonly petal=new THREE.Color(0xffbabe);
  private sunlight=1;
  private tinted=false;
  private nightRemaining=0;
  private day=true;
  get daytime(){return this.day;}
  set daytime(v:boolean){this.day=v;this.nightRemaining=0;}
  readonly key=new THREE.DirectionalLight(0xffdeb3,1.78);
  private readonly fill=new THREE.HemisphereLight(0xcbd7ff,0xbc7189,1.08);
  private readonly rim=new THREE.DirectionalLight(0x98b9ff,1.06);
  private readonly bounce=new THREE.DirectionalLight(0xffa885,.53);
  private readonly gaze=new THREE.Vector3();
  readonly sight=new PinkSight();
  private readonly poise=new PinkPoise();
  readonly portrait:PinkPortrait;
  private readonly warmup=new PinkWarmup(this.key);
  gift=-1;
  stars=0;
  wishesPaired=false;
  private readonly garden=new THREE.Group();
  private readonly ballroom=new THREE.Group();
  private readonly pivot=new THREE.Vector3();
  private readonly up=new THREE.Vector3(0,1,0);
  private focusing=false;
  private partnerSpot='';
  private turn=0;
  get hall(){return this.ballroom.visible;}
  private readonly guide=new PinkGuide();
  private readonly gloveDepth=new THREE.MeshDepthMaterial({
    depthPacking:THREE.RGBADepthPacking,side:THREE.DoubleSide,
  });
  private readonly sky:PinkSky;
  private readonly plaza:PinkPlaza;
  private readonly crowd:PinkCrowd;
  private readonly buskers:PinkBuskers;
  private readonly prince:PinkPrince;
  private readonly fire:PinkFireworks;
  private readonly palace:THREE.Group;
  private readonly market:THREE.Group;
  private readonly palaceVisibility:PinkPalaceVisibility;
  private readonly marker:THREE.Group;
  private readonly before=new THREE.Vector3();
  private readonly facing=new THREE.Quaternion();
  private readonly target=new THREE.Vector3();
  private originalFov=0;
  private active=false;
  private disposed=false;
  private age=0;
  private beatPhase=0;
  private automatic=false;
  private salvos:{delay:number;kind:FireworkKind;x:number;z:number}[]=[];
  private echoes:{delay:number;kind:FireworkKind}[]=[];

  private constructor(private readonly world:WorldRefs,private readonly audio:AdventureAudio,
    palace:THREE.Group,market:THREE.Group,plaza:PinkPlaza,crowd:PinkCrowd,buskers:PinkBuskers,sky:PinkSky,
    private readonly court:Court) {
    this.group.name='silk-lantern-court';
    this.palace=palace;this.market=market;this.plaza=plaza;this.crowd=crowd;
    this.buskers=buskers;this.sky=sky;
    palace.scale.set(1.25,1.13,1);
    this.palaceVisibility=new PinkPalaceVisibility(palace);
    // Cool moon rim, warm lantern bounce and a separate key for the faces.
    this.key.position.set(-65,145.6,88.4);
    this.key.castShadow=true;
    const shadow=this.key.shadow;
    shadow.mapSize.setScalar(Math.min(world.lowCapacity?2048:4096,world.manager.renderer.capabilities.maxTextureSize));
    Object.assign(shadow.camera,{left:-87,right:87,bottom:-87,top:87,near:15,far:320});
    shadow.camera.updateProjectionMatrix();
    shadow.bias=-.0006;
    shadow.normalBias=.05;
    this.rim.position.set(28,22,-48);
    this.bounce.position.set(28,12,21);
    market.traverse(item=>{if(item instanceof THREE.Mesh)item.castShadow=true;});
    this.prince=new PinkPrince(world.adventurer,world.lowCapacity);
    this.fire=new PinkFireworks(world.lowCapacity);
    this.marker=makeMarker();
    this.portrait=new PinkPortrait(world);
    this.garden.name='lantern-bazaar';
    this.ballroom.name='constellation-hall';
    this.ballroom.visible=false;
    this.garden.add(court.welcome.group,court.parade.group,court.bower,court.canal.group,
      court.post.group,court.beds.court,court.vines,court.voyage.group,this.guide.group,sky.group,plaza.group,
      market,palace,crowd.group,buskers.group,this.fire.group);
    this.ballroom.add(court.walls,court.stair,court.throne,court.drapes,court.mosaic.group,
      court.zodiac.group,court.beds.hall);
    this.group.add(this.key,this.key.target,this.fill,this.rim,this.rim.target,
      court.gown.group,court.coiffure.group,court.magic.group,court.gifts.group,this.bounce,this.bounce.target,
      this.garden,this.ballroom,this.prince.group,this.marker,this.portrait.contacts);
  }

  // Yield between independent packets so that the invitation remains cancellable.
  static async build(world:WorldRefs,audio:AdventureAudio,progress:(n:number)=>boolean) {
    const cleanup:(()=>void)[]=[];
    const compact=world.lowCapacity;
    // Stream the larger static VBOs while the next district is being
    // built. VertexWarmup shares the renderer's frame budget, deduplicates
    // shared geometries and cancels a pending transfer on geometry disposal.
    const uploader=world.postProcessor;
    function stageVertices(value:unknown) {
      if(!uploader)return;
      const root=value&&typeof value==='object'&&'group' in value?value.group:value;
      if(!(root instanceof THREE.Object3D))return;
      root.traverse(node=>{
        if(!(node instanceof THREE.Mesh)||node instanceof THREE.SkinnedMesh)return;
        const geo=node.geometry;
        if(geo.attributes.position?.count>=2048)void uploader.stageVertices(geo);
      });
    }
    async function part<T>(n:number,make:()=>T,dispose:(v:T)=>void) {
      await nextPaint();
      if(!progress(n))throw new DOMException('Cancelled','AbortError');
      const v=make();
      cleanup.push(()=>dispose(v));
      stageVertices(v);
      return v;
    }
    async function ensemble<T extends THREE.Group|{dispose:()=>void}>(
      from:number,to:number,steps:Generator<void,T>){
      let i=from;
      try{
        await nextPaint();
        for(;;){
          if(!progress(i))throw new DOMException('Cancelled','AbortError');
          const deadline=performance.now()+(compact?6:9);
          do{
            const part=steps.next();
            if(part.done){
              const item=part.value;
              cleanup.push(()=>item instanceof THREE.Group?releaseStructure(item):item.dispose());
              stageVertices(item);
              return part.value;
            }
          }while(performance.now()<deadline);
          i=Math.min(to,i+1);
          await yieldInput();
        }
      }finally{steps.return(undefined!);}
    }
    try {
      const palace=await part(8,createRosePalace,releaseStructure);
      const plaza=await ensemble(10,18,PinkPlaza.assemble(compact));
      const market=await ensemble(19,27,assemblePinkMarket());
      const sky=await part(29,()=>new PinkSky(compact),v=>v.dispose());
      const crowd=await ensemble(32,40,PinkCrowd.assemble(compact));
      const acts=await ensemble(41,46,PinkBuskers.assemble(compact));
      const welcome=await ensemble(47,52,PinkWelcome.assemble(compact));
      const parade=await part(53,()=>new PinkParade(),v=>v.dispose());
      const bower=await part(56,createPinkBower,releaseStructure);
      const post=await ensemble(57,60,PinkPost.assemble(compact));
      const canal=await part(61,()=>new PinkCanal(compact),v=>v.dispose());
      const voyage=await part(62,()=>new PinkVoyage(compact),v=>v.dispose());
      const beds=await ensemble(63,65,PinkBeds.assemble(compact));
      const vines=await part(66,()=>createPinkGarlands(compact,false),releaseStructure);
      const walls=await part(67,createPinkBallroom,releaseStructure);
      const stair=await part(68,()=>createPinkGallery(compact),releaseStructure);
      const throne=await part(69,()=>createPinkThrone(compact),releaseStructure);
      const drapes=await part(70,()=>createPinkGarlands(compact,true),releaseStructure);
      const mosaic=await ensemble(71,73,PinkMosaic.assemble(compact));
      const zodiac=await part(74,()=>new PinkZodiac(compact),v=>v.dispose());
      const gifts=await part(75,()=>new PinkGifts(world.adventurer,compact),v=>v.dispose());
      const gown=await part(77,()=>new PinkGown(world.adventurer,compact),v=>v.dispose());
      const coiffure=await ensemble(78,79,PinkCoiffure.assemble(compact));
      const magic=await part(80,()=>new PinkMagic(compact),v=>v.dispose());
      await nextPaint();
      if(!progress(81))throw new DOMException('Cancelled','AbortError');
      return new PinkStage(world,audio,palace,market,plaza,crowd,acts,sky,
        {welcome,parade,bower,post,canal,gifts,gown,coiffure,magic,beds,vines,walls,stair,throne,drapes,mosaic,voyage,zodiac});
    }catch(err) {
      for(const dispose of cleanup.reverse())dispose();
      throw err;
    }
  }

  async prepare(progress:(n:number)=>boolean) {
    const {manager,adventurer,postProcessor:post}=this.world;
    patchPainterlyAir(this.group,true);
    if(!post)return;
    // Let ANGLE link while the invitation can still be cancelled. Looking
    // up a single uniform before the batch completes can block for seconds.
    type Pipeline={isReady():boolean;getUniforms():unknown};
    const {renderer}=manager;
    const programs=()=>renderer.info.programs as unknown as Pipeline[];
    const before=new Set(programs());
    const parallel=renderer.extensions.has('KHR_parallel_shader_compile');
    const validate=(n:number)=>{
      if(!progress(n))throw new DOMException('Cancelled','AbortError');
    };
    const lights=[this.key,this.fill,this.rim,this.bounce];
    const haze=new THREE.FogExp2(this.haze,.0027);
    const c=this.court;
    const parts=[this.sky.group,this.plaza.group,this.palace,this.market,this.buskers.group,this.crowd.group,
      c.welcome.group,c.parade.group,c.bower,c.canal.group,c.post.group,c.gifts.group,c.gown.group,c.coiffure.group,c.magic.group,
      c.walls,c.stair,c.throne,c.drapes,c.beds.court,c.beds.hall,c.vines,c.mosaic.group,c.voyage.group,c.zodiac.group,
      this.guide.group,this.marker,this.fire.group,this.prince.group,this.portrait.contacts,adventurer.group];
    // The articulated gloves introduce a new morph layout during the very
    // first shadow pass. PCF's r170 depth program uses the same lights but no fog.
    const hand=new THREE.Mesh(this.prince.gloveGeometry,this.gloveDepth);
    const {probes,dispose}=this.warmup.depthOwners();
    // r170 submits shadows *before* setupLights(). The first shadow frame
    // therefore uses the light counts of the previous outdoor scene.
    const outside:THREE.Light[]=[];
    manager.scene.traverseVisible(o=>{
      if(o instanceof THREE.Light && manager.camera.layers.test(o.layers))outside.push(o);
    });
    try{
      post.prepareRoots([...lights,hand,...probes],null);
      await nextPaint();
      validate(82);
      post.prepareRoots([...outside,hand,...probes],null);
    }finally{dispose();}
    await nextPaint();
    let lastBatch=performance.now(),count=programs().length;
    for(let i=0;i<parts.length;i++){
      validate(82+Math.floor(i*10/parts.length));
      const root=parts[i];
      post.prepareRoots([...lights,root],haze);
      // compile() also changes the current program on live materials in r170.
      // Keep using the already-linked field variant until we actually enter.
      // Otherwise the next outdoor contact-shadow draw forces a blocking link.
      if(root===adventurer.group)post.prepareRoots([...outside,root],manager.scene.fog);
      if(programs().length-count>=3||performance.now()-lastBatch>=3){
        await nextPaint();
        count=programs().length;
        lastBatch=performance.now();
      }
    }
    const linked=programs().filter(p=>!before.has(p));
    if(parallel && linked.length){
      const pending=new Set(linked);
      while(pending.size){
        const live=programs();
        for(const p of pending)if(!live.includes(p)||p.isReady())pending.delete(p);
        validate(92+Math.floor(6*(linked.length-pending.size)/linked.length));
        if(pending.size)await nextPaint();
      }
    }
    let last=performance.now();
    for(const p of linked){
      if(programs().includes(p))p.getUniforms();
      if(performance.now()-last>5){
        await nextPaint();
        validate(98);
        last=performance.now();
      }
    }
    validate(98);
    await this.warmup.draw(renderer,this.group,lights,haze,[this.palace,this.market,c.bower],validate);
    validate(100);
  }

  activate() {
    const {manager}=this.world;
    manager.scene.add(this.group);
    manager.scene.background=this.haze;
    manager.setExpFog(this.haze,.0027);
    this.originalFov=manager.camera.fov;
    this.active=true;
    this.daylight(0,true);
    if(!this.warmup.switchRoom(false))manager.renderer.shadowMap.needsUpdate=true;
  }

  private daylight(dt:number,reduced:boolean){
    const aim=this.daytime&&this.nightRemaining<=0?1:0;
    const next=reduced?aim:THREE.MathUtils.clamp(aim,this.sunlight-dt/.96,this.sunlight+dt/.96);
    if(next===this.sunlight&&this.tinted)return;
    this.sunlight=next;
    this.tinted=true;
    const a=smooth(next);
    this.haze.setHex(0x52447b).lerp(this.dayHaze,a);
    this.key.color.setHex(0xffdeb3).lerp(this.sun,a);
    this.key.intensity=1.78+.57*a;
    this.rim.intensity=1.06-.36*a;
    this.bounce.intensity=.53-.078*a;
    this.fill.groundColor.setHex(0xbc7189).lerp(this.petal,a);
    const fog=this.world.manager.scene.fog;
    if(fog instanceof THREE.FogExp2){
      fog.color.copy(this.haze);
      fog.density=.0027-.00162*a;
    }
    const air=painterlyAir();
    air.setInterior(this.key,this.haze);
    air.uniforms.uNight.value=.66*(1-a);
    air.uniforms.uClearDay.value=.68*a;
    // The valley's atmospheric falloff whitens almost half the palace at
    // the gate (150m). Use the courtyard's clear air for the patched stone
    // and silk as well as Three's unpatched materials.
    air.uniforms.uAirK.value=.00354-.0024*a;
    this.world.postProcessor?.setCourtDay(this.hall ? .6 : a);
    this.sky.setDaylight(a);
    this.plaza.setDaylight(a);
    this.fire.setDaylight(a);
    setPalaceDaylight(this.palace,a);
  }
  midnight(){
    if(!this.hall){
      this.nightRemaining=17;
      this.finale();
    }
  }

  get beat(){return this.buskers.beat;}

  celebrate() {
    this.buskers.cheer();
    this.crowd.celebrate();
    this.audio.firework('applause');
  }

  finale() {
    this.celebrate();
    this.sky.release();
    this.automatic=true;
    this.salvos.length=0;
    for(let i=0;i<overture.length;i++) {
      this.salvos.push({kind:overture[i],delay:.86*i,x:[-11,10,0,6,-7][i%5],z:14+3*(i%3)});
    }
  }

  leaveFireDesk(){
    this.daytime=true;
    this.salvos.length=0;
  }

  shoot(kind:FireworkKind,triple:boolean) {
    // Keep the player's pattern legible. Take over the automatic overture
    // on the first successful launch, without cutting off flowers in flight.
    if(!this.automatic&&this.salvos.length)return false;
    if(!this.launch(kind,triple?-11:0,13))return false;
    this.automatic=false;
    this.salvos.length=0;
    if(triple) {
      this.salvos.push({kind,delay:.42,x:11,z:14},{kind,delay:.86,x:0,z:18});
    }
    this.crowd.celebrate();
    return true;
  }
  private launch(kind:FireworkKind,x:number,z:number) {
    if(this.world.manager.camera.aspect<.85){
      z=x===0?21:28;
      x=x/11*3.5;
    }
    // Send the high shells further down the vista. The full bloom and
    // the couple both stay in the view without lurching the camera.
    const rise=Math.max(0,fireHeight[kind]-29);
    z+=rise*.99;
    x*=1+rise*.012;
    if(!this.fire.launch(kind,x,0,z))return false;
    this.echoes.push({kind,delay:fireRise(kind)});
    this.audio.firework('launch');
    return true;
  }

  river(kind:number){this.court.canal.float(kind);this.court.voyage.wish(kind);}
  send(kind:number){this.court.post.send(kind);}

  // Both rooms have been built and linked by the time the player takes
  // control. Keep the same character, lighting, pet and framebuffer.
  changeHall(enter:boolean) {
    this.restoreCamera();
    const c=this.world.cruise;
    if(enter)c.enterSanctuaryMode(pinkHallTravel,0,36.5,0);
    else c.enterSanctuaryMode(pinkTravel,1.73,-24,Math.PI);
    c.setCameraView(enter?-.09:.13,enter?8.8:8);
    this.daytime=true;
    this.garden.visible=!enter;
    this.ballroom.visible=enter;
    this.tinted=false;
    this.daylight(0,true);
    this.salvos.length=this.echoes.length=0;
    this.fire.clear();
    this.fill.intensity=enter?1.32:.927;
    if(!this.warmup.switchRoom(enter))this.world.manager.renderer.shadowMap.needsUpdate=true;
  }

  // Character yaw is independent of the follow camera during a duet. The
  // travelling controller stays on the dance floor with its input locked.
  prepareActor(feet:THREE.Vector3,yaw:number,show:Show,t:number,reduced:boolean) {
    let gaze:THREE.Vector3|undefined;
    if(show==='waltz'){
      this.turn=(reduced?0:smooth((t-1.35)/5.35))*Math.PI*2;
      feet.set(.44,.01,0).applyAxisAngle(this.up,this.turn);
      feet.z+=BALL_Z;
      yaw=this.turn;
    }else if(show==='crown')gaze=this.gaze.set(0,2.14,-21.2);
    else if(show==='sky')gaze=this.gaze.set(0,24,20);
    else if(show==='view'){
      if(this.sight.view===MOON)gaze=this.gaze.set(40,1.87,28.28);
      if(this.sight.view===THRONE)gaze=this.gaze.set(0,1.8,THRONE_PHOTO_Z+7);
    }
    if(gaze||this.focusing)this.world.adventurer.lookAt(gaze);
    this.focusing=!!gaze;
    return yaw;
  }

  releasePortrait(){this.court.gown.releasePortrait();}

  private princePose(spot:string,x:number,y:number,z:number,a:number){
    if(spot===this.partnerSpot && spot!=='dance')return;
    this.partnerSpot=spot;
    const p=this.prince.group;
    p.position.set(0,0,21.2).applyAxisAngle(this.up,a);
    p.position.x+=x;p.position.y+=y;p.position.z+=z;
    p.rotation.y=a;
    p.updateWorldMatrix(true,false);
  }

  private pose(dt:number,feet:THREE.Vector3,reduced:boolean,show:Show,t:number,crowned:boolean) {
    const {gown,gifts,magic}=this.court;
    const phase=show==='crown'?Math.min(1,t/6):-1;
    let seated=false;
    if(show==='waltz'){
      this.pivot.set(-.44,.01,0).applyAxisAngle(this.up,this.turn);
      this.princePose('dance',this.pivot.x,.01,this.pivot.z+BALL_Z,this.turn);
    }else if(this.hall){
      if(show==='view'&&this.sight.view===THRONE)this.princePose('throne',-.40,.01,THRONE_PHOTO_Z,0);
      else{
        seated=true;
        this.princePose('throne-seat',THRONE_CHAIR_X,0,THRONE_CHAIR_Z,0);
      }
    }else if(show==='view'&&this.sight.view===MOON&&crowned)
      this.princePose('moon',46,0,27.85,-Math.PI/2);
    else this.princePose('rose',0,0,-21.2,0);
    this.poise.update(dt,reduced,this.world.adventurer.group,show,t,
      show==='view'&&(this.sight.view===MOON||this.sight.view===THRONE));
    const couple=show==='view'&&crowned&&(this.hall?this.sight.view===THRONE:this.sight.view===MOON);
    gown.update(dt,reduced,crowned||phase>=.75,show==='waltz'?t:-1,couple?t:-1,this.gift>=0);
    gifts.update(dt,(show==='none'||show==='view')&&!gown.passingGift?this.gift:-1,reduced);
    magic.update(dt,feet,phase,reduced);
    this.prince.update(dt,reduced,phase,crowned,show==='sky',
      gown.portraitHand(this.target),gown.portraitLink,seated);
    if(show==='waltz')this.prince.dance(dt,t,reduced,gown.danceHand(this.target));
    this.court.coiffure.update(dt,reduced,this.world.adventurer.group,this.prince.anchor,crowned||phase>=.75);
    this.portrait.update(this.prince.anchor,this.hall,crowned||phase>=.75,seated);
  }

  update(dt:number,feet:THREE.Vector3,reduced:boolean,show:Show,t:number,goal:number,crowned:boolean) {
    this.age+=dt;
    this.court.beds.update(dt,reduced,this.hall);
    if(this.hall) {
      const dancing=show==='waltz';
      this.court.mosaic.update(dt,reduced,dancing||(this.stars&4)!==0);
      this.court.zodiac.update(dt,reduced,this.stars,dancing,show==='view'&&this.sight.view===THRONE);
    }else{
      this.nightRemaining=Math.max(0,this.nightRemaining-dt);
      this.daylight(dt,reduced);
      this.court.voyage.update(dt,reduced,this.wishesPaired);
      this.sky.update(dt,feet,reduced);
      this.plaza.update(dt,reduced);
      this.buskers.update(dt,feet,reduced);
      if(this.beat<this.beatPhase && (Math.hypot(feet.x-10,feet.z-19)<6 ||
        Math.hypot(feet.x+10,feet.z-11)<5))this.audio.firework('drum');
      this.beatPhase=this.beat;
      const {welcome,parade,post,canal}=this.court;
      welcome.update(dt,feet,reduced);
      parade.update(dt,reduced);
      post.update(dt,reduced);
      canal.update(dt,reduced);
      for(let i=this.salvos.length-1;i>=0;i--){
        const shot=this.salvos[i];
        if((shot.delay-=dt)>0)continue;
        // Reserve one immediate launch slot during the opening show.
        // A queued three-shot burst waits for a slot instead of losing a star.
        if(this.automatic){
          if(this.fire.available>1)this.launch(shot.kind,shot.x,shot.z);
        }else if(!this.launch(shot.kind,shot.x,shot.z))continue;
        this.salvos.splice(i,1);
      }
      for(let i=this.echoes.length-1;i>=0;i--){
        const echo=this.echoes[i];
        if((echo.delay-=dt)>0)continue;
        this.echoes.splice(i,1);
        this.audio.firework(echo.kind==='willow'?'willow':'bloom');
      }

      this.fire.update(dt,reduced);
      this.fill.intensity=1.08-.153*this.sunlight+this.fire.lightPulse*(.57-.3*this.sunlight);
      this.guide.update(dt,feet,show==='none'?goal:-1,reduced);
    }
    this.pose(dt,feet,reduced,show,t,crowned);
    this.marker.visible=show==='none' && goal>=0 &&
      Math.hypot(feet.x-sites[goal].x,feet.z-sites[goal].z)>6.7;
    if(this.marker.visible) {
      const p=sites[goal];
      this.marker.position.set(p.x,(this.hall&&goal>BALL+1?8.12:3.62)+(reduced?0:.13*Math.sin(this.age*2.7)),p.z);
      this.marker.rotation.y=reduced?.45:this.age*.95;
    }
    this.frame(show,t,reduced,feet);
    if(!this.hall){
      const {camera,renderer}=this.world.manager;
      this.crowd.update(dt,feet,reduced,camera);
      if(renderer.shadowMap.needsUpdate || renderer.shadowMap.autoUpdate)this.palaceVisibility.restore();
      else this.palaceVisibility.update(camera);
    }
  }

  // Restore the controller's pose before it integrates. A scripted camera must
  // never feed back into follow smoothing or the next shot.
  restoreCamera() {
    this.court.gown.restoreDance();
    this.poise.restore();
    if(!this.framed)return;
    const c=this.world.manager.camera;
    c.position.copy(this.before);
    c.quaternion.copy(this.facing);
    this.fov(this.originalFov);
    this.framed=false;
  }
  private framed=false;
  private fov(value:number) {
    const camera=this.world.manager.camera;
    if(Math.abs(camera.fov-value)>.001){
      camera.fov=value;
      camera.updateProjectionMatrix();
    }
  }
  private frame(show:Show,t:number,reduced:boolean,feet:THREE.Vector3) {
    if(show==='none')return;
    const camera=this.world.manager.camera;
    this.originalFov=camera.fov;
    this.before.copy(camera.position);
    this.facing.copy(camera.quaternion);
    this.framed=true;
    const portrait=Math.max(1,.84/camera.aspect);
    if(show==='arrival'){
      const blend=reduced?0:smooth((t-1.36)/2.64);
      camera.position.set(6.6,7.8,115);
      camera.lookAt(this.target.set(0,23.8,0));
      camera.position.lerp(this.before,blend);
      camera.quaternion.slerp(this.facing,blend);
      this.fov(THREE.MathUtils.lerp(59,this.originalFov,blend));
    }else if(show==='crown'){
      const orbit=reduced?.5:smooth(t/6);
      const a=.27-.46*orbit,d=4.32*portrait;
      camera.position.set(Math.cos(a)*d,2.03+.16*orbit,-20.52+Math.sin(a)*d);
      camera.lookAt(this.target.set(0,1.64,-20.52));
      this.fov(54);
    }else if(show==='view'){
      this.fov(this.sight.frame(camera,feet,reduced?0:smooth(t/7),this.stars));
    }else if(show==='waltz'){
      const angle=reduced?.1:this.turn*.19-.37;
      const radius=(reduced?5.9:5.72+.61*Math.sin(t*Math.PI/8))*portrait;
      camera.position.set(Math.sin(angle)*radius,2.04+(reduced?0:Math.sin(t*Math.PI/8)*.94),
        BALL_Z+Math.cos(angle)*radius);
      camera.lookAt(this.target.set(0,1.67,BALL_Z));
      this.fov(47);
    }else{
      const drift=reduced?0:smooth(t/6);
      const tall=camera.aspect<.85;
      camera.position.set(tall?0:-2.4+.38*drift,tall?1.93:1.3,tall?-29.4:-27.4);
      camera.lookAt(this.target.set(0,tall?15.7:17.35,tall?19:15));
      this.fov(tall?66:62);
    }
  }

  dispose() {
    if(this.disposed)return;
    this.disposed=true;
    this.restoreCamera();
    if(this.active) {
      this.group.removeFromParent();
      this.world.postProcessor?.setCourtDay(0);
      painterlyAir().setInterior(null);
      this.world.manager.scene.background=null;
      this.world.manager.renderer.shadowMap.needsUpdate=true;
    }
    if(this.active)this.world.adventurer.lookAt();
    this.court.coiffure.dispose();
    this.poise.dispose();
    this.portrait.dispose();
    this.prince.dispose();
    const {magic,gifts,gown,post,canal,welcome,parade,bower}=this.court;
    magic.dispose();
    gifts.dispose();
    gown.dispose();
    post.dispose();
    canal.dispose();
    welcome.dispose();
    parade.dispose();
    releaseStructure(bower);
    const {beds,walls,stair,throne,drapes,vines,mosaic,voyage,zodiac}=this.court;
    for(const structure of [walls,stair,throne,drapes,vines])releaseStructure(structure);
    beds.dispose();
    mosaic.dispose();
    voyage.dispose();
    zodiac.dispose();
    this.buskers.dispose();
    this.crowd.dispose();
    this.plaza.dispose();
    this.fire.dispose();
    this.gloveDepth.dispose();
    this.warmup.dispose();
    this.guide.dispose();
    this.sky.dispose();
    this.palaceVisibility.dispose();
    releaseStructure(this.palace);
    releaseStructure(this.market);
    releaseStructure(this.marker);
    this.group.clear();
  }
}

function makeMarker() {
  const root=new THREE.Group();
  const gold=new THREE.MeshBasicMaterial({color:0xffee8e});
  const rose=new THREE.MeshBasicMaterial({color:0xff6893});
  const loop=new THREE.Mesh(new THREE.TorusGeometry(.42,.034,6,32),gold);
  const pearl=new THREE.Mesh(new THREE.OctahedronGeometry(.24),rose);
  pearl.scale.y=1.47;
  const arrow=new THREE.Mesh(new THREE.ConeGeometry(.2,.28,6),gold);
  arrow.rotation.z=Math.PI;
  arrow.position.y=-.68;
  root.add(loop,pearl,arrow);
  return root;
}
