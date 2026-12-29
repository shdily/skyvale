import { FieldRig, blush, cream, gold, hide, ink, jewel, pair, silk, tau } from './roamingRig';

export function flower(m:FieldRig) {
  const wisp=m.id==='vale-wind',lily=m.id==='lily-sprite';
  m.range=.42; m.shadow=.48;
  const green=wisp?'#269b92':'#38a979',deep='#185468',pink='#ffad96',bright=m.light;
  const body=m.part('chest',0,[0,0,0],(bone,t,alert)=>{
    bone.position.y=.21+.104*Math.sin(3*t)+alert*.12;
    bone.rotation.set(-.19*alert,.24*(1-alert)*Math.sin(2.77*t),.116*Math.sin(t*2.56));
  });
  const skirt=m.joint(body,[0,.48,.013],(bone,t)=>{bone.rotation.y=.37*Math.sin(t*2.48);});
  const flowerBell=(joint:number,u:number,h:number,v:number)=>{
    m.loft(joint,cream,[[u,h-.103,v,0],[u,h-.081,v,.107,.107,pink],[u,h-.03,v,.075,.075],
      [u,h+.063,v,.072,.072],[u,h+.122,v,0]],silk,8);
    m.oval(joint,gold,[u,h-.104,v],[.038,.041,.038],undefined,jewel);
  };
  m.loft(skirt,green,[[0,.143,.002,0],[0,.18,.005,.224,.252,deep],[0,.31,0,.23,.203],
    [0,.489,0,.192,.227,bright],[0,.634,0,0]],silk);
  for(let i=0;i<7;i++){
    const a=tau*i/7,x=Math.sin(a),z=Math.cos(a);
    m.leaf(skirt,i%2===0?green:bright,[.11*x,.525,.11*z],[.232*x,.325,.232*z],
      [.359*x,.122,.359*z],.101,.072,deep);
    if(m.grown)flowerBell(skirt,x*.293,.184+.039*Math.cos(a*3),z*.293);
    if(wisp)m.leaf(skirt,green,[.167*x,.409,.167*z],[.31*x,.32,.31*z],
      [.46*x,.18,.46*z],.079,.041,cream);
  }
  const face=m.joint(body,[0,.568,.02],(bone,t)=>{
    bone.rotation.y=.116*Math.sin(t*2.88);
    bone.rotation.z=.12*Math.sin(t*2.04);
  });
  m.loft(face,cream,[[0,.376,.04,0],[0,.424,.041,.264,.247],[0,.524,.041,.399,.328],
    [0,.636,.038,.396,.354],[0,.779,.023,.362,.319],[0,.926,.01,.237,.197],[0,.942,0,0]],hide,m.compact?13:21);
  m.oval(face,green,[0,.835,-.012],[.423,.259,.392]);
  for(let i=0;i<7;i++) {
    const a=tau*i/7;
    m.oval(face,i%2===0?bright:'#a3dfb2',[.325*Math.sin(a),.854+.017*Math.sin(2*a),.315*Math.cos(a)],
      [.184,.125,.134],[.32,a,0],silk);
  }
  for(const s of pair){
    const arm=m.part('arm',body,[.229*s,.465,0],(bone,t,alert)=>{
      bone.rotation.z=s*(.26*Math.sin(3.92*t+s*.71)+.33*alert);
    });
    m.leaf(arm,green,[.158*s,.467,.029],[s*.361,.352,.067],[s*.62,.406,.02],.117,.103,bright);
    if(m.grown)m.leaf(arm,bright,[s*.204,.431,.01],[s*.449,.452,-.033],[s*.55,.613,-.102],.086,.063,green);
    if(wisp){
      const stream=m.part('tip',arm,[s*.606,.578,-.236],(bone,t)=>{
        bone.rotation.x=.28*Math.sin(t*2.54+s);
      });
      m.tube(arm,cream,[[s*.219,.46,-.16,0],[s*.517,.544,-.249,.098],
        [s*.748,.715,-.156,.077,.05,'#bcfff8',stream],[s*.805,.928,-.19,.046,.032,green,stream],
        [s*.721,1.094,-.223,0]],silk);
      m.leaf(arm,green,[s*.25,.387,-.059],[s*.443,.298,-.03],[s*.817,.295,-.01],.089,.043,cream);
    }
    const leaf=m.part('ear',face,[0,1.022,0],(bone,t)=>{bone.rotation.z=.167*Math.sin(t*3.16+s);});
    m.leaf(leaf,green,[0,.975,.005],[s*.191,1.184,.039],[s*.502,1.285,-.019],.148,.077,bright);
    m.leaf(leaf,bright,[s*.03,1.039,.086],[s*.198,1.163,.116],[s*.415,1.257,.045],.026,.011,green);
    if(lily) {
      // Two pendant lily sprays sway independently above the little bells
      // already sewn into the skirt.
      m.tube(leaf,green,[[s*.105,1.022,.052,0],[s*.291,1.306,.117,.022],
        [s*.485,1.334,.157,.019],[s*.575,1.217,.199,.018],[s*.579,1.116,.211,0]],silk);
      flowerBell(leaf,s*.579,1.112,.211);
      m.leaf(leaf,'#ffc4bb',[s*.086,1.039,.147],[s*.174,1.186,.223],[s*.201,1.385,.212],.098,.064,cream);
    }
    if(wisp) {
      m.tube(face,gold,[[0,1.038,.291,0],[s*.167,1.137,.231,.022],
        [s*.321,1.37,.08,.024],[s*.241,1.505,.055,.021],[0,1.59,.06,.018],[0,1.576,.067,0]],jewel);
      for(let i=0;i<3;i++)m.leaf(face,i===0?green:'#a3e4c4',[s*.204,.925,-.015],
        [s*(.348+.069*i),1.08-.087*i,-.058],[s*(.569+.087*i),1.435-.205*i,-.075],.092,.061,cream);
    }
    m.oval(face,blush,[s*.268,.553,.307],[.061,.028,.019],[0,s*.611,.21*s]);
  }
  if(wisp){
    m.gem(face,gold,[0,1.43,.088],[.096,.18,.068]);
    m.gem(face,'#f7ffff',[0,1.448,.135],[.071,.133,.049]);
  }
  m.gem(face,deep,[0,.944,.437],[.117,.142,.046]);
  m.gem(face,wisp?gold:pink,[0,.944,.464],[.087,.111,.04]);
  m.eyes(face,.156,.635,.374,.09,green);
  if(wisp){
    const lips=m.joint(face,[0,.527,.39],(bone,t)=>{bone.scale.y=.63+.31*Math.sin(t*5.93);});
    m.oval(lips,ink,[0,.527,.39],[.051,.059,.016]);
    m.oval(lips,pink,[0,.505,.4],[.034,.022,.008]);
  }else m.smile(face,.552,.39,.069);
  const bell=m.joint(body,[0,.409,.253],(bone,t)=>{
    bone.rotation.z=.287*Math.sin(t*3.78);
  });
  if(m.grown){
    m.oval(bell,gold,[0,.333,.297],[.094,.103,.085],undefined,jewel);
    m.oval(bell,ink,[0,.297,.374],[.019,.023,.011]);
  }else{
    // The uncloaked bud wraps its entire lower half around a wind chime.
    m.loft(bell,'#d97532',[[0,.087,.203,0],[0,.096,.204,.174,.175],[0,.123,.205,.184,.183,gold],
      [0,.163,.214,.137,.139],[0,.303,.218,.128,.135,gold],[0,.383,.214,.081,.099],
      [0,.408,.211,0]],jewel);
    m.oval(bell,cream,[0,.074,.214],[.065,.061,.064],undefined,jewel);
    m.gem(bell,deep,[0,.218,.359],[.047,.061,.029]);
  }
}

export function golem(m:FieldRig) {
  const fire=['ember-loam','molten-core'].includes(m.id),moss=m.id.startsWith('moss-');
  const idol=m.id==='moss-idol',lava=m.id==='molten-core';
  const deep=fire?'#592340':moss?'#2c5353':'#604456';
  const coat=fire?lava?'#932b38':'#c44836':moss?idol?'#476d5b':'#648950':'#af7954';
  const gem=fire?'#ffc03d':moss?'#c5e761':'#6edfc6';
  const body=m.part('chest',0,[0,.197,0],(bone,t,alert)=>{
    bone.position.y=.197+.026*Math.sin(2.96*t);
    bone.rotation.set(.07*Math.sin(3.24*t)-alert*.163,.22*Math.sin(1.6*t)*(1-alert),0);
  });
  m.shadow=.74;
  const top=idol?1.254:m.grown?1.16:1.002;
  m.loft(body,m.light,[[0,.15,0,0],[0,.202,0,.346,.334],[0,.428,.024,.483,.398],
    [0,.624,.005,.497,.418],[0,top-.14,0,idol?.493:.431,.377],
    [0,top,0,idol?.407:.293,.236,coat],[0,top+.041,0,0]],hide,idol?8:10);
  m.loft(body,deep,[[0,.387,.277,0],[0,.432,.302,.301,.154],[0,.619,.281,.408,.203],
    [0,.714,.293,.263,.162],[0,.75,.266,0]],hide,9);
  m.eyes(body,.174,.563,.446,.083,gem);
  m.smile(body,.488,.479,.063);
  m.gem(body,deep,[0,.827,.398],[.122,.16,.062]);
  m.gem(body,gem,[0,.82,.439],[.088,.121,.067]);
  if(lava) {
    const core=m.joint(body,[0,.306,.399],(bone,t)=>{
      bone.scale.setScalar(.93+.076*Math.sin(t*5.6));
    });
    m.gem(body,deep,[0,.311,.373],[.216,.159,.118]);
    m.gem(core,'#ff723c',[0,.307,.426],[.189,.143,.105]);
    m.gem(core,'#ffdb60',[0,.309,.479],[.143,.111,.09]);
    m.gem(core,'#fff8ad',[0,.311,.532],[.076,.069,.062]);
  }else if(fire)m.gem(body,'#ff854d',[0,.309,.393],[.091,.115,.057]);
  for(const s of pair) {
    m.loft(0,deep,[[.208*s,0,.026,0],[.219*s,.012,.027,.174,.219],[.211*s,.16,.018,.162,.181],
      [.198*s,.25,0,.107,.125,coat],[.192*s,.34,0,0]],hide,8);
    m.gem(0,coat,[s*.207,.114,.188],[.096,.069,.057]);
    const arm=m.part('arm',body,[s*.371,.539,-.02],(bone,t,alert)=>{
      bone.rotation.x=.36*Math.sin(t*2.78+s);
      bone.rotation.z=s*(.126*Math.cos(t*2.06)+.341*alert);
    });
    m.oval(arm,coat,[s*.468,.457,-.057],[.138,.111,.12]);
    m.loft(arm,deep,[[s*.535,.213,0,0],[s*.576,.23,.018,.129,.147],[s*.621,.363,.015,.173,.177],
      [s*.592,.476,.02,.132,.136,coat],[s*.535,.5,0,0]],hide,8);
    m.gem(arm,coat,[s*.601,.355,.161],[.121,.108,.058]);
    if(m.grown){
      m.loft(arm,coat,[[s*.489,.372,-.042,0],[s*.606,.498,-.021,.213,.249],
        [s*.606,.669,-.019,.157,.152,m.light],[s*.6,.753,-.013,0]],hide,7);
      m.gem(arm,gem,[s*.631,.584,.197],[.072,.068,.047]);
      m.leaf(body,coat,[s*.252,.794,0],[s*.469,.93,-.01],[s*.583,1.214,.025],.106,.148,m.light);
    }
    if(fire)m.tube(body,gem,[[s*.179,.322,.359,0],[s*.288,.405,.342,.022],[s*.382,.352,.247,.019],
      [s*.409,.456,.241,0]],jewel);
    if(lava) {
      m.gem(arm,deep,[s*.643,.619,-.119],[.216,.265,.177],-s*.47);
      m.gem(arm,'#ffad35',[s*.686,.679,-.04],[.165,.226,.121],-s*.47);
      for(let i=0;i<3;i++)m.gem(arm,coat,[s*(.534+i*.086),.311,.137],[.058,.108,.068]);
      const sparks=m.joint(body,[s*.45,.797,0],(bone,t)=>{
        const arc=(t*.783+(s+1)*.25)%1;
        bone.position.y=.59+arc*.679;
        bone.position.x=s*(.55+arc*.27);
        bone.rotation.z=arc*s*1.94;
        bone.scale.setScalar(.1+.94*Math.sin(arc*Math.PI));
      });
      m.gem(sparks,gold,[s*.45,.803,0],[.032,.089,.039],.23*s);
      m.gem(sparks,'#ff7541',[s*.547,.693,-.019],[.022,.052,.022],-.25*s);
    }
    if(idol){
      // Weathered runic bands on a stone pillar, with hanging vines at
      // different lengths. Keep their edges clear of the moving forearms.
      m.tube(body,deep,[[s*.383,.572,.198,0],[s*.374,.805,.231,.035],
        [s*.371,.947,.213,.038],[s*.228,.967,.327,.039],[s*.116,.986,.349,0]],hide,6);
      m.tube(body,gem,[[s*.383,.649,.234,0],[s*.363,.805,.266,.017],
        [s*.356,.942,.249,.021],[s*.22,.95,.354,.022],[s*.139,.953,.373,0]],jewel,6);
      for(let i=0;i<3;i++)m.gem(body,gem,[s*(.05+.097*i),.287+.02*i,.365-.019*i],
        [.042,.071,.028],.16*s);
      m.tube(body,coat,[[s*.281,top-.098,-.018,0],[s*.377,top-.043,.172,.039],
        [s*.475,top-.185,.175,.027],[s*.484,top-.33+.057*s,.147,0]],silk);
      m.leaf(body,'#86bb61',[s*.451,top-.147,.184],[s*.507,top-.236,.206],
        [s*.503,top-.35+.029*s,.181],.065,.04,gem);
    }
  }
  if(fire){
    for(let i=-1;i<=1;i++){
      const h=top+(i===0?.548:.365);
      const flame=m.joint(body,[i*.172,top-.094,0],(bone,t)=>{
        bone.rotation.z=.133*Math.sin(6.65*t+i);
        bone.scale.y=1+.128*Math.sin(t*8.62+i*2);
      });
      m.loft(flame,'#ff6434',[[i*.156,top-.149,0,0],[i*.161,top+.006,0,.168,.165],
        [i*.189,h-.25,0,.155,.127,gem],[i*.163+.06,h-.13,0,.1,.083,gold],
        [i*.255-.057,h,-.009,0,0,'#fff7ad']],silk);
      m.leaf(flame,'#fffaa2',[i*.145,top-.03,.137],[i*.162,top+.106,.15],[i*.17+.042,h-.131,.066],.062,.036);
    }
  }else if(moss){
    for(let i=0;i<9;i++){
      const a=tau*i/9;
      m.oval(body,i%3===0?'#76bb60':'#8ac966',[.289*Math.sin(a),top-.043+.058*Math.sin(a*4),.228*Math.cos(a)],
        [.18,.132,.153]);
    }
    m.oval(body,'#648950',[0,top+.04,0],[.311,.115,.188]);
    if(idol) {
      m.loft(body,coat,[[0,top-.191,0,0],[0,top-.16,0,.566,.408],
        [0,top-.116,0,.549,.409,deep],[0,top-.076,0,.513,.365],[0,top-.049,0,0]],hide,8);
      m.loft(body,deep,[[0,top,0,0],[0,top+.069,0,.198,.137],
        [0,top+.349,0,.138,.085,coat],[0,top+.474,0,0]],hide,6);
      m.gem(body,gem,[0,top+.279,.089],[.074,.139,.042]);
    }else{
      const sprout=m.joint(body,[0,top,0],(bone,t)=>{bone.rotation.z=.186*Math.sin(t*3.2);});
      for(const s of pair)m.leaf(sprout,'#77b961',[0,top+.046,0],[s*.119,top+.241,.04],
        [s*.294,top+.351+s*.058,-.041],.095,.062,gem);
      for(const s of pair) {
        const x=s*.268,h=.863+s*.084;
        m.tube(body,cream,[[x*.89,h-.24,-.221,0],[x,h-.177,-.279,.039],[x,h,-.345,.045],[x,h+.074,-.358,0]]);
        m.loft(body,cream,[[x,h-.015,-.357,0],[x,h,-.358,.177,.161],[x,h+.042,-.359,.173,.156,'#de6b53'],
          [x,h+.102,-.361,.11,.104,'#ffae70'],[x,h+.14,-.363,0]],silk,9);
        m.oval(body,cream,[x+s*.084,h+.087,-.428],[.024,.021,.032]);
      }
    }
  }else{
    for(const s of pair){
      m.gem(body,coat,[s*.245,.838,.311],[.085,.061,.042],-.35*s);
      for(let k=0;k<3;k++)m.gem(body,k?'#a47054':'#ebd5ad',
        [s*(.293+.049*k),.368+.041*k,.304-.029*k],[.034,.026,.027],.15*s);
    }
    m.gem(body,m.light,[0,top,-.042],[.208,.124,.189]);
    m.gem(body,gem,[0,top+.07,.025],[.074,.135,.071],-.24);
  }
}
