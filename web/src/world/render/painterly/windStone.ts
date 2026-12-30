import * as THREE from 'three';
import { painterlyAir } from './air';
import { CLOTH_WIND } from './meadowPlacement';
import { shadowed } from './paint';
import { courses, districtPaint, palaceGlaze } from '../royalSurface';
import { marketPaving } from './marketPaving';
import { royalPaving } from './royalPaving';

// Kiln stone, mosaic, hammered brass, glazed roof, wind-cut shale,
// taut sailcloth and coloured glass share one batch. UV length is in metres.
const attributes = `
  varying vec3 vCourt, vFacet, vGlaze;
  varying vec2 vBand;
  flat varying float vFinish;
`;
export function windStone() {
  return districtPaint(shadowed(painterlyAir(), {
    key:'windward-cloister-v2',
    vertexPars: attributes+CLOTH_WIND+'attribute vec3 tint; attribute float aBrush;',
    vertex:`
      #include <begin_vertex>
      if(aBrush>7.5 && aBrush<8.5){
        vec3 site=(modelMatrix*vec4(position,1.)).xyz;
        float front=windPhase(windField(site.xz));
        float drive=smoothstep(0.,.86,uWind.z*uHighland);
        float fold=3.7*site.y-8.31*front;
        vec2 bend=uv.y*uv.y*vec2(.46+.23*sin(fold),.31*cos(.89*fold));
        transformed+=clothOffset(bend*drive);
      }else if(aBrush>8.5){
        transformed.x+=uv.y*.039*sin(uNow*2.+position.z+position.y);
      }
      vCourt=(modelMatrix*vec4(transformed,1.)).xyz;
      vFacet=mat3(modelMatrix)*normal;
      vBand=uv; vGlaze=tint; vFinish=aBrush;
    `,
    fragmentPars:attributes+courses+marketPaving+royalPaving+`
      float vein(float coordinate,float width) {
        float footprint=max(.0001,fwidth(coordinate));
        return (1.-smoothstep(max(0.,width-.4*footprint),width+.52*footprint,abs(coordinate)))*
               min(1.,(2.*width+.006)/footprint);
      }
      float repeatBand(float t) {return abs(fract(t+.5)-.5);}
    `,
    fragment:`
      vec3 stoneN=normalize(vFacet);
      vec3 viewRay=normalize(cameraPosition-vCourt);
      vec3 pigment=vGlaze;
      vec2 st=vBand;
      float rough=aNoise(vCourt.xz*.68+vCourt.y*vec2(.47,.89));
      float grain=aNoise(st*vec2(2.8,14.)+rough*.38);
      float edge=1.-clamp(dot(stoneN,viewRay),0.,1.);
      float sheen=0.;
      vec3 pavingSpec=vec3(0.);
      float daylight=smoothstep(-.12,.62,dot(stoneN,uSun))*sunReach();
      if(vFinish<.5){
        float bed=st.y/.68;
        float crossJoint=st.x/1.37+.5*mod(floor(bed),2.);
        float joint=max(vein(repeatBand(bed),.022),vein(repeatBand(crossJoint),.012));
        float glaze=vein(repeatBand(bed-.055),.024);
        pigment*=.93+.12*rough+.09*(grain-.5)-.39*joint+.105*glaze;
      }else if(vFinish<1.5){
        if(stoneN.y>.94&&royalCourt(vCourt)){
          float pixel=max(.0001,length(fwidth(vCourt.xz)));
          pigment=royalPavedGround(pigment,vCourt,pixel,rough,daylight,pavingSpec);
        }else{
          vec2 tile=mat2(.7071,-.7071,.7071,.7071)*vCourt.xz*.72;
          float seam=max(vein(repeatBand(tile.x),.012),vein(repeatBand(tile.y),.012));
          float inset=max(vein(repeatBand(tile.x-.047),.012),vein(repeatBand(tile.y-.047),.012));
          pigment*=.85+.08*rough+.11*grain+.048*mod(dot(floor(tile),vec2(1.)),2.)-.41*seam+.11*inset;
        }
      }else if(vFinish<2.5){
        sheen=.11*edge*edge+.49*pow(clamp(dot(reflect(-viewRay,stoneN),uSun),0.,1.),26.);
        // Hammered metal catches a thin strip of sky along the parapet.
        pigment*=.91+.13*grain;
        sheen+=.21*smoothstep(.55,.82,edge)*(.57+.43*rough);
#ifdef DISTRICT_BATCH
        // The two real metal bevels have different pigments and normals.
        // A narrow reflected sky band leaves the bronze seat in shadow.
        if(vGlaze.r>vGlaze.g*1.28 && vGlaze.g>vGlaze.b*1.5) {
          float band=reflect(-viewRay,stoneN).y;
          float sky=smoothstep(.02,.44,band)*(1.-smoothstep(.53,.94,band));
          pigment*=.78+.31*sky+.14*daylight;
          sheen+=.19*sky;
        }
#endif
      }else if(vFinish<3.5){
        ${palaceGlaze}
        float row=st.y/.46;
        float flute=st.x/.44+.5*floor(row);
        float lap=repeatBand(row-.095*cos(flute*6.28318));
        pigment*=.76+.19*grain+.18*rough+.16*fract(row)-
                 .45*max(vein(lap,.042),vein(repeatBand(flute),.025));
        sheen=.07*edge*edge;
#endif
      }else if(vFinish<4.5){
        float strata=vCourt.y*.44+vCourt.x*.093+vCourt.z*.047+rough*.34;
        float chips=aNoise(vCourt.xz*2.+vCourt.y*.5);
        pigment*=.71+.20*rough+.16*chips+.16*smoothstep(.25,.57,fract(strata))
                -.31*vein(repeatBand(strata),.042);
      }else if(vFinish<5.5){
        pigment*=.85+.14*grain+.07*cos(st.y*12.)-.25*vein(repeatBand(st.x*.9),.033);
      }else if(vFinish>8.5){
        float shaft=vein(st.x-.5,.047);
        pigment*=.87+.23*st.y+.11*shaft+.13*grain;
        sheen=.06*edge*edge;
      }else if(vFinish>7.5){
        float hem=vein(min(st.x,1.-st.x)-.065,.024);
        float emblem=vein(abs(st.x-.5)+abs(st.y-.48)*2.6-.294,.03);
        // A winged lozenge on the two faces of the wind pennant.
        vec2 wing=vec2(abs(st.x-.5),st.y);
        float quill=vein(wing.x,.012)*smoothstep(.14,.37,wing.y)*(1.-smoothstep(.69,.78,wing.y));
        float feather=vein(abs(wing.y-.48)-.15-.32*wing.x,.019);
        feather*=1.-smoothstep(.19,.36,wing.x);
        pigment=mix(pigment,vec3(.97,.57,.13),max(max(hem,emblem),max(quill,feather)));
        pigment+=vec3(.73,.59,.32)*(1.-smoothstep(.082,.117,wing.x+2.6*abs(wing.y-.48)));
        pigment*=.91+.12*grain+.12*sin(17.*st.x+st.y*4.);
        sheen=.038;
      }else{
        sheen=.1+.25*edge;
      }
      vec3 skyFill=mix(vec3(.24,.18,.27),cloudSky(),.38+.34*stoneN.y);
      vec3 light=skyFill+cloudSun()*daylight+stormLight(vCourt,stoneN);
      vec3 ceramic=pigment*light+sheen*mix(pigment,vec3(1.,.87,.60),.35)+pavingSpec;
      if(vFinish>5.5 && vFinish<6.5) {
        float pane=vein(repeatBand(st.y*2.6),.023);
        float cloud=smoothstep(.31,.75,rough+.28*stoneN.y);
        ceramic+=pigment*(.26+.51*cloud)*(1.-.42*pane);
        ceramic+=vec3(.15,.31,.33)*edge*edge;
      }
      gl_FragColor=vec4(air(ceramic,vCourt),1.);
    `,
  }));
}

type Point = readonly [number,number,number];
export type Profile = readonly [number,number];
const TAU=Math.PI*2;
const tint=new THREE.Color();
const edgeA=new THREE.Vector3(),edgeB=new THREE.Vector3();

// One lazy 48 KiB page holds 256 complete quads. Each attribute occupies a
// contiguous range, so mesh() copies it directly into an exact-sized buffer.
const pageSize=1024;
const normalAt=3*pageSize, tintAt=6*pageSize, uvAt=9*pageSize, brushAt=11*pageSize;

/** Indexed faces preserve the hard turn at every fitted slab, roof rib and facet. */
export class CourtBuilder {
  private readonly pages:Float32Array[]=[];
  private readonly palette=new Map<string,THREE.Color>();
  private vertices=0;
  private space=THREE.ColorManagement.workingColorSpace;
  private managed=THREE.ColorManagement.enabled;

  quad(a:Point,b:Point,c:Point,d:Point,color:string,finish:number,u=0,v=0,w=1,h=1) {
    // The largest palace batch has 37 colours. Only cache literal dyes
    // on this builder, and never reuse them across colour space changes.
    if(this.space!==THREE.ColorManagement.workingColorSpace || this.managed!==THREE.ColorManagement.enabled){
      this.palette.clear();
      this.space=THREE.ColorManagement.workingColorSpace;
      this.managed=THREE.ColorManagement.enabled;
    }
    const cached=this.palette.get(color);
    if(cached) tint.copy(cached);
    else {
      tint.set(color);
      if(this.palette.size<48 && /^#[0-9a-f]{6}$/i.test(color)) this.palette.set(color,tint.clone());
    }
    const start=this.vertices%pageSize;
    if(start===0) this.pages.push(new Float32Array(pageSize*12));
    const data=this.pages[this.pages.length-1];
    // Preserve double precision through the cross product, including
    // vertices separated by less than one float at large world positions.
    edgeA.set(b[0]-a[0],b[1]-a[1],b[2]-a[2]);
    edgeB.set(d[0]-a[0],d[1]-a[1],d[2]-a[2]);
    edgeA.cross(edgeB).normalize();
    for(let i=0;i<4;i++){
      const p=i===0?a:i===1?b:i===2?c:d;
      const j=start+i,k=j*3;
      data[k]=p[0]; data[k+1]=p[1]; data[k+2]=p[2];
      data[normalAt+k]=edgeA.x; data[normalAt+k+1]=edgeA.y; data[normalAt+k+2]=edgeA.z;
      data[tintAt+k]=tint.r; data[tintAt+k+1]=tint.g; data[tintAt+k+2]=tint.b;
      data[uvAt+j*2]=i===0||i===3?u:u+w;
      data[uvAt+j*2+1]=i<2?v:v+h;
      data[brushAt+j]=finish;
    }
    this.vertices+=4;
  }

  // An upward profile faces out. Moving inwards along the profile caps a ledge.
  lathe(x:number,y:number,z:number,profile:readonly Profile[],color:string,finish=0,
        count=16,phase=0,rough=0) {
    const step=TAU/count;
    const point=(i:number,p:Profile):Point=>{
      const a=phase+step*i;
      const r=Math.max(.001,p[0])*(rough===0 ? 1 :
        1+rough*(.58*Math.cos(7*a+.7)+.28*Math.sin(11*a-.52)+.14*Math.sin(3*a+p[1]*.8)));
      return [x+Math.sin(a)*r,y+p[1],z+Math.cos(a)*r];
    };
    const span=step*Math.max(...profile.map(p=>p[0]));
    let course=0;
    for(let j=1;j<profile.length;j++){
      const a=profile[j-1],b=profile[j];
      const rise=Math.hypot(b[0]-a[0],b[1]-a[1]);
      let lower=point(0,a),upper=point(0,b);
      for(let i=0;i<count;i++){
        const next=point(i+1,a),head=point(i+1,b);
        this.quad(lower,next,head,upper,color,finish,span*i,course,span,rise);
        lower=next;
        upper=head;
      }
      course+=rise;
    }
  }

  band(x:number,y:number,z:number,r:number,width:number,h:number,color:string,n=24,finish=2){
    this.lathe(x,y,z,[[r-width,0],[r,0],[r,h],[r-width,h],[r-width,0]],color,finish,n);
  }

  mesh(material:THREE.Material,name:string){
    const g=new THREE.BufferGeometry();
    const n=this.vertices;
    // As in BufferGeometry.setIndex(array), 65535 is reserved for restart.
    const indices=n<65536 ? new THREE.Uint16BufferAttribute(n*1.5,1) : new THREE.Uint32BufferAttribute(n*1.5,1);
    const idx=indices.array;
    for(let i=0,j=0;i<n;i+=4,j+=6){
      idx[j]=idx[j+3]=i; idx[j+1]=i+1; idx[j+2]=idx[j+4]=i+2; idx[j+5]=i+3;
    }
    g.setIndex(indices);
    const attribute=(key:string,start:number,size:number)=>{
      const attr=new THREE.Float32BufferAttribute(n*size,size);
      for(let i=0;i<this.pages.length;i++){
        const count=Math.min(n-i*pageSize,pageSize)*size;
        attr.array.set(this.pages[i].subarray(start,start+count),i*pageSize*size);
      }
      g.setAttribute(key,attr);
    };
    attribute('position',0,3);
    attribute('normal',normalAt,3);
    attribute('tint',tintAt,3);
    attribute('uv',uvAt,2);
    attribute('aBrush',brushAt,1);
    g.computeBoundingSphere();
    const mesh=new THREE.Mesh(g,material);
    mesh.name=name;
    mesh.castShadow=mesh.receiveShadow=true;
    return mesh;
  }
}
