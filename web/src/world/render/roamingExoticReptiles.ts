import { FieldRig, cream, gold, hide, ink, jewel, pair, silk, tau, type Ring } from './roamingRig';

/** The foot ripples from tail to snout. A growing shoot rides the whorl,
 * independently of the feelers, which withdraw as attention increases. */
export function vineSnail(m:FieldRig) {
  const green=m.light, shadow='#23654c', lime='#ccdf79', amber='#c47b4e';
  m.range=.264; m.shadow=.465;
  const mantle=m.part('shell',0,[0,.177,0],(b,t)=>b.rotation.z=.044*Math.sin(t*2.13));
  const foot:Ring[]=[];
  for(let i=0;i<=8;i++) {
    const z=-.683+.166*i, r=Math.sin(Math.PI*i/8);
    const joint=m.joint(0,[0,.094,z],(b,t)=>b.position.y=.094+.014*Math.sin(4.73*t-.86*i));
    foot.push([0,.094,z,i===0||i===8?0:.031+.065*r,.319*r,i%2?lime:green,joint]);
  }
  m.tube(0,green,foot,silk,m.compact?9:14);
  m.oval(mantle,green,[0,.262,-.057],[.298,.209,.519]);
  m.oval(mantle,amber,[0,.555,-.146],[.341,.426,.433]);
  for(const s of pair){
    const scroll:Ring[]=[];
    for(let i=0;i<=32;i++){
      const u=i/32,a=1.86*tau*u,r=.349*(1-u)+.017;
      scroll.push([s*(.135+.201*Math.sqrt(1-(1-u)**2)),.555+r*Math.sin(a),-.146+r*Math.cos(a),
        i===0||i===32?0:.066-.037*u,undefined,i<18?'#ffc579':'#ffdf91']);
    }
    m.tube(mantle,amber,scroll,hide,m.compact?5:8);
    const branch=m.part('ear',mantle,[s*.116,.857,-.091],(b,t,a)=>{
      b.rotation.z=s*(.147*Math.sin(t*2.58+s)-.164*a);
    });
    m.tube(branch,shadow,[[0,.839,-.306,0],[s*.138,.908,-.174,.038],[s*.269,1.019,-.16,.029],
      [s*.359,1.051,-.223,.022],[s*.394,.982,-.285,.014],[s*.347,.956,-.306,0]],silk);
    for(let i=0;i<3;i++) {
      const x=s*(.094+.083*i), y=.898+.056*i;
      m.leaf(branch,green,[x,y,-.157],[x+.061*s,y+.06,-.077],[x+.127*s,y+.084,.057],.065,.03,lime);
      m.leaf(branch,shadow,[x,y,-.174],[x+.085*s,y-.024,-.29],[x+.137*s,y-.1,-.406],.074,.032,green);
    }
    m.gem(branch,'#f58c71',[s*.305,1.033,-.276],[.053,.074,.057],s*.276);
  }
  const neck=m.joint(0,[0,.166,.302],(b,t,a)=>{
    b.rotation.y=.18*Math.sin(2.1*t)*(1-a);
    b.rotation.x=-.181*a+.071*Math.cos(2.7*t);
  });
  m.tube(neck,green,[[0,.097,.064,0],[0,.193,.247,.185,.165],[0,.303,.368,.169,.164],
    [0,.436,.467,.201,.191,lime],[0,.544,.477,0]],silk,m.compact?9:14);
  m.oval(neck,lime,[0,.481,.466],[.236,.19,.211]);
  for (const s of pair) {
    const tip=m.part('ear',neck,[s*.103,.581,.487],(b,t,a)=>{
      b.scale.y=1-.42*a;
      b.rotation.z=s*(.127*Math.sin(3.8*t+s)+.095*a);
    });
    m.tube(tip,green,[[s*.072,.519,.469,0],[s*.122,.606,.487,.034],[s*.165,.732,.496,.022],[s*.209,.808,.521,0]]);
    m.oval(tip,shadow,[s*.19,.791,.515],[.048,.056,.046],undefined,jewel);
    m.oval(tip,cream,[s*.18,.81,.555],[.016,.015,.011]);
  }
  m.eyes(neck,.112,.492,.637,.057,shadow,.35);
  m.smile(neck,.426,.67,.065);
}

function shellLegs(m:FieldRig,body:number,stone:boolean,skin:string,scale:string) {
  for(const s of pair)for(const f of pair) {
    const x=s*.279, z=f*.289;
    const hip=m.part('foot',body,[x,.263,z],(b,t,a)=>{
      const phase=3.6*t+(s===f?Math.PI:0);
      b.rotation.x=(.184-.097*a)*Math.sin(phase);
      b.rotation.z=s*.073*Math.max(0,Math.cos(phase));
    });
    const foot=m.joint(hip,[1.26*x,.119,1.21*z],(b,t)=>b.rotation.x=-.13*Math.sin(3.6*t+(s===f?Math.PI:0)));
    const r=stone?.142:.098;
    m.loft(hip,skin,[[x,.323,z,0],[1.19*x,.248,1.128*z,r,r*1.09],
      [1.3*x,.115,1.223*z,r*.83,r,scale],[1.31*x,.062,1.283*z,0]],hide,m.compact?8:12);
    m.oval(foot,skin,[1.3*x,.075,1.26*z+.036],[r,.075,r*1.28]);
    for(let i=-1;i<=1;i++)m.leaf(foot,scale,[1.3*x+i*r*.49,.08,1.26*z+.049],
      [1.3*x+i*r*.58,.051,1.26*z+r*1.18],[1.3*x+i*r*.62,.016,1.26*z+r*1.69],.023,.021,cream);
  }
}

export function tortoise(m:FieldRig,forest:boolean) {
  const skin=m.light, scale=forest?'#386654':'#705049',back=forest?'#347760':'#805844',ridge=forest?'#a8ca6b':'#e7c08a';
  m.shadow=forest?.481:.57; m.range=forest?.357:.236;
  const body=m.part('chest',0,[0,.248,0],(b,t)=>b.rotation.z=.032*Math.sin(3.6*t));
  shellLegs(m,body,!forest,skin,scale);
  m.leaf(body,skin,[0,.287,-.258],[0,.247,-.488],[0,.173,-.698],.073,.059,ridge);
  m.loft(body,cream,[[0,.138,-.018,0],[0,.16,-.031,.315,.457],[0,.298,-.048,.475,.542,ridge],
    [0,.357,-.048,.466,.552,back],[0,.489,-.056,.401,.461,back],
    [0,.639,-.073,.296,.334,skin],[0,.691,-.087,0]],hide,m.compact?12:18);
  for(let i=0;i<10;i++){
    const a=i*tau/10,x=Math.sin(a),z=Math.cos(a);
    m.oval(body,i%2?ridge:skin,[.421*x,.316,-.052+.509*z],[.151,.057,.102],[0,a,0],hide);
    if(forest){
      m.oval(body,i%2?skin:'#68a173',[.294*x,.514,-.054+.382*z],[.132,.084,.162],[.62,a,0],silk);
      m.gem(body,ridge,[.309*x,.585,-.054+.392*z],[.039,.054,.044],-.55*x);
    } else {
      const w=.127+(i%3)*.017, dy=.071*(i%3);
      const px=.314*x, pz=-.054+.378*z;
      m.loft(body,back,[[px,.331,pz,0],[px,.38,pz,w,w*.91],[px,.482+dy,pz,w*.904,w*.88,skin],
        [px,.505+dy,pz,w*.88,w*.86,ridge],[px,.543+dy,pz,w*.839,w*.83,scale],
        [px,.609+dy,pz,w*.651,w*.676,skin],[px,.632+dy,pz,0]],hide,6);
    }
  }
  if(forest) {
    const stem=m.joint(body,[0,.608,-.072],(b,t,a)=>{
      b.rotation.x=.082*Math.sin(2.66*t)-.135*a;
      b.rotation.z=.094*Math.cos(2.66*t);
    });
    m.loft(stem,cream,[[0,.528,-.081,0],[0,.619,-.084,.129],
      [.027,.737,-.116,.067],[.046,.881,-.138,.086],[.022,.923,-.136,0]],silk);
    const cap=m.joint(stem,[.042,.837,-.136],(b,t,a)=>b.scale.setScalar(1+.037*Math.sin(4.19*t)+.095*a));
    m.loft(cap,'#ffe0b2',[[.042,.857,-.136,0],[.042,.822,-.136,.244,.234],[.042,.853,-.136,.341,.329,'#ffd2a3'],
      [.042,.906,-.136,.337,.321,'#ee7469'],[.042,1.051,-.136,.239,.227,'#d43e5a'],
      [.042,1.155,-.136,.124,.113,'#ff9a77'],[.042,1.183,-.136,0]],silk);
    for(let i=0;i<12;i++){
      const a=tau*i/12,x=Math.sin(a),z=Math.cos(a);
      m.leaf(cap,'#ffa574',[.042,.848,-.136],[.042+x*.178,.817,-.136+z*.178],
        [.042+x*.297,.843,-.136+z*.297],.014,.015,cream);
      if(i%2===0)m.oval(cap,cream,[.042+x*.245,1.018,-.136+z*.238],[.063,.048,.061],undefined,silk);
    }
    m.oval(cap,cream,[.059,1.158,-.122],[.091,.038,.078],undefined,silk);
  } else {
    for(let i=-1;i<=1;i++){
      const z=i*.203-.064,y=i===0?.851:.746;
      m.loft(body,scale,[[0,.486,z,0],[0,.543,z,.273,.185],[0,y-.132,z,.224,.141,skin],
        [0,y-.093,z,.22,.147,ridge],[0,y-.048,z,.194,.13,back],[0,y,z,.143,.091,skin],[0,y+.016,z,0]],hide,7);
    }
  }
  const head=m.joint(body,[0,.288,.281],(b,t,a)=>{
    b.rotation.set(-.097*a+.049*Math.sin(2.73*t),.146*Math.sin(1.73*t)*(1-a),0);
    b.position.z=.281-.103*a;
  });
  m.oval(head,skin,[0,.341,.422],[.153,.124,.204]);
  m.oval(head,skin,[0,.373,.582],[.219,.168,.198]);
  m.oval(head,ridge,[0,.315,.636],[.193,.106,.16]);
  for(const s of pair){
    m.leaf(head,scale,[s*.019,.463,.721],[s*.131,.51,.693],[s*.24,.44,.622],.027,.023,ridge);
    m.oval(head,ink,[s*.036,.366,.778],[.011,.009,.012]);
  }
  m.eyes(head,.124,.406,.717,.054,scale,.523);
  m.smile(head,.321,.793,.067);
}

export function lizard(m:FieldRig) {
  const sand=m.light,berry='#854736',pale='#f3d997';
  m.range=.88; m.shadow=.43;
  const body=m.part('chest',0,[0,.185,0],(b,t,a)=>{
    b.rotation.y=.089*Math.sin(t*5.52)*(1-a);
    b.position.y=.185-.027*a+.01*Math.sin(3.75*t);
  });
  m.tube(body,sand,[[0,.23,.528,0],[0,.224,.338,.135,.144],[0,.217,.15,.16,.208],
    [0,.21,-.137,.168,.224],[0,.189,-.36,.103,.13],[0,.15,-.51,0]],hide,m.compact?10:16);
  m.oval(body,pale,[0,.16,-.014],[.204,.112,.339]);
  for(const s of pair)for(const f of pair) {
    const z=.227*f,dx=s*.322;
    const upper=m.part('foot',body,[s*.128,.211,z],(b,t,a)=>{
      b.rotation.y=.279*s*Math.sin(t*5.52+(s===f?Math.PI:0))*(1-.77*a);
    });
    m.tube(upper,sand,[[s*.106,.212,z,0],[s*.203,.156,z,.062],
      [dx,.172,z-f*.094,.067],[dx*1.061,.131,z-.04*f,0]]);
    const ankle=m.joint(upper,[dx,.172,z-f*.094],(b,t,a)=>b.rotation.x=.19*Math.cos(t*5.52+(s===f?Math.PI:0))*(1-a));
    m.tube(ankle,berry,[[dx,.198,z-f*.11,0],[dx,.156,z-f*.086,.053],[dx*1.107,.057,z+.08,.033],[dx*1.19,.027,z+.117,0]]);
    for(let i=-1;i<=1;i++)m.tube(ankle,pale,[[dx*1.087,.062,z+.059,0],[dx*1.143,.031,z+.106,.018],
      [dx*1.146+.055*i,.016,z+.162,.013],[dx*1.16+.082*i,.013,z+.199-.029*Math.abs(i),0]],hide,5);
  }
  const tail:Ring[]=[[0,.217,-.243,0],[0,.188,-.329,.119]];
  let prev=body;
  for(let i=0;i<=10;i++){
    const t=i/10,x=.394*t*t,z=-.382-.772*t+.17*t*t,y=.171-.106*Math.sin(2.81*t);
    if(i%2===0)prev=m.part('tailLink',prev,[x,y,z],(b,time,a)=>{
      b.rotation.y=(.118+.037*a)*Math.sin(time*4.4-.38*i);
    });
    const r=.117*(1-t);
    tail.push([x,y,z,r,r,i%3===0?berry:sand,prev]);
  }
  m.tube(body,sand,tail,hide);
  for(let i=0;i<6;i++) {
    const z=.251-i*.106;
    m.leaf(body,berry,[0,.298,z],[0,.381-.008*i,z-.021],[0,.514-.025*i,z-.088],.054,.034,pale);
    for(const s of pair)m.oval(body,i%2?pale:berry,[s*.18,.271,z-.048],[.025,.036,.063],[.08,.09,s*.525]);
  }
  const skull=m.joint(body,[0,.231,.294],(b,t,a)=>b.rotation.set(.201*a,.144*Math.sin(2.87*t),0));
  m.oval(skull,pale,[0,.239,.511],[.187,.097,.216]);
  m.tube(skull,sand,[[0,.265,.238,0],[0,.327,.391,.14,.197],[0,.329,.511,.112,.216],
    [0,.307,.649,.063,.117],[0,.289,.738,0]],hide,m.compact?10:16);
  for(const s of pair) {
    m.oval(skull,berry,[s*.151,.387,.49],[.088,.084,.118],[.12,0,-.16*s]);
    m.leaf(skull,sand,[s*.108,.431,.567],[s*.164,.474,.453],[s*.265,.491,.307],.043,.041,pale);
    m.oval(skull,ink,[s*.048,.348,.681],[.013,.009,.018]);
    m.leaf(skull,berry,[s*.086,.275,.621],[s*.164,.259,.518],[s*.197,.327,.302],.016,.015,sand);
  }
  m.lowProfile(body,skull);
  m.eyes(skull,.17,.392,.552,.057,'#d67832',.674);
  m.smile(skull,.259,.719,.071);
}

/** A continuous taper wraps from the tip of the tail into an elevated
 * survey pose. Fixed ring centres keep the coiled spine at catalogue length
 * in both mesh tiers. Increasing radii leave a channel between the turns. */
export function python(m:FieldRig) {
  const ochre=m.light, shadow='#92502d', biscuit='#ffda84';
  m.range=.41;m.shadow=1.633;
  const body=m.joint(0,[0,.174,0],(b,t)=>b.rotation.y=.028*Math.sin(t*.94));
  const rings:Ring[]=[];
  let bone=body;
  // At 1.65 m rest height these two turns, neck and snout measure 20 m
  // along the ring centres. The tip stays behind the lowered head.
  const outer=1.933625;
  for(let i=0;i<=88;i++){
    const f=i/88,a=tau*2*(f-1),r=outer-(outer-.808)*f;
    const x=r*Math.cos(a),z=r*Math.sin(a)-.31*(1-f),width=.183*Math.min(1,f*6);
    const y=.019+width+.007*f;
    if(i%8===0)bone=m.joint(bone,[x,y,z],(b,t)=>b.rotation.y=.004*Math.sin(t*1.675-.07*i));
    rings.push([x,y,z,width,width,i%6<2?shadow:i%6===2?biscuit:ochre,bone]);
    if(i%3===2 && i>10){
      m.gem(bone,i%2?gold:biscuit,[x,y+width*.965,z],[.066,.029,.059],0,4);
    }
  }
  const neck=m.part('chest',bone,[.808,.206,0],(b,t)=>b.rotation.z=.041*Math.sin(2.2*t));
  const throat=m.joint(neck,[.485,.684,.659],(b,t,a)=>{
    b.rotation.x=.069*Math.sin(t*2.22-.85)+.31*a;
    b.rotation.z=.045*Math.sin(t*1.73-.42);
  });
  const head=m.joint(throat,[.026,1.325,.935],(b,t,a)=>{
    b.rotation.y=.16*Math.sin(1.69*t)*(1-a);
    b.rotation.x=-.135*a+.041*Math.cos(3.1*t);
  });
  rings.push([.784,.254,.245,.179,.171,ochre,neck],[.668,.421,.486,.171,.174,shadow,neck],
    [.485,.684,.659,.169,.156,biscuit,throat],[.269,.981,.732,.173,.157,ochre,throat],
    [.106,1.213,.781,.174,.171,shadow,throat],[.026,1.325,.935,.15,.164,ochre,head],
    [0,1.39,1.11,.188,.241,ochre,head],[0,1.402,1.336,.144,.214,biscuit,head],[0,1.361,1.583,0,0,biscuit,head]);
  m.tube(body,ochre,rings,hide,m.compact?8:13);
  m.oval(head,ochre,[0,1.419,1.171],[.295,.212,.297]);
  m.oval(head,biscuit,[0,1.338,1.292],[.241,.116,.265]);
  for(let i=0;i<5;i++)m.oval(throat,biscuit,[.375-.06*i,.775+.095*i,.791+.031*i],[.124,.069,.047],[.327,0,.48],silk);
  for(const s of pair){
    m.leaf(head,shadow,[s*.071,1.547,1.428],[s*.191,1.567,1.276],[s*.301,1.453,1.016],.04,.037,gold);
    m.oval(head,ink,[s*.062,1.445,1.476],[.022,.016,.025]);
  }
  m.gem(head,gold,[0,1.571,1.309],[.078,.075,.061],0,4);
  m.eyes(head,.181,1.467,1.369,.069,'#d9822f',.641);
  const tongue=m.part('tongue',head,[0,1.316,1.48],(b,t,a)=>{
    b.scale.z=.094+(.92-.36*a)*Math.max(0,Math.sin(t*4.09))**8;
  });
  for(const s of pair)m.tube(tongue,'#a93857',[[0,1.317,1.461,0],[0,1.307,1.595,.021],
    [0,1.293,1.696,.019],[s*.041,1.301,1.788,.012],[s*.07,1.329,1.842,0]],silk,6);
}
