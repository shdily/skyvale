import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { relicPaint } from '../render/painterly/relic';

const brass='#ebb970', honey='#ffdc8e', wood='#713e29', leaf='#4ca48a';
const PI=Math.PI;
type XYZ=[number,number,number];

// One baked colour mesh per rigid assembly. Hinged parts keep a local pivot.
class Pieces {
  private parts:T.BufferGeometry[]=[];
  add(g:T.BufferGeometry, tint:string, position:XYZ, rotation:XYZ=[0,0,0]) {
    const color=new T.Color(tint);
    const count=g.getAttribute('position').count;
    // Octahedral gems use flat non-indexed faces. Keep those face normals
    // and match the indexed stems before merging the rigid assembly.
    if (!g.index) g.setIndex(Array.from({length:count},(_,i)=>i));
    const rgb=new Float32Array(count*3);
    for(let i=0;i<rgb.length;i+=3)color.toArray(rgb,i);
    g.setAttribute('color',new T.BufferAttribute(rgb,3));
    g.applyQuaternion(new T.Quaternion().setFromEuler(new T.Euler(...rotation)));
    g.translate(...position);
    this.parts.push(g);
  }
  rod(start:XYZ,end:XYZ,r:number,tint:string) {
    const a=new T.Vector3(...start), b=new T.Vector3(...end);
    const dir=b.clone().sub(a);
    const rod=new T.CylinderGeometry(r,r,dir.length(),8);
    rod.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),dir.normalize()));
    this.add(rod,tint,a.lerp(b,.5).toArray() as XYZ);
  }
  bead(position:XYZ,r:number,tint=brass){
    this.add(new T.SphereGeometry(r,10,6),tint,position);
  }
  mesh(name:string) {
    const geo=mergeGeometries(this.parts)!;
    for(const p of this.parts)p.dispose();
    const paint=relicPaint('enamel','#ffffff','#ffc66a',.042);
    paint.vertexColors=true;
    const mesh=new T.Mesh(geo,paint);
    mesh.name=name;
    mesh.castShadow=mesh.receiveShadow=true;
    return mesh;
  }
}

export function seedChimes(prop:T.Group) {
  const frame=new Pieces();
  const profile=[[.01,.162],[.07,.13],[.117,.07],[.122,-.035],[.166,-.126],[.171,-.158],[.142,-.16],[.104,-.057],[.01,.07]];
  const shell=new T.LatheGeometry(profile.map(([x,y])=>new T.Vector2(x,y)),18);
  const mat=relicPaint('bronze','#ffffff','#f8be4c',.085);
  mat.side=T.DoubleSide;
  const bells=new T.InstancedMesh(shell,mat,3);
  bells.name='seed-bells';
  bells.castShadow=bells.receiveShadow=true;
  for(let i=0;i<3;i++){
    const x=-1.77+i*.515, y=1.03+i*.315;
    const top=y+.39;
    frame.rod([x,-.09,-.25],[x,top,-.25],.034,wood);
    frame.rod([x,top,-.25],[x,top,.05],.036,brass);
    frame.bead([x,top,-.25],.065);
    frame.rod([x,top,.03],[x,y+.12,.03],.018,honey);
    frame.add(new T.TorusGeometry(.068,.015,5,12),brass,[x,y+.188,.03]);
    frame.add(new T.TorusGeometry(.166,.014,5,18),honey,[x,y-.139,.03],[PI/2,0,0]);
    frame.rod([x,y,.03],[x,y-.22,.03],.013,wood);
    frame.bead([x,y-.205,.03],.044,honey);
    frame.add(new T.OctahedronGeometry(.065).scale(.7,1.65,.32),'#64dccc',[x,y-.345,.03]);
    for(const dir of [-1,1])frame.add(new T.SphereGeometry(1,8,5).scale(.127,.044,.065),
      dir>0?'#9cd468':leaf,[x+dir*.095,top+.035,-.23],[0,0,dir*.52]);
    bells.setMatrixAt(i,new T.Matrix4().makeTranslation(x,y,.03));
    bells.setColorAt(i,new T.Color('#ffc365'));
  }
  bells.computeBoundingSphere();
  prop.add(frame.mesh('seed-chime-branches'),bells);
  return bells;
}

export function rainCanopy(prop:T.Group) {
  const tree=new Pieces();
  tree.rod([0,-2.14,0],[0,.15,0],.043,wood);
  for(const y of [-1.76,-.32,.12])tree.add(new T.CylinderGeometry(.07,.07,.09,12),brass,[0,y,0]);
  for(let i=0;i<10;i++){
    const a=i*2*PI/10;
    const co=Math.cos(a),si=Math.sin(a);
    const g=new T.SphereGeometry(1,14,8).scale(.62,.087,.34);
    const pos=g.getAttribute('position');
    for(let j=0;j<pos.count;j++)pos.setY(j,pos.getY(j)-.42*pos.getX(j)**2);
    g.computeVertexNormals();
    tree.add(g,i%2 ? '#42977e' : '#77b86a',[co*.48,.045,si*.48],[0,-a,-.13]);
    tree.rod([0,-.24,0],[co*.91,-.09,si*.91],.016,'#e3c379');
    tree.rod([co*.91,-.09,si*.91],[co*1.09,-.19,si*1.09],.012,honey);
    if(i%2===0)tree.bead([co*1.09,-.218,si*1.09],.038,'#a5eef0');
  }
  tree.bead([0,.15,0],.109,brass);
  tree.add(new T.OctahedronGeometry(.091).scale(.8,1.6,.8),'#a2f1db',[0,.305,0]);
  prop.add(tree.mesh('rain-leaf-parasol'));
}

export function windDial(root:T.Group,prop:T.Group){
  const frame=new Pieces(), arrow=new Pieces();
  frame.rod([0,-1.95,-.21],[0,.03,-.21],.062,wood);
  for(const y of [-1.45,-1.39,-.53,-.46,.02])frame.add(new T.CylinderGeometry(.085,.085,.05,12),brass,[0,y,-.21]);
  frame.add(new T.TorusGeometry(.78,.026,7,34,PI*.5),brass,[0,0,-.12]);
  for(let i=0;i<=6;i++){
    const a=i*PI/12;
    const co=Math.cos(a),si=Math.sin(a);
    frame.rod([co*.73,si*.73,-.12],[co*.85,si*.85,-.12],.021,honey);
    frame.bead([co*.84,si*.84,-.12],i%3===0 ? .056 : .033,'#82dadd');
  }
  frame.rod([0,0,-.22],[0,0,.01],.099,brass);
  const dial=frame.mesh('wind-dial');
  dial.position.copy(prop.position);
  root.add(dial);
  arrow.rod([-.68,0,0],[.73,0,0],.035,brass);
  arrow.add(new T.ConeGeometry(.125,.32,6),honey,[.63,0,0],[0,0,-PI/2]);
  for(const side of [-1,1])for(let i=0;i<3;i++)
    arrow.add(new T.OctahedronGeometry(1).scale(.2,.065,.04),i%2?'#2dbbc6':'#a4e6da',[-.65+i*.14,side*.087,0],[0,0,-side*.61]);
  arrow.add(new T.TorusGeometry(.13,.026,7,20),brass,[0,0,.06]);
  arrow.bead([0,0,.07],.1,'#50d4d5');
  prop.add(arrow.mesh('wind-feather'));
}
