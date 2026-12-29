import { FieldRig, cream, glass, gold, hide, ink, jewel, pair, silk, tau, type Point, type Ring } from './roamingRig';

type Flier = 'moth' | 'firefly' | 'bee';

/** Fore- and hindwings have separate load-bearing spars. The larger fan
 * of the moth follows its leading edge, the bee trails narrow lobes, and
 * the firefly raises its hard wing cases above its beating flight wings. */
export function pollinator(m:FieldRig,kind:Flier) {
  const moth=kind==='moth', lamp=kind==='firefly';
  const coat=m.light, deep=moth?'#7f355e':lamp?'#18415b':'#573246';
  const pale=moth?'#ffd8d9':lamp?'#e8ff96':'#ffe6ad';
  const body=m.part('chest',0,[0,.62,0],(b,t,alert)=>{
    b.position.y=(lamp?.83:moth?.71:.63)+.059*Math.sin(3.8*t)+.09*alert;
    b.rotation.set(.13*Math.sin(2.44*t)-.12*alert,.08*Math.sin(1.9*t),.093*Math.cos(2.8*t));
  });
  m.shadow=moth?.51:.37; m.range=lamp?1.15:.79;
  m.oval(body,deep,[0,.61,.03],[.187,.191,.248]);
  m.oval(body,coat,[0,.665,.07],[.193,.167,.226],undefined,silk);
  const head=m.joint(body,[0,.66,.215],(b,t,a)=>b.rotation.set(-.1*a,.19*Math.sin(2.4*t)*(1-a),0));
  m.oval(head,moth?cream:deep,[0,.677,.316],[.229,.206,.195]);
  m.oval(head,pale,[0,.637,.426],[.193,.142,.103]);
  m.eyes(head,.109,.687,.483,.068,moth?'#a33269':lamp?'#4ca59e':'#975132',.46);
  m.smile(head,.609,.528,.047);
  const tail=m.part('tail',body,[0,.588,-.121],(b,t,a)=>{
    b.rotation.x=.13*Math.cos(3.8*t-.76)+.1*a;
    b.rotation.y=.118*Math.sin(2.99*t);
  });
  if (lamp) {
    m.tube(tail,deep,[[0,.62,0,0],[0,.598,-.133,.146],[0,.547,-.255,.152,.161,coat],[0,.47,-.393,0]],silk);
    const light=m.joint(tail,[0,.414,-.476],(b,t,a)=>{
      const pulse=1+.113*Math.sin(5.14*t)+.082*a;
      b.scale.set(pulse,pulse,.96+.056*Math.cos(5.14*t));
    });
    m.oval(light,'#fff790',[0,.414,-.476],[.193,.186,.246],[-.45,0,0],glass);
    m.oval(light,'#fffede',[0,.38,-.513],[.157,.173,.22],[-.45,0,0],glass);
    m.oval(tail,deep,[0,.316,-.666],[.116,.089,.083],undefined,jewel);
    for(let i=0;i<6;i++){
      const x=Math.sin(tau*i/6), y=Math.cos(tau*i/6);
      m.tube(tail,i%2?gold:coat,[[0,.536,-.252,0],[.13*x,.489+.1*y,-.344,.012],
        [.198*x,.409+.181*y,-.491,.014],[.13*x,.342+.128*y,-.613,.012],[0,.31,-.69,0]],jewel,5);
    }
  } else if (moth) {
    m.tube(tail,pale,[[0,.615,-.047,0],[0,.598,-.172,.114],[0,.541,-.365,.131,.115,coat],
      [0,.465,-.525,.078,.065,deep],[0,.421,-.611,0]],silk);
    for(let i=0;i<3;i++)m.oval(tail,cream,[0,.653-i*.047,-.215-i*.101],[.08,.062,.06]);
  } else {
    m.tube(tail,deep,[[0,.599,-.019,0],[0,.581,-.145,.148],[0,.545,-.23,.196,.204,coat],
      [0,.52,-.301,.211,.219,coat],[0,.49,-.344,.212],[0,.468,-.416,.185],
      [0,.448,-.443,.171,.163,coat],[0,.427,-.514,.111,.103,coat],[0,.411,-.557,.075],
      [0,.369,-.668,0]],hide,m.compact?10:16);
    for(const s of pair)m.gem(tail,'#fff4ad',[s*.193,.501,-.293],[.034,.058,.045],s*.51,6);
  }
  for (const s of pair) {
    const antenna=m.part('ear',head,[s*.079,.806,.332],(b,t,a)=>b.rotation.z=s*(.12*Math.sin(4.5*t+s)-.23*a));
    m.tube(antenna,deep,[[s*.055,.775,.326,0],[s*.091,.863,.354,.017],
      [s*.157,.96,.407,.015],[s*.243,1.013,.415,.01],[s*.289,1.002,.389,0]],silk);
    if (moth) {
      for(let j=0;j<5;j++) {
        const x=s*(.115+j*.026), y=.899+.019*j;
        m.leaf(antenna,coat,[x,y,.377],[x-.023*s,y+.055,.399],[x-.036*s,y+.087,.405],.015,.009,pale);
      }
    } else m.oval(antenna,lamp?pale:deep,[s*.247,1.009,.415],[.032,.04,.033],undefined,glass);
    for(let i=0;i<3;i++){
      const z=.148-.121*i, dx=.224+.038*i;
      const leg=m.joint(body,[s*.097,.535,z],(b,t,a)=>{
        b.rotation.x=.19*Math.sin(5.78*t+i*1.84+s)-.24*a;
      });
      m.tube(leg,deep,[[s*.071,.555,z,0],[s*.143,.488,z,.024],[s*dx,.433,z-.059,.023],
        [s*(dx-.015),.333,z-.119,.019],[s*(dx-.042),.324,z-.16,0]],hide,6);
      if(kind==='bee' && i===2) {
        m.oval(leg,'#bd6530',[s*dx,.4,z-.074],[.082,.109,.075],undefined,jewel);
        m.gem(leg,'#ffbc40',[s*(dx+.035),.41,z-.062],[.063,.094,.067],s*.19,6);
        m.oval(leg,cream,[s*(dx+.073),.452,z-.038],[.018,.021,.023],undefined,glass);
      }
    }
    for(let i=0;i<2;i++){
      const outer=i===0, cover=lamp && !outer;
      const rootZ=outer?.091:-.066;
      const wing=m.part('wing',body,[s*.094,.715,rootZ],(b,t,a)=>{
        const beat=Math.sin((moth?11.8:lamp?21:27)*t-.63*i);
        b.rotation.z=s*(cover?.57+.08*beat:(moth?.353:.26)+(moth?.46:.52)*beat+.14*a);
        b.rotation.y=s*(cover?.83+.12*beat:.048*beat);
      });
      const span=moth?(outer?1.035:.846):cover?.685:outer?.778:.56;
      const sweep=moth?(outer?.288:-.479):cover?-.251:outer?.052:-.314;
      const chord=moth?(outer?.239:.214):cover?.13:.132;
      const tint=moth?coat:cover?deep:lamp?'#7bded9':'#addfe8';
      const point=(f:number,v=0):Point=>[s*(.075+span*f),.711+.093*f+.052*Math.sin(f*Math.PI),rootZ+sweep*f+chord*v];
      const rings:Ring[]=[[...point(0),0],[...point(.25),.037,chord*.46,tint],
        [...point(.62),.041,chord,tint],[...point(.84),.033,chord*.81,moth?pale:cover?coat:'#d6fafa'],
        [...point(.965),.023,chord*.38,moth?deep:pale],[...point(1),0]];
      m.tube(wing,tint,rings,cover?jewel:silk,m.compact?8:12);
      for(const edge of [-.63,.44]) {
        const mid=point(.59,edge),tip=point(.89,edge*.76);
        m.tube(wing,cover?gold:moth?cream:'#ecffff',[[...point(.04),0],
          [mid[0],mid[1]+.032,mid[2],.012],[...tip,0]],silk,5);
      }
      if(moth) {
        const [x,y,z]=point(.7);
        m.oval(wing,deep,[x,y+.041,z],[.092,.017,.104],undefined,silk);
        m.oval(wing,gold,[x,y+.052,z],[.064,.018,.071],undefined,jewel);
        m.oval(wing,cream,[x-.019*s,y+.064,z+.011],[.039,.014,.048],undefined,silk);
        const p=point(.858,.43);
        m.gem(wing,pale,p,[.068,.045,.052],s*.146);
      }
    }
  }
}

/** Stagger the stance and lift the foot at the end of its power stroke.
 * The folded lower leg has its own hinge, so the knee never stretches. */
function legs(m:FieldRig,body:number,count:number,width:number,depth:number,color:string,joint:string) {
  for(const s of pair)for(let j=0;j<count;j++){
    const f=2*j/(count-1)-1, z=depth*f;
    const dx=s*width*(1-.14*Math.abs(f)), phase=Math.PI*(j+(s>0?1:0))+.6*f;
    const knee:Point=[dx*.71,.463-.059*Math.abs(f),z*1.71];
    const hip=m.part('foot',body,[s*.142,.278,z],(b,t,a)=>{
      b.rotation.y=s*.146*Math.sin(5.62*t+phase)*(1-.7*a);
      b.rotation.z=s*.108*Math.max(0,Math.cos(5.62*t+phase));
    });
    const shank=m.joint(hip,knee,(b,t,a)=>{
      b.rotation.x=.139*Math.sin(5.62*t+phase-.7);
      b.rotation.z=s*(.175*Math.max(0,Math.cos(5.62*t+phase))-.073*a);
    });
    m.tube(hip,color,[[s*.106,.299,z,0],[s*.21,.286,z*1.09,.061],
      [dx*.58,.399,z*1.51,.047],[...knee,.052],[dx*.77,.411,z*1.82,0]],hide,7);
    m.oval(hip,joint,knee,[.068,.065,.063],undefined,jewel);
    m.tube(shank,color,[[...knee,0],[dx*.762,.371,z*1.803,.056],[dx*.92,.13,z*2.055,.034,.035,joint],
      [dx,.025,z*2.105,.022],[dx*1.042,.002,z*2.18,0]],hide,7);
  }
}

export function beetle(m:FieldRig) {
  const metal=m.light, navy='#153a4c',bright='#81e4b2';
  const body=m.part('chest',0,[0,.333,0],(b,t,a)=>{
    b.rotation.x=-.125*a+.04*Math.sin(3.1*t);
    b.position.y=.333+.015*Math.cos(t*5.62);
  });
  m.shadow=.547; m.range=.39;
  legs(m,body,3,.597,.178,navy,metal);
  m.oval(body,navy,[0,.379,-.054],[.291,.233,.42]);
  for(const s of pair) {
    const plate=m.part('wing',body,[s*.08,.482,.045],(b,t,a)=>{
      b.rotation.y=-s*(.084*(1+Math.sin(2.8*t))+.308*a);
    });
    m.oval(plate,metal,[s*.148,.481,-.213],[.158,.168,.317],[.155,0,-s*.226],jewel);
    m.leaf(plate,bright,[s*.06,.592,.022],[s*.126,.644,-.234],[s*.13,.506,-.507],.026,.015,gold);
    for(let i=0;i<2;i++)m.gem(plate,gold,[s*.257,.561-.045*i,-.106-.157*i],[.027,.04,.034],s*.4);
  }
  const helm=m.joint(body,[0,.531,.156],(b,t,a)=>b.rotation.y=.145*Math.sin(t*2.3)*(1-a));
  m.oval(helm,navy,[0,.524,.229],[.269,.221,.226]);
  m.oval(helm,metal,[0,.635,.193],[.283,.183,.258],undefined,jewel);
  m.leaf(helm,gold,[0,.651,.387],[0,.778,.335],[0,1.084,.552],.087,.048,bright,jewel);
  for(const s of pair)m.leaf(helm,metal,[s*.116,.448,.337],[s*.221,.443,.479],[s*.152,.549,.56],.05,.035,cream,jewel);
  m.eyes(helm,.118,.56,.421,.071,'#64d6c6',.43);
  const shield=m.part('arm',body,[-.217,.391,.191],(b,t,a)=>{
    b.rotation.x=-.33*a+.081*Math.sin(3.1*t);
    b.rotation.y=-.269+.107*Math.cos(2.3*t)+.22*a;
  });
  m.tube(shield,navy,[[-.127,.35,.151,0],[-.297,.376,.314,.079],[-.401,.51,.382,.058],[-.441,.457,.465,0]]);
  m.loft(shield,'#216553',[[-.399,.202,.461,0],[-.425,.432,.461,.195,.046],
    [-.44,.653,.439,.192,.058,metal],[-.419,.799,.405,.116,.043,bright],[-.348,.946,.382,0]],silk);
  m.leaf(shield,gold,[-.399,.203,.461],[-.436,.562,.511],[-.348,.952,.383],.02,.019,cream,jewel);
  for(const s of pair)for(let i=0;i<3;i++) {
    const y=.379+.119*i;
    m.leaf(shield,bright,[-.435,y,.507],[-.43+s*.091,y+.058,.497-.011*i],
      [-.437+s*(.188-.016*i),y+.124,.46-.013*i],.014,.011,cream);
  }
}

export function weaver(m:FieldRig) {
  const plum='#503062',violet=m.light,glow='#ffdf8b';
  const body=m.part('chest',0,[0,.285,.021],(b,t,a)=>{
    b.position.y=.285+.018*Math.cos(3.81*t);
    b.rotation.x=-.09*a;
  });
  m.shadow=.68; m.range=.571;
  legs(m,body,4,.685,.187,plum,violet);
  const spinner=m.part('tail',body,[0,.354,-.162],(b,t,a)=>{
    b.rotation.x=.115*Math.sin(t*3.1)+.219*a;
    b.rotation.z=.092*Math.cos(t*2.18);
  });
  m.oval(spinner,plum,[0,.447,-.303],[.346,.318,.379],[-.27,0,0],silk);
  m.oval(spinner,violet,[0,.506,-.327],[.317,.304,.345],[-.27,0,0],silk);
  for(let i=0;i<8;i++){
    const t=tau*i/8, v=i%2?.139:.226;
    m.leaf(spinner,cream,[0,.813,-.33],[.088*Math.sin(t),.806,-.33+.088*Math.cos(t)],
      [v*Math.sin(t),.758,-.33+v*Math.cos(t)],.024,.02,glow);
  }
  m.gem(spinner,glow,[0,.816,-.33],[.069,.058,.066],.23);
  m.oval(body,plum,[0,.372,.221],[.274,.226,.227]);
  m.oval(body,violet,[0,.438,.19],[.255,.189,.222]);
  m.eyes(body,.11,.397,.422,.086,'#be65a2',.37);
  for(const s of pair) {
    for(let i=0;i<3;i++) {
      const x=s*(.075+.067*i), y=.55-.037*i;
      m.oval(body,ink,[x,y,.372-.02*i],[.035,.041,.038],undefined,glass);
      m.oval(body,cream,[x-.012,y+.013,.404-.02*i],[.011,.011,.01],undefined,glass);
    }
    m.leaf(body,cream,[s*.045,.351,.346],[s*.066,.286,.462],[s*.039,.236,.475],.039,.031,glow);
    const spinneret=m.part('tailTip',spinner,[s*.095,.34,-.603],(b,t)=>b.rotation.x=.136*Math.sin(t*3.52+s));
    m.tube(spinneret,plum,[[s*.093,.372,-.527,0],[s*.1,.316,-.648,.061],
      [s*.116,.282,-.727,.024,.024,violet],[s*.123,.253,-.748,0]]);
    m.tube(spinneret,cream,[[s*.115,.297,-.706,0],[s*.154,.225,-.758,.01],
      [s*.223,.163,-.672,.008],[s*.245,.174,-.54,.007],[s*.229,.26,-.484,0]],silk,5);
  }
}

export function scorpion(m:FieldRig) {
  const rust=m.light,red='#ae2c2b',burnt='#6f3035',sand='#ffc07b';
  const body=m.part('chest',0,[0,.286,0],(b,t,a)=>b.rotation.set(-.085*a,0,.036*Math.sin(3.42*t)));
  m.shadow=.696; m.range=.436;
  legs(m,body,4,.649,.193,burnt,rust);
  m.oval(body,burnt,[0,.299,-.038],[.251,.137,.469]);
  for(let i=0;i<5;i++)m.oval(body,i===0?sand:rust,[0,.366,.145-i*.143],
    [.276-.022*i,.126,.126],[.078,0,0],jewel);
  m.oval(body,red,[0,.359,.266],[.27,.187,.201]);
  m.eyes(body,.11,.416,.426,.068,'#ec9f44',.346);
  for(const s of pair){
    const pincer=m.part('arm',body,[s*.184,.328,.233],(b,t,a)=>{
      b.rotation.y=-s*(.165*Math.sin(3.873*t+s)+.211*a);
      b.rotation.x=.13*Math.cos(4.11*t+s)-.229*a;
    });
    m.tube(pincer,burnt,[[s*.135,.326,.199,0],[s*.282,.294,.28,.077],
      [s*.453,.298,.377,.085,.08,rust],[s*.465,.328,.548,.074],[s*.458,.371,.659,0]]);
    m.oval(pincer,rust,[s*.447,.377,.603],[.171,.137,.211],[0,-s*.23,0],jewel);
    m.tube(pincer,red,[[s*.478,.4,.559,0],[s*.552,.406,.713,.094],[s*.533,.436,.862,.071],
      [s*.442,.471,.957,.039,.038,sand],[s*.369,.467,.964,0]],jewel);
    const jaw=m.part('tip',pincer,[s*.389,.39,.653],(b,t,a)=>b.rotation.y=s*(.171*Math.sin(6.657*t+s)-.279*a));
    m.tube(jaw,red,[[s*.382,.398,.593,0],[s*.321,.388,.693,.083],
      [s*.274,.391,.809,.06,.061,rust],[s*.302,.453,.902,0]],jewel);
    m.leaf(body,burnt,[s*.035,.341,.422],[s*.075,.311,.488],[s*.051,.298,.561],.033,.04,sand);
  }
  const arc:Point[]=[[0,.314,-.357],[0,.389,-.586],[0,.581,-.742],[0,.834,-.74],
    [0,1.033,-.594],[0,1.119,-.354],[0,1.09,-.137]];
  let last=body;
  for(let i=0;i<arc.length-1;i++){
    const start=arc[i], end=arc[i+1],rad=.108-.004*i;
    last=m.part('tailLink',last,start,(b,t,a)=>{
      b.rotation.x=.044*Math.sin(t*3.2-.41*i)+a*.033;
      b.rotation.y=.061*Math.sin(t*2.794-.37*i);
    });
    const mid:Point=[0,(start[1]+end[1])/2,(start[2]+end[2])/2];
    m.oval(last,burnt,start,[rad*.72,rad*.72,rad*.72]);
    m.tube(last,i<2?rust:red,[[...start,0],[0,(start[1]+mid[1])/2,(start[2]+mid[2])/2,rad],
      [...mid,rad,rad*.967],[0,(mid[1]+end[1])/2,(mid[2]+end[2])/2,rad*.86,rad*.86,rust],[...end,0]],jewel);
  }
  m.oval(last,red,[0,1.076,-.084],[.115,.113,.142],undefined,jewel);
  m.tube(last,burnt,[[0,1.084,-.136,0],[0,1.081,.022,.061],[0,1.012,.121,.046],
    [0,.911,.148,.031,.032,sand],[0,.831,.105,0]],jewel);
}
