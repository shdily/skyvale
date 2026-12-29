import { FieldRig, blush, cream, glass, gold, hide, ink, jewel, pair, silk } from './roamingRig';

/** A sitting fox with two brush tails. The ear muscles flick independently
 * while the shoulders follow the head after a beat. */
export function fox(m:FieldRig) {
  const coat=m.grown?'#5789cb':'#7395d1', deep=m.grown?'#3b366a':'#433f82', pink='#ff9d83',sky=m.light;
  const chest=m.part('chest',0,[0,.18,0],(bone,t,alert)=>{
    bone.scale.y=1+.021*Math.sin(t*2.8);
    bone.rotation.y=.14*Math.sin(t*1.7)*(1-alert);
  });
  const face=m.joint(chest,[0,.63,.11],(bone,t,alert)=>{
    bone.rotation.set(-.05-.17*alert+.048*Math.sin(2.5*t),.16*Math.sin(t*1.8)*(1-alert),
      .12*Math.sin(t*1.9)*alert+.052*Math.sin(t*.78));
  });
  m.oval(chest,coat,[0,.392,-.05],[.335,.328,.388]);
  m.oval(chest,cream,[0,.367,.21],[.218,.272,.164]);
  for(const s of pair) {
    m.oval(0,sky,[s*.275,.218,-.168],[.181,.209,.246],[0,-s*.22,0]);
    m.oval(0,deep,[s*.287,.09,-.03],[.145,.092,.195]);
    m.oval(0,coat,[s*.15,.23,.225],[.098,.189,.115],[-.16,0,-s*.13]);
    m.oval(0,cream,[s*.169,.085,.297],[.113,.089,.155]);
    for(let j=-1;j<=1;j++)m.oval(0,'#c6dcf3',[s*.17+.061*j,.056,.41-.02*Math.abs(j)],[.037,.046,.044]);
    const tail=m.part('tail',0,[s*.15,.304,-.224],(bone,t)=>{
      bone.rotation.x=.21*Math.sin(2.65*t+s);
      bone.rotation.y=s*(.09+.18*Math.cos(1.64*t+s));
    });
    const end=m.part('tailTip',tail,[s*.68,.382,-.4],(bone,t)=>{bone.rotation.z=.18*Math.sin(t*2.75+s*.65);});
    m.tube(tail,deep,[[s*.13,.29,-.16,0],[s*.29,.222,-.296,.13],
      [s*.479,.245,-.396,.202,.192,coat],[s*.705,.362,-.408,.218,.202,sky],
      [s*.866,.559,-.338,.17,.155,sky,end],[s*.897,.659,-.29,.122,.11,cream,end],
      [s*.876,.865,-.25,0,0,cream,end]],silk);
    m.leaf(end,cream,[s*.79,.45,-.364],[s*.91,.526,-.315],[s*1.067,.692,-.329],.079,.064);
    if(m.grown) {
      // The upper tails curl back on themselves like the wisps at a windward
      // ridge. The smaller locks move a beat behind the tail, not the body.
      m.tube(tail,deep,[[s*.15,.24,-.313,0],[s*.51,.441,-.538,.172],
        [s*.78,.758,-.542,.207,.19,coat],[s*.814,.992,-.431,.173,.161,sky],
        [s*.732,1.197,-.364,.138,.128,'#ccf8ff'],[s*.749,1.314,-.336,.082,.06,cream],
        [s*.912,1.421,-.29,0,0,cream]],silk);
      m.leaf(tail,sky,[s*.766,.721,-.473],[s*.915,.891,-.391],[s*1.066,1.129,-.335],.118,.084,cream);
      m.tube(end,cream,[[s*.787,.465,-.192,0],[s*.846,.49,-.17,.041],[s*.914,.554,-.19,.053],
        [s*.902,.625,-.173,.037],[s*.835,.633,-.14,.025],[s*.834,.599,-.124,0]],silk);
      m.oval(0,'#eaf9ff',[s*.23,.107,.326],[.096,.071,.086]);
      for(let j=0;j<3;j++)m.oval(0,j===1?'#cbefff':'#f1fbff',[s*(.225+j*.061),.064,.337-.113*j],
        [.104,.062,.108],undefined,silk);
    }
    // Triangular collar tufts sweep away from the chin and overlap the arms.
    m.leaf(chest,'#cfddfa',[0,.41,.185],[s*.21,.403,.23],[s*.421,.491,.125],.155,.105,cream);
    m.leaf(chest,cream,[0,.27,.312],[s*.15,.398,.302],[s*.31,.533,.258],.12,.096);
    const ear=m.part('ear',face,[s*.26,1.08,.036],(bone,t)=>{
      bone.rotation.z=s*(.055*Math.sin(2.23*t+s)+.158*Math.max(0,Math.cos(4.1*t+s))**19);
    });
    m.loft(ear,deep,[[s*.298,.975,.105,0],[s*.329,1.058,.083,.176,.147],
      [s*.392,1.257,.052,.181,.103],[s*.49,1.451,.018,.11,.061,coat],
      [s*.565,1.652,-.031,0,0,sky]],silk);
    m.loft(ear,pink,[[s*.36,1.052,.233,0],[s*.391,1.119,.217,.109,.033],
      [s*.427,1.26,.156,.12,.041],[s*.494,1.412,.095,.063,.027,blush],
      [s*.536,1.527,.052,0]]);
    m.leaf(ear,cream,[s*.34,1.068,.231],[s*.432,1.138,.232],[s*.443,1.31,.172],.058,.041);
    m.leaf(ear,cream,[s*.392,1.092,.209],[s*.446,1.109,.231],[s*.53,1.204,.186],.042,.038);
    if(m.grown){
      m.leaf(ear,'#abecff',[s*.424,1.089,.036],[s*.623,1.171,.072],[s*.867,1.428,.025],.084,.061,cream);
      m.leaf(ear,cream,[s*.449,1.032,.042],[s*.646,1.071,.112],[s*.795,1.178,.088],.06,.04);
      m.gem(ear,gold,[s*.55,1.121,.119],[.053,.068,.042],s*.12);
    }
  }
  m.loft(face,cream,[[0,.547,.163,0],[0,.602,.15,.244,.285],[0,.697,.134,.42,.389],
    [0,.834,.12,.5,.423,sky],[0,.98,.091,.475,.404,sky],[0,1.112,.08,.421,.318,sky],
    [0,1.227,.076,.259,.192,sky],[0,1.286,.078,0,0,sky]],hide,m.compact?16:24);
  for(const s of pair){
    m.leaf(face,sky,[s*.225,.779,.24],[s*.434,.828,.169],[s*.655,.833,.059],.115,.139);
    m.leaf(face,cream,[s*.162,.614,.235],[s*.384,.701,.183],[s*.586,.749,.128],.089,.131);
    m.oval(face,cream,[s*.131,.723,.398],[.225,.129,.124],[0,s*.34,s*.18]);
    m.oval(face,pink,[s*.333,.775,.445],[.065,.026,.032],[0,s*.59,-s*.15]);
    m.leaf(face,coat,[0,1.018,.447],[s*.117,1.092,.416],[s*.303,1.102,.327],.048,.026);
    m.tube(face,ink,[[0,.69,.552,0],[s*.038,.679,.552,.011],[s*.086,.694,.538,0]]);
  }
  m.leaf(face,coat,[-.126,1.155,.238],[.011,1.251,.186],[.179,1.378,.038],.119,.118,sky);
  m.eyes(face,.215,.878,.493,.10,deep,.45);
  m.oval(face,cream,[0,.738,.469],[.134,.079,.086]);
  m.loft(face,ink,[[0,.698,.544,0],[0,.74,.556,.059,.033],[0,.769,.552,.07,.028],[0,.78,.546,0]],glass);
  m.oval(face,'#fff9ef',[-.022,.759,.584],[.015,.007,.006]);
  m.gem(face,m.grown?gold:cream,[0,1.087,.461],[.048,.075,.037]);
  if(m.grown){
    m.gem(face,pink,[0,1.09,.485],[.027,.059,.033]);
    for(const s of pair)m.leaf(face,cream,[0,1.095,.448],[s*.071,1.153,.379],[s*.204,1.228,.286],.035,.022);
  }
  m.oval(chest,deep,[0,.491,.264],[.287,.059,.143],undefined,silk);
  m.oval(chest,gold,[0,.412,.395],[.074,.081,.069],undefined,jewel);
  m.oval(chest,'#87404e',[0,.406,.463],[.021,.022,.009]);
}

export function mouse(m:FieldRig) {
  m.shadow=.531;
  const coat=m.grown?'#eb9257':'#dd8a53',deep='#814351',aqua='#63f4e9',shell=m.light;
  const chest=m.part('chest',0,[0,.16,0],(bone,t)=>{
    bone.scale.y=1+.028*Math.sin(4.6*t);
    bone.rotation.z=.047*Math.sin(2.56*t);
  });
  const face=m.joint(chest,[0,.55,.052],(bone,t,alert)=>{
    bone.rotation.set(-.15*alert+.06*Math.sin(t*2.6),.24*Math.sin(t*2.2)*(1-alert),.13*Math.sin(t*1.97));
  });
  m.oval(chest,coat,[0,.328,-.033],[.319,.287,.291]);
  m.oval(chest,cream,[0,.287,.144],[.214,.195,.135]);
  for(const s of pair) {
    m.oval(0,deep,[s*.178,.074,.066],[.131,.077,.191]);
    m.oval(0,shell,[s*.185,.085,.094],[.108,.071,.168]);
    m.oval(chest,coat,[s*.202,.323,.231],[.088,.13,.093],[.2,s*.27,-s*.87]);
    m.oval(chest,cream,[s*.129,.349,.289],[.072,.078,.063]);
    const ear=m.part('ear',face,[s*.28,.876,.023],(bone,t)=>{bone.rotation.x=.12*Math.sin(t*2.12+s);});
    m.oval(ear,shell,[s*.39,.975,-.016],[.261,.272,.114],[0,s*.17,0]);
    m.oval(ear,deep,[s*.39,.975,.032],[.201,.217,.1],[0,s*.17,0]);
    m.oval(ear,coat,[s*.396,.975,.043],[.175,.182,.102],[0,s*.17,0]);
    m.oval(ear,cream,[s*.458,1.065,.121],[.033,.062,.025],[0,s*.17,s*.65]);
    if(m.grown){
      m.gem(ear,deep,[s*.39,.964,.15],[.128,.158,.044]);
      m.gem(ear,aqua,[s*.39,.968,.177],[.106,.133,.048]);
      m.gem(ear,'#c7ffff',[s*.417,1.008,.21],[.029,.05,.021],-.35*s);
      // Small crystal facets rise from the upper helix.
      m.gem(ear,'#59bdca',[s*.566,1.174,-.041],[.094,.153,.062],-.523*s);
      m.gem(ear,'#90fff4',[s*.491,1.211,-.016],[.076,.171,.058],-.239*s);
    }
  }
  m.loft(face,shell,[[0,.389,.167,0],[0,.442,.15,.226,.218],[0,.545,.115,.443,.322],
    [0,.672,.104,.491,.362],[0,.816,.072,.428,.321],[0,.974,.049,.337,.21],[0,1.058,.071,0]],hide,m.compact?14:22);
  m.eyes(face,.219,.7,.428,.112,coat,.42);
  for(const s of pair){
    m.oval(face,cream,[s*.086,.543,.391],[.138,.093,.093]);
    m.oval(face,blush,[s*.337,.575,.345],[.072,.031,.024],[0,s*.5,0]);
    m.oval(face,'#fffef5',[s*.029,.453,.446],[.029,.052,.027]);
    for(const d of pair)m.tube(face,deep,[[s*.328,.538,.355,0],[s*.434,.535+d*.026,.331,.013],
      [s*.628,.498+d*.092,.281,0]]);
    if(m.grown){
      m.gem(face,deep,[s*.34,.569,.35],[.104,.079,.042],s*.22);
      m.gem(face,aqua,[s*.343,.574,.372],[.087,.069,.041],s*.22);
      m.gem(face,'#e4ffff',[s*.38,.595,.403],[.027,.031,.016]);
    }
  }
  m.oval(face,deep,[0,.616,.486],[.063,.036,.043],undefined,glass);
  m.gem(face,coat,[0,.927,.313],[.107,.135,.065]);
  m.gem(face,aqua,[0,.938,.358],[.073,.111,.035]);
  const tail=m.part('tail',0,[.238,.254,-.188],(bone,t)=>{bone.rotation.x=.20*Math.sin(t*2.55);});
  m.tube(tail,deep,[[.106,.223,-.134,0],[.423,.171,-.263,.036],[.679,.256,-.236,.032],
    [.755,.461,-.235,.032],[.715,.618,-.212,0]]);
  if(m.grown){
    m.gem(tail,'#3daec4',[.739,.596,-.229],[.143,.202,.119],.3);
    m.gem(tail,aqua,[.779,.632,-.17],[.124,.186,.088],.3);
    m.gem(tail,'#fff6bc',[.845,.649,-.186],[.073,.144,.048],-.28);
  }else m.gem(tail,aqua,[.716,.599,-.213],[.085,.13,.085],.25);
  m.gem(chest,m.grown?aqua:gold,[0,.354,.315],[.094,.124,.08],-.28);
}
