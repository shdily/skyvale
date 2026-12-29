import * as THREE from 'three';
import { FABRIC } from './marketCraft';
import { worldUniforms } from './painterly/worldUniforms';

const divisions=18;
const vanes=[
  { drop:.417, length:1.97, half:.263, edges:[-1,-.89,-.79,0,.79,.89,1],
    colours:['#df581b','#ffd058','#fff2b6','#fff6cf','#ffbd35','#e9671d'] },
  { drop:.919, length:1.54, half:.085, edges:[-1,-.67,0,.67,1],
    colours:['#ffd964','#ef6817','#fa8422','#ffcd49'] },
] as const;
const stride=vanes.reduce((n,v)=>n+v.colours.length*2,0);
const vertices=(divisions+1)*stride;

/** The two silk strips share the district paint. Separate their moving
 * attributes from the timber so only this small buffer changes each frame. */
export class LandingRibbons {
  readonly mesh:THREE.Mesh;
  private readonly field=worldUniforms();
  private readonly positions=new THREE.BufferAttribute(new Float32Array(vertices*3),3)
    .setUsage(THREE.DynamicDrawUsage);
  private readonly normals=new THREE.BufferAttribute(new Int8Array(vertices*3),3,true)
    .setUsage(THREE.DynamicDrawUsage);
  private phase=NaN;
  private heading=0;
  private pressure=0;
  private elapsed=0;

  static *assemble(material:THREE.Material,pole:{x:number;z:number;y:number}) {
    const colour=new THREE.Color(),idx:number[]=[];
    const paint=new Uint8Array(4*vertices);
    let first=0;
    for(const v of vanes) {
      for(const hex of v.colours) {
        if(first%8===0)yield;
        colour.set(hex);
        for(let i=0;i<=divisions;i++) {
          const a=first+i*stride, b=a+stride;
          for(let k=a;k<a+2;k++){
            paint[k*4]=Math.round(255*colour.r);
            paint[k*4+1]=Math.round(255*colour.g);
            paint[k*4+2]=Math.round(255*colour.b);
            paint[k*4+3]=FABRIC;
          }
          if(i<divisions)idx.push(a,b,b+1,a,b+1,a+1);
        }
        first+=2;
      }
    }
    yield;
    return new LandingRibbons(material,pole,idx,paint);
  }

  private constructor(material:THREE.Material,private readonly pole:{x:number;z:number;y:number},
                      idx:number[],paint:Uint8Array) {
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',this.positions);
    g.setAttribute('normal',this.normals);
    g.setAttribute('pigment',new THREE.BufferAttribute(paint,4,true));
    g.setIndex(idx);
    // Keep the entire sweep in the reflected camera, even on a wind change.
    g.boundingSphere=new THREE.Sphere(new THREE.Vector3(pole.x,pole.y-.64,pole.z),2.61);
    g.boundingBox=g.boundingSphere.getBoundingBox(new THREE.Box3());
    this.mesh=new THREE.Mesh(g,material);
    this.mesh.name='镜湖·双尾晴风标';
    this.mesh.receiveShadow=true;
    this.mesh.matrixAutoUpdate=false;
    this.pose();
  }

  update(dt:number,feet:Pick<THREE.Vector3,'x'|'z'>) {
    this.elapsed+=dt;
    const dx=feet.x-this.pole.x,dz=feet.z-this.pole.z;
    const d2=dx*dx+dz*dz;
    if(d2>90*90 && this.elapsed<(d2>260*260 ? .25 : .05))return;
    this.elapsed=0;
    this.pose();
  }

  private pose() {
    const {uWind,uHighland,uSquall,uCloudDrift}=this.field;
    const wind=uWind.value, drift=uCloudDrift.value;
    const power=wind.z*uHighland.value;
    const pressure=power*(1+.16*wind.w+.15*uSquall.value);
    const angle=Math.atan2(wind.y,wind.x);
    const {x,y,z}=this.pole;
    // Same transported gust as meadowPlacement.windPhase(windField(site)).
    // Neither a heading change nor a paused frame restarts a wave.
    const phase=(x*.055-drift.x*.36)*.8660254+(z*.055-drift.y*.36)*.5;
    if(phase===this.phase && pressure===this.pressure && angle===this.heading)return;
    this.phase=phase;this.pressure=pressure;this.heading=angle;
    const lift=1.455*Math.exp(-2.72*pressure);
    const amplitude=Math.min(1,pressure);
    const position=this.positions.array,normal=this.normals.array;
    let first=0;
    for(const v of vanes) {
      let cx=x+.065*Math.cos(angle),cy=y-v.drop,cz=z+.065*Math.sin(angle);
      for(let i=0;i<=divisions;i++) {
        const t=i/divisions;
        const wave=6.46*phase+8.25*t+.51*(y-v.drop);
        const crest=Math.sin(wave)+.36*Math.sin(1.83*wave+.17);
        const yaw=angle+amplitude*t*(.29*crest+.11*Math.cos(wave*.64));
        const pitch=lift*(1-Math.exp(-6*t))+t*(.044+.18*amplitude*crest);
        const roll=t*(.17+.6*amplitude*Math.sin(wave+1.53));
        const dx=Math.cos(yaw),dz=Math.sin(yaw);
        const c=Math.cos(pitch),s=Math.sin(pitch),cr=Math.cos(roll),sr=Math.sin(roll);
        const tx=dx*c,ty=-s,tz=dz*c;
        const ux=dx*s*cr-dz*sr,uy=c*cr,uz=dz*s*cr+dx*sr;
        const nx=Math.round(127*(ty*uz-tz*uy)),ny=Math.round(127*(tz*ux-tx*uz)),nz=Math.round(127*(tx*uy-ty*ux));
        if(i){
          // Integrating unit tangents keeps the silk length in a squall.
          cx+=tx*v.length/divisions;cy+=ty*v.length/divisions;cz+=tz*v.length/divisions;
        }
        const fork=v.length*.093*THREE.MathUtils.smoothstep(t,.73,1);
        for(let j=0;j<v.colours.length;j++)for(let side=0;side<2;side++){
          const index=(first+i*stride+2*j+side)*3;
          const u=v.edges[j+side],w=u*v.half*(1-.106*t);
          const tip=fork*(1-Math.abs(u));
          position[index]=cx+ux*w-tx*tip;
          position[index+1]=cy+uy*w-ty*tip;
          position[index+2]=cz+uz*w-tz*tip;
          normal[index]=nx; normal[index+1]=ny; normal[index+2]=nz;
        }
      }
      first+=v.colours.length*2;
    }
    this.positions.needsUpdate=this.normals.needsUpdate=true;
  }
}
