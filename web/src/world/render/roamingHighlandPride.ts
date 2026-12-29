import { cream, gold, ink, jewel, pair, silk, tau, type FieldRig, type Point } from './roamingRig';
import { barrel, ears, glance, muzzle, stride, whiskers } from './roamingHighlandParts';
import { mantle } from './roamingHighlandPlumes';

type Hound='stone'|'willow'|'frost';
type Cat='sphinx'|'leopard'|'lynx';

export function highlandHound(m:FieldRig,kind:Hound) {
  const stone=kind==='stone', willow=kind==='willow';
  const c=stone?{top:'#ad6240',bib:'#f0c891',nose:'#27203a',shade:'#412946',iris:'#f1b043'}:
    willow?{top:'#6cb15b',bib:'#f6f1c9',nose:'#503e43',shade:'#25594d',iris:'#229376'}:
    {top:'#e5f2ff',bib:'#fffafa',nose:'#2b325b',shade:'#759bc7',iris:'#358aca'};
  m.range=stone?.516:.74;
  m.shadow=.543;
  const h=stone?.686:.528, y=h+.248;
  const chest=barrel(m,c,h,stone?.242:.277,.277,.578,3);
  stride(m,c,h,.334,.162,.092,4.77);
  const j=glance(m,chest,[0,y-.083,.417],.328,2.43);
  m.loft(j,c.bib,[[0,y-.253,.531,0],[0,y-.16,.518,.271,.183],
    [0,y+.009,.53,.323,.269,c.top],[0,y+.196,.483,.222,.202,c.top],
    [0,y+.26,.483,0,0,c.top]]);
  muzzle(m,j,c,y-.094,.635,.157,stone?.318:.212);
  m.eyes(j,.154,y+.011,.754,.066,c.iris,.455);
  ears(m,j,c,.152,y+.111,.454,stone?.49:.336,stone?.059:.133,stone?'#f4c979':'#efb0ad');
  for(const s of pair) {
    for(let i=0;i<3;i++)m.leaf(j,c.top,[s*.135,y+.035,.54],
      [s*(.238+i*.016),y+.01-i*.058,.528],[s*(.389-.034*i),y+.05-.091*i,.456],
      .079,.09,c.bib);
    if(stone) {
      m.leaf(j,ink,[s*.071,y+.079,.754],[s*.154,y+.117,.718],[s*.249,y+.144,.632],.035,.029);
      m.tube(j,c.nose,[[s*.096,y-.07,.853,0],[s*.093,y-.121,.874,.039],
        [s*.094,y-.203,.865,.025],[s*.086,y-.247,.903,0]],jewel,6);
      for(let k=0;k<3;k++)m.gem(chest,'#5e4151',[s*(.155+.043*k),h+.112-k*.019,.287],
        [.089,.188,.089],-s*(.63+.192*k));
    } else {
      m.leaf(chest,c.bib,[0,h-.264,.371],[s*.133,h-.031,.497],
        [s*.262,h+.136,.449],.109,.074);
    }
  }
  if(stone) {
    const chain=m.joint(chest,[0,h+.063,-.447],(b,t)=>{b.rotation.y=.292*Math.sin(3.71*t);});
    m.tube(chain,c.top,[[0,h+.071,-.373,0],[0,h+.116,-.561,.104],
      [0,h+.035,-.739,.092],[0,h-.176,-.863,.081,.075,c.shade],
      [0,h-.233,-1.021,.047],[0,h-.161,-1.179,0]]);
    m.gem(chest,gold,[0,h-.044,.556],[.074,.123,.036]);
    return;
  }
  const tail=m.part('tail',chest,[0,h+.053,-.409],(b,t,a)=>{
    b.rotation.set(.153*a+.048*Math.sin(3*t),.253*Math.sin(t*2.19),.105*Math.sin(t*1.73));
  });
  if(willow) {
    m.tube(tail,c.shade,[[0,h,-.336,0],[0,h+.078,-.505,.087],
      [0,h+.184,-.648,.117],[.034,h+.323,-.813,.091],[.054,h+.41,-.926,0]]);
    for(let k=-3;k<=3;k++) {
      const twig=m.part('tailTip',tail,[0,h+.178,-.66],(b,t)=>{
        b.rotation.set(.14*Math.sin(3.77*t+k*.421),.098*Math.sin(2.718*t+k),0);
      });
      const x=.119*k, q=h+.546-.031*k*k;
      m.tube(twig,'#488345',[[0,h+.136,-.627,0],[x*.28,h+.313,-.821,.037],
        [x*.741,q,-.994,.031],[x,q-.03,-1.157,.021],
        [x*1.124,q-.263,-1.302,0]],silk,6);
      for(let i=0;i<3;i++)m.leaf(twig,k%2?'#80c854':'#349057',
        [x*(.65+i*.18),q-.039*i,-.966-.121*i],
        [x+.051*(i%2?-1:1),q-.128-i*.124,-1.138-i*.108],
        [x*1.2,q-.327-.157*i,-1.228-.104*i],.084,.031,'#e1ee76');
    }
  } else {
    m.tube(tail,c.top,[[0,h,-.341,0],[0,h+.049,-.504,.124],
      [0,h+.117,-.742,.221],[0,h+.247,-.891,.236],
      [0,h+.406,-.983,.16,.16,c.shade],[0,h+.546,-.926,.074],
      [0,h+.647,-.891,0]]);
    const flower=m.joint(tail,[0,h+.577,-.92],(b,t)=>{b.rotation.z=.28*Math.sin(t*1.2);});
    for(let k=0;k<6;k++) {
      const a=tau*k/6;
      m.gem(flower,k%2?'#73dff6':'#aac4ff',[.101*Math.sin(a),h+.612+.101*Math.cos(a),-.92],
        [.069,.147,.044],-a,6);
    }
    m.gem(flower,cream,[0,h+.611,-.894],[.09,.097,.087]);
  }
}

export function highlandCat(m:FieldRig,kind:Cat) {
  const lion=kind==='sphinx', snow=kind==='leopard';
  const c=lion?{top:'#dfa153',bib:'#ffe79e',shade:'#38356b',nose:'#6f3d42',iris:'#50babb'}:
    snow?{top:'#c4d4df',bib:'#fffafa',shade:'#404962',nose:'#885963',iris:'#5798a3'}:
    {top:'#ca8755',bib:cream,shade:'#562e3d',nose:'#70434a',iris:'#f39838'};
  const h=lion?.734:snow?.536:.614, y=h+(lion?.449:.277);
  const frame:Point=[0,y-.117,.498];
  m.range=lion?.237:snow?.76:.485;
  m.shadow=lion?.814:.617;
  const chest=barrel(m,c,h,lion?.389:.285,lion?.381:.309,snow?.722:.626,2.62);
  stride(m,c,h,snow?.441:.359,lion?.242:.19,lion?.151:.109,snow?4.856:3.792,snow?'snow':'paw');
  // Lower the heavy mane from the base of the neck while retaining the
  // smaller eye-level glance. Paws and folded wings stay on their own frame.
  const neck=lion?m.joint(chest,[0,h+.104,.242],(b,_t,a)=>{
    b.rotation.x=.275*a*a;
  }):chest;
  const j=glance(m,neck,frame,lion?.177:.374);
  if(lion) {
    m.oval(j,'#96483b',[0,y-.102,.475],[.484,.498,.365]);
    for(let k=0;k<11;k++) {
      const a=tau*k/11;
      m.leaf(j,k%2?'#9a3e39':'#ce6336',[0,y-.069,.479],
        [.369*Math.sin(a),y-.081+.386*Math.cos(a),.543],
        [.541*Math.sin(a),y-.095+.566*Math.cos(a),.417],.158,.148,'#e8903e');
    }
    m.gem(j,gold,[0,y+.427,.634],[.126,.164,.071],0,8);
    m.gem(j,'#3fb5bc',[0,y+.431,.692],[.051,.086,.042]);
    mantle(m,chest);
  } else ears(m,j,c,.192,y+.111,.512,snow?.189:.213,.067,snow?'#b395b0':'#f5b189',!snow);
  m.oval(j,c.top,[0,y,.566],[.338,.297,.305]);
  m.eyes(j,.158,y+.029,.827,.068,c.iris,.447);
  for(const s of pair) {
    m.oval(j,c.bib,[s*.086,y-.076,.826],[.119,.093,.086]);
    m.leaf(j,c.shade,[s*.055,y+.114,.848],[s*.135,y+.149,.796],[s*.241,y+.159,.674],.028,.017);
    if(lion) {
      for(let i=0;i<6;i++) {
        m.oval(j,i%2?gold:'#224881',[s*(.315+.014*i),y+.22-i*.102,.596],
          [.123,.078,.142],[0,-s*.22,.064*s]);
      }
      m.gem(j,'#168eb5',[s*.403,y-.371,.642],[.071,.14,.063]);
    } else if(snow) {
      for(let i=0;i<5;i++) {
        const z=-.421+i*.192;
        const x=.307*Math.sqrt(1-(z/.72)**2);
        const y0=h+(i%2?.105:.006);
        for(let k=0;k<4;k++){
          const a=k*1.571;
          m.oval(chest,c.shade,[s*(x-(i%2?.011:0)),y0+.047*Math.sin(a),z+.057*Math.cos(a)],
            [.019,.037,.036]);
        }
      }
      for(let k=0;k<4;k++)m.oval(j,c.shade,[s*(.19+.032*k),y-.039-.03*(k%2),.787-.042*k],
        [.028,.022,.016],[0,s*.63,0]);
    } else {
      for(let k=0;k<3;k++)m.leaf(j,k===2?c.shade:c.bib,[s*.184,y+.083,.566],
        [s*.295,y-.035-k*.049,.598],[s*(.433-k*.043),y-.076-.121*k,.552],
        .069,.087,k===2?ink:cream);
      for(let k=0;k<3;k++)m.oval(chest,c.shade,[s*.297,h+.015,.158-k*.167],
        [.025,.099,.029],[.23,0,0]);
    }
  }
  m.oval(j,c.nose,[0,y-.043,.902],[.055,.034,.023]);
  m.smile(j,y-.112,.884,.057);
  whiskers(m,j,y-.063,.885,.434);
  const tail=m.part('tail',chest,[0,h+.054,-.48],(b,t)=>{
    b.rotation.y=.276*Math.sin(t*2.341);
    b.rotation.x=.078*Math.sin(t*3);
  });
  if(kind==='lynx'){
    m.tube(tail,c.top,[[0,h,-.392,0],[0,h+.066,-.582,.123],
      [0,h+.154,-.752,.106,.106,c.shade],[0,h+.213,-.816,0]]);
  } else {
    const tip=m.part('tailTip',tail,[0,h-.167,-1.021],(b,t,a)=>{
      b.rotation.y=.345*Math.sin(t*2.417-.83);
      b.rotation.x=.236*a;
    });
    const r=lion?.058:.136;
    m.tube(tail,c.top,[[0,h,-.475,0],[0,h+.055,-.689,r],[0,h-.021,-.863,r,r,c.shade],
      [0,h-.167,-1.021,r,r,c.top],[.02,h-.223,-1.191,r,r,snow?c.shade:c.top,tip],
      [.105,h-.167,-1.376,r,r,c.top,tip],[.249,h-.011,-1.452,r,r,c.shade,tip],
      [.304,h+.14,-1.453,0,0,c.shade,tip]],silk,12);
    if(lion)m.leaf(tip,'#c6592d',[.192,h-.047,-1.427],[.322,h+.091,-1.46],
      [.24,h+.332,-1.42],.118,.093,'#6e3336');
  }
}

export function glacierWhelp(m:FieldRig) {
  const c={top:'#74aed0',shade:'#395386',bib:'#ebfcff',nose:'#324775',iris:'#6b4db1'};
  m.shadow=.547;
  m.range=.362;
  const chest=barrel(m,c,.404,.313,.358,.436,3.18);
  stride(m,c,.342,.213,.197,.11,5.635,'snow');
  const j=glance(m,chest,[0,.607,.239],.37,3.04);
  m.oval(j,c.top,[0,.737,.362],[.413,.382,.365]);
  m.oval(j,c.bib,[0,.617,.613],[.243,.144,.153]);
  m.eyes(j,.191,.753,.685,.092,c.iris,.447);
  m.oval(j,c.nose,[0,.661,.757],[.065,.046,.043]);
  m.smile(j,.597,.762,.064);
  for(const s of pair){
    m.oval(j,c.shade,[s*.327,.974,.308],[.149,.148,.083]);
    m.oval(j,'#c0ddff',[s*.327,.974,.364],[.102,.097,.055]);
    for(let i=0;i<3;i++)m.gem(j,cream,[s*(.218+.053*i),.621,.682-.04*i],
      [.026,.044,.019],-s*.19);
    m.leaf(chest,cream,[0,.267,.403],[s*.164,.379,.423],[s*.364,.546,.264],.124,.109);
  }
  for(let i=-1;i<=1;i++)m.gem(j,i?'#d7ffff':'#83e4ff',[i*.135,1.088,.344],
    [.071,i?.123:.211,.084],-.37*i,6);
  const tail=m.part('tail',chest,[0,.442,-.364],(b,t)=>{b.rotation.y=.362*Math.sin(5.32*t);});
  m.oval(tail,cream,[0,.573,-.483],[.147,.189,.164],[-.42,0,0]);
  m.gem(tail,'#74daee',[0,.738,-.572],[.082,.118,.085]);
}
