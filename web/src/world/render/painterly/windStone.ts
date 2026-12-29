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
      if(aBrush>6.5 && aBrush<8.5){
        vec3 site=(modelMatrix*vec4(position,1.)).xyz;
        float front=windPhase(windField(site.xz));
        // The cloud banks stay below the bridges. Keep both the banks
        // and the hanging standards within their original swept radii.
        float drive=smoothstep(0.,.86,uWind.z*uHighland);
        vec2 bend;
        if(aBrush<7.5){
          bend=vec2(1.7*sin(.083*site.y-.26*front),.55*cos(.37*front));
        }else{
          float fold=3.7*site.y-8.31*front;
          bend=uv.y*uv.y*vec2(.46+.23*sin(fold),.31*cos(.89*fold));
        }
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
      if(vFinish>6.5 && vFinish<7.5){
        // Two scales of banks below the observatory. The projected upper
        // profile tapers into a cool base instead of a full-screen haze.
        float s=sqrt(max(0.,1.-st.y*st.y));
        vec3 n=normalize(vec3(sin(st.x)*s,st.y,cos(st.x)*s));
        vec2 q=vCourt.xz*vec2(.19,.11)+vCourt.y*.145;
        float billow=aNoise(q)+.39*aNoise(q*3.1);
        float reach=dot(n,uSun)*.56+n.y*.39+(billow-.66)*.18;
        float light=.48*smoothstep(-.33,-.17,reach)+.37*smoothstep(.01,.13,reach)
                   +.23*smoothstep(.43,.52,reach);
        float facing=pow(1.-abs(dot(n,viewRay)),3.);
        vec3 dark=cloudSky()*vec3(.32,.47,.68)+vec3(.08,.07,.13);
        vec3 top=cloudSky()*vec3(.41,.62,.85)+cloudSun()*(.34+.42*light);
        vec3 result=mix(dark,top,.25+.66*light)+facing*cloudSun()*.20*light;
        result*=.86+.09*billow+.06*st.y;
        gl_FragColor=vec4(air(result,vCourt),1.);
        return;
      }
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

/** Indexed faces preserve the hard turn at every fitted slab, roof rib and facet. */
export class CourtBuilder {
  private pos:number[]=[];
  private normal:number[]=[];
  private color:number[]=[];
  private uv:number[]=[];
  private finish:number[]=[];
  private idx:number[]=[];

  quad(a:Point,b:Point,c:Point,d:Point,color:string,finish:number,u=0,v=0,w=1,h=1) {
    const start=this.finish.length;
    tint.set(color);
    edgeA.set(b[0]-a[0],b[1]-a[1],b[2]-a[2]);
    edgeB.set(d[0]-a[0],d[1]-a[1],d[2]-a[2]);
    edgeA.cross(edgeB).normalize();
    for(const p of [a,b,c,d]){
      this.pos.push(p[0],p[1],p[2]);
      this.normal.push(edgeA.x,edgeA.y,edgeA.z);
      this.color.push(tint.r,tint.g,tint.b);
      this.finish.push(finish);
    }
    this.uv.push(u,v,u+w,v,u+w,v+h,u,v+h);
    this.idx.push(start,start+1,start+2,start,start+2,start+3);
  }

  // An upward profile faces out. Moving inwards along the profile caps a ledge.
  lathe(x:number,y:number,z:number,profile:readonly Profile[],color:string,finish=0,
        count=16,phase=0,rough=0) {
    const step=TAU/count;
    const point=(i:number,p:Profile):Point=>{
      const a=phase+step*i;
      const r=Math.max(.001,p[0])*(1+rough*(.58*Math.cos(7*a+.7)+.28*Math.sin(11*a-.52)+.14*Math.sin(3*a+p[1]*.8)));
      return [x+Math.sin(a)*r,y+p[1],z+Math.cos(a)*r];
    };
    const span=step*Math.max(...profile.map(p=>p[0]));
    let course=0;
    for(let j=1;j<profile.length;j++){
      const a=profile[j-1],b=profile[j];
      const rise=Math.hypot(b[0]-a[0],b[1]-a[1]);
      for(let i=0;i<count;i++){
        this.quad(point(i,a),point(i+1,a),point(i+1,b),point(i,b),color,finish,span*i,course,span,rise);
      }
      course+=rise;
    }
  }

  band(x:number,y:number,z:number,r:number,width:number,h:number,color:string,n=24,finish=2){
    this.lathe(x,y,z,[[r-width,0],[r,0],[r,h],[r-width,h],[r-width,0]],color,finish,n);
  }

  mesh(material:THREE.Material,name:string){
    const g=new THREE.BufferGeometry();
    g.setIndex(this.idx);
    g.setAttribute('position',new THREE.Float32BufferAttribute(this.pos,3));
    g.setAttribute('normal',new THREE.Float32BufferAttribute(this.normal,3));
    g.setAttribute('tint',new THREE.Float32BufferAttribute(this.color,3));
    g.setAttribute('uv',new THREE.Float32BufferAttribute(this.uv,2));
    g.setAttribute('aBrush',new THREE.Float32BufferAttribute(this.finish,1));
    g.computeBoundingSphere();
    const mesh=new THREE.Mesh(g,material);
    mesh.name=name;
    mesh.castShadow=mesh.receiveShadow=true;
    return mesh;
  }
}
