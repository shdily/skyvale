import { FieldRig, cream, gold, ink, jewel, pair, silk } from './roamingRig';

/** A caudal travelling wave passes from the spine into the two lobes.
 * All segments skin to the same surface, including the tail peduncle. */
export function shoal(m: FieldRig) {
  const shark=m.species.shape==='shark', koi=m.id==='brocade-carp', dragon=m.id==='dragon-carp';
  const flank=m.light, deep=shark ? '#294d83' : dragon ? '#225789' : koi ? '#b44d43' : '#287695';
  const ventral=shark ? '#dbf4f1' : cream, fin=shark ? '#609de7' : dragon ? gold : koi ? '#ff8565' : '#68e0da';
  const phase=shark ? 3.85 : 5.2;
  m.shadow=shark ? .58 : .44;
  m.range=shark ? .92 : .71;
  const body=m.part('chest',0,[0,.52,0],(bone,t,alert)=>{
    bone.position.y=.52 + .063*Math.sin(t*2.46);
    bone.rotation.set(.065*Math.sin(t*1.94)-alert*.08, .08*Math.sin(t*phase), .073*Math.sin(t*2.5));
  });
  const spine=m.part('tailLink',body,[0,.52,-.15],(bone,t,alert)=>{
    bone.rotation.y=(.24-.05*alert)*Math.sin(phase*t-.75);
  });
  const tail=m.part('tail',spine,[0,.50,-.56],(bone,t,alert)=>{
    bone.rotation.y=(.38-.11*alert)*Math.sin(phase*t-1.52);
    bone.rotation.x=.082*Math.cos(t*2);
  });
  const lobes=m.part('tailTip',tail,[0,.50,-.86],(bone,t)=>{
    bone.rotation.y=.34*Math.sin(phase*t-2.32);
  });
  const snout=shark ? .84 : .66;
  m.tube(body,flank,[
    [0,.49,snout,0],[0,.52,.54,.181,.214],[0,.53,.32,.283,.302],
    [0,.54,.016,.293,.272],[0,.51,-.23,.221,.214,flank,spine],
    [0,.49,-.54,.155,.105,deep,spine],[0,.49,-.78,.085,.065,flank,tail],
    [0,.50,-.88,.13,.045,fin,lobes],[0,.50,-.96,0,0,fin,lobes],
  ],silk,m.compact ? 12 : 20);
  m.oval(body,ventral,[0,.409,.20],[.273,.176,shark?.48:.40],[.035,0,0],silk);
  m.leaf(body,deep,[0,.71,.123],[0,shark?.976:.882,-.042],
    [0,shark?1.201:1.035,-.216],shark?.137:.088,.051,fin);
  if(shark)m.leaf(spine,deep,[0,.63,-.39],[0,.73,-.55],[0,.78,-.65],.046,.032,fin);
  for(const side of pair) {
    const flipper=m.part('fin',body,[side*.215,.465,.11],(bone,t,alert)=>{
      bone.rotation.z=side*(.18*Math.sin(phase*t-.28)+.16*alert);
      bone.rotation.y=side*.123*Math.sin(phase*t);
    });
    m.leaf(flipper,fin,[side*.162,.467,.155],[side*.397,.381,.017],
      [side*(shark?.676:.517),.343,-.208],.067,shark?.156:.117,ventral);
    m.leaf(lobes,fin,[0,.51,-.783],[0,.518+side*.123,-.982],
      [0,.50+side*(side===1&&shark?.478:.34),-1.197],.132,.046,dragon?gold:ventral);
    for(let j=0;j<3;j++){
      if(shark) {
        const z=.24-j*.071;
        m.leaf(body,deep,[side*.264,.644,z],[side*.30,.564,z-.041],
          [side*.277,.481,z-.018],.015,.015,ink);
      } else {
        const x=.283-j*.017;
        m.oval(j===2?spine:body,j===1?cream:fin,[side*x,.59+j*.025,.2-j*.18],
          [.028,.068-j*.009,.074-j*.009],[-.34,0,-side*.13],silk);
      }
    }
    if(dragon) {
      m.tube(body,gold,[[side*.105,.422,.584,0],[side*.251,.40,.679,.018],
        [side*.46,.47,.518,.014],[side*.541,.636,.373,0]],jewel);
      m.leaf(body,gold,[side*.112,.714,.242],[side*.168,.905,.173],
        [side*.249,1.063,-.105],.056,.033,cream,jewel);
    }
    if(m.grown)m.gem(spine,shark ? '#aaf2ff' : gold,[side*.213,.565,-.25],[.035,.057,.067]);
  }
  if(koi)m.oval(body,fin,[0,.757,.287],[.132,.063,.14],[.24,0,0],silk);
  if(m.elder)m.gem(body,gold,[0,.792,.351],[.065,.121,.058]);
  m.eyes(body,.182,.563,.493,shark?.074:.094,deep,.65);
  m.smile(body,.419,shark?.712:.626,shark?.107:.077);
}
