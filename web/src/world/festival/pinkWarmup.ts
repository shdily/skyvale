import * as THREE from 'three';

type Renderer=THREE.WebGLRenderer;
type Mesh=THREE.Mesh | THREE.Points | THREE.Line;
const yieldFrame=()=>new Promise<void>(done=>requestAnimationFrame(()=>done()));

// A link-complete program may still stall on the driver's first draw. Walk
// actual layouts in short batches on the HDR format, without touching the
// canvas, cloning the player's rig or rendering the outdoor scene a second time.
export class PinkWarmup {
  private indoor?:THREE.DirectionalLightShadow;
  private outdoor?:THREE.DirectionalLightShadow;
  private readonly views:THREE.MeshDepthMaterial[]=[];

  constructor(private readonly key:THREE.DirectionalLight){}

  depthOwners() {
    const geometry=new THREE.BufferGeometry();
    const probes:THREE.Mesh[]=[];
    for(const side of [THREE.BackSide,THREE.DoubleSide]){
      const material=new THREE.MeshDepthMaterial({side,depthPacking:THREE.RGBADepthPacking});
      this.views.push(material);
      probes.push(new THREE.Mesh(geometry,material),new THREE.InstancedMesh(geometry,material,1));
    }
    return {probes,dispose(){
      for(const m of probes)if(m instanceof THREE.InstancedMesh)m.dispose();
      geometry.dispose();
    }};
  }

  switchRoom(hall:boolean){
    const shadow=hall?this.indoor:this.outdoor;
    if(shadow)this.key.shadow=shadow;
    return Boolean(shadow?.map);
  }

  async draw(renderer:Renderer,group:THREE.Group,lights:THREE.Light[],fog:THREE.FogExp2,
    architecture:THREE.Group[],validate:(value:number)=>void) {
    const gl=renderer.getContext() as WebGL2RenderingContext;
    if(gl.isContextLost()||renderer.xr.isPresenting)return;
    const scratch=new THREE.WebGLRenderTarget(12,12,{
      type:THREE.HalfFloatType,generateMipmaps:false,
      minFilter:THREE.LinearFilter,magFilter:THREE.LinearFilter,
    });
    const room=new THREE.Scene();
    room.matrixWorldAutoUpdate=false;
    room.fog=fog;
    const eye=new THREE.PerspectiveCamera(59,1,.2,500);
    eye.position.set(6.6,7.8,115);
    eye.lookAt(0,23.8,0);
    eye.updateMatrixWorld();
    group.updateMatrixWorld(true);
    const visible:Mesh[]=[], firstSkin:THREE.SkinnedMesh[]=[];
    const seen=new Set<THREE.Material>();
    group.traverse(o=>{
      if(!(o instanceof THREE.Mesh||o instanceof THREE.Points||o instanceof THREE.Line))return;
      // The first submission of each skinned layout can finish a driver
      // pipeline even after parallel linking reports ready. Keep the gown,
      // gauze and hair from all doing that in one frame. All subsequent
      // draws still use the real meshes and original material settings.
      if(o instanceof THREE.SkinnedMesh&&!Array.isArray(o.material)&&!seen.has(o.material)){
        seen.add(o.material);
        firstSkin.push(o);
      }else visible.push(o);
    });
    visible.unshift(...firstSkin);
    // For the initial depth pass, cull the distant architecture from the
    // colour draw only. The shadow camera has its own frustum. The colour
    // variants are exercised in the small batches below.
    const depthEye=eye.clone();
    depthEye.far=.45;
    depthEye.updateProjectionMatrix();
    const render=(shadow:boolean)=>{
      const old=renderer.getRenderTarget(),face=renderer.getActiveCubeFace(),mip=renderer.getActiveMipmapLevel();
      const map=renderer.shadowMap,dirty=map.needsUpdate,auto=map.autoUpdate;
      try{
        map.autoUpdate=false;
        map.needsUpdate=shadow;
        renderer.setRenderTarget(scratch);
        renderer.render(room,shadow?depthEye:eye);
      }finally{
        map.needsUpdate=dirty;
        map.autoUpdate=auto;
        renderer.setRenderTarget(old,face,mip);
      }
    };
    try{
      room.children.push(...lights);
      if(renderer.shadowMap.enabled){
        // Static masonry is the sole caster for the courtyard map. Live
        // actors use contact shadows, so no frozen silhouettes follow them
        // into the palace. The walled hall takes only a clear depth tile.
        const outer=this.outdoor=this.key.shadow;
        const inner=this.indoor=outer.clone();
        inner.mapSize.set(16,16);
        inner.map=null!;
        this.key.shadow=inner;
        render(true);
        inner.autoUpdate=false;
        this.key.shadow=outer;
        room.children.push(...architecture);
        render(true);
        outer.autoUpdate=false;
        room.children.length=lights.length;
        await yieldFrame();
        validate(98);
      }
      let index=0;
      while(index<visible.length){
        const quota=index<firstSkin.length?1:24;
        const end=performance.now()+3,limit=Math.min(visible.length,index+quota);
        do{
          const start=index;
          const hidden:Mesh[]=[],culled:Mesh[]=[];
          try{
            for(;index<Math.min(start+8,limit);index++){
              const mesh=visible[index];
              if(mesh.frustumCulled){mesh.frustumCulled=false;culled.push(mesh);}
              if(!mesh.visible){mesh.visible=true;hidden.push(mesh);}
              room.children.push(mesh);
            }
            render(false);
          }finally{
            for(const m of culled)m.frustumCulled=true;
            for(const m of hidden)m.visible=false;
            room.children.length=lights.length;
          }
        }while(index<limit&&performance.now()<end);
        await yieldFrame();
        validate(99);
      }
      // Do not block the UI with finish() or a synchronous readback.
      if(!gl.fenceSync||gl.isContextLost())return;
      const fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);
      if(!fence)return;
      try{
        gl.flush();
        const deadline=performance.now()+1800;
        while(!gl.isContextLost()&&performance.now()<deadline &&
          gl.clientWaitSync(fence,0,0)===gl.TIMEOUT_EXPIRED){
          await yieldFrame();
          validate(99);
        }
      }finally{if(!gl.isContextLost())gl.deleteSync(fence);}
    }finally{
      if(this.outdoor)this.key.shadow=this.outdoor;
      room.children.length=0;
      scratch.dispose();
    }
  }

  dispose(){
    for(const owner of this.views)owner.dispose();
    if(this.indoor)this.indoor.dispose();
    (this.outdoor??this.key.shadow).dispose();
  }
}
