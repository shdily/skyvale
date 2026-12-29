import { FieldRig, blush, cream, gold, jewel, pair, silk } from './roamingRig';

export function bird(m:FieldRig) {
  const bolt=m.id==='thunder-swallow', gull=m.id==='sand-gull';
  const falcon=m.id==='gale-falcon';
  const coat=bolt?'#6355b3':gull?'#da8848':falcon?'#3873ab':'#3198bd';
  const deep=bolt?'#322a6a':gull?'#793e3b':falcon?'#1b365c':'#254771';
  const mark=bolt?'#ffdd50':gull?'#ffbc4c':gold, sky=m.light;
  const speed=bolt?12.7:m.grown?7.6:11;
  const root=m.part('chest',0,[0,0,0],(bone,t,alert)=>{
    bone.position.y=.64+alert*.19+.067*Math.sin(t*speed-2.2)+.08*Math.sin(t*2.66);
    bone.rotation.set(-.08+.12*Math.sin(t*2.53)-alert*.05,0,(1-alert)*.18*Math.sin(t*2.4));
  });
  m.range=.93; m.shadow=.47;
  const face=m.joint(root,[0,.64,.126],(bone,t,alert)=>{
    bone.rotation.x=-.11*alert+.078*Math.sin(t*3.14);
    bone.rotation.z=.15*Math.sin(t*1.86)*(1.12-alert*.45);
  });
  m.oval(root,deep,[0,.46,-.08],[.335,.32,.48],[-.22,0,0]);
  m.oval(root,cream,[0,.387,.023],[.289,.263,.366],[.04,0,0]);
  m.oval(face,sky,[0,.769,.15],[.418,.35,.39]);
  m.oval(face,coat,[0,.881,.117],[.401,.239,.333]);
  // A folded mantle. Overlapping the white cheek patches leaves a clean
  // heart-shaped boundary between the cap and the short down on the throat.
  for(const s of pair) {
    m.oval(face,cream,[s*.147,.705,.334],[.245,.199,.195],[0,.23*s,.26*s]);
    m.leaf(face,cream,[s*.103,.578,.365],[s*.309,.641,.325],[s*.467,.693,.238],.079,.074);
    m.oval(face,blush,[s*.278,.642,.465],[.043,.023,.017],[0,.53*s,.28*s]);
    if(m.grown)m.leaf(face,deep,[s*.05,.815,.538],[s*.203,.87,.514],[s*.37,.939,.326],.042,.027);
    if(falcon) {
      // Dark running stripes behind the eye and two long swept pinions.
      m.leaf(face,deep,[s*.231,.787,.427],[s*.314,.756,.431],[s*.472,.839,.243],.065,.044,coat);
      m.leaf(face,deep,[s*.23,.77,.432],[s*.279,.681,.453],[s*.278,.554,.402],.048,.032);
      m.leaf(face,deep,[s*.211,.948,.146],[s*.37,1.079,-.018],[s*.509,1.238,-.269],.097,.063,sky);
    }
    m.oval(root,gold,[s*.141,.174,.064],[.096,.056,.117],[-.39,0,0]);
    for(let j=-1;j<=1;j++)m.oval(root,mark,[s*.141+j*.061,.139,.132],[.032,.043,.082],[-.27,j*.35,0]);

    const wing=m.part('wing',root,[s*.249,.536,-.02],(bone,t)=>{
      bone.rotation.z=s*((m.grown?.15:-.21)+(gull?.42:m.grown?.49:.69)*Math.sin(t*speed));
      bone.rotation.x=.221*Math.sin(t*speed-1.02);
    });
    const tip=m.part('wingTip',wing,[s*.533,.583,-.054],(bone,t)=>{
      bone.rotation.z=s*(.23*Math.sin(t*speed-.79)+.07);
    });
    m.oval(wing,coat,[s*.413,.561,-.066],[.281,.184,.249],[0,s*.24,s*.26]);
    const count=m.grown?6:4;
    for(let k=0;k<count;k++){
      const end=(gull?1.175:m.grown?1.245:.926)-k*(m.grown?.094:.097);
      const up=(gull?.661:m.grown?.873:.69)-k*.102;
      const z=.093-k*.07;
      m.leaf(tip,deep,[s*.453,.589-k*.031,z],[s*(end*.41+.263),.626-k*.064,z-.052],
        [s*end,up,z-.268],.078,.089,k%2===0?sky:coat);
      m.leaf(wing,k%2===0?sky:coat,[s*.279,.528,z+.035],[s*.441,.586-k*.056,z+.086],
        [s*.699,.67-k*.078,z-.006],.068,.069,cream);
    }
    if(bolt){
      m.tube(wing,mark,[[s*.338,.509,.174,0],[s*.486,.619,.179,.041],
        [s*.5,.541,.182,.021],[s*.713,.667,.126,0]],silk);
      m.tube(tip,mark,[[s*.555,.566,.043,0],[s*.843,.668,.023,.041],
        [s*.787,.593,.012,.027],[s*1.161,.745,-.132,0]],jewel,5);
    }else if(falcon){
      m.leaf(tip,'#d2faff',[s*.491,.594,.026],[s*.876,.777,-.017],[s*1.389,1.092,-.236],.068,.047,cream,jewel);
    }else if(gull){
      for(let k=0;k<3;k++)m.oval(wing,mark,[s*(.43+.061*k),.536+.038*k,.193-.026*k],
        [.028,.031,.023],undefined,jewel);
    }
    const tail=m.part('tail',root,[s*.084,.379,-.395],(bone,t)=>{bone.rotation.x=.153*Math.sin(3.4*t);});
    m.leaf(tail,coat,[0,.356,-.267],[s*.167,.342,-.618],
      [s*(bolt?.464:.341),bolt?.69:.469,bolt?-1.112:-.85],.153,.043,deep);
    m.leaf(tail,sky,[0,.378,-.302],[s*.118,.463,-.574],[s*.172,.562,-.814],.082,.053,cream);
  }
  m.eyes(face,.167,.723,.526,m.grown?.086:.098,coat,.31);
  if(gull || falcon){
    const end=gull?.763:.677;
    m.tube(face,gull?mark:deep,[[0,.683,.45,0],[0,.671,.524,.089,.072],[0,.649,end-.062,.08,.048],
      [0,.619,end,.056,.039,mark],[0,gull?.588:.523,end+.022,0,0,mark]],jewel,9);
    m.leaf(face,'#b5432b',[0,.625,.476],[0,.592,.593],[0,.586,end-.021],.068,.023,mark);
  }else{
    m.loft(face,'#de6934',[[0,.562,.539,0],[0,.644,.565,.089,.097],[0,.682,.543,.063,.052,mark],
      [0,.699,.515,0]],jewel,8);
  }
  if(bolt){
    m.tube(face,mark,[[-.039,1,.383,0],[.058,1.13,.308,.077,.041],[-.044,1.17,.265,.047,.033],
      [.19,1.331,.024,0]],silk);
    for(const s of pair)m.leaf(face,deep,[s*.093,.858,.463],[s*.32,.936,.275],[s*.514,1.158,.049],.081,.063,coat);
  }else if(gull){
    for(const s of pair)m.leaf(face,coat,[0,.959,.308],[s*.124,1.086,.184],
      [s*.205,1.082,-.362],.127,.088,cream);
    m.leaf(face,cream,[0,1.027,.273],[.071,1.157,.045],[.102,1.111,-.376],.123,.077);
  }else if(falcon){
    m.leaf(face,deep,[0,1.017,.326],[0,1.142,.103],[0,1.241,-.437],.151,.109,coat);
    m.leaf(face,mark,[0,.906,.465],[0,1.055,.348],[0,1.107,.233],.075,.046);
  }else{
    for(const s of pair)m.leaf(face,coat,[0,.959,.308],[s*.099,1.109,.211],
      [s*.166,1.247+s*.039,-.043],.106,.064,sky);
    m.leaf(face,mark,[0,.966,.404],[0,1.067,.346],[.031,1.195,.185],.052,.038);
  }
  if(m.grown)m.gem(root,mark,[0,.39,.393],[.071,.104,.046]);
}

export function butterfly(m:FieldRig){
  const coat='#876bc3',deep='#4f3477',pink='#ffb08b',bright=m.light;
  const body=m.part('chest',0,[0,0,0],(bone,t,alert)=>{
    bone.position.y=.576+alert*.19+.13*Math.sin(t*3.13)+.06*Math.sin(t*7.4);
    bone.rotation.z=.127*Math.sin(t*2.9);
    bone.rotation.x=.11*Math.sin(t*2)-.145*alert;
  });
  m.range=.88; m.shadow=.44;
  // The fan opens in two stages. The hind wing flexes a fraction of a
  // cycle after the shoulder. Markings wrap onto both sides of each wing.
  for(const s of pair){
    const wing=m.part('wing',body,[s*.06,.574,-.035],(bone,t)=>{
      bone.rotation.y=s*(.327+.724*Math.sin(t*9.43));
      bone.rotation.z=s*.08*Math.sin(t*6.02);
    });
    const small=m.part('wingTip',wing,[s*.12,.457,-.04],(bone,t)=>{
      bone.rotation.y=-s*.22*Math.sin(t*9.43-.56);
    });
    m.loft(wing,deep,[[s*.26,.439,-.06,0],[s*.364,.519,-.057,.224,.037],
      [s*.466,.659,-.053,.321,.061],[s*.525,.819,-.052,.327,.054],[s*.605,.989,-.059,.279,.047],
      [s*.721,1.159,-.073,.182,.031],[s*.845,1.236,-.074,0]],silk,13);
    m.oval(small,deep,[s*.397,.322,-.055],[.255,.302,.058],[0,0,s*.773]);
    for(const side of pair) {
      const z=-.051+side*.052;
      m.leaf(wing,bright,[s*.219,.594,z],[s*.552,.821,z],[s*.826,1.154,z],.186,.031,'#95eaff');
      m.leaf(wing,coat,[s*.207,.578,z+side*.026],[s*.48,.688,z+side*.026],
        [s*.725,.773,z+side*.021],.06,.024,'#fd91ce');
      m.leaf(wing,'#fff3ad',[s*.339,.695,z+side*.036],[s*.562,.893,z+side*.032],
        [s*.71,1.045,z+side*.02],.055,.016,pink);
      m.oval(small,bright,[s*.398,.331,z],[.18,.238,.025],[0,0,s*.755],silk);
      m.oval(small,deep,[s*.455,.254,z+side*.025],[.112,.119,.02],undefined,silk);
      m.oval(small,pink,[s*.457,.255,z+side*.044],[.081,.087,.016],undefined,silk);
      m.oval(small,cream,[s*.487,.29,z+side*.056],[.032,.033,.011]);
      for(let i=0;i<3;i++)m.oval(wing,i===1?pink:cream,
        [s*(.712+i*.042),.666+i*.117,z-side*.008],[.029,.032,.021]);
    }
  }
  m.loft(body,deep,[[0,.048,-.012,0],[0,.167,.013,.111,.106],[0,.232,.018,.121,.113,gold],
    [0,.286,.02,.132,.126,coat],[0,.389,.043,.157,.124,coat],[0,.574,.054,0]]);
  const head=m.joint(body,[0,.46,.1],(bone,t)=>{bone.rotation.z=.11*Math.sin(t*2.1);});
  m.oval(head,cream,[0,.631,.111],[.305,.29,.262]);
  m.oval(head,bright,[0,.776,.053],[.318,.187,.247]);
  m.eyes(head,.137,.642,.338,.073,coat);
  m.smile(head,.556,.37,.063);
  for(const s of pair){
    m.oval(head,blush,[s*.201,.556,.306],[.044,.022,.021],[0,s*.5,0]);
    m.tube(head,deep,[[s*.086,.88,.175,0],[s*.118,.983,.237,.018],[s*.205,1.082,.256,.016],
      [s*.239,1.102,.23,0]]);
    m.oval(head,pink,[s*.231,1.097,.245],[.053,.055,.047],undefined,jewel);
    m.oval(body,bright,[s*.155,.382,.151],[.053,.092,.044],[0,0,s*.623]);
  }
  m.gem(head,gold,[0,.851,.296],[.064,.088,.038]);
}
