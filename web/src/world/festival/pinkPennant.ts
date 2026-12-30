import * as THREE from 'three';
import { Craft, type Point } from '../render/marketCraft';

// The staff, brass phoenix, two silk tails, piping, and inlaid star all
// share one small indexed surface. Only the free part of the silk bends.
function pennant() {
  const c=new Craft(true);
  const gold='#ffc95c',light='#fff1ae',blue='#38d2e4',wine='#852644';
  c.column(wine,0,.63,0,.021,2.72);
  c.column(gold,0,.63,0,.014,2.79);
  for(const y of [-.683,-.118,.111,1.146,1.975]) c.column(gold,0,y,0,.034,.058);
  c.jewel(gold,0,2.059,0,.069,.118,.064);
  c.jewel(blue,0,2.069,.037,.037,.063,.032);
  for(const s of [-1,1]) {
    c.panel(light,0,[0,2.016,0],[s*.126,2.127,0],[s*.067,2.033,0]);
    c.panel(gold,0,[0,2.016,0],[s*.067,2.033,0],[s*.109,2.014,0]);
  }
  const strip=(u:number,v:number):Point=>{
    // A double swallowtail, with a narrow V cut towards the shaft.
    const length=.54+.34*Math.abs(2*v-1);
    return [.017+u*length,1.556+(.392-.065*u)*(2*v-1)-.059*u*u,0];
  };
  const bands=[0,.043,.074,.14,.235,.32,.5,.68,.765,.86,.926,.957,1];
  const inks=[gold,wine,blue,'#0755a6',gold,'#df1749','#ed3565',gold,'#2669ac',blue,wine,light];
  for(let j=0;j<inks.length;j++)for(let i=0;i<9;i++){
    const u=i/9,v=(i+1)/9,a=bands[j],b=bands[j+1];
    c.panel(i===8 || !i?gold:inks[j],0,strip(u,a),strip(v,a),strip(v,b),strip(u,b));
  }
  // Both sides carry a gilded four-ray rosette.
  for(const z of [.004,-.004]){
    const centre:Point=[.28,1.55,z];
    const corner=(i:number):Point=>{
      const a=i*Math.PI/4, r=i%2?.038:.112;
      return [centre[0]+r*Math.sin(a),centre[1]+r*Math.cos(a),z];
    };
    for(let j=0;j<8;j++)c.panel(j%2 ? light:gold,0,centre,corner(j),corner(j+1));
  }
  const g=c.finish(), ink=g.attributes.pigment;
  const colors=new Uint8Array(ink.count*3);
  for(let i=0;i<ink.count;i++)for(let j=0;j<3;j++)colors[3*i+j]=ink.array[4*i+j];
  g.deleteAttribute('normal');
  g.deleteAttribute('pigment');
  g.setAttribute('color',new THREE.BufferAttribute(colors,3,true));
  (g.attributes.position as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
  return g;
}

export class WelcomeSilks {
  readonly mesh=new THREE.InstancedMesh(pennant(),new THREE.MeshBasicMaterial({
    vertexColors:true,side:THREE.DoubleSide,
  }),4);
  private readonly rest=this.mesh.geometry.attributes.position.array.slice();
  private readonly transform=new THREE.Matrix4();
  private readonly tilt=new THREE.Matrix4();
  private readonly point=new THREE.Vector3();
  private count=0;
  constructor(){
    this.mesh.name='凤尾天青 · 双面金绣';
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.boundingSphere=new THREE.Sphere(new THREE.Vector3(0,1.7,76),14);
    this.mesh.raycast=()=>{};
  }
  hold(arm:THREE.Bone,grip:THREE.Vector3,right:boolean,yaw:number,sway:number) {
    this.point.copy(grip).applyMatrix4(arm.matrixWorld);
    this.transform.makeRotationY((right?Math.PI:0)+yaw);
    this.transform.multiply(this.tilt.makeRotationZ(sway));
    this.transform.setPosition(this.point);
    this.mesh.setMatrixAt(this.count++,this.transform);
  }
  finish(time:number,change:boolean) {
    const m=this.mesh;
    m.count=this.count;
    m.visible=this.count>0;
    this.count=0;
    if(!m.visible)return;
    m.instanceMatrix.needsUpdate=true;
    if(!change)return;
    const p=m.geometry.attributes.position;
    for(let i=0;i<p.count;i++){
      const x=this.rest[3*i],y=this.rest[3*i+1];
      if(x<.04 || y>1.975 || y<1.113) continue;
      const u=x-.017;
      p.setY(i,y+.035*u*Math.sin(3.4*time-5*u));
      p.setZ(i,this.rest[3*i+2]+.16*u*Math.sin(5*time-7*u+1.8*y));
    }
    p.needsUpdate=true;
  }
  dispose(){
    this.mesh.dispose();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
