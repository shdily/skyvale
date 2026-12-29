import * as THREE from 'three';
import type { ScenicBatch } from './farScenery';
import { painterlyAir } from './painterly/air';
import { shadowed } from './painterly/paint';

export type IceSpire = [x:number, y:number, z:number, radius:number, height:number, lean:number];
const { sin, cos, PI } = Math;

// A periodic inclusion map in metres. The main fracture and its finer
// offshoots use separate channels. The third channel holds trapped air.
function inclusions() {
  const size = 256;
  const pixels = new Uint8Array(size*size*4);
  let state = 217;
  const random = () => ((state = Math.imul(state,1664525)+1013904223) >>> 0)/4294967296;
  function dab(u:number, v:number, r:number, channel:number, light:number) {
    const end = Math.ceil(r+1);
    for (let x=Math.floor(u)-end;x<=u+end;x++) for (let y=Math.floor(v)-end;y<=v+end;y++) {
      const d = Math.sqrt((x-u)**2+(y-v)**2);
      const i = 4*((x&(size-1))+(y&(size-1))*size)+channel;
      const coverage = channel===2
        ? Math.max(.76-.53*d/r,1.03-.97*Math.abs(d-r)/Math.min(.7,r))
        : Math.min(1,r+.64-d);
      pixels[i] = Math.max(pixels[i],Math.min(255,light*coverage));
    }
  }
  function vein(x:number,y:number,a:number,length:number,r:number,branch:boolean) {
    while (length>0) {
      const step = Math.min(length,3+random()*8);
      a += .49*(random()-.5);
      const dx = cos(a)*step, dy = sin(a)*step;
      for (let j=0;j<=step*2;j++) {
        const t=j/(2*step);
        dab(x+t*dx,y+t*dy,r,branch?1:0,branch?144:237);
      }
      length -= step;
      x += dx;
      y += dy;
      if (!branch && length>10 && random()<.28) {
        vein(x,y,a+(.47+random()*.82)*(random()<.5?1:-1),9+random()*42,r*.5,true);
      }
    }
  }
  for (let i=0;i<8;i++) {
    vein(random()*size,random()*size,(i%2?1:-1)*.73+.55*random(),53+136*random(),.33+.36*random(),false);
  }
  for (let i=0;i<62;i++) {
    const x = random()*size, y = random()*size;
    for (let j=0;j<3+random()*6;j++) {
      dab(x+10*(random()-.5),y+j*3.3,.31+random()**2*1.5,2,126+126*random());
    }
  }
  const texture = new THREE.DataTexture(pixels,size,size);
  texture.name = 'glacier-inclusions';
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

function iceMaterial(map:THREE.DataTexture) {
  const varyings = 'varying vec3 vIceWorld,vIceNormal; varying vec2 vIce;';
  const material = shadowed(painterlyAir(),{
    key:'glacier-ice',
    side:THREE.DoubleSide,
    vertexPars:varyings+'attribute vec2 ice;',
    vertex: /* glsl */ `
      #include <begin_vertex>
      vIceWorld=(modelMatrix*vec4(transformed,1.)).xyz;
      vIceNormal=inverseTransformDirection(normalize(transformedNormal),viewMatrix);
      vIce=ice;
    `,
    fragmentPars:varyings+ /* glsl */ `
      uniform sampler2D uInclusions;
      vec3 iceVeins(vec3 p,vec3 n) {
        vec3 w=n*n; w*=w;
        w/=max(.0001,w.x+w.y+w.z);
        return texture2D(uInclusions,p.zy).rgb*w.x
             + texture2D(uInclusions,p.xz).rgb*w.y
             + texture2D(uInclusions,p.xy).rgb*w.z;
      }
    `,
    fragment: /* glsl */ `
      vec3 p=vIceWorld;
      vec3 n=normalize(vIceNormal)*(gl_FrontFacing?1.:-1.);
      vec3 eye=normalize(cameraPosition-p);
      float facing=clamp(dot(n,eye),0.,1.);
      float fresnel=.018+.982*pow(1.-facing,5.);
      float sun=sunReach();
      float wash=aNoise(p.xz*.73+p.y*vec2(.22,-.45));
      float strata=aNoise(vec2(p.x*.48+p.z*.33+.27*p.y,p.y*.83-.41*p.z+.72*wash));
      float depth=clamp(vIce.x+.2*(wash-.5)+.12*(strata-.5),0.,1.);
      // Thin edges transmit more of the light behind the ice. Shift the
      // inclusions with the viewing angle, keeping one solid depth surface.
      vec3 q=p/3.6;
      vec3 inclusions=iceVeins(q-.024*depth*(eye-n*facing),n);
      float line=inclusions.r+.74*inclusions.g;
      float frost=max(vIce.y,smoothstep(.52,.94,n.y+.23*(wash-.5))*
        smoothstep(.24,.68,strata+.22*wash));
      float through=exp2(-2.8*depth*(.48+.52*facing));
      float back=pow(max(0.,dot(-eye,uSun)),3.);
      float light=smoothstep(-.28,.91,dot(n,uSun))*sun;
      // Dense ice absorbs the warm end of the spectrum. Only thin facets
      // and the fracture network transmit pale light through the block.
      vec3 tint=mix(vec3(.027,.092,.229),vec3(.223,.458,.719),through);
      tint+=vec3(.041,.056,.081)*strata;
      vec3 white=vec3(.774,.815,.881);
      tint=mix(tint,white,clamp(.73*line+.68*inclusions.b,0.,.88));
      tint=mix(tint,white*(.76+.19*wash),frost);
      vec3 col=lit(tint,light,.67+.29*n.y);
      vec3 reflected=reflect(-eye,n);
      float gloss=pow(max(dot(reflected,uSun),0.),66.)*sun;
      vec3 scatter=vec3(.27,.53,.93)*through*(.08+.48*back);
      col+=(1.-frost)*((cloudSky()*.64+cloudSun()*.09)*fresnel+
        (scatter+.69*gloss)*cloudSun());
      col+=stormLight(p,n)*tint;
      gl_FragColor=vec4(air(col,p),1.);
    `,
  });
  const compile=material.onBeforeCompile;
  material.onBeforeCompile=function(shader,renderer) {
    compile.call(this,shader,renderer);
    shader.uniforms.uInclusions={value:map};
  };
  return material;
}

// One indexed batch per landmark. Join each pair of rings with shared
// vertices so cut facets, the snow mantle and the arch never need decals.
export function addGlacier(scene:ScenicBatch, spires:IceSpire[], archZ?:number) {
  const positions:number[]=[], indices:number[]=[], optical:number[]=[];
  const ground=(x:number,z:number)=>scene.plan.ground(x,z);
  function point(x:number,y:number,z:number,depth:number,snow=0) {
    positions.push(x,y,z);
    optical.push(depth,snow);
    return positions.length/3-1;
  }
  function join(bottom:number[],top:number[]) {
    for(let i=0;i<bottom.length;i++){
      const j=(i+1)%bottom.length;
      indices.push(bottom[i],bottom[j],top[i],bottom[j],top[j],top[i]);
    }
  }
  function seal(ring:number[],tip:number) {
    ring.forEach((id,i)=>indices.push(id,ring[(i+1)%ring.length],tip));
  }
  function drift(x:number,z:number,r:number,seed:number) {
    let previous:number[]|undefined;
    for(const [width,rise] of [[1.11,-.08],[.96,.115],[.55,.29]]) {
      const snow=Array.from({length:10},(_,i)=>{
        const a=2*PI*i/10;
        const radius=r*width*(1+.082*sin(seed+3*a)+.04*sin(5*a+2*seed));
        const u=x+radius*sin(a),v=z+radius*cos(a);
        return point(u,ground(u,v)+r*rise*(1+.24*sin(a*4+seed)),v,.23,1);
      });
      if(previous)join(previous,snow);
      previous=snow;
    }
    seal(previous!,point(x,ground(x,z)+r*.32,z,.22,1));
  }

  // A cut corner has a close pair of vertical edges. Their shared normals
  // form the small bevels that catch the sky when moving past the column.
  function shard(x:number,y:number,z:number,r:number,h:number,lean:number,seed:number,small:boolean) {
    const faces=small?5:6;
    const corners=Array.from({length:faces},(_,i)=>{
      const a=i*2*PI/faces;
      const radius=r*(.9+.095*cos(seed+7.2*i)+.036*sin(seed+a*2.4));
      const b=seed+Math.sign(h)*a+.11*sin(seed*1.2+a*2.7);
      return {x:radius*sin(b),z:radius*cos(b)};
    });
    const bevel=small?[0]:[-1,1];
    const outline=corners.flatMap((corner,i)=>bevel.map(k=>{
      const next=corners[(i+faces+k)%faces];
      const trim=.073+.026*sin(seed+2*i);
      return {
        dx:corner.x+(next.x-corner.x)*trim, dz:corner.z+(next.z-corner.z)*trim,
        tilt:sin(seed+2.43*i), shade:.086*cos(seed+3.67*i),
      };
    }));
    const profile=small
      ? [[-.13,1,.49],[.62,.54,.25]]
      : [[-.11,1,.98],[.29,.96,.82],[.73,.77,.48],[.9,.39,.2]];
    let previous:number[]|undefined;
    for(const [t,width,depth] of profile) {
      const ring=outline.map(({dx,dz,tilt,shade})=>{
        const f=t+(.015+.062*Math.max(0,t))*tilt;
        const w=width*(1+.027*sin(2.7*tilt+t*6+seed));
        const u=x+lean*f+dx*w, v=z+.14*r*f*cos(seed)+dz*w;
        // The outermost shoulders sit on the steep wall of the cirque.
        const base=t<0 && h>0 ? Math.min(y+h*f,ground(u,v)-.09) : y+h*f;
        return point(u,base,v,depth+shade);
      });
      if(previous)join(previous,ring);
      previous=ring;
    }
    seal(previous!,point(x+lean+.22*r*sin(seed),y+h,z+.29*r*cos(seed),.05));
  }

  for(const [x,y,z,r,h,lean] of spires) {
    const seed=.79*x+.48*z;
    shard(x,y,z,r,h,lean,seed,false);
    for(let i=0;i<2;i++){
      const a=seed+i*2.4;
      const u=x+.63*r*sin(a),v=z+.63*r*cos(a);
      shard(u,ground(u,v),v,r*(.23+i*.08),h*(.28+.135*sin(i+seed)),r*sin(a)*.45,seed+i*3.9,true);
    }
    drift(x,z,r,seed);
  }

  if(archZ!==undefined) {
    // A wind-scoured vault. Icicles grow from the same continuous profile
    // as the intrados and remain above the mounted route down its centre.
    const steps=scene.compact?48:70, sides=scene.compact?14:18;
    const arc=(t:number,a:number)=>{
      const b=t*PI;
      const w=2.02+.23*sin(b*5+1.2)+.1*sin(9*b+2*a)+.08*cos(4*a+5*b);
      const radius=6.88+w*cos(a)+.21*cos(b*3);
      return {
        x:radius*cos(b)+.16*sin(4*b), y:5.87+1.31*radius*sin(b)+.35*sin(5*b),
        z:archZ+w*1.07*sin(a)+.51*sin(3*b+.42),
      };
    };
    let previous:number[]|undefined;
    for(let i=0;i<=steps;i++) {
      const ring=Array.from({length:sides},(_,j)=>{
        const a=j*2*PI/sides,t=i/steps;
        const {x,y,z}=arc(t,a);
        const snow=THREE.MathUtils.smoothstep(cos(a)*sin(t*PI)+.08*cos(t*32),.51,.86);
        return point(x,y,z,.57+.19*cos(a)+.08*sin(8*t+a),snow);
      });
      if(previous)join(ring,previous);
      else seal(ring,point(7.8,3.4,archZ,.87));
      if(i===steps)seal([...ring].reverse(),point(-7.8,3.4,archZ,.87));
      previous=ring;
    }
    for(let i=1;i<23;i++){
      const t=(i+.22*sin(i*3.21))/23,a=2.32+.51*sin(i*1.6);
      const {x,y,z}=arc(t,a);
      const r=.18+.08*(i%3), inset=r*1.3;
      shard(x-inset*cos(t*PI)*cos(a),y-inset*sin(t*PI)*cos(a),z-inset*sin(a),
        r,-1.17-1.95*(.5+.5*cos(i*2.44)),.13*cos(i),5.8*i,true);
    }
  }

  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('ice',new THREE.Float32BufferAttribute(optical,2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  const map=inclusions();
  const material=iceMaterial(map);
  const mesh=new THREE.Mesh(geometry,material);
  mesh.name='glacier-ice';
  mesh.castShadow=!scene.compact;
  mesh.receiveShadow=true;
  mesh.matrixAutoUpdate=false;
  scene.group.add(mesh);
  // ScenicBatch owns the geometry of direct children.
  scene.onDispose(()=>{material.dispose();map.dispose();});
}
