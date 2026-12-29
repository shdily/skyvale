import { FieldRig, blush, cream, glass, gold, hide, ink, jewel, pair, silk, tau, type Ring } from './roamingRig';

/** Webbed toes remain on the sand. The throat expands under the head; the
 * lighter streak on the cheek curls back to the gills of the wave form. */
export function frog(m:FieldRig){
  const coat='#2bad9d',deep='#0d546e',bright=m.light;
  const body=m.part('chest',0,[0,.148,0],(bone,t)=>{
    bone.scale.y=1+.036*Math.sin(t*4.6);
    bone.rotation.z=.053*Math.sin(t*2.6);
  });
  const face=m.joint(body,[0,.45,.16],(bone,t,alert)=>{
    bone.rotation.set(-.175*alert+.059*Math.sin(5.2*t),.19*Math.sin(t*2.75)*(1-alert),0);
  });
  m.oval(body,coat,[0,.328,-.024],[.346,.261,.41]);
  const throat=m.joint(body,[0,.352,.146],(bone,t)=>{
    bone.scale.z=1+.18*Math.sin(4.58*t);
    bone.scale.y=1+.12*Math.cos(4.58*t);
  });
  m.oval(throat,cream,[0,.29,.16],[.28,.221,.278]);
  m.loft(face,cream,[[0,.306,.146,0],[0,.365,.141,.351,.32],[0,.47,.13,.526,.412],
    [0,.565,.136,.565,.448,bright],[0,.696,.118,.534,.375,bright],
    [0,.832,.134,.392,.22,bright],[0,.88,.107,0]],hide,m.compact?15:23);
  for(const s of pair){
    m.oval(face,bright,[s*.311,.799,.251],[.204,.203,.201]);
    m.oval(face,deep,[s*.303,.802,.357],[.182,.178,.114],[0,s*.203,0]);
    m.oval(face,cream,[s*.301,.804,.384],[.155,.16,.113],[0,s*.2,0]);
    m.oval(face,blush,[s*.324,.548,.489],[.067,.033,.021],[0,s*.471,0]);
    m.oval(face,deep,[s*.07,.631,.551],[.017,.012,.015]);
    for(let i=0;i<2;i++)m.leaf(face,i===0?coat:bright,[s*.384,.626,-.026],
      [s*.514,.528+.084*i,-.071],[s*.699,.571+.13*i,-.126],.077,.062,m.grown?gold:bright);
    m.oval(0,coat,[s*.349,.198,-.22],[.224,.176,.318],[-.42,s*.33,0]);
    m.oval(0,bright,[s*.339,.123,-.249],[.134,.097,.296],[-.16,s*.48,0]);
    m.tube(0,bright,[[s*.2,.427,.173,0],[s*.294,.303,.279,.08],
      [s*.298,.119,.374,.067],[s*.294,.083,.421,.079],[s*.28,.043,.465,0]]);
    for(let i=-1;i<=1;i++){
      m.oval(0,bright,[s*.293+i*.076,.04,.465],[.047,.041,.097],[0,i*.426,0]);
      m.oval(0,coat,[s*.345+i*.087,.048,-.019],[.061,.05,.136],[0,i*.273,0]);
    }
    for(let k=0;k<3;k++)m.oval(0,m.grown?gold:bright,[s*(.399+.041*k),.343-k*.018,-.267+.054*k],
      [.051-.006*k,.029,.036]);
  }
  m.eyes(face,.301,.807,.485,.114,deep,.23);
  m.loft(face,ink,[[0,.425,.538,0],[0,.459,.555,.102,.022],[0,.523,.565,.148,.017],
    [0,.542,.559,0]],hide,12);
  m.oval(face,'#ff838b',[0,.471,.571],[.087,.033,.014],undefined,silk);
  if(m.grown){
    m.gem(face,gold,[0,.776,.416],[.063,.082,.042]);
    for(const s of pair)m.leaf(body,bright,[s*.174,.296,-.283],[s*.21,.424,-.391],
      [s*.196,.52,-.569],.078,.066,deep);
  }else{
    // A rising chain of tiny glassy bubbles catches the light beside the jaw.
    for(let j=0;j<3;j++){
      const bubble=m.joint(body,[.526,.482,.186],(bone,t)=>{
        const p=(t*.479+.34*j)%1;
        bone.position.set(.516+.14*Math.sin(3*p),.458-.148+.704*p,.29+.044*Math.sin(9*p));
        bone.scale.setScalar(Math.sin(Math.PI*p));
      });
      const r=.048+.022*j;
      // FieldRig vertices use rest space even on moving joints. Centre each
      // bubble at its cheek pivot so it cannot extend the sole below the toes.
      m.oval(bubble,'#92eaf2',[.526,.482,.186],[r,r,r],undefined,glass);
      m.oval(bubble,cream,[.526-.259*r,.482+.446*r,.186+.825*r],[r*.283,r*.287,r*.083]);
    }
  }
}

export function snail(m:FieldRig){
  const deep='#245777',coat='#36a69e',amber='#ffb873',bright=m.light;
  m.range=.175; m.shadow=.66;
  m.loft(0,bright,[[0,0,0,0],[0,.012,-.049,.38,.551,cream],[0,.085,-.043,.426,.622],
    [0,.193,-.01,.367,.539],[0,.245,.009,.218,.344],[0,.286,.094,0]]);
  const shell=m.part('shell',0,[0,.236,-.179],(bone,t)=>{
    bone.rotation.z=.072*Math.sin(t*2.173);
  });
  m.oval(shell,deep,[0,.548,-.132],[.45,.449,.305]);
  m.oval(shell,coat,[0,.549,-.113],[.423,.434,.321]);
  // Both faces of the shell carry a continuous, raised spiral. The front lip
  // curves around the soft foot without z-fighting against the dark shell.
  for(const sign of pair){
    const spiral:Ring[]=[];
    const samples=m.compact?24:42;
    for(let i=0;i<=samples;i++) {
      const p=i/samples,a=tau*(1.532*p+.103),r=.035+.339*p;
      const z=-.113+sign*.32*Math.sqrt(1-(r/.43)**2);
      spiral.push([r*Math.cos(a),.55+r*Math.sin(a),z,
        i===0||i===samples?0:.022+.022*p]);
    }
    m.tube(shell,amber,spiral,silk,m.compact?5:7);
    m.oval(shell,'#7be9ec',[0,.549,-.113+sign*.32],[.063,.062,.056],undefined,jewel);
  }
  const face=m.joint(0,[0,.166,.273],(bone,t,alert)=>{
    bone.rotation.x=-.13*alert+.083*Math.sin(t*2.76);
    bone.rotation.z=.083*Math.sin(t*2.44);
  });
  m.oval(face,bright,[0,.347,.279],[.344,.262,.294]);
  m.oval(face,cream,[0,.225,.405],[.285,.116,.164]);
  m.eyes(face,.15,.358,.54,.093,deep,.394);
  m.smile(face,.264,.575,.061);
  for(const s of pair){
    const antenna=m.part('ear',face,[s*.187,.467,.212],(bone,t)=>{
      bone.rotation.z=.188*Math.sin(t*2.57+s);
      bone.rotation.x=.12*Math.sin(1.92*t);
    });
    m.tube(antenna,coat,[[s*.173,.414,.23,0],[s*.279,.504,.261,.041],
      [s*.419,.652,.286,.037],[s*.47,.781,.289,0]]);
    m.oval(antenna,coat,[s*.466,.771,.287],[.089,.084,.082]);
    m.oval(antenna,'#88eef1',[s*.47,.783,.303],[.071,.067,.081],undefined,glass);
    m.oval(antenna,cream,[s*.453,.806,.374],[.024,.023,.011]);
    if(m.grown)m.leaf(antenna,amber,[s*.436,.795,.321],[s*.521,.871,.287],
      [s*.627,.906,.263],.06,.04,cream);
    m.oval(face,blush,[s*.226,.271,.494],[.042,.021,.013],[0,s*.446,0]);
  }
  if(m.grown)for(const s of pair)m.gem(shell,cream,[s*.137,.893,.03],[.038,.06,.031],s*.35);
}
