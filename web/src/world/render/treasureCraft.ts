import {
  ASH, LIGHT, METAL, SILK, STONE, TAU, RuinCraft, brass, gold, pearl, teal,
} from '../nodes/ruinCraft';
import type { TreasureKind } from '../rpg/treasure';

const midnight = '#233245', bronze = '#966237', silver = '#b3dbdc', maple = '#a65027';
type Coffer = Exclude<TreasureKind,'rune'|'vista'>;
const finishes = {
  wood:  { timber:['#994022','#b65d2f','#aa512c'], band:'#563736', rim:'#edae53', lining:'#604134', gem:'#ffe08a' },
  fine:  { timber:['#185d66','#1d716e','#227877'], band:'#5b7983', rim:silver, lining:'#357777', gem:teal },
  grand: { timber:['#302948','#49375b','#3c3354'], band:bronze, rim:gold, lining:'#ad364b', gem:'#ff9e4f' },
};

function foot(c: RuinCraft, size: number) {
  // The toe lives below the sampled footprint. The top step sits just
  // above the highest corner, even on the slanted first hill.
  c.drum('#766556',[0,-.27,0],size,.55);
  c.drum('#bba685',[0,.011,0],size+.012,.064);
  c.drum('#968369',[0,.047,0],size-.036,.03);
}

function boxBody(kind: Coffer) {
  const c = new RuinCraft(), f = finishes[kind];
  foot(c,.81);
  c.box(midnight,[0,.146,0],[1.51,.185,.88],ASH);
  c.box(f.lining,[0,.251,0],[1.28,.06,.71],SILK);
  // Separate boards and an open, cloth-lined cavity remain after looting.
  for (const side of [-1,1]) {
    for (let j=0;j<3;j++) {
      const y = .295+.156*j;
      c.box(f.timber[j],[0,y,.403*side],[1.46,.15,.095],ASH);
      c.box(f.timber[2-j],[.686*side,y,0],[.092,.15,.739],ASH);
    }
    for (const s of [-1,1]) {
      c.box(f.band,[.708*side,.46,.405*s],[.103,.526,.116],METAL);
      c.box(f.rim,[.706*side,.179,.393*s],[.16,.13,.17],METAL);
      c.box(f.band,[.483*side,.454,.465*s],[.112,.512,.032],METAL);
      for (const y of [.304,.566]) c.gem(f.rim,[.483*side,y,.484*s],.03,.03,.019,METAL);
    }
    for (const y of [.212,.689]) {
      c.box(f.rim,[0,y,.449*side],[1.512,.05,.047],METAL);
      c.box(f.rim,[.742*side,y,0],[.048,.052,.876],METAL);
    }
    c.box(f.band,[.747*side,.5,0],[.046,.135,.328],METAL);
    c.band(f.rim,[.791*side,.455,0],.126,.044,.054,METAL,Math.PI,Math.PI,0,Math.PI/2);
    if (kind !== 'wood') {
      const dx = side*.307;
      c.rod(f.rim,[.09*side,.34,.476],[dx,.531,.476],.035);
      c.rod(f.rim,[.16*side,.34,.476],[.425*side,.412,.476],.027);
      c.gem(f.gem,[dx,.531,.48],.045,.056,.025);
      if (kind === 'grand') {
        c.box(gold,[side*.55,.519,.484],[.083,.316,.048],METAL,-side*.47);
        c.gem('#eb7441',[side*.603,.61,.514],.04,.069,.032);
      }
    }
  }
  c.box(bronze,[0,.528,.467],[.248,.231,.055],METAL);
  c.gem(midnight,[0,.501,.51],.052,.099,.02,METAL);
  return c.finish();
}

/** Tangent staves wrap around the hinge's x axis. Each cap and stud is
 * baked into the same mesh, so the opening pose costs one transform. */
function boxLid(kind: Coffer) {
  const c = new RuinCraft(), f = finishes[kind];
  const n = 14, dz = .45;
  for (let j=0;j<n;j++) {
    const a = Math.PI*((j+.5)/n-.5), sin = Math.sin(a), cos = Math.cos(a);
    c.box(f.timber[Math.floor(j/2)%3],[0,.43*cos,dz+.43*sin],[1.443,.063,.099],ASH,0,0,a);
    for (const side of [-1,1]) {
      c.box(f.band,[side*.483,.47*cos,dz+.47*sin],[.113,.032,.111],METAL,0,0,a);
      c.box(f.rim,[side*.706,.463*cos,dz+.463*sin],[.071,.045,.108],METAL,0,0,a);
      if (j === 0) c.band(f.timber[1],[side*.683,.012,dz],.207,.413,.067,ASH,0,Math.PI,0,-Math.PI/2);
      if (j%3 === 0) c.gem(f.rim,[.483*side,.495*cos,dz+.495*sin],.031,.03,.024,METAL);
    }
  }
  for (const s of [-1,1]) {
    c.box(f.rim,[0,.018,dz+.46*s],[1.513,.061,.05],METAL);
    c.box(f.rim,[.732*s,.017,dz],[.052,.066,.905],METAL);
    if (kind !== 'wood') {
      c.band(f.rim,[.731*s,.024,dz],.241,.039,.05,METAL,0,Math.PI,0,-Math.PI/2);
      c.gem(f.gem,[.754*s,.16,dz],.033,.108,.069);
      c.rod(f.rim,[s*.093,.078,.919],[s*.403,.206,.884],.032);
      c.rod(f.rim,[s*.191,.114,.925],[s*.363,.307,.812],.046);
    }
    if (kind === 'grand') {
      c.rod(gold,[s*.154,.449,dz],[s*.312,.604,dz],.061);
      c.gem('#fbb755',[s*.318,.618,dz],.054,.081,.043,LIGHT,-s*.54);
      c.band(gold,[s*.338,.207,.731],.198,.035,.043,METAL,.07,Math.PI-.14,.38);
    }
  }
  c.box(f.rim,[0,-.011,.931],[.158,.277,.048],METAL);
  c.box(f.band,[0,.027,.956],[.22,.22,.032],METAL,Math.PI/4);
  c.gem(f.gem,[0,.027,.99],.094,.131,.065);
  if (kind === 'grand') {
    c.band(gold,[0,.481,dz],.14,.051,.061);
    c.gem('#ffc28c',[0,.542,dz],.082,.156,.077);
  }
  return c.finish();
}

function glyphStone() {
  const c = new RuinCraft();
  foot(c,.787);
  c.drum('#605652',[0,.146,0],.643,.166);
  c.drum(brass,[0,.24,0],.645,.036,METAL);
  c.box('#a28562',[0,.812,0],[.94,1.132,.386]);
  c.box(midnight,[0,.805,.186],[.871,.883,.067]);
  c.band(brass,[0,1.289,0],.396,.136,.386,METAL,0,Math.PI);
  c.band(teal,[0,1.289,0],.302,.037,.105,LIGHT,0,Math.PI);
  c.gem(gold,[0,1.425,0],.086,.152,.069);
  for (let i=0;i<9;i++) {
    const x = (i%3-1)*.278, y = 1.081-Math.floor(i/3)*.278;
    c.box('#b9a180',[x,y,.229],[.255,.255,.056]);
    c.box(i%2 ? gold : teal,[x,y,.263],[.115,.115,.035],LIGHT,Math.PI/4);
    c.gem(midnight,[x,y,.288],.038,.044,.012,METAL);
  }
  for (const side of [-1,1]) {
    c.rod(brass,[side*.49,.262,.144],[side*.49,1.29,.144],.053);
    for (let j=0;j<3;j++)
      c.rock(['#bba277','#94836c','#8b6c56'][j],[side*(.52+j*.047),.162,-.116+j*.18],
        [.182,.217-j*.045,.156],STONE,side*.53,side*j*.61);
  }
  return c.finish();
}

function vistaLens() {
  const c = new RuinCraft();
  foot(c,.656);
  c.drum(midnight,[0,.147,0],.425,.189,METAL);
  c.drum(brass,[0,.252,0],.37,.058,METAL);
  c.drum(maple,[0,.52,0],.15,.51,ASH,true);
  c.drum(gold,[0,.781,0],.172,.068,METAL);
  c.band(brass,[0,1.235,0],.443,.09,.138);
  c.band(gold,[0,1.235,.071],.442,.033,.036);
  c.band(pearl,[0,1.235,0],.346,.022,.069,LIGHT);
  for (let i=0;i<8;i++) {
    const a=i*TAU/8, h=i%2 ? .068 : .123;
    c.gem(i%2 ? gold : teal,[.447*Math.sin(a),1.235+.447*Math.cos(a),.089],.043,h,.042,LIGHT,-a);
  }
  for (const s of [-1,1]) {
    c.rod(brass,[0,.515,0],[.395*s,.983,0],.047);
    c.box('#a73634',[s*.385,.817,.088],[.049,.32,.026],SILK,s*.108);
    c.gem(gold,[s*.404,.656,.09],.029,.063,.028,METAL);
  }
  return c.finish();
}

export function treasureGeometry(kind: TreasureKind) {
  if (kind === 'vista') return {body:vistaLens(),lid:null};
  if (kind === 'rune') return {body:glyphStone(),lid:null};
  return {body:boxBody(kind),lid:boxLid(kind)};
}
