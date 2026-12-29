import { cream, gold, ink, jewel, pair, silk, type FieldRig, type Point } from './roamingRig';

/** Folded temple wings. Each tier follows the shoulder, with a second hinge
 * at the wrist for the long, gilded primaries behind the mane. */
export function mantle(m:FieldRig,chest:number) {
  for(const s of pair) {
    const shoulder=m.part('wing',chest,[s*.264,.944,.166],(b,t,a)=>{
      b.rotation.z=s*(.034*Math.sin(2.24*t)+.19*a);
      b.rotation.y=s*(-.11*a+.068*Math.sin(1.85*t));
    });
    const wrist=m.part('wingTip',shoulder,[s*.583,1.262,-.221],(b,t,a)=>{
      b.rotation.x=.097*Math.sin(2.24*t-.62)+.18*a;
    });
    m.leaf(shoulder,'#223565',[s*.245,.793,.183],[s*.483,1.117,-.043],
      [s*.713,1.44,-.398],.216,.102,'#246d89');
    for(let i=0;i<7;i++) {
      const q=i/6;
      const at:Point=[s*(.373+.174*q),.93+.311*q,.084-.317*q];
      const end:Point=[s*(.563+.457*q),.804+.936*q,-.872+.319*q];
      const mid:Point=[s*(.574+.227*q),.934+.542*q,-.388];
      m.leaf(wrist,i%2?'#317b98':'#244c7b',at,mid,end,.106,.053,gold);
      m.leaf(shoulder,gold,at,[s*(.483+.122*q),1.021+.253*q,-.121-.067*q],
        mid,.067,.037,'#42b6b5',jewel);
    }
    m.gem(shoulder,gold,[s*.423,1.033,.107],[.129,.207,.108],-.57*s,6);
    m.gem(shoulder,'#499ece',[s*.463,1.038,.173],[.07,.119,.065],-.57*s);
  }
}

function flightFeathers(m:FieldRig,body:number,owl:boolean,s:number) {
  const pale=owl?'#dbeafd':'#514577', dark=owl?'#7388aa':'#242341';
  const speed=owl?3.24:4.31;
  const wing=m.part('wing',body,[s*.225,.746,-.008],(b,t,a)=>{
    b.rotation.z=s*(.123+.323*Math.sin(t*speed)-.059*a);
    b.rotation.y=s*(.125+.103*Math.cos(t*speed));
  });
  const wrist=m.part('wingTip',wing,[s*.821,.917,-.125],(b,t,a)=>{
    b.rotation.z=s*(.194*Math.sin(speed*t-.855)+.133*a);
    b.rotation.y=s*(.08+.12*Math.sin(speed*t-.78));
  });
  m.leaf(wing,dark,[s*.122,.668,-.001],[s*.552,.821,-.086],
    [s*1.053,.916,-.224],.159,.302,pale);
  m.leaf(wrist,pale,[s*.627,.866,-.101],[s*.989,.911,-.123],
    [s*(owl?1.36:1.57),.947,-.231],.133,.238,dark);
  for(let i=0;i<9;i++) {
    const u=i/8;
    const radius=owl?.85+.18*Math.sin(u*3.1416):1.33-.257*u;
    const angle=.03+1.334*u;
    const root:Point=[s*(.93-u*.46),.903-.065*u,.066-.159*u];
    const end:Point=[root[0]+s*radius*Math.cos(angle),.911+.198*(1-u)-.18*u,
      root[2]-radius*Math.sin(angle)];
    const mid:Point=[.47*root[0]+.53*end[0],.961-.096*u,.5*root[2]+.5*end[2]];
    const joint=i>6?wing:wrist;
    if(owl) {
      m.tube(joint,pale,[[...root,0],[...mid,.072,.141],
        [mid[0]*.24+end[0]*.76,mid[1]*.27+end[1]*.73,mid[2]*.24+end[2]*.76,.057,.124,dark],
        [end[0],end[1],end[2],.033,.088,cream],
        [end[0]+s*.081*Math.cos(angle),end[1],end[2]-.081*Math.sin(angle),0]],silk);
    } else {
      m.tube(joint,i%2?ink:dark,[[...root,0],[...mid,.071,.136,pale],
        [mid[0]*.56+end[0]*.44,mid[1],mid[2]*.56+end[2]*.44,.049,.101,'#302a53'],
        [...end,0,0,'#95bce8']],jewel,6);
    }
    const cover:Point=[s*(.46+.853*(1-u)),1.041-.212*u,-.22-.403*u];
    m.leaf(joint,owl?cream:'#483f6c',root,
      [(cover[0]+root[0])*.5,root[1]+.089,(cover[2]+root[2])*.5],
      cover,.061,.113,owl?'#a5c3e0':'#9186c9');
  }
}

export function highlandRaptor(m:FieldRig,owl:boolean) {
  const hood=owl?'#afc6df':'#353253', bib=owl?'#f8fcff':'#9483be';
  m.range=owl?.636:1.32;
  m.shadow=owl?.538:.502;
  const body=m.part('chest',0,[0,0,0],(b,t,a)=>{
    // The larger raptor dips its beak as it approaches an offered hand.
    const bow=owl?0:a*a;
    b.position.y=(owl?.718:.942)+.104*Math.sin(t*(owl?3.24:4.31)-1.69)+.117*a-.265*bow;
    b.rotation.x=-.059+.058*Math.sin(t*2.316)-.076*a+.171*bow;
    b.rotation.z=.05*Math.sin(t*1.437);
  });
  m.loft(body,bib,[[0,.147,-.285,0],[0,.289,-.181,.19,.235],
    [0,.492,-.083,.317,.361],[0,.705,.006,owl?.373:.323,.381,hood],
    [0,.907,.079,.263,.248,hood],[0,1.004,.149,0]]);
  const head=m.joint(body,[0,.836,.155],(b,t,a)=>{
    const look=owl?Math.tanh(3.3*Math.sin(t*1.92))*.874:.28*Math.sin(2.02*t);
    b.rotation.set(.052*Math.sin(t*3.12)-.087*a,look*(1-a),
      (owl?.124:.047)*Math.sin(t*1.814),'YXZ');
  });
  const y=owl?1.047:.99;
  m.oval(head,hood,[0,y,.214],owl?[.457,.382,.312]:[.308,.277,.296]);
  for(const s of pair){
    flightFeathers(m,body,owl,s);
    if(owl) {
      m.oval(head,'#6f81aa',[s*.184,y,.431],[.235,.271,.121],[0,s*.17,-s*.157]);
      m.oval(head,cream,[s*.187,y,.46],[.212,.246,.126],[0,s*.17,-s*.157]);
      m.oval(head,'#353755',[s*.169,y+.007,.548],[.143,.152,.053]);
      m.leaf(head,hood,[s*.155,y+.155,.243],[s*.311,y+.288,.201],
        [s*.452,y+.454,.169],.124,.062,'#edf7ff');
      for(let i=0;i<3;i++)m.leaf(body,'#7d98b9',[s*.028,.637-.089*i,.282-.038*i],
        [s*.104,.601-.094*i,.294-.057*i],[s*.195,.636-.102*i,.23-.063*i],.027,.015);
    } else {
      m.leaf(head,ink,[s*.071,1.037,.488],[s*.185,1.082,.44],
        [s*.364,1.153,.21],.071,.049,'#8b79b4',jewel);
      for(let i=0;i<3;i++)m.leaf(head,'#64538a',[s*.099,y+.067,.125],
        [s*(.153+i*.039),y+.202-.11*i,-.059],
        [s*(.157+i*.068),y+.331-.173*i,-.32],.091,.059,'#252745',jewel);
      m.gem(body,gold,[s*.096,.689,.357],[.094,.124,.049],s*.376,8);
    }
    const leg=m.joint(body,[s*.131,.416,-.007],(b,t,a)=>{
      b.rotation.x=.362-.31*a+.097*Math.sin(3.8*t+s);
    });
    m.oval(leg,hood,[s*.14,.303,-.052],[.108,.148,.104]);
    m.tube(leg,gold,[[s*.128,.342,-.067,0],[s*.131,.209,-.07,.057],
      [s*.136,.129,.019,.062],[s*.135,.115,.05,0]]);
    for(let i=-1;i<=1;i++){
      const x=s*.131+i*.067;
      m.tube(leg,gold,[[s*.138,.137,.016,0],[x,.091,.096,.031],
        [x,.08,.163,.022,.022,ink],[x,.027,.193,0]],jewel,6);
    }
  }
  m.eyes(head,owl?.166:.148,y+.003,owl?.588:.459,owl?.092:.062,owl?'#f0a945':'#d2872b',owl?.129:.445);
  const z=owl?.525:.466;
  m.tube(head,gold,[[0,y+.051,z-.062,0],[0,y,z,.084,.091],
    [0,y-.023,z+(owl?.086:.164),.061,.082],[0,y-.069,z+(owl?.12:.213),.041],
    [0,y-.15,z+(owl?.11:.197),0,0,ink]],jewel,9);
  const tail=m.part('tail',body,[0,.449,-.288],(b,t)=>{
    b.rotation.y=.195*Math.sin(t*1.879);
    b.rotation.x=-.156+.116*Math.sin(t*2.63);
  });
  for(let k=-3;k<=3;k++)m.leaf(tail,k%2?hood:bib,[0,.589,-.153],
    [k*.084,.392,-.551],[k*.127,.211,(owl?-.861:-1.234)+.021*k*k],
    .09,.051,owl?'#94b5da':'#383559');
}
