import { GROTTO_RILLS } from './painterly/reflectedPool';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { painterlyAir } from './painterly/air';
import { createPainterlySolid, paintSolid } from './painterly/paint';
import { figurePaint } from './painterly/figure';

const slate=['#344851','#34555c','#464c59','#496165','#475d67'];
const flowers=['#fff2c1','#fa8b89','#90f6ef','#bcabff'];

/** Karst ribs descend below the water line. A stepped edge and broken cap
 * catch the light separately. Local seed controls the planes on each ledge. */
export function* addGrottoGarden(group:THREE.Group) {
  const chunks:THREE.BufferGeometry[]=[];
  const xyz:number[]=[], uv:number[]=[], color:number[]=[], index:number[]=[];
  function cliff(x:number,z:number,w:number,d:number,top:number,seed:number,flat=false) {
    const n=11;
    const p:number[]=[],i:number[]=[];
    const levels=[[1.24,-6],[.98,-6+(top+6)*.32],[.84,-6+(top+6)*.61],[1.03,-6+(top+6)*.69],[1.02,top-.44],[.86,top]];
    for(let k=0;k<levels.length;k++) {
      const [r,h]=levels[k];
      for(let j=0;j<n;j++){
        const a=j*2*Math.PI/n;
        const f=r*(1+.106*Math.sin(a*4+seed)+.064*Math.cos(3*a+seed*1.3+k*.45));
        const slope=flat?.09:.19*Math.min(w,d);
        p.push(x+w*Math.sin(a)*f,h+slope*Math.sin(seed+3*a),z+d*Math.cos(a)*f);
        const a0=k*n+j,b=k*n+(j+1)%n;
        if(k)i.push(a0-n,b-n,a0,b-n,b,a0);
        if(k===levels.length-1)i.push(a0,b,n*levels.length);
      }
    }
    p.push(x,top+.09,z);
    const geo=new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.Float32BufferAttribute(p,3));
    geo.setIndex(i);
    const g=geo.toNonIndexed();
    geo.dispose();
    g.computeVertexNormals();
    paintSolid(g,slate[seed%slate.length],{scale:.66,moss:flat?.49:.26,seed});
    const tint=g.attributes.tint;
    const pos=g.attributes.position;
    for(let k=0;k<pos.count;k++){
      const y=pos.getY(k);
      const damp=1-THREE.MathUtils.smoothstep(y,-2,1.2);
      const cut=1-.19*Math.max(0,-g.attributes.normal.getY(k));
      tint.setXYZ(k,tint.getX(k)*cut*(1-.46*damp),tint.getY(k)*cut*(1-.23*damp),tint.getZ(k)*cut*(1-.15*damp));
    }
    chunks.push(g);
  }

  // Match the original linear colours. Thousands of blades use only a few
  // root and tip paints, and the colour at a vertex is copied immediately.
  const palette=new Map<string,THREE.Color>();
  const dye=new THREE.Color();
  function pigment(hex:string){
    let value=palette.get(hex);
    if(!value)palette.set(hex,value=new THREE.Color(hex));
    return value;
  }
  // A split central vein keeps the blades readable from the opposite landing.
  function blade(x:number,y:number,z:number,a:number,len:number,rise:number,width:number,
    root:string,tip:string,arch:number) {
    const start=xyz.length/3;
    const base=pigment(root),end=pigment(tip);
    const cos=Math.cos(a),sin=Math.sin(a);
    for(let k=0;k<=4;k++) {
      const t=k*.25;
      const half=width*(.04+Math.sin(t*Math.PI)**.74);
      dye.copy(base).lerp(end,t);
      for(let s=-1;s<=1;s++) {
        xyz.push(x+cos*len*t+sin*s*half,
          y+rise*t+arch*Math.sin(t*Math.PI)+(s===0?.26:0)*half,
          z+sin*len*t-cos*s*half);
        const v=s===0?1.14:s<0?.81:1;
        color.push(dye.r*v,dye.g*v,dye.b*v);
        uv.push(.5+s*.5,t);
        const j=start+k*3+s+1;
        if(k && s>-1)index.push(j-4,j-1,j,j-4,j,j-3);
      }
    }
  }
  function rosette(x:number,y:number,z:number,size:number,seed:number) {
    for(let j=0;j<9;j++){
      const a=seed+j*2.4;
      blade(x,y-.12,z,a,size*(.7+.25*Math.cos(a)),size*(.28+.31*Math.sin(4*a)),
        size*.147,'#163d38',j%3===0?'#99d46a':'#37a281',size*.44);
    }
    const h=size*(.59+.19*Math.sin(seed));
    for(const a of [0,1.57])blade(x,y-.23,z,a,.013,h+.23,size*.046,'#2a6350','#9abd69',0);
    for(let j=0;j<7;j++) {
      const a=seed*.45+j*.898;
      blade(x,y+h,z,a,.45*size,(.2+.11*Math.sin(j*2.69))*size,.16*size,
        flowers[seed%4],'#fffcdf',-.037*size);
      if(j%2===0)blade(x,y+h,z,a+.33,.145*size,.26*size,.102*size,'#ff7b2e','#ffdd68',.018*size);
    }
  }

  try {
    // The spring continues over a broken rock lip above the main curtain.
    for(let i=-5;i<=5;i++) {
      if(i%2===0)yield;
      cliff(3.12*i,57.17+Math.cos(i)*.16,3.32,2.13,26.21+.41*Math.cos(i*2.33),32+i,true);
      cliff(3.12*i,59.63,3.57,3.12,28.5+2.37*Math.sin(i*3.76),49+i);
    }
    for(const s of [-1,1]){
      for(let i=0;i<15;i++){
        if(i%3===0)yield;
        const z=-52+i*7.1;
        cliff(s*(24.6+1.4*Math.cos(i*1.76)),z,4.15+Math.sin(i*3.6),5.73,
          6+3.6*Math.cos(i*2.5),21+i);
      }
      for(const z of GROTTO_RILLS.z){
        yield;
        cliff(s*20.58,z,4.18,4.26,GROTTO_RILLS.height-.04,z>0?11:15,true);
        for(let i=-2;i<=2;i++)rosette(s*19.34,GROTTO_RILLS.height+.03,z+i*1.13,.94+.24*Math.sin(i),i+5);
        for(const sign of [-1,1]){
          yield;
          cliff(s*15.91,z+sign*3,2.35,1.61,-.49,sign+7,true);
          for(let i=0;i<5;i++)rosette(s*(15.11+.42*i),-.47,z+sign*(3+.56*Math.sin(i*2)),.79+.38*Math.cos(i*2.64),i+2);
        }
      }
      for(const z of [-47,-30,0,29,41]) {
        yield;
        const y=z< -15?.85:z<15?.32:0;
        cliff(s*19.6,z,2.02,4.5,y+.47,Math.round(z+71),true);
        for(let j=0;j<9;j++)rosette(s*(18.96+.41*Math.sin(j)),y+.52,z+(j-4)*.73,
          .68+.38*Math.sin(j*1.61),j+6);
      }
      for(let i=0;i<4;i++){
        cliff(s*(9.9+3.24*i),-61.17+Math.sin(i*2),3.52,3.18,11.2+5.68*Math.sin(i*2.3),80+i);
      }
      // The rear of the grotto frames the exit, leaving the gate lane open.
      for(let i=0;i<4;i++) {
        yield;
        const z=-58.65-.38*i,x=s*(16.8-3.25*i);
        cliff(x,z,2.85,2.45,2.4-i*.32,12+i,true);
        for(let j=0;j<5;j++)rosette(x+(j-2)*.69,2.44-i*.32,z+.75*Math.sin(j*2.3),.76+.37*Math.cos(j*3.5),j+3*i);
      }
    }
    yield;
    const rock=new THREE.Mesh(mergeGeometries(chunks),createPainterlySolid(painterlyAir()));
    rock.name='garden-terraces';
    group.add(rock);
  } finally {
    chunks.forEach(g=>g.dispose());
  }
  yield;

  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));
  g.setAttribute('color',new THREE.Float32BufferAttribute(color,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.setIndex(index);
  g.computeVertexNormals();
  // With 4x MSAA a thin blade may only cover a corner of a pixel. Use
  // covered samples for the pigment, normal and world-space light probes.
  const leaves=figurePaint('#ffffff','plain',{vertexColors:true,side:THREE.DoubleSide});
  const compile=leaves.onBeforeCompile;
  leaves.customProgramCacheKey=()=> 'garden-leaf-centroid';
  leaves.onBeforeCompile=(shader,r)=>{
    compile.call(leaves,shader,r);
    const anchored=(source:string)=>source.replace(/varying vec3 v(Color|FigureWorld|FigureNormal);/g,token=>'centroid '+token);
    shader.vertexShader=anchored(shader.vertexShader.replace('#include <color_pars_vertex>',THREE.ShaderChunk.color_pars_vertex));
    shader.fragmentShader=anchored(shader.fragmentShader.replace('#include <color_pars_fragment>',THREE.ShaderChunk.color_pars_fragment));
  };
  const garden=new THREE.Mesh(g,leaves);
  garden.name='garden-rock-lilies';
  group.add(garden);
}
