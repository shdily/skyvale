import { FieldRig, cream, glass, ink, pair, silk } from './roamingRig';

function whiskers(m:FieldRig,head:number,y:number,z:number,spread:number) {
  for(const s of pair){
    const pad=m.joint(head,[s*.068,y,z-.05],(b,t,a)=>{
      b.rotation.z=s*(.048*Math.cos(t*8.3)+.139*a);
    });
    m.oval(pad,cream,[s*.062,y,z-.029],[.087,.062,.061]);
    for(let i=-1;i<=1;i++){
      const h=y+.018*i;
      m.oval(pad,'#64768a',[s*(i===0?.076:.093),h,z+.022],[.009,.009,.009]);
      m.tube(pad,'#e9f6ff',[[s*.089,h,z+.016,0],[s*.153,h+.011*i,z+.025,.008],
        [s*(spread-.057),h+.034*i,z-.024,.005],[s*spread,h+.053*i-.014,z-.052,0]],silk,5);
    }
  }
  m.oval(head,ink,[0,y+.048,z+.021],[.062,.04,.035],undefined,glass);
  m.oval(head,'#a2c5e4',[-.018,y+.064,z+.046],[.016,.009,.01],undefined,glass);
  m.smile(head,y-.024,z+.015,.051);
}

/** Rear flippers fan apart during the belly glide. The shoulder stroke is
 * separate, allowing the animal to prop itself up while looking around. */
export function iceSeal(m:FieldRig) {
  const blue=m.light,deep='#406484',frost='#def1f8';
  m.range=.82; m.shadow=.53;
  const trunk=m.part('chest',0,[0,.246,0],(b,t,a)=>{
    b.rotation.x=.056*Math.sin(t*3.32)-.054*a;
    b.rotation.z=.076*Math.sin(t*3.7);
  });
  const tail=m.part('tail',trunk,[0,.177,-.294],(b,t,a)=>{
    b.rotation.y=(.193-.075*a)*Math.sin(t*3.73-.56);
    b.rotation.x=.109*Math.cos(t*4.35)-.041;
  });
  m.brace(trunk);
  m.brace(tail);
  m.tube(trunk,blue,[[0,.307,.416,0],[0,.275,.279,.238,.244],
    [0,.238,.088,.242,.301],[0,.209,-.144,.202,.277],[0,.179,-.316,.158,.215,blue,tail],
    [0,.146,-.505,.096,.136,frost,tail],[0,.144,-.638,0,0,blue,tail]],silk,m.compact?12:19);
  m.oval(trunk,frost,[0,.133,.046],[.272,.136,.369],[-.087,0,0]);
  for(const s of pair) {
    for(let i=0;i<5;i++) {
      const z=.166-.114*i, y=.319+.028*Math.sin(2.62*i);
      const x=.277-.017*i-(i>2?.025:0);
      m.oval(i===4?tail:trunk,i%2?deep:frost,[s*x,y,z],[.019,.033,.05],[.4,0,s*.41],silk);
    }
    const flipper=m.part('fin',trunk,[s*.207,.241,.114],(b,t,a)=>{
      b.rotation.x=.188*Math.sin(4.36*t+s*.166);
      b.rotation.z=s*(.31*Math.sin(4.36*t)+.12*a);
      b.rotation.y=s*(.162*Math.cos(4.36*t)-.115*a);
    });
    m.brace(flipper);
    m.tube(flipper,blue,[[s*.156,.226,.153,0],[s*.267,.206,.153,.083,.097],
      [s*.369,.138,.101,.071,.114],[s*.451,.083,.024,.049,.093,deep],
      [s*.537,.062,-.078,0]],silk,m.compact?7:11);
    for(let i=-1;i<=1;i++)m.leaf(flipper,frost,[s*.298,.244,.139+i*.048],
      [s*.413,.163,.061+i*.064],[s*(.517-.024*Math.abs(i)),.082,-.043+i*.067],.011,.012,deep);
    const rear=m.part('finTip',tail,[s*.047,.163,-.527],(b,t,a)=>{
      b.rotation.y=-s*(.11+.236*Math.sin(4.367*t-.89)+.115*a);
      b.rotation.x=.15*Math.cos(4.33*t+s*.49);
    });
    m.brace(rear);
    m.tube(rear,blue,[[s*.031,.148,-.448,0],[s*.077,.161,-.575,.076,.071],
      [s*.145,.184,-.699,.051,.117],[s*.208,.211,-.804,.043,.087,deep],[s*.271,.251,-.881,0]],silk);
    for(let i=-1;i<=1;i++)m.leaf(rear,frost,[s*.077,.196,-.525],
      [s*(.155+.062*i),.227,-.711],[s*(.221+.056*i),.235,-.836+.058*i],.009,.014,blue);
  }
  const head=m.joint(trunk,[0,.311,.254],(b,t,a)=>{
    b.rotation.x=.078*Math.cos(3.83*t)-.204*a;
    b.rotation.y=(.19-.114*a)*Math.sin(1.88*t);
  });
  m.oval(head,blue,[0,.428,.343],[.262,.222,.251]);
  m.oval(head,frost,[0,.398,.433],[.227,.18,.187]);
  m.eyes(head,.135,.451,.572,.066,deep,.44);
  whiskers(m,head,.367,.631,.354);
  for(const s of pair){
    m.oval(head,'#ebadab',[s*.192,.382,.538],[.044,.022,.021],[0,s*.57,0],silk);
    m.gem(head,cream,[s*.063,.591,.492],[.021,.038,.023],s*.27,4);
  }
}

export function otter(m:FieldRig) {
  const water=m.light,brown='#704c46',chest='#efcc9b',dark='#482e39';
  m.range=.548; m.shadow=.394;
  const trunk=m.part('chest',0,[0,.248,-.049],(b,t,a)=>{
    b.rotation.x=.062*Math.cos(3.6*t)-.054*a;
    b.rotation.z=.047*Math.sin(3.65*t);
  });
  m.loft(trunk,brown,[[0,.057,-.084,0],[0,.131,-.078,.198,.196],[0,.289,-.052,.211,.205],
    [0,.463,-.026,.177,.161],[0,.581,.023,.149,.143],[0,.675,.066,0]],silk);
  m.oval(trunk,chest,[0,.316,.098],[.144,.247,.069],[.118,0,0],silk);
  const paddle=m.part('tail',trunk,[0,.187,-.185],(b,t,a)=>b.rotation.y=.256*Math.sin(t*3.27)*(1-.61*a));
  m.brace(paddle);
  const tip=m.joint(paddle,[.037,.085,-.463],(b,t)=>b.rotation.y=.267*Math.sin(t*3.27-1.01));
  m.tube(paddle,brown,[[0,.223,-.079,0],[0,.187,-.216,.097,.113],[.018,.103,-.383,.071,.103],
    [.036,.078,-.479,.062,.089,brown,tip],[.079,.076,-.648,.047,.071,dark,tip],[.11,.097,-.809,0,0,dark,tip]],silk);
  const head=m.joint(trunk,[0,.583,.04],(b,t,a)=>{
    b.rotation.y=.153*Math.sin(2.55*t)*(1-a);
    b.rotation.x=.067*Math.sin(t*3.03)+.101-.206*a;
  });
  m.oval(head,brown,[0,.707,.066],[.243,.207,.208]);
  m.oval(head,chest,[0,.675,.146],[.228,.162,.144]);
  for(const s of pair) {
    const ear=m.part('ear',head,[s*.184,.786,.016],(b,t)=>b.rotation.z=s*.224*Math.max(0,Math.sin(5.21*t+s))**6);
    m.oval(ear,dark,[s*.202,.82,.012],[.07,.075,.051]);
    m.oval(ear,chest,[s*.211,.82,.042],[.047,.046,.028]);
    const leg=m.joint(0,[s*.116,.21,-.044],(b,t,a)=>b.rotation.x=.126*Math.sin(5.29*t+s*1.57)*(1-a));
    m.oval(leg,brown,[s*.141,.144,-.026],[.092,.138,.146]);
    m.oval(leg,dark,[s*.137,.061,.068],[.099,.061,.143]);
    for(let i=-1;i<=1;i++)m.oval(leg,brown,[s*.142+.054*i,.058,.179-.021*Math.abs(i)],[.032,.03,.052]);
  }
  m.eyes(head,.109,.726,.253,.061,water,.36);
  whiskers(m,head,.652,.303,.263);
  // Both wrists and the glacier fragment travel together in the embrace.
  const cradle=m.part('arm',trunk,[0,.474,.129],(b,t,a)=>{
    b.rotation.x=-.088*Math.sin(3.61*t)-.199*a;
    b.position.y=.226+.014*Math.sin(3.62*t)+.044*a;
  });
  m.gem(cradle,water,[0,.393,.264],[.154,.18,.12],-.252,6);
  m.gem(cradle,'#a7e7ff',[.03,.415,.297],[.11,.163,.1],-.327,6);
  m.gem(cradle,'#e2ffff',[-.045,.46,.36],[.031,.061,.029],.286,4);
  for(const s of pair) {
    m.tube(cradle,brown,[[s*.137,.497,0,0],[s*.193,.473,.051,.074],
      [s*.209,.402,.158,.071],[s*.166,.369,.234,.058,.061,dark],[s*.119,.37,.286,0]],silk);
    m.oval(cradle,dark,[s*.132,.372,.278],[.062,.065,.071]);
    for(let i=-1;i<=1;i++)m.oval(cradle,brown,[s*.115,.363+.032*i,.322],[.045,.024,.027],[0,0,s*.23]);
  }
}
