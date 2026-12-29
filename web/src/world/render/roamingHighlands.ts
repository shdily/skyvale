import { cream, gold, ink, jewel, pair, silk, tau, type FieldRig, type Point } from './roamingRig';
import { barrel, foot, glance, muzzle, stride, whiskers } from './roamingHighlandParts';
import { highlandHound, highlandCat, glacierWhelp } from './roamingHighlandPride';
import { highlandRaptor } from './roamingHighlandPlumes';

/** True means the named species built its own rig. Leave unknown IDs intact
 * for the other ecology builders. The caller owns the single finish() call. */
export function buildHighlands(m:FieldRig):boolean {
  switch(m.id) {
    case 'sprout-fawn': deer(m,false); break;
    case 'aurora-deer': deer(m,true); break;
    case 'bloom-bunny': rabbit(m,false); break;
    case 'snow-bunny': rabbit(m,true); break;
    case 'thorn-hedgehog': hedgehog(m); break;
    case 'moss-bear': bear(m); break;
    case 'leaf-fox': highlandHound(m,'willow'); break;
    case 'stone-jackal': highlandHound(m,'stone'); break;
    case 'frost-fox': highlandHound(m,'frost'); break;
    case 'desert-lynx': highlandCat(m,'lynx'); break;
    case 'snow-leopard': highlandCat(m,'leopard'); break;
    case 'pharaoh-sphinx': highlandCat(m,'sphinx'); break;
    case 'glacier-whelp': glacierWhelp(m); break;
    case 'obsidian-roc': highlandRaptor(m,false); break;
    case 'frost-owl': highlandRaptor(m,true); break;
    default: return false;
  }
  return true;
}

function deer(m:FieldRig,aurora:boolean) {
  const c=aurora
    ? {top:'#74b6cf',bib:'#f4fffd',shade:'#344873',nose:'#292a54',iris:'#29beba'}
    : {top:'#cb8344',bib:cream,shade:'#76442b',nose:'#452932',iris:'#318151'};
  m.range=aurora?.63:.72;
  m.shadow=.55;
  const h=aurora?.89:.67, y=h+(aurora?.62:.47);
  const chest=barrel(m,c,h,.316,.29,.623,2.52);
  stride(m,c,h,.362,.171,.083,4.26,'hoof');
  m.loft(chest,c.top,[[0,h-.24,.34,0],[0,h-.11,.38,.224,.224],
    [0,h+.18,.444,.216,.205],[0,y-.06,.513,.154,.151],[0,y+.078,.542,0]]);
  m.leaf(chest,c.bib,[0,h-.17,.543],[0,h+.147,.639],[0,y-.027,.67],.11,.036,cream);
  const j=glance(m,chest,[0,y,.56],.35);
  m.oval(j,c.top,[0,y+.038,.628],[.257,.242,.266]);
  muzzle(m,j,c,y-.042,.757,.16,.258);
  m.eyes(j,.152,y+.057,.823,.064,c.iris,.61);
  const tail=m.part('tail',chest,[0,h+.152,-.476],(b,t)=>{b.rotation.y=.28*Math.sin(5.82*t);});
  m.leaf(tail,c.bib,[0,h+.115,-.396],[0,h+.221,-.589],[0,h+.344,-.633],.098,.064,c.top);
  for(const s of pair) {
    for(let i=0;i<6;i++) {
      const t=i/5;
      m.oval(chest,cream,[s*(.271-.068*(1-t)**2),h+.081+.084*(i%2),t*.502-.391],
        [.023,.031,.047],[0,0,s*.29]);
    }
    const ear=m.part('ear',j,[s*.154,y+.138,.561],(b,t,a)=>{
      b.rotation.z=s*(.21*a+.17*Math.max(0,Math.cos(t*3+s))**7);
    });
    m.leaf(ear,c.shade,[s*.107,y+.141,.591],[s*.316,y+.224,.538],
      [s*.482,y+.357,.496],.109,.058,c.top);
    m.leaf(ear,'#ffdbc2',[s*.173,y+.168,.625],[s*.317,y+.224,.597],
      [s*.433,y+.319,.534],.068,.022);
    const horn=m.joint(j,[s*.112,y+.183,.59],(b,t,a)=>{
      if(!aurora)b.rotation.x=-.91*a+.084*Math.sin(4.2*t);
    });
    if(!aurora) {
      m.tube(horn,'#845128',[[s*.094,y+.138,.618,0],[s*.125,y+.25,.599,.041],
        [s*.146,y+.391,.557,.029],[s*.153,y+.452,.543,0]]);
      m.leaf(horn,'#398a44',[s*.121,y+.313,.574],[s*.214,y+.457,.555],
        [s*.366,y+.567,.587],.106,.043,'#bce75c');
      m.tube(horn,'#eaf182',[[s*.135,y+.344,.61,0],[s*.211,y+.45,.6,.012],
        [s*.326,y+.54,.598,0]],silk,5);
      continue;
    }
    m.tube(horn,'#325280',[[s*.095,y+.154,.598,0],[s*.139,y+.266,.555,.06],
      [s*.297,y+.431,.481,.054],[s*.473,y+.516,.463,.042,.042,'#53d8d5'],
      [s*.628,y+.687,.48,.026],[s*.722,y+.889,.498,0]],jewel,8);
    for(let k=0;k<3;k++) {
      const x=.223+.164*k, rise=.366+.106*k;
      m.tube(horn,'#65dcd7',[[s*(x-.028),y+rise-.049,.482,0],[s*x,y+rise,.472,.039],
        [s*(x+.02),y+rise+.159,.485,.033],[s*(x-.047),y+rise+.318,.53,0]],jewel,7);
      const glint=m.joint(horn,[s*x,y+rise+.22,.51],(b,t)=>{
        b.rotation.y=t*.85;
        b.position.y=rise+.19+.051*Math.sin(t*2.23+s+k);
      });
      m.gem(glint,k===1?'#d9b0ff':'#91ffeb',[s*x,y+rise+.223,.512],[.038,.085,.029],s*.18);
    }
    m.leaf(horn,'#92fff3',[s*.12,y+.381,.526],[s*.34,y+.599,.436],
      [s*.577,y+.718,.512],.049,.024,'#c692fd',jewel);
  }
}

function rabbit(m:FieldRig,snow:boolean) {
  const c=snow
    ? {top:'#f7fdff',bib:'#c7efff',shade:'#7296ba',iris:'#4384bc',nose:'#b57083'}
    : {top:'#f6bf81',bib:cream,shade:'#b06747',iris:'#835284',nose:'#9b5452'};
  m.range=snow?.79:.43;
  m.shadow=.43;
  const chest=barrel(m,c,.367,.299,.295,.328,4.36);
  const j=glance(m,chest,[0,.565,.135],.29,3.12);
  m.oval(j,c.top,[0,.675,.174],[.32,.286,.271]);
  m.eyes(j,.151,.716,.389,.067,c.iris,.47);
  for(const s of pair) {
    const kick=m.joint(0,[s*.196,.273,-.137],(b,t,a)=>{
      const step=Math.max(0,Math.sin(t*6.31))**4*(1-a);
      b.rotation.x=.17*step;
      b.position.y=.273+.03*step;
    });
    m.oval(kick,c.top,[s*.211,.236,-.152],[.169,.211,.231],[-.43,0,0]);
    foot(m,kick,s*.249,-.027,.135,snow?.224:.191,c.bib,c.shade);
    const paw=m.part('arm',chest,[s*.181,.422,.131],(b,t,a)=>{
      b.rotation.x=-.36-.12*Math.sin(t*4.36+s)-.38*a;
    });
    m.oval(paw,c.top,[s*.171,.318,.202],[.09,.152,.094]);
    m.oval(paw,c.bib,[s*.159,.219,.245],[.09,.087,.098]);
    m.oval(j,c.bib,[s*.073,.591,.388],[.115,.084,.085]);
    const ear=m.part('ear',j,[s*.141,.842,.125],(b,t,a)=>{
      const flop=Math.sin(t*2.87+s*.32);
      b.rotation.set(-.08+.12*flop,.13*s*a,s*(.16*a-.105*flop));
    });
    const lop=!snow&&s<0;
    const mid:Point=[s*(lop?.291:.208),lop?1.128:1.234,snow?-.113:.062];
    const tip:Point=[s*(lop?.518:.285),lop?.937:snow?1.764:1.546,snow?-.266:.141];
    const inside=snow?'#81cef5':'#e78280';
    m.leaf(ear,c.top,[s*.116,.786,.132],mid,tip,.125,.087,c.top);
    m.leaf(ear,inside,[s*.145,.858,.19],[mid[0],mid[1],mid[2]+.081],
      [tip[0]-.02*s,tip[1]-.052,tip[2]+.021],.074,.032,snow?'#c2effd':'#ffcc9b');
    if(snow) {
      m.tube(ear,'#d9faff',[[s*.17,.946,.141,0],[s*.205,1.219,-.002,.012],
        [s*.26,1.534,-.106,0]],silk,5);
      for(let i=0;i<3;i++)m.gem(j,'#52aada',[s*(.194+.036*i),.626+.019*i,.377-i*.036],
        [.014,.022,.009],s*.43);
    }
  }
  m.oval(j,c.nose,[0,.623,.461],[.046,.027,.023]);
  whiskers(m,j,.602,.452,.419);
  m.oval(chest,c.bib,[0,.384,-.385],[.15,.16,.149]);
  if(!snow) for(let k=-2;k<=2;k++) {
    const x=.133*k, y=.932-.022*k*k, z=.336-.031*k*k;
    const color=k===0?'#dc6383':k%2?'#9953ad':'#ed8a3c';
    for(let i=0;i<5;i++) {
      const a=tau*i/5;
      m.oval(j,color,[x+.051*Math.sin(a),y+.051*Math.cos(a),z],
        [.038,.057,.019],[0,0,-a],silk);
    }
    m.gem(j,gold,[x,y,z+.029],[.042,.047,.028]);
  }
}

function hedgehog(m:FieldRig) {
  const c={top:'#ac7356',bib:'#f1cc98',shade:'#78412e',nose:ink,iris:'#489158'};
  m.shadow=.52;
  m.range=.215;
  const shell=barrel(m,c,.33,.316,.395,.476,3.86);
  m.oval(shell,'#286254',[0,.454,-.112],[.426,.363,.477]);
  const head=glance(m,shell,[0,.349,.235],.235,2.9);
  m.oval(head,c.bib,[0,.368,.346],[.271,.246,.23]);
  muzzle(m,head,c,.325,.45,.135,.225);
  m.eyes(head,.151,.407,.531,.046,c.iris,.46);
  for(const s of pair) {
    m.oval(head,c.top,[s*.21,.492,.345],[.095,.116,.068],[0,0,-s*.43]);
    m.oval(head,'#ec9d92',[s*.229,.491,.406],[.051,.067,.024]);
    for(const d of pair)foot(m,0,s*.206,d*.224,.097,.133,c.top,c.nose);
  }
  for(let row=0;row<5;row++) {
    const q=(row-2)*.419;
    const fan=m.part('ear',shell,[0,.447,-.111+.361*Math.sin(q)],(b,t,a)=>{
      b.rotation.x=(row-2)*(.061*a+.032*Math.sin(2.92*t+row));
      b.scale.y=1+.16*a;
    });
    for(let i=-4;i<=4;i++) {
      const u=i*.362+(row%2?.12:0);
      const dx=Math.sin(u)*Math.cos(q),dy=Math.cos(u)*Math.cos(q),dz=Math.sin(q);
      const at=(r:number):Point=>[dx*r,.446+dy*r*.89,-.113+dz*r*1.13];
      m.tube(fan,(row+i)%2?'#22504b':'#679047',[
        [...at(.298),0],[...at(.39),.091],[...at(.458),.073,.063,'#a7bf48'],
        [...at(.57+.045*Math.cos(i*3.1+row)),0,0,'#fff395']],silk,m.compact?5:7);
    }
  }
}

function bear(m:FieldRig) {
  const c={top:'#634535',shade:'#392f2c',nose:'#2a2230',bib:'#e7c799',iris:'#896027'};
  m.shadow=.882;
  m.range=.25;
  const chest=barrel(m,c,.686,.48,.525,.794,1.76);
  stride(m,c,.681,.414,.297,.187,2.03,'bear');
  const j=glance(m,chest,[0,.831,.511],.193,1.7);
  m.oval(j,c.top,[0,.91,.647],[.462,.396,.382]);
  m.oval(j,c.bib,[0,.795,.929],[.265,.183,.189]);
  muzzle(m,j,c,.819,.91,.238,.183);
  m.eyes(j,.205,.946,.975,.069,c.iris,.423);
  for(const s of pair) {
    m.oval(j,c.shade,[s*.321,1.183,.624],[.156,.149,.113]);
    m.oval(j,c.bib,[s*.326,1.193,.692],[.091,.091,.061]);
    m.leaf(chest,c.bib,[0,.351,.633],[s*.221,.475,.639],[s*.367,.713,.521],.073,.048);
  }
  m.oval(chest,'#265645',[0,1.02,-.15],[.536,.301,.692]);
  for(let k=-2;k<=2;k++)for(let u=-1;u<=1;u++) {
    const x=.29*u, y=1.267-.074*u*u-.053*k*k, z=.244*k-.127;
    const tuft=m.joint(chest,[x,y,z],(b,t)=>{b.rotation.z=.105*Math.sin(2.47*t+k+u*.61);});
    m.oval(tuft,(k+u)%2?'#448749':'#71a549',[x,y,z],[.208,.12,.193]);
    m.leaf(tuft,'#56883b',[x,y,z],[x+.044,y+.125,z-.057],
      [x+.114,y+.21+.041*Math.cos(u),z-.123],.048,.032,'#c5da5b');
    if(!u&&k<1)m.gem(tuft,'#ffdf82',[x,y+.13,z+.049],[.044,.062,.051],.49);
  }
}
