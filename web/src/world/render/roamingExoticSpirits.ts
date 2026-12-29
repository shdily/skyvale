import { FieldRig, cream, glass, gold, hide, jewel, pair, silk, tau, type Ring } from './roamingRig';

export function dryad(m:FieldRig) {
  const leaf=m.light,green='#307759',pine='#21484a',bark='#894e44',pink='#ffa195';
  const trunk=m.part('chest',0,[0,.406,0],(b,t,a)=>{
    b.position.y=.351+.056*Math.sin(2.41*t)-.054*a;
    b.rotation.y=.083*Math.sin(t*1.77);
    b.rotation.z=.046*Math.cos(t*2.54);
  });
  m.shadow=.472; m.range=.48;
  m.loft(trunk,bark,[[0,.211,-.065,0],[0,.298,-.048,.242,.203],[0,.553,-.02,.141,.111],
    [0,.72,0,.099,.082],[0,.829,.014,.169,.112,green],[0,.944,.024,.083,.071,leaf],[0,1.006,.021,0]],silk);
  // Overlapping leaves conceal the root joints, not the free hanging tips.
  for(let i=0;i<9;i++) {
    const a=tau*i/9,x=Math.sin(a),z=Math.cos(a),u=i%2?.08:-.034;
    const root=m.joint(trunk,[x*.081,.613,z*.079],(b,t)=>{
      const d=.093*Math.sin(2.38*t+a);
      b.rotation.set(z*d,0,-x*d);
    });
    m.tube(root,i%2?bark:pine,[[x*.064,.673,z*.054,0],[x*.133,.474,z*.112,.087],
      [x*.198,.268,z*.173,.053],[x*.297-.048*z,.127+u,z*.264+.048*x,.029,.029,green],
      [x*.338-.135*z,.018+u,z*.296+.135*x,0]],hide);
    m.leaf(root,i%2?green:leaf,[x*.094,.711,z*.083],[x*.236,.465,z*.222],
      [x*.367,.191+u,z*.314],.114,.047,i%2?leaf:green);
    m.gem(root,i%2?gold:pink,[x*.281,.412,z*.246],[.024,.046,.021],-.319*x);
  }
  const head=m.joint(trunk,[0,.934,.023],(b,t,a)=>{
    b.rotation.y=.179*Math.sin(t*2.19)*(1-a);
    b.rotation.x=.073*Math.cos(t*2.41+.66)+.088*a;
  });
  m.oval(head,pine,[0,1.082,.003],[.222,.219,.21],undefined,silk);
  m.oval(head,'#ffddb9',[0,1.068,.094],[.184,.171,.144]);
  m.eyes(head,.082,1.082,.218,.05,green,.317);
  m.smile(head,1.011,.234,.041);
  for(const s of pair) {
    m.leaf(head,leaf,[s*.119,1.082,.074],[s*.221,1.113,.072],[s*.357,1.196,.024],.059,.031,green);
    m.leaf(head,green,[0,1.261,.065],[s*.116,1.206,.179],[s*.207,1.04,.16],.078,.041,leaf);
    const crown=m.part('ear',head,[s*.119,1.202,.014],(b,t,a)=>b.rotation.z=s*(.047*Math.sin(2.38*t+s)-.117*a));
    m.tube(crown,bark,[[s*.038,1.154,.019,0],[s*.139,1.245,.023,.048],[s*.213,1.327,.002,.039],
      [s*.227,1.456,-.066,.025],[s*.325,1.587,-.028,0]],hide);
    m.tube(crown,bark,[[s*.161,1.284,.007,0],[s*.254,1.335,.013,.031],
      [s*.338,1.357,.031,.019],[s*.402,1.451,.025,0]],hide);
    for(let i=0;i<3;i++){
      const x=s*(.211+i*.062),y=1.418-.033*i;
      m.leaf(crown,green,[x,y-.04,0],[x+s*.063,y+.063,.039],[x+s*.083,y+.163,.089],.066,.029,leaf);
      m.oval(crown,pink,[x,y+.014,.039],[.029,.033,.028],undefined,silk);
    }
    const hair=m.joint(head,[s*.157,1.094,-.071],(b,t)=>b.rotation.x=.124*Math.cos(2.47*t+s*.51));
    m.tube(hair,pine,[[s*.126,1.182,-.038,0],[s*.184,1.061,-.043,.077],
      [s*.197,.943,-.024,.069],[s*.193,.824,-.068,.055,.063,green],[s*.234,.729,-.171,0]],silk);
    const arm=m.part('arm',trunk,[s*.15,.824,.014],(b,t,a)=>{
      b.rotation.z=s*(.167*Math.sin(2.47*t+s)+.308*a);
      b.rotation.x=-.169*a;
    });
    m.tube(arm,bark,[[s*.072,.832,.009,0],[s*.174,.813,.013,.051],
      [s*.257,.699,.066,.036],[s*.352,.684,.144,.032],[s*.421,.741,.182,0]]);
    m.leaf(arm,green,[s*.068,.851,0],[s*.186,.833,.023],[s*.296,.751,.024],.083,.046,leaf);
    m.oval(arm,leaf,[s*.381,.713,.174],[.047,.061,.043]);
    for(let j=-1;j<=1;j++)m.leaf(arm,green,[s*.371,.694,.165],[s*(.404+.024*j),.749,.198],
      [s*(.421+.032*j),.803-.014*Math.abs(j),.201],.014,.011,leaf);
  }
  m.gem(head,gold,[0,1.217,.208],[.051,.073,.024],0,6);
  for(let i=0;i<5;i++)m.oval(trunk,i%2?pink:cream,[.054*Math.sin(tau*i/5),.859+.049*Math.cos(tau*i/5),.137],
    [.035,.043,.025],[0,0,-tau*i/5],silk);
  m.gem(trunk,gold,[0,.856,.164],[.03,.032,.023]);
}

type Stone='clay'|'sandstone'|'glacier';

/** Battered stone planes are built from rings with four or six corners.
 * Feet are rooted separately, with the weight shifting to the planted side. */
export function sentinel(m:FieldRig,kind:Stone) {
  const clay=kind==='clay', ice=kind==='glacier';
  const main=m.light, deep=clay?'#753f38':ice?'#384e79':'#79503c';
  const shade=clay?'#914a3f':ice?'#59799d':'#99643f';
  const rim=clay?'#e59b68':ice?'#d5f4ff':'#e5b575';
  const glow=clay?'#ffc676':ice?'#7cfff3':'#53ecd3';
  const span=clay?.262:ice?.386:.423;
  m.range=clay?.46:.33; m.shadow=span*1.52;
  const body=m.part('chest',0,[0,.472,0],(b,t,a)=>{
    b.rotation.z=.039*Math.sin(2.84*t);
    b.rotation.y=.082*Math.cos(2.84*t)*(1-a);
    b.position.y=.472+.017*Math.cos(t*3.42)+.018*a;
  });
  m.loft(body,deep,[[0,.307,0,0],[0,.359,0,span*.73,.201],[0,.479,0,span*.68,.188,shade],
    [0,.583,0,span*.786,.203,main],[0,.839,0,span,.233,main],
    [0,.913,0,span*.799,.217,rim],[0,.969,0,0]],hide,clay?10:7);
  const belt=m.joint(body,[0,.487,.039],(b,t)=>b.rotation.y=.032*Math.sin(2.84*t-.531));
  m.loft(belt,shade,[[0,.326,.012,0],[0,.362,.013,span*.826,.226],
    [0,.462,.021,span*.724,.221,main],[0,.496,.021,span*.758,.203,rim],[0,.531,.02,0]],hide,9);
  m.gem(belt,deep,[0,.433,.224],[.094,.081,.034],0,6);
  m.gem(belt,rim,[0,.433,.248],[.059,.048,.02],0,4);
  for (const s of pair) {
    const x=s*span*.487,phase=s*Math.PI*.5;
    const leg=m.joint(0,[x,.402,0],(b,t,a)=>{
      b.rotation.x=(.112-.078*a)*Math.sin(2.84*t+phase);
      b.position.y=.402+.016*Math.max(0,Math.cos(2.84*t+phase));
    });
    m.loft(leg,shade,[[x,.109,0,0],[x,.154,0,span*.389,.142],
      [x,.278,0,span*.42,.128,main],[x,.316,0,span*.356,.121,deep],[x,.436,0,0]],hide,6);
    const ankle=m.joint(leg,[x,.131,.018],(b,t,a)=>b.rotation.x=-(.112-.078*a)*Math.sin(2.84*t+phase));
    m.loft(ankle,deep,[[x,0,.058,0],[x,.006,.059,span*.419,.193],[x,.046,.057,span*.454,.208,shade],
      [x,.136,.044,span*.39,.165,main],[x,.165,.014,0]],hide,8);
    m.gem(leg,rim,[x,.213,.128],[.059,.059,.031],s*.168,6);
    const ax=s*span, reach=span*(clay?1.28:1.209);
    const shoulder=m.part('arm',body,[ax*.811,.827,.004],(b,t,a)=>{
      b.rotation.x=.149*Math.sin(t*2.84-phase)-.173*a;
      b.rotation.z=s*(.052*Math.sin(t*2.5+phase)+.069*a);
    });
    m.loft(shoulder,deep,[[ax*1.093,.508,0,0],[ax*1.086,.564,.009,.096,.122],
      [ax,.76,0,.11,.129,shade],[ax,.86,0,0]],hide,7);
    m.loft(shoulder,shade,[[ax,.663,.015,0],[ax,.726,.008,span*.543,.195],
      [ax,.776,0,span*.557,.217,rim],[ax,.822,0,span*.53,.214,main],
      [ax,.942,0,span*.416,.162,main],[ax,.979,-.023,0]],hide,clay?10:6);
    const fist=m.part('tip',shoulder,[ax*1.077,.601,.036],(b,t,a)=>{
      b.rotation.x=(-.218+.102*Math.sin(2.84*t-phase-.7))-(s>0?.411:ice?-.155:.178)*a;
    });
    m.loft(fist,main,[[s*reach,.288,.082,0],[s*reach,.33,.07,span*.386,.144],
      [s*reach,.438,.054,span*.359,.151,shade],[s*reach,.488,.041,span*.37,.142,rim],
      [s*reach,.548,.017,span*.346,.134,main],[ax*1.081,.633,.013,0]],hide,7);
    for(let k=-1;k<=1;k++){
      const fx=s*reach+k*span*.205;
      m.loft(fist,deep,[[fx,.26,.142,0],[fx,.278,.161,span*.122,.057],
        [fx,.359,.171,span*.123,.073,shade],[fx,.401,.127,0]],hide,6);
    }
    m.oval(fist,shade,[s*(reach-span*.315),.369,.128],[.06,.084,.079],[.196,0,-s*.374]);
    if (ice) {
      for(let i=-1;i<=1;i++){
        const px=ax+s*i*.09;
        m.gem(shoulder,i===0?main:rim,[px,.974-.053*i,-.025],[.093,.28-.067*Math.abs(i),.109],-s*(.37+.23*i),6);
      }
      m.gem(fist,glow,[s*reach,.527,.169],[.048,.122,.052],-s*.261,5);
      for(let j=0;j<3;j++) {
        const x=ax+s*(.103-.085*j),y=.836+.044*j;
        m.leaf(shoulder,'#c3edff',[x-.041,.92,.041],[x,y,.169],[x+s*.043,.758+.043*j,.21],
          .021,.018,'#7cb6d4',jewel);
        m.gem(fist,j%2?'#c4faff':'#83d9ea',[s*(reach+.096),.433+.037*j,.045-.051*j],
          [.035,.094,.041],-s*.421,5);
      }
    } else if(clay) {
      for(let j=0;j<3;j++)m.leaf(shoulder,deep,[ax*.712,.758+.046*j,.117],
        [ax,.764+.046*j,.205],[ax*1.382,.754+.046*j,.147],.014,.012,rim);
    } else {
      for(let j=0;j<2;j++)m.loft(shoulder,j?rim:main,[[ax,.87,0,0],
        [ax+s*.028*j,.923+.045*j,-.013,.163,.143],[ax,.958+.048*j,0,.153,.134],
        [ax,.973+.053*j,0,0]],hide,6);
      // A weathered brass cartouche sits in each battered sandstone lintel.
      m.gem(shoulder,'#623734',[ax,.846,.19],[.099,.088,.044],0,6);
      m.gem(shoulder,'#efc074',[ax,.846,.211],[.073,.066,.034],0,6);
      m.gem(shoulder,'#608c87',[ax,.846,.242],[.031,.042,.021],0,4);
      for(let j=0;j<3;j++){
        const y=.513-.052*j;
        m.leaf(fist,j%2?rim:deep,[s*(reach-.098),y,.113],
          [s*reach,y-.027,.198],[s*(reach+.094),y,.123],.016,.013);
      }
    }
  }
  const core=m.joint(body,[0,.73,.202],(b,t,a)=>b.scale.setScalar(1+.078*Math.cos((ice?1.17:3.58)*t)+.162*a));
  m.gem(core,deep,[0,.715,.201],[.153,.162,.068],0,6);
  m.gem(core,glow,[0,.722,.247],[.083,.103,.064],0,ice?4:6);
  m.gem(core,cream,[-.022,.746,.302],[.026,.043,.012],.36);
  for (const s of pair) {
    if (clay) {
      for(let j=0;j<3;j++)m.leaf(body,rim,[s*.086,.669+.064*j,.219],[s*.151,.651+.064*j,.187],
        [s*.218,.683+.064*j,.112],.013,.014,main);
    } else {
      m.leaf(body,rim,[s*.042,.779,.236],[s*.173,.834,.218],[s*.315,.905,.095],.054,.037,main);
      m.leaf(body,glow,[s*.078,.657,.214],[s*.149,.613,.189],[s*.252,.68,.117],.015,.019,rim);
    }
  }
  const head=m.part('head',body,[0,.931,0],(b,t,a)=>{
    b.rotation.y=(.117-.067*a)*Math.sin(t*1.624);
    b.rotation.x=.049*Math.sin(t*2.84)-.099*a;
  });
  if (clay) {
    m.loft(head,main,[[0,.893,.014,0],[0,.918,.031,.136,.133],[0,1.028,.035,.171,.154],
      [0,1.137,.017,.175,.173,rim],[0,1.173,.019,0]],hide,10);
    m.loft(head,deep,[[0,1.053,.013,0],[0,1.093,.008,.22,.186],[0,1.142,.005,.207,.187,shade],
      [0,1.203,-.016,.145,.13,main],[0,1.22,-.013,0]],hide,10);
    m.oval(head,deep,[0,1.226,-.067],[.088,.083,.107]);
    m.leaf(head,rim,[-.151,1.227,-.063],[0,1.236,-.067],[.151,1.247,-.066],.023,.021);
    m.eyes(head,.067,1.039,.17,.04,'#9d4c25',.27);
    m.smile(head,.982,.18,.045);
  } else {
    m.loft(head,shade,[[0,.876,.018,0],[0,.929,.06,.182,.163],[0,1.086,.031,.247,.193,main],
      [0,1.191,-.036,.189,.178,rim],[0,1.241,-.041,0]],hide,7);
    m.oval(head,deep,[0,1.057,.197],[.177,.086,.049]);
    for(const s of pair) {
      m.slitEye(head,glow,[s*.019,1.026,.237],[s*.073,1.048,.244],[s*.157,1.085,.206],.02);
      if(ice) {
        m.gem(head,rim,[s*.182,1.186,-.037],[.099,.259,.102],-s*.576,6);
        m.gem(head,main,[s*.103,.976,.201],[.065,.137,.063],-s*.246);
      } else {
        m.loft(head,main,[[s*.15,1.093,-.016,0],[s*.16,1.146,0,.124,.136],
          [s*.169,1.233,.003,.117,.131,rim],[s*.173,1.252,0,0]],hide,6);
      }
    }
    if(!ice){
      m.loft(head,rim,[[0,1.113,-.047,0],[0,1.173,-.032,.239,.191],[0,1.238,-.019,.259,.203,main],
        [0,1.286,-.026,.237,.186,shade],[0,1.312,0,0]],hide,8);
      for(let j=-2;j<=2;j++){
        const x=.111*j,y=1.377-.042*Math.abs(j),z=.141-.025*j*j;
        m.loft(head,rim,[[x,1.175,z,0],[x,1.232,z,.058,.066],[x,y,z,.052,.062,main],[x,y+.014,z,0]],hide,5);
      }
      m.gem(head,glow,[0,1.206,.17],[.048,.073,.038],0,4);
    }
  }
}

/** Each ribbon is a skinned strip with delayed trailing joints. The inner
 * vortex turns independently of the hood and its two reaching arms. */
export function tempest(m:FieldRig,snow:boolean) {
  const mist=m.light,light=snow?'#f0fcff':'#ffd88e',edge=snow?'#779cd7':'#ac633d',deep=snow?'#46579c':'#69404b';
  m.shadow=.443;m.range=.76;
  const body=m.part('chest',0,[0,.337,0],(b,t,a)=>{
    b.position.y=.346+.055*Math.sin(2.68*t)+.058*a;
    b.rotation.z=.1*Math.sin(2.62*t);
    b.rotation.x=.084*Math.sin(2.68*t+.28)-.14*a;
  });
  const vortex=m.joint(body,[0,.386,0],(b,t)=>b.rotation.y=t*(snow?-1.71:1.47));
  m.loft(vortex,edge,[[.063,-.02,-.059,0],[0,.176,-.047,.062,.071],[0,.31,-.026,.147,.151,mist],
    [0,.551,0,.168,.139],[0,.698,0,.231,.165,mist],[0,.756,.036,0]],silk);
  for(let j=0;j<3;j++){
    let last=vortex;
    const rings:Ring[]=[];
    for(let i=0;i<=16;i++){
      const f=i/16,theta=tau*(j/3+f*(snow?.85:-1.12)),r=.264-.10*f;
      const x=r*Math.sin(theta),z=r*Math.cos(theta),y=.698-.687*f;
      if(i%5===0)last=m.joint(last,[x,y,z],(b,t)=>{
        b.rotation.z=.126*Math.sin(t*3.22+j-i*.39);
      });
      const w=i===0||i===16?0:.064*Math.sin(f*Math.PI)+.017;
      rings.push([x,y,z,w,w*.481,i<4?mist:i>12?edge:light,last]);
    }
    m.tube(vortex,light,rings,silk,7);
  }
  m.oval(body,deep,[0,.821,.012],[.179,.186,.135]);
  m.oval(body,mist,[0,.884,.008],[.236,.109,.168]);
  const head=m.part('head',body,[0,.897,.022],(b,t,a)=>b.rotation.y=.147*Math.cos(t*1.91)*(1-a));
  m.loft(head,edge,[[0,.826,.053,0],[0,.921,.022,.184,.146],
    [0,1.081,.016,.229,.182,mist],[0,1.218,-.016,.168,.14,light],
    [snow?.16:-.134,1.34,-.14,.081,.068,mist],[snow?.264:-.233,1.378,-.212,0]],silk);
  m.oval(head,deep,[0,1.028,.121],[.169,.158,.113],undefined,silk);
  if (snow) {
    // Six forked spokes make the storm eye legible from behind as well.
    const halo=m.joint(head,[0,1.057,-.121],(b,t,a)=>{
      b.rotation.z=.21*Math.sin(t*1.64);
      b.scale.setScalar(1+.096*a);
    });
    for(let i=0;i<6;i++) {
      const a=tau*i/6,x=Math.sin(a),y=Math.cos(a);
      m.leaf(halo,'#529ac8',[x*.086,1.057+y*.086,-.121],
        [x*.255,1.057+y*.255,-.138],[x*.446,1.057+y*.446,-.136],.033,.022,'#caf8ff',jewel);
      for (const s of pair)m.leaf(halo,'#95faff',[x*.192,1.057+y*.192,-.132],
        [x*.259+s*.046*y,1.057+y*.259-s*.046*x,-.144],
        [x*.323+s*.109*y,1.057+y*.323-s*.109*x,-.15],.021,.016,light,jewel);
      m.gem(halo,cream,[x*.41,1.057+y*.41,-.136],[.018,.041,.022],-a,4);
      m.oval(body,i%2?'#d4f4ff':light,[(i-2.5)*.071,.876+.032*Math.abs(i-2.5),.137],
        [.06,.059,.068],undefined,silk);
    }
  } else {
    m.oval(head,'#a75839',[0,1.17,-.007],[.244,.074,.201],[.08,0,.19],silk);
    m.oval(head,'#ecbd74',[0,1.213,-.011],[.234,.061,.186],[.08,0,-.214],silk);
    m.gem(head,'#ffca63',[0,1.166,.199],[.059,.079,.027],0,6);
    m.gem(head,'#43bfb9',[0,1.168,.222],[.031,.05,.019],0,4);
    for (let i=-3;i<=3;i++){
      const x=.063*i,y=.796+.054*Math.abs(i),z=.182-.036*Math.abs(i);
      m.tube(body,'#8f4733',[[x,y+.064,z-.018,0],[x,y+.021,z,.013],[x,y-.082,z,0]],hide,5);
      m.gem(body,i%2?'#ffbf53':'#e78148',[x,y-.042,z],[.026,.058,.019],-.062*i,6);
    }
  }
  for(const s of pair){
    m.slitEye(head,light,[s*.016,1.044,.231],[s*.071,1.065,.232],[s*.142,1.072,.192],.023);
    m.leaf(head,edge,[0,.937,.227],[s*.131,.959,.208],[s*.221,1.057,.066],.044,.046,mist);
    const arm=m.part('arm',body,[s*.136,.836,0],(b,t,a)=>{
      b.rotation.z=s*(.276*Math.sin(2.71*t+s)+.29*a);
      b.rotation.x=-.125*a;
    });
    m.tube(arm,mist,[[s*.054,.871,0,0],[s*.211,.808,.016,.094],
      [s*.306,.675,.063,.085,.076,edge],[s*.388,.655,.159,.101,.094,light],
      [s*.451,.641,.22,0]],silk);
    for(let j=-1;j<=1;j++){
      const x=s*(.4+j*.043);
      m.leaf(arm,deep,[x,.646,.163],[x+s*.017,.604,.241],[x+.061*s,.671,.321],.019,.017,light);
    }
    const ribbon=m.part('tail',head,[s*.121,.933,.056],(b,t)=>b.rotation.y=s*.341*Math.sin(3.63*t+s));
    const tip=m.part('tailTip',ribbon,[s*.323,.846,-.302],(b,t)=>b.rotation.x=.266*Math.sin(t*3.63-.633+s));
    m.tube(ribbon,mist,[[s*.052,.968,.147,0],[s*.182,.931,.043,.067],
      [s*.287,.856,-.156,.075],[s*.323,.846,-.302,.063,.034,light,tip],
      [s*.427,.936,-.478,.066,.028,edge,tip],[s*.447,1.103,-.673,0,0,light,tip]],silk);
  }
  // A fixed collar and pendant stand proud of the rotating dust or snow.
  m.oval(body,edge,[0,.701,.175],[.137,.161,.129],undefined,jewel);
  m.gem(body,light,[0,.637,.294],[.111,.137,.083],0,snow?6:4);
  m.gem(body,snow?'#72e9f6':'#43bfb9',[0,.637,.351],[.068,.087,.059],0,snow?6:4);
  for(let j=0;j<9;j++){
    const a=tau*j/9,x=.242*Math.sin(a),z=.223*Math.cos(a),y=.138+.33*(j%4)/3;
    if (snow)m.gem(vortex,light,[x,y,z],[.027,.059,.026],a,4);
    else m.oval(vortex,j%2?edge:mist,[x,y,z],[.047,.033,.056],[a,a,0],hide);
  }
}

export function iceFlame(m:FieldRig) {
  const aqua=m.light,deep='#3d58ae',glow='#beeef8';
  m.shadow=.31;m.range=.874;
  const body=m.part('chest',0,[0,.441,0],(b,t,a)=>{
    b.position.y=.491+.09*Math.sin(3.72*t)+.102*a;
    b.rotation.z=.102*Math.cos(2.91*t);
  });
  const plume=m.part('ear',body,[0,.586,0],(b,t)=>b.rotation.z=.229*Math.sin(4.43*t));
  const tip=m.joint(plume,[.082,.819,0],(b,t)=>b.rotation.z=.318*Math.sin(4.43*t-.943));
  m.loft(body,deep,[[0,.068,0,0],[0,.132,0,.194,.187],[0,.303,0,.294,.268,aqua],
    [0,.506,0,.262,.221,aqua],[0,.652,0,.148,.139,glow,plume],[.082,.801,0,.123,.101,aqua,tip],
    [.064,.973,.036,.081,.064,glow,tip],[-.123,1.156,0,0,0,cream,tip]],silk);
  for(const s of pair) {
    const flame=m.part('arm',body,[s*.183,.342,.015],(b,t)=>b.rotation.z=.26*Math.cos(t*5.19+s));
    m.leaf(flame,deep,[s*.103,.204,.006],[s*.301,.418,.034],[s*.341,.827,-.046],.105,.062,aqua);
    m.gem(flame,glow,[s*.324,.504,.063],[.064,.151,.054],-s*.149);
  }
  m.oval(body,glow,[0,.341,.136],[.214,.226,.156],undefined,glass);
  m.eyes(body,.109,.384,.264,.056,deep,.291);
  m.smile(body,.296,.291,.05);
  const orbit=m.joint(body,[0,.221,0],(b,t)=>b.rotation.y=t*1.71);
  for(let i=0;i<7;i++){
    const a=tau*i/7, x=Math.sin(a)*.382, z=Math.cos(a)*.382;
    const shard=m.joint(orbit,[x,.178,z],(b,t)=>{
      b.position.y=-.043+.067*Math.cos(t*3.77+a);
      b.rotation.y=-t*2.65;
    });
    m.gem(shard,i%2?aqua:glow,[x,.178,z],[.039,.086,.039],a*.27,5);
  }
}

/** The long train swings behind the planted boots. The raised wrist carries
 * the entire sceptre, including the suspended shard in its openwork head. */
export function monarch(m:FieldRig) {
  const blue=m.light,navy='#2c3569',shade='#4560a6',frost='#ddf8ff',opal='#6adef6';
  m.shadow=.509;m.range=.38;
  const trunk=m.part('chest',0,[0,.622,0],(b,t,a)=>{
    b.rotation.x=.036*Math.sin(2.62*t)+.112*a;
    b.position.y=.622-.06*a;
    b.rotation.y=.094*Math.cos(1.93*t)*(1-a);
  });
  m.loft(trunk,navy,[[0,.078,-.036,0],[0,.112,-.048,.245,.217],[0,.392,-.038,.181,.172,shade],
    [0,.619,0,.143,.117],[0,.847,.009,.234,.158,blue],[0,.93,0,.128,.091,frost],[0,.984,0,0]],silk);
  for(let i=0;i<5;i++){
    const x=.111*(i-2);
    m.leaf(trunk,i%2?shade:blue,[x*.338,.676,.084],[x*.58,.414,.151],
      [x,.106+.018*Math.abs(i-2),.184-.031*Math.abs(i-2)],.06,.026,frost);
  }
  for(const s of pair) {
    const leg=m.joint(0,[s*.084,.207,0],(b,t)=>b.rotation.x=.077*Math.sin(t*3.46+s*1.57));
    m.oval(leg,navy,[s*.099,.093,.024],[.082,.091,.116]);
    m.oval(leg,shade,[s*.105,.056,.087],[.082,.056,.125]);
    const train=m.part('tail',trunk,[s*.164,.856,-.024],(b,t)=>b.rotation.x=.112*Math.sin(2.88*t+s*.556));
    const edge=m.part('tailTip',train,[s*.257,.486,-.264],(b,t)=>b.rotation.x=.123*Math.sin(t*2.88+s*.556-.73));
    m.tube(train,navy,[[s*.111,.939,0,0],[s*.204,.824,-.083,.181,.101],
      [s*.241,.648,-.196,.163,.077,shade],[s*.257,.486,-.264,.196,.083,blue,edge],
      [s*.287,.244,-.337,.216,.072,blue,edge],[s*.327,.076,-.397,0,0,frost,edge]],silk);
    const arm=m.part('arm',trunk,[s*.188,.839,0],(b,t,a)=>{
      b.rotation.z=s*(.094*Math.sin(2.84*t+s)+.114*a);
      b.rotation.x=-.088*a;
    });
    m.tube(arm,shade,[[s*.095,.875,-.021,0],[s*.226,.825,0,.102],
      [s*.278,.661,.044,.075],[s*.348,.62,.151,.095,.095,blue],[s*.374,.669,.253,0]],silk);
    m.oval(arm,frost,[s*.346,.641,.183],[.087,.086,.068]);
    m.oval(arm,navy,[s*.376,.657,.248],[.056,.062,.067]);
    for(let j=0;j<4;j++){
      const x=s*(.049+.063*j);
      m.oval(trunk,j%2?frost:'#f5fcff',[x,.863+.02*j,.172-.027*j],[.077,.094,.084],undefined,silk);
      m.gem(trunk,opal,[x,.791+.012*j,.172-.016*j],[.023,.078,.026],s*.046,5);
    }
    if(s===1) {
      m.tube(arm,navy,[[.419,.108,.266,0],[.408,.174,.262,.022],[.365,1.142,.247,.024,.024,blue],[.352,1.217,.25,0]],jewel,7);
      for(const k of pair)m.leaf(arm,opal,[.366,1.024,.246],[.358+k*.094,1.166,.246],[.361+k*.07,1.322,.243],.022,.023,frost,jewel);
      const stone=m.joint(arm,[.358,1.218,.249],(b,t,a)=>{
        b.rotation.y=t*1.22;
        b.position.y=.379+.024*Math.sin(3.44*t)+.016*a;
      });
      m.gem(stone,frost,[.358,1.218,.249],[.054,.111,.052],.119,6);
    }
  }
  const head=m.joint(trunk,[0,.927,.016],(b,t,a)=>{
    b.rotation.y=.189*Math.sin(t*1.523)*(1-a);
    b.rotation.x=.041*Math.sin(2.84*t)-.071*a;
  });
  m.oval(head,shade,[0,1.049,-.017],[.192,.198,.169],undefined,silk);
  m.oval(head,navy,[0,1.063,.051],[.162,.161,.134]);
  m.eyes(head,.075,1.062,.166,.045,opal,.328);
  m.leaf(head,frost,[0,1.072,.154],[0,1.013,.189],[0,.973,.213],.018,.027,opal,jewel);
  m.loft(head,blue,[[0,1.088,0,0],[0,1.135,0,.201,.173],[0,1.184,0,.221,.181,frost],[0,1.219,0,0]],jewel,10);
  for(let i=0;i<9;i++){
    const a=tau*i/9,x=.18*Math.sin(a),z=.166*Math.cos(a),rise=i===0?.203:i%2?.14:.108;
    m.gem(head,i%2?blue:opal,[x,1.175+rise*.39,z],[.057,rise,.061],-.264*Math.sin(a),5);
  }
  m.gem(head,frost,[0,1.171,.216],[.041,.064,.026],0,4);
  m.gem(trunk,opal,[0,.737,.162],[.086,.118,.056],0,6);
}
