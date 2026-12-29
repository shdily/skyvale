import { FieldRig, blush, cream, glass, gold, hide, jewel, pair, silk, tau, type Point } from './roamingRig';

/** Scalloped fan, separate hinge, and pearl nestled into the nacre. */
export function shell(m:FieldRig) {
  const coat='#d38eac',deep='#734579',pink='#ffb7bc',bright=m.light;
  m.shadow=.63;
  const lid=m.part('shell',0,[0,.196,-.277],(bone,t,alert)=>{
    const snap=Math.max(0,Math.sin(1.96*t))**11;
    bone.rotation.x=.256+snap*.786-alert*.344;
  });
  const pupil=m.joint(0,[0,.12,0],(bone,t,alert)=>{
    bone.scale.y=1-.17*Math.max(0,Math.sin(1.96*t+.27))**11+.086*alert;
  });
  m.loft(0,bright,[[0,.011,.014,0],[0,.048,.017,.341,.27],[0,.183,.018,.549,.375],
    [0,.347,.036,.572,.423,coat],[0,.358,.047,.514,.398,pink],[0,.343,.042,0]],silk,m.compact?16:24);
  m.loft(lid,deep,[[0,.142,-.258,0],[0,.344,-.269,.425,.104],
    [0,.586,-.289,.514,.109,coat],[0,.898,-.343,.415,.094,coat],[0,1.123,-.347,0]],silk);
  for(let i=-4;i<=4;i++){
    const a=i*.292,r=.926-.103*Math.abs(i/4);
    const dx=r*Math.sin(a),dy=r*Math.cos(a);
    const upper:Point=[dx*.798,.342+dy,-.345];
    m.leaf(lid,bright,[0,.189,-.273],[dx*.543,.273+dy*.681,-.272],
      upper,.154,.098,i%2===0?'#ffeeda':bright);
    m.oval(lid,i%2?bright:'#ffeeda',[dx*.698,.318+dy*.884,-.314],
      [.146,.153,.073],[-.155,0,-a],silk);
    m.leaf(lid,coat,[0,.213,-.164],[dx*.398,.285+dy*.524,-.188],
      [dx*.663,.339+dy*.821,-.221],.058,.026,pink);
    const x=.524*Math.sin(i*.308),z=.409*Math.cos(i*.308);
    m.leaf(0,coat,[x*.25,.055,z*.618],[x*.805,.18,z*.93],[x,.321,z+.026],.052,.034,pink);
    m.oval(0,cream,[x,.333,z+.028],[.084,.046,.046],[0,i*.285,0],silk);
  }
  m.oval(pupil,cream,[0,.55,.043],[.347,.321,.305]);
  m.eyes(pupil,.144,.574,.314,.087,deep,.405);
  m.smile(pupil,.478,.342,.064);
  for(const s of pair)m.oval(pupil,blush,[s*.245,.47,.253],[.053,.021,.021],[0,s*.691,0]);
  if(m.grown){
    m.oval(lid,gold,[0,.94,-.165],[.154,.15,.075],undefined,jewel);
    m.oval(lid,'#fff2c6',[0,.946,-.121],[.111,.111,.104],undefined,glass);
    m.oval(lid,'#ffffff',[-.057,.988,-.034],[.027,.028,.025],undefined,glass);
  }
}

export function crab(m:FieldRig){
  const deep='#843343',orange='#e37b43',metal='#a6cedd',shell=m.light;
  m.range=.54;
  const body=m.part('chest',0,[0,.336,0],(bone,t,alert)=>{
    bone.rotation.z=.087*Math.sin(3.375*t);
    bone.rotation.x=-alert*.196;
    bone.position.y=.336+.018*Math.sin(8.22*t);
  });
  m.loft(body,cream,[[0,.17,0,0],[0,.254,.019,.286,.265],[0,.399,.017,.433,.348,shell],
    [0,.557,0,.362,.293,shell],[0,.63,-.046,.207,.158,orange],[0,.66,-.053,0]],hide,m.compact?11:18);
  for(const s of pair){
    for(let i=0;i<3;i++){
      const dx=s*(.568+.057*i),dz=(i-1)*.214;
      const leg=m.joint(0,[.223*s,.286,dz],(bone,t,alert)=>{
        bone.rotation.x=.25*(1-alert)*Math.sin(t*7.8+2.4*i+s);
      });
      m.tube(leg,orange,[[.164*s,.28,dz,0],[.334*s,.292,dz,.056],
        [dx,.286,dz*1.37,.062],[dx+s*.092,.196,dz*1.59,.051,.051,deep],
        [dx+s*.127,.014,dz*1.804,0]],hide);
    }
    m.oval(body,orange,[s*.185,.566,.126],[.176,.182,.167]);
    m.oval(body,cream,[s*.187,.574,.167],[.154,.162,.17]);
    m.oval(body,blush,[s*.277,.401,.287],[.05,.027,.021],[0,s*.615,0]);
    const hand=m.part('arm',body,[.326*s,.415,0],(bone,t,alert)=>{
      bone.rotation.z=s*(.158*Math.sin(t*4.87+s)+.27*alert);
      bone.rotation.x=.15*Math.sin(t*3.67+s);
    });
    m.tube(hand,orange,[[.262*s,.428,-.029,0],[.389*s,.396,-.039,.086],
      [s*.564,.422,.005,.086],[s*.68,.632,.084,0]]);
    m.oval(hand,m.grown?deep:orange,[s*.637,.569,.084],[.186,.211,.165],[-.26,0,-s*.21]);
    m.oval(hand,m.grown?metal:shell,[s*.642,.612,.163],[.15,.121,.106],undefined,jewel);
    const pinch=m.part('tip',hand,[s*.64,.662,.08],(bone,t)=>{
      bone.rotation.z=s*(.245*Math.sin(t*6.561+s)-.09);
    });
    m.tube(pinch,m.grown?metal:orange,[[s*.629,.531,.068,0],[s*.753,.653,.11,.123],
      [s*.821,.799,.103,.092],[s*.798,.928,.083,.067],[s*.685,1.029,.084,0]],jewel);
    m.tube(hand,m.grown?deep:orange,[[s*.614,.565,.132,0],[s*.553,.647,.133,.091],
      [s*.503,.812,.106,.072,.074,shell],[s*.573,.967,.059,0]],silk);
    m.gem(hand,m.grown?gold:cream,[s*.654,.613,.267],[.044,.051,.018]);
  }
  m.eyes(body,.19,.577,.312,.112,deep,.23);
  m.smile(body,.369,.374,.083);
  if(m.grown)m.gem(body,gold,[0,.676,.104],[.061,.114,.061]);
}

export function jelly(m:FieldRig){
  const purple='#7275d9',blue='#3f4188',pink='#f8a4da';
  m.range=.697; m.shadow=.51;
  const body=m.part('chest',0,[0,.19,0],(bone,t)=>{
    bone.position.y=.21+.068*Math.sin(2.98*t);
    bone.rotation.z=.119*Math.sin(t*1.7);
    bone.rotation.x=.092*Math.sin(t*1.78)-.117;
  });
  const bell=m.joint(body,[0,.599,0],(bone,t)=>{
    const puff=Math.cos(t*2.98+.67);
    bone.scale.set(1-.068*puff,1+.11*puff,1-.068*puff);
  });
  m.loft(bell,blue,[[0,.506,0,0],[0,.51,0,.473,.397],[0,.609,0,.549,.471,purple],
    [0,.849,0,.49,.424,m.light],[0,1.06,0,.39,.301,m.light],[0,1.175,0,.228,.154,'#c5eeff'],
    [0,1.231,0,0]],silk,m.compact?14:21);
  for(let i=0;i<10;i++) {
    const a=i*tau/10,x=Math.sin(a),z=Math.cos(a);
    m.oval(bell,i%2?'#9398ef':'#a5b9fa',[.397*x,.519,.329*z],[.162,.122,.166],[0,a,0],silk);
    if(i%2===0)m.oval(bell,pink,[.487*x,.875,.413*z],[.044,.03,.018],[0,a,0],jewel);
  }
  for(let i=0;i<6;i++) {
    const a=tau*(i+.5)/6,x=Math.sin(a),z=Math.cos(a),high=i%3===1?.03:-.082;
    const feeler=m.part('fin',body,[.351*x,.494,.293*z],(bone,t)=>{
      bone.rotation.set(.265*Math.sin(t*3.12+i),0,.266*Math.cos(t*2.785+a));
    });
    const tip=m.part('finTip',feeler,[x*.294,.184,z*.24],(bone,t)=>{
      bone.rotation.z=.262*Math.sin(t*3.11+i-1.275);
    });
    m.tube(feeler,purple,[[x*.302,.638,z*.237,0],[x*.369,.457,z*.32,.069],
      [x*.288,.318,z*.237,.068,.074,m.light],[x*.273,.172,z*.251,.052,.061,m.light,tip],
      [x*.39,high+.093,z*.345,.04,.05,pink,tip],[x*.34,high,z*.294,0,0,pink,tip]],silk);
    m.gem(tip,cream,[x*.343,high+.017,z*.297],[.042,.077,.038],-.117);
  }
  m.gem(bell,pink,[0,1.004,.357],[.078,.098,.05]);
  m.eyes(bell,.198,.738,.42,.091,blue);
  m.smile(bell,.643,.483,.073);
  for(const s of pair)m.oval(bell,blush,[s*.306,.645,.372],[.054,.024,.018],[0,s*.611,0]);
  m.oval(bell,'#e6fdff',[-.234,1.021,.282],[.038,.085,.022],[-.49,-.481,-.78],jewel);
}
