import * as THREE from 'three';
import { lanternFaces, lanternPoints } from './marketLantern';
import { shadowed } from './painterly/paint';
import { painterlyAir } from './painterly/air';
import { WIND_FIELD } from './painterly/meadowPlacement';
import { courses, districtPaint, wardGlaze } from './royalSurface';
import { marketPaving } from './painterly/marketPaving';
import { royalPaving } from './painterly/royalPaving';
import { CITY_LEAF_PAINT } from './painterly/cityLeafPaint';

export const trim = '#f7be5e', ink = '#3d2931', oak = '#88402d', cream = '#fff3d2';
export const slate = '#3f5268', teal = '#167478', vermilion = '#c74244', lamp = '#ffd089';
export const STONE=1, TILE=2, WOOD=3, LAMP=4, WATER=5, FLAG=6, ROAD=7, FABRIC=8;
export const CANOPY=9, LEAF=10, SNOW_BOUGH=11;
export type Point = [number,number,number];

export function marketPaint(wardRibs=0){
  const varyings='varying vec3 vWorld,vTownNormal; varying vec4 vTownPaint;';
  return districtPaint(shadowed(painterlyAir(),{
    key:'market-pigments',
    side:THREE.DoubleSide,
    vertexPars:varyings+WIND_FIELD+'attribute vec4 pigment;',
    vertex: /* glsl */ `
      #include <begin_vertex>
      vTownPaint=pigment;
      float kind=floor(.5+255.*pigment.w);
      if(kind==6. || kind==10. || kind==13.) {
        // Only free tips carry FLAG. Anchored fabric and the crown's
        // opaque volume remain fixed. Both harmonics follow the same gust.
        vec3 site=(modelMatrix*vec4(position,1.)).xyz;
        float front=windPhase(windField(site.xz));
        float sway;
        if(kind==6.) {
          vTownPaint.w=8./255.;
          sway=.105+.049*sin(6.46*front+.51*site.y)+.018*sin(14.15*front+.398*site.y);
        } else if (kind==13.) {
          sway=.006+.016*sin(7.1*front+.93*site.y)+.002*sin(15.*front+2.2*site.x);
          // Preserve the rest coordinate of the painted lip without another
          // varying. 16 * |sway| <= .384, so rounding still selects 13.
          vTownPaint.w=(13.+16.*sway)/255.;
        } else {
          sway=.012+.009*sin(7.1*front);
        }
        vec2 downwind=uWind.xy*(sway*uWind.z*uHighland);
        // Transform a world-space offset back to local coordinates. The row
        // product uses the transpose of the inverse-transpose normal matrix.
        transformed+=(mat3(viewMatrix)*vec3(downwind.x,0.,downwind.y))*normalMatrix;
      }
      vWorld=(modelMatrix*vec4(transformed,1.)).xyz;
      vTownNormal=inverseTransformDirection(normalize(transformedNormal),viewMatrix);`,
    fragmentPars:varyings+'uniform float uNight;'+courses+marketPaving+royalPaving+CITY_LEAF_PAINT+`
#ifdef DISTRICT_BATCH
      uniform float uWardRibs;
#endif
`,
    fragment: /* glsl */ `
      vec3 n=normalize(vTownNormal)*(gl_FrontFacing?1.:-1.);
      vec3 p=vWorld;
      vec2 q=abs(n.y)>.79?p.xz:vec2(abs(n.x)>abs(n.z)?p.z:p.x,p.y);
      float kind=floor(vTownPaint.w*255.+.5);
      vec3 c=vTownPaint.rgb;
      float zoom=max(.0001,length(fwidth(q)));
      float townPitch=length(fwidth(p));
      float fine=1.-smoothstep(.06,.34,zoom);
      float wash=aNoise(q*2.1);
      float key=smoothstep(-.17,.74,dot(n,uSun))*sunReach();
      vec3 spec=vec3(0.);
      if(kind==1. || kind==7.) {
        bool road=kind==7.;
        bool extension=abs(p.y-39.12)<.027 && p.x<0.;
        if(n.y>.94&&(road||extension)) {
          vec2 plaza=p.xz-vec2(-290.,124.);
          c=marketPavedGround(c,plaza,zoom,wash,key,road,extension,spec,p);
          if(road) {
            float rr=length(plaza);
            if(rr<5.) {
              float a=atan(plaza.y,plaza.x+.0001);
              float petal=abs(sin(a*4.));
              float star=rr+.86*petal+.54*abs(sin(a*8.));
              c=mix(c,vec3(.065,.177,.21),.83*(1.-smoothstep(3.54,3.61,rr)));
              float d=min(abs(star-3.31),min(abs(rr-3.55),abs(rr-3.83)));
              c=mix(c,vec3(.94,.54,.16),1.-smoothstep(.032,.073+zoom,d));
            }
          }
        } else if(n.y>.94 && royalStreet(p)) {
          c=royalPavedGround(c,p,zoom,wash,key,spec);
        } else {
          vec2 stone=vec2(1.43,.58);
          vec2 unit=q/stone;
          unit.x+=mod(floor(unit.y),2.)*.5+.077*aHash(vec2(floor(unit.y),6.));
          float seed=aHash(floor(unit));
          vec2 f=fract(unit), seam=min(f,1.-f)*stone;
          float joint=min(seam.x,seam.y);
          float gap=(1.-smoothstep(.005,.026+.5*zoom,joint))*fine;
          c*=.80+.31*seed+.12*wash-.42*gap;
          c+=.059*smoothstep(.035,.021+max(.032,zoom),joint)*(1.-smoothstep(.064,.091+zoom,joint))*fine;
        }
      } else if(kind==2.) {
        ${wardGlaze}
        {
          // Both the cosine and the squared edge are even.
          vec2 tile=vec2(dot(p.xz,normalize(vec2(n.z,-n.x)+vec2(.00001)))*1.8,p.y*3.);
          tile.x+=.5*mod(floor(tile.y),2.);
          vec2 f=fract(tile);
          float edge=f.x-.5, lip=abs(f.y-.105+.27*edge*edge);
          c*=.73+.3*aHash(floor(tile))+.18*wash+fine*(.12*cos(edge*6.28)-.29*(1.-smoothstep(.03,.11,lip)));
        }
        c=mix(c,vec3(.84,.91,.96),.74*uFrost*smoothstep(.48,.86,n.y));
      } else if(kind==3.) {
        c*=.90+.17*wash+.076*fine*sin(39.*q.y+q.x*3.+wash*3.);
      } else if(kind==4.) {
        spec=c*(.46+.71*uNight);
      } else if(kind==5.) {
        float ripple=aNoise(4.8*q+uNow*vec2(-.33,.22));
        spec=vec3(.06,.33,.37)*(.4+.65*ripple)+vec3(.54,.86,.87)*smoothstep(.74,.91,ripple);
      } else if(kind==14.) {
        c=springBark(c,p,n,townPitch);
        spec=c*stormLight(p,n);
      } else if(kind==15.) {
        c=springRind(c,p,n,townPitch);
        vec3 eye=normalize(cameraPosition-p);
        float sheen=max(0.,dot(reflect(-uSun,n),eye));
        spec=c*(.113+stormLight(p,n))
          +vec3(.63,.38,.096)*pow(sheen,16.)*key*cloudSun();
      } else if(kind>=9.) {
        // Keep the projected sphere normal, including on the two-sided
        // silhouette blades. Snow rests on the upper half of a bough.
        n=normalize(vTownNormal);
        float top=smoothstep(-.67,.83,n.y+.33*(wash-.5));
        float evergreen=step(max(c.r,c.b)*1.045,c.g);
        vec3 teal=vec3(.012,.156,.178);
        vec3 lime=vec3(.58,.801,.116);
        vec3 lift=mix(c*vec3(.69,.76,.92),c*vec3(1.22,1.14,1.07),top);
        c=mix(lift,mix(mix(teal,c,top),lime,.35*top*top),evergreen);
        if(kind==10.||kind==13.)c*=vec3(1.21,1.13,1.);
        if(kind==12.||kind==13.) {
          vec3 rest=p;
          if(kind==13.)rest.xz-=uWind.xy*((255.*vTownPaint.w-13.)*(uWind.z*uHighland/16.));
          c=cityLeafPaint(c,rest,n,top,townPitch);
        }
        float frost=max(uFrost,float(kind==11.));
        c=mix(c,vec3(.761,.904,.997),frost*smoothstep(.32,.66,top)*.93);
        key=smoothstep(-.36,.74,dot(n,uSun))*sunReach();
        float back=max(dot(normalize(p-cameraPosition),uSun),0.);
        spec=c*(stormLight(p,n)+.29*back*back*back*cloudSun()*vec3(1.,.74,.23));
      } else if(kind>=6.) {
        c*=.90+.17*wash+.052*fine*cos(q.x*41.);
      } else c*=.91+.16*wash;
      c*=.81+.19*smoothstep(39.05,40.2,p.y);
      // Warm light reflected by the pale cobbles reaches vertical surfaces
      // even when the shop faces away from the sun. Keep the lanes in shade.
      float bounce=(1.-key)*(1.-uNight)*(1.-.64*uSquall)
        *(.23+.77*smoothstep(.1,.85,1.-n.y));
      vec3 col=lit(c,key,.67+.30*n.y)+c*vec3(.242,.176,.104)*bounce+spec;
      gl_FragColor=vec4(air(col,p),1.);`,
  }),wardRibs);
}

// Bake once into indexed neighbourhood batches. The normal and pigment
// attributes occupy seven bytes per vertex together, including surface ID.
const block=new THREE.BoxGeometry();
const gem=new THREE.IcosahedronGeometry(1,0);
// Share the corners of soft shapes. A fruit needs 12 positions instead
// of the 60 separate face vertices of a flat-cut jewel.
const plum=(()=>{
  const result=new THREE.BufferGeometry(),source=gem.attributes.position;
  const points:number[]=[],index:number[]=[],seen=new Map<string,number>();
  for(let i=0;i<source.count;i++){
    const x=source.getX(i),y=source.getY(i),z=source.getZ(i),key=x+','+y+','+z;
    let id=seen.get(key);
    if(id===undefined) {
      id=points.length/3; seen.set(key,id); points.push(x,y,z);
    }
    index.push(id);
  }
  const position=new THREE.Float32BufferAttribute(points,3);
  result.setAttribute('position',position);
  result.setAttribute('normal',position);
  result.setIndex(index);
  return result;
})();
const prism=new THREE.CylinderGeometry(1,1,1,8);
const spire=new THREE.ConeGeometry(1,1,8);
const bell=new THREE.CylinderGeometry(.68,1,1,8);
const rim=new THREE.TorusGeometry(1,.074,4,16);

// The market shader samples world coordinates. On an octagonal cap the
// pigment and normal are constant; the eight per-UV centres can disappear.
// Keep the complete wall (including its UV seam) and a separate hard rim.
const caps=new WeakMap<THREE.BufferGeometry,THREE.BufferGeometry>();
function shopProfile(source:THREE.CylinderGeometry) {
  const found=caps.get(source);
  if(found)return found;
  const g=source.clone(),{position,normal}=source.attributes;
  const index=source.index!.array,wall=source.groups[0];
  const points:number[]=[],normals:number[]=[],ids=Array.from(index.subarray(0,wall.count));
  const add=(v:number)=>{
    points.push(position.getX(v),position.getY(v),position.getZ(v));
    normals.push(normal.getX(v),normal.getY(v),normal.getZ(v));
  };
  for(let i=0;i<18;i++)add(i);
  g.clearGroups();
  g.addGroup(0,ids.length,0);
  for(const cap of source.groups.slice(1)){
    const top=cap.materialIndex===1,base=points.length/3;
    for(let i=0;i<8;i++)add(index[cap.start+i*3+(top?0:1)]);
    const face=(a:number,b:number,c:number)=>ids.push(base+a,base+(top?b:c),base+(top?c:b));
    g.addGroup(ids.length,18,cap.materialIndex);
    for(let i=0;i<8;i+=2)face(i,i+1,(i+2)%8);
    face(0,2,4);
    face(0,4,6);
  }
  g.deleteAttribute('uv');
  g.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
  g.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));
  g.setIndex(ids);
  caps.set(source,g);
  return g;
}

const hue=new THREE.Color(), up=new THREE.Vector3(0,1,0);
const p=new THREE.Vector3(),n=new THREE.Vector3(),m=new THREE.Matrix4(),mn=new THREE.Matrix3();
const angle=new THREE.Euler(),quat=new THREE.Quaternion();
export class Craft {
  private points=new Float32Array(3*512);
  private normals=new Int8Array(3*512);
  private colors=new Uint8Array(4*512);
  private indices=new Uint32Array(1024);
  private count=0;
  private cursor=0;
  private shopCaps=false;
  constructor(readonly compact:boolean) {}

  /** Only static market architecture opts in. Other districts and planting
   * templates keep their own vertex layouts, as do animated water surfaces. */
  useShopCaps() { this.shopCaps=true;return this; }

  private profile(source:THREE.CylinderGeometry,k:number) {
    return this.shopCaps && (k<WATER || k===FABRIC) ? shopProfile(source) : source;
  }

  // Reserve once per authored shape. Reusing typed scratch arrays keeps town
  // streaming off the GC hot path, particularly on mobile Safari.
  private reserve(vertices:number,indices:number,color?:string) {
    if (color !== undefined) hue.set(color);
    if((this.count+vertices)*3>this.points.length) {
      const n=Math.max(this.count+vertices,this.points.length*2/3);
      const points=new Float32Array(n*3),normals=new Int8Array(n*3),colors=new Uint8Array(n*4);
      points.set(this.points); normals.set(this.normals); colors.set(this.colors);
      this.points=points; this.normals=normals; this.colors=colors;
    }
    if(this.cursor+indices>this.indices.length) {
      const next=new Uint32Array(Math.max(this.cursor+indices,this.indices.length*2));
      next.set(this.indices); this.indices=next;
    }
  }
  private vertex(kind:number) {
    const i=3*this.count,j=4*this.count++;
    this.points[i]=p.x; this.points[i+1]=p.y; this.points[i+2]=p.z;
    this.normals[i]=Math.round(127*n.x);
    this.normals[i+1]=Math.round(127*n.y);
    this.normals[i+2]=Math.round(127*n.z);
    this.colors[j]=Math.round(255*hue.r);
    this.colors[j+1]=Math.round(255*hue.g);
    this.colors[j+2]=Math.round(255*hue.b);
    this.colors[j+3]=kind;
  }
  private shape(g:THREE.BufferGeometry,c:string,k:number,x:number,y:number,z:number,w:number,h:number,d:number,
                rz=0,ry=0,rx=0,rotation?:THREE.Quaternion){
    if(rotation)m.makeRotationFromQuaternion(rotation);
    else m.makeRotationFromEuler(angle.set(rx,ry,rz,'YXZ'));
    m.scale(p.set(w,h,d)).setPosition(x,y,z);
    mn.getNormalMatrix(m);
    const base=this.count,{position,normal}=g.attributes;
    this.reserve(position.count,g.index?.count ?? position.count,c);
    for(let i=0;i<position.count;i++){
      p.fromBufferAttribute(position,i).applyMatrix4(m);
      n.fromBufferAttribute(normal,i).applyNormalMatrix(mn);
      this.vertex(k);
    }
    if(g.index)for(const id of g.index.array)this.indices[this.cursor++]=base+id;
    else for(let i=0;i<position.count;i++)this.indices[this.cursor++]=base+i;
  }
  /** The mould shares the original anchor and uniform scale. Its scalloped
   * body is concave, so it must never act as a cylindrical shell occluder. */
  marketLantern(x:number,y:number,z:number,scale:number) {
    const data=lanternPoints, base=this.count, unit=scale/10000;
    this.reserve(data.length/10,lanternFaces.length);
    for(let t=0;t<data.length;t+=10) {
      const i=3*this.count, j=4*this.count++;
      this.points[i]=x+unit*data[t];
      this.points[i+1]=y+unit*data[t+1];
      this.points[i+2]=z+unit*data[t+2];
      for(let k=0;k<3;k++)this.normals[i+k]=data[t+3+k];
      for(let k=0;k<4;k++)this.colors[j+k]=data[t+6+k];
    }
    for(const index of lanternFaces)this.indices[this.cursor++]=base+index;
  }
  /** Bake a shared, smooth planting template into the existing urban batch.
   * No extra material, vertex channel or draw call is required. */
  plant(g:THREE.BufferGeometry,c:string,k:number,x:number,y:number,z:number,
      w:number,h:number,d:number,ry=0,rotation?:THREE.Quaternion) {
    this.shape(g,c,k,x,y,z,w,h,d,0,ry,0,rotation);
  }
  box(c:string,x:number,y:number,z:number,w:number,h:number,d:number,k=0,rz=0,ry=0,rx=0){
    this.shape(block,c,k,x,y,z,w,h,d,rz,ry,rx);
  }
  column(c:string,x:number,y:number,z:number,r:number,h:number,k=0,rx=0,ry=Math.PI/8){
    this.shape(this.profile(prism,k),c,k,x,y,z,r,h,r,0,ry,rx);
  }
  cone(c:string,x:number,y:number,z:number,r:number,h:number,k=0){
    this.shape(this.profile(spire,k),c,k,x,y,z,r,h,r,0,Math.PI/8);
  }
  taper(c:string,x:number,y:number,z:number,r:number,h:number,k=0){
    this.shape(this.profile(bell,k),c,k,x,y,z,r,h,r,0,Math.PI/8);
  }
  jewel(c:string,x:number,y:number,z:number,r:number,h=r,d=r,k=0){
    this.shape(gem,c,k,x,y,z,r,h,d);
  }
  puff(c:string,x:number,y:number,z:number,r:number,h=r,d=r,k=0,rz=0,ry=0,rx=0) {
    this.shape(plum,c,k,x,y,z,r,h,d,rz,ry,rx);
  }
  ring(c:string,x:number,y:number,z:number,r:number,ry=0,rx=0,k=0){
    this.shape(rim,c,k,x,y,z,r,r,r,0,ry,rx);
  }
  beam(c:string,a:Point,b:Point,w:number,k=WOOD){
    n.set(b[0]-a[0],b[1]-a[1],b[2]-a[2]);
    const length=n.length();
    quat.setFromUnitVectors(up,n.normalize());
    this.shape(block,c,k,(a[0]+b[0])*.5,(a[1]+b[1])*.5,(a[2]+b[2])*.5,w,length+w*.24,w,0,0,0,quat);
  }
  panel(c:string,k:number,a:Point,b:Point,d:Point,e?:Point){
    const base=this.count;
    this.reserve(e?4:3,e?6:3,c);
    n.set(b[0]-a[0],b[1]-a[1],b[2]-a[2]).cross(p.set(d[0]-a[0],d[1]-a[1],d[2]-a[2])).normalize();
    p.fromArray(a);this.vertex(k);
    p.fromArray(b);this.vertex(k);
    p.fromArray(d);this.vertex(k);
    this.indices[this.cursor++]=base;
    this.indices[this.cursor++]=base+1;
    this.indices[this.cursor++]=base+2;
    if(e) {
      p.fromArray(e);this.vertex(k);
      this.indices[this.cursor++]=base;
      this.indices[this.cursor++]=base+2;
      this.indices[this.cursor++]=base+3;
    }
  }
  pennant(c:string,a:Point,b:Point,d:Point){
    this.panel(c,FABRIC,a,b,d);
    this.colors[this.count*4-1]=FLAG;
  }
  /** Frontier batches can exceed 39,000 vertices for a single orchard.
   * Copy and measure them in bounded ranges. No geometry becomes owned
   * before the last step, and synchronous district/worker bakes are unchanged. */
  *finishSteps(): Generator<void,THREE.BufferGeometry> {
    const count=this.count, cursor=this.cursor;
    const points=new Float32Array(count*3), normals=new Int8Array(count*3);
    const colors=new Uint8Array(count*4);
    const index=count<65535?new Uint16Array(cursor):new Uint32Array(cursor);
    const box=new THREE.Box3(), sphere=new THREE.Sphere(), p=new THREE.Vector3();
    for(let i=0;i<count;i+=384) {
      yield;
      const end=Math.min(count,i+384);
      points.set(this.points.subarray(i*3,end*3),i*3);
      normals.set(this.normals.subarray(i*3,end*3),i*3);
      colors.set(this.colors.subarray(i*4,end*4),i*4);
      for(let k=i*3;k<end*3;k+=3)box.expandByPoint(p.fromArray(points,k));
    }
    for(let i=0;i<cursor;i+=8192) {
      yield;
      index.set(this.indices.subarray(i,Math.min(cursor,i+8192)),i);
    }
    // Compute the same sphere as BufferGeometry.computeBoundingSphere()
    // using the rounded attribute values and their axis-aligned midpoint.
    box.getCenter(sphere.center);
    let distance=0;
    for(let i=0;i<points.length;i+=3) {
      if(i%1152===0)yield;
      distance=Math.max(distance,sphere.center.distanceToSquared(p.fromArray(points,i)));
    }
    sphere.radius=Math.sqrt(distance);
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.BufferAttribute(points,3));
    g.setAttribute('normal',new THREE.BufferAttribute(normals,3,true));
    g.setAttribute('pigment',new THREE.BufferAttribute(colors,4,true));
    g.setIndex(new THREE.BufferAttribute(index,1));
    g.boundingSphere=sphere;
    return g;
  }

  finish(){
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.BufferAttribute(this.points.slice(0,this.count*3),3));
    g.setAttribute('normal',new THREE.BufferAttribute(this.normals.slice(0,this.count*3),3,true));
    g.setAttribute('pigment',new THREE.BufferAttribute(this.colors.slice(0,this.count*4),4,true));
    const idx=this.indices.subarray(0,this.cursor);
    g.setIndex(new THREE.BufferAttribute(this.count<65535?new Uint16Array(idx):idx.slice(),1));
    g.computeBoundingSphere();
    return g;
  }
}
