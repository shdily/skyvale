import * as THREE from 'three';

/** The market and court have their own patterns. They use the public joint
 * pivots and dye slots, with no dependency on any player's mesh pack. */
export type Cut = 'bob' | 'crop' | 'braids' | 'waves';
type Point = [number, number, number];
type Ring = [y: number, width: number, depth: number, x?: number, z?: number];
export type Pattern = {
  position: Float32Array;
  normal: Float32Array;
  uv: Float32Array;
  index: Uint16Array;
  slots: Uint8Array;
  shade: Float32Array;
  inks: string[];
};
export type Wardrobe = Record<string, Pattern>;
const tau = Math.PI * 2;
const dark = '#362338';
const ivory = '#fff4d7';
const finishes: Record<string, number> = {
  skin: -1, cheek: -1, hair: -2, streak: -2, trim: -3, jewel: -3, iris: -4,
  coat: -5, cape: -5, lining: -5, [ivory]: -5, boot: -6, glove: -6,
};

// Indexed rings share normal samples around every seam. Trims, irises and
// folds stay in the parent's draw and keep the studio shader's finish codes.
class Sculpt {
  private readonly xyz: number[] = [];
  private readonly uv: number[] = [];
  private readonly indices: number[] = [];
  private readonly slots: number[] = [];
  private readonly shade: number[] = [];
  private readonly inks: string[] = [];

  private dot(ink: string, x: number, y: number, z: number, shade: number) {
    let slot = this.inks.indexOf(ink);
    if (slot < 0) slot = this.inks.push(ink) - 1;
    this.xyz.push(x, y, z);
    this.uv.push(finishes[ink] ?? 0, x + .63 * z + .26 * y);
    this.shade.push(shade);
    return this.slots.push(slot) - 1;
  }

  private link(a: number, b: number, n: number) {
    for (let j = 0; j < n; j++) {
      const k = (j + 1) % n;
      this.indices.push(a + j, a + k, b + j, a + k, b + k, b + j);
    }
  }

  private cap(start: number, center: number, n: number, top: boolean) {
    for (let j = 0; j < n; j++) {
      const a = start + j, b = start + (j + 1) % n;
      this.indices.push(center, top ? a : b, top ? b : a);
    }
  }

  loft(ink: string, rings: Ring[], sides = 16, pleats = 0, shade = 1) {
    for (let i = 0; i < rings.length; i++) {
      const [y, w, d, x = 0, z = 0] = rings[i];
      const start = this.slots.length;
      for (let j = 0; j < sides; j++) {
        const a = tau * j / sides;
        const fold = pleats * Math.cos(a * 10 + .08 * i);
        this.dot(ink, x + w * (1 + fold) * Math.sin(a), y, z + d * (1 + fold) * Math.cos(a),
          shade * (.93 + .07 * i / (rings.length - 1) + 1.75 * fold));
      }
      if (i > 0) this.link(start - sides, start, sides);
    }
    for (const top of [true, false]) {
      const [y, , , x = 0, z = 0] = rings[top ? rings.length - 1 : 0];
      const base = this.slots.length - (top ? sides : 1 + rings.length * sides);
      this.cap(base, this.dot(ink, x, y, z, shade), sides, top);
    }
  }

  oval(ink: string, x: number, y: number, z: number, w: number, h: number, d: number, sides = 12) {
    const rings: Ring[] = [];
    const rows = Math.max(5, Math.round(sides * .55));
    for (let i = 0; i <= rows; i++) {
      const a = (i / rows - .5) * 2.94;
      rings.push([y + h * Math.sin(a), w * Math.cos(a), d * Math.cos(a), x, z]);
    }
    this.loft(ink, rings, sides);
  }

  /** Tapered quadratic stroke swept in its local normal plane. */
  stroke(ink: string, a: Point, b: Point, c: Point, radius: number, end = .25, steps = 10, sides = 6) {
    for (let i = 0; i <= steps; i++) {
      const t = i / steps, u = 1 - t;
      const x = a[0]*u*u + b[0]*2*u*t + c[0]*t*t;
      const y = a[1]*u*u + b[1]*2*u*t + c[1]*t*t;
      const z = a[2]*u*u + b[2]*2*u*t + c[2]*t*t;
      const dx = u*(b[0]-a[0]) + t*(c[0]-b[0]);
      const dy = u*(b[1]-a[1]) + t*(c[1]-b[1]);
      const dz = u*(b[2]-a[2]) + t*(c[2]-b[2]);
      const len = Math.hypot(dx, dy, dz), span = Math.hypot(dx, dy);
      const nx = dy / span, ny = -dx / span;
      const r = radius * (end + (1 - end) * Math.sin(Math.PI * t));
      const start = this.slots.length;
      for (let j = 0; j < sides; j++) {
        const p = r * Math.cos(j * tau / sides), q = r * Math.sin(j * tau / sides);
        this.dot(ink, x + nx*p - ny*q*dz/len, y + ny*p + nx*q*dz/len, z - q*span/len, 1);
      }
      if (i) this.link(start - sides, start, sides);
    }
  }

  face(cut: Cut) {
    for (let i = 0; i <= 28; i++) {
      const y = .492 - .48 * Math.cos(.04 + (Math.PI - .08) * i / 28);
      const row = this.slots.length;
      for (let j = 0; j < 44; j++) {
        const a = j * tau / 44;
        const x = width(y, cut) * Math.sin(a);
        const z = Math.cos(a) >= 0 ? faceAt(x, y, cut) : .028 + .43 * latitude(y) * Math.cos(a);
        const blush = Math.exp(-(((Math.abs(x)-.258)/.115)**2 + ((y-.264)/.071)**2));
        this.dot(z > .18 && blush > .37 ? 'cheek' : 'skin', x, y, z, .96 + .04 * Math.sin(a + .9));
      }
      if (i) this.link(row - 44, row, 44);
    }
    this.cap(this.slots.length - 44, this.dot('skin', 0, .972, .028, 1), 44, true);
    this.cap(0, this.dot('skin', 0, .012, .028, .94), 44, false);
  }

  // Conform every facial detail to the cheek, including the outer lash tips.
  lens(ink: string, cut: Cut, x: number, y: number, w: number, h: number, z: number, anchor: number, tilt = 0) {
    const center = this.dot(ink, x, y - anchor, faceAt(x, y, cut) + z + .002, 1);
    const sides = w > .04 ? 20 : 12;
    for (let i = 1; i <= 3; i++) {
      const row = this.slots.length;
      for (let j = 0; j < sides; j++) {
        const a = tau * j / sides, u = i * Math.cos(a) / 3, v = i * Math.sin(a) / 3;
        const px = x + w*u, py = y + h*v + tilt*u;
        this.dot(ink, px, py - anchor, faceAt(px, py, cut) + z + .002 * (1 - u*u - v*v),
          ink === 'iris' ? 1.09 - .5*v : 1);
      }
      if (i === 1) this.cap(row, center, sides, true);
      else for (let j = 0; j < sides; j++) {
        const k = (j + 1) % sides;
        this.indices.push(row - sides + j, row + j, row + k, row - sides + j, row + k, row - sides + k);
      }
    }
  }

  hair(cut: Cut) {
    // A shaped hairline exposes the forehead, drops behind the ears and
    // curls under at the nape. Individual curved locks overlap this crown.
    const short = cut === 'crop', waves = cut === 'waves';
    for (let i = 0; i <= 18; i++) {
      const row = this.slots.length;
      for (let j = 0; j < 48; j++) {
        const a = tau * j / 48, f = Math.cos(a);
        const fringe = THREE.MathUtils.smoothstep(f, .35, .82);
        const arc = (2.72 - 1.46 * fringe - (short ? .2 : 0)) * (1 - i / 18) + .022;
        const r = Math.sin(arc) * (1 + .014 * Math.sin(a * 13 + 2 * arc));
        const y = .505 + .565 * Math.cos(arc);
        this.dot('hair', .518 * r * Math.sin(a), y, -.012 + .505 * r * f,
          .75 + .24 * i/18 + .064 * Math.cos(a * 13 + 2 * arc));
      }
      if (i) this.link(row - 48, row, 48);
    }
    this.cap(this.slots.length - 48, this.dot('hair', 0, 1.071, -.012, 1), 48, true);
    for (let j = -3; j <= 3; j++) {
      const x = j * .123;
      const endX = x + (short ? -.062 : .031) * (1 - Math.abs(j)/4);
      const endY = .59 + .047 * Math.sin(j*2 + (short ? 1 : 0)) + (short ? .06 : 0);
      const z = .49 - .93*x*x;
      this.loft('hair', [[endY,.007,.007,endX,z-.024],[endY+.071,.062,.046,endX,z],
        [.821,.099,.079,x*.92,z-.075],[.947,.081,.062,x*.69,z*.6],
        [1.035,.019,.015,x*.32,.14]], 12);
      this.stroke('streak', [x*.79,.923,z*.82], [x*.97,.835,z+.033],
        [endX+.011,endY+.082,z+.044], .0055, .09);
    }
    for (const s of [-1, 1]) {
      const end = short ? .334 : waves ? -.135 : .129;
      this.loft('hair', [[end,.009,.009,s*.39,.22],[end+.13,.065,.075,s*.44,.204],
        [.55,.089,.138,s*.439,.158],[.743,.1,.137,s*.388,.145],[.91,.053,.095,s*.295,.104]]);
      this.stroke('streak',[s*.417,.74,.276],[s*.505,.43,.324],[s*.41,end+.04,.254],.012,.07);
      if (cut === 'braids') {
        for (let j = 0; j < 5; j++) {
          this.oval('hair', s*(.442+.034*Math.cos(Math.PI*j)), .304-j*.106, -.137+.028*j,
            .128-.008*j, .108, .108-.007*j);
        }
        this.oval('trim',s*.468,-.185,-.019,.082,.03,.082);
        this.oval('hair',s*.46,-.255,-.016,.07,.078,.063);
      } else if (!short) {
        this.loft('hair', [[waves ? -.265 : .049,.021,.013,s*.225,-.36],
          [.16,.241,.152,s*.216,-.249],[.54,.242,.23,s*.244,-.209],
          [.837,.135,.163,s*.207,-.175]], 20, .033);
      }
    }
  }

  finish(): Pattern {
    const position = new Float32Array(this.xyz);
    const index = new Uint16Array(this.indices);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(position, 3));
    g.setIndex(new THREE.BufferAttribute(index, 1));
    g.computeVertexNormals();
    const normal = g.attributes.normal.array as Float32Array;
    return { position, index, normal, slots: new Uint8Array(this.slots), shade: new Float32Array(this.shade),
      uv: new Float32Array(this.uv), inks: this.inks };
  }
}

function latitude(y: number) { return Math.sqrt(Math.max(.0001, 1 - ((y - .492) / .48)**2)); }
function width(y: number, cut: Cut) {
  const jaw = Math.max(0, .352 - y) / .352;
  return (cut === 'crop' ? .468 : cut === 'waves' ? .44 : .456) * latitude(y) * (1 - .17 * jaw ** 1.4);
}
function faceAt(x: number, y: number, cut: Cut) {
  const z = .028 + .43 * latitude(y) * Math.sqrt(Math.max(0, 1 - (x/width(y,cut))**2));
  const nose = .032*Math.exp(-((x/.047)**2 + ((y-.305)/.079)**2));
  const lip = .013*Math.exp(-((x/.138)**2 + ((y-.211)/.065)**2));
  return z + nose + lip;
}

function expression(cut: Cut, joint: 'head'|'eyes'|'lids'|'mouth') {
  const g = new Sculpt();
  const anchor = joint === 'head' ? 0 : joint === 'mouth' ? .208 : .402;
  const stroke = (ink: string, x: number, y: number, mx: number, my: number,
      ex: number, ey: number, z: number, radius: number) => {
    const a = faceAt(x, y, cut) + z, c = faceAt(ex, ey, cut) + z;
    const b = 2 * (faceAt(mx, my, cut) + z) - (a + c) / 2;
    g.stroke(ink, [x, y-anchor, a], [2*mx-(x+ex)/2, 2*my-(y+ey)/2-anchor, b], [ex, ey-anchor, c], radius);
  };
  if (joint === 'mouth') {
    const smile = cut === 'braids' || cut === 'bob';
    if (smile) {
      g.lens('#7b3844', cut, 0, .2, .06, .024, .013, anchor);
      g.lens('#f29887', cut, 0, .191, .041, .012, .019, anchor);
    }
    stroke('#913e45', -.081,.221, 0,smile ? .212 : .205, .079,.224, .024,.007);
    stroke('#ffb49a', -.025,.176, .009,.173, .032,.175, .015,.004);
    return g.finish();
  }
  if (joint === 'head') {
    g.face(cut);
    g.hair(cut);
    g.lens('#ffebce',cut,-.006,.3,.012,.006,.009,0);
    stroke('#cc735a', -.016,.28, 0,.274, .015,.28, .011,.004);
  }
  const low = cut === 'crop';
  const tilt = cut === 'braids' ? -.006 : .013;
  for (const s of [-1, 1]) {
    if (joint === 'head') {
      g.oval('skin',s*.446,.336,.041,.075,.096,.065);
      g.oval('cheek',s*.477,.341,.089,.027,.054,.019);
      g.oval('trim',s*.479,.268,.099,.022,.022,.021,10);
      if (cut === 'waves') {
        g.stroke('trim',[s*.48,.26,.099],[s*.501,.197,.109],[s*.501,.142,.105],.006,1,5);
        g.oval('jewel',s*.501,.137,.105,.024,.041,.023,10);
      }
      if (cut === 'braids') for (let j = 0; j < 3; j++) {
        g.lens('#af6546',cut,s*(.237+j*.028),.258+.017*Math.cos(2*j),.006,.006,.011,0);
      }
      stroke('hair',s*.083,.54, s*.178,low ? .559 : .575, s*.302,.548+tilt, .015, low ? .016 : .011);
    } else if (joint === 'lids') {
      stroke(dark,s*.07,.405,s*.19,.371,s*.314,.411,.018,.012);
      stroke(dark,s*.278,.391,s*.302,.388,s*.327,.403,.018,.007);
    } else {
      const x = .182*s, y = .402;
      const height = low ? .076 : cut === 'braids' ? .097 : .089;
      const lens = (ink: string, dx: number, dy: number, w: number, h: number, z: number, slope = 0) =>
        g.lens(ink,cut,x+dx,y+dy,w,h,z,anchor,slope);
      lens('#fffdf4',0,0,.118,height,.012,s*tilt);
      lens(dark,-s*.005,0,.074,height*.973,.02);
      lens('iris',-s*.005,-.004,.064,height*.88,.026);
      lens('#241934',-s*.005,.01,.04,height*.7,.031);
      lens('jewel',-s*.005,-height*.69,.032,.008,.036);
      lens('#fffffc',-.029,.033,.019,.021,.041);
      lens('#fff9ed',.033,-.024,.009,.011,.041);
      stroke(dark,x-s*.118,y-tilt, x,y+height, x+s*.118,y+tilt, .029,.014);
      stroke(dark,x+s*.084,y+.058+tilt, x+s*.121,y+.033+tilt, x+s*.152,y+.05+tilt, .028,.009);
      stroke('#8f4649',x+s*.115,y-.009+tilt, x+s*.082,y-height*.71+tilt, x+s*.018,y-height, .018,.005);
    }
  }
  return g.finish();
}

function tunic(cut: Cut, hips: boolean) {
  const g = new Sculpt();
  const broad = cut === 'crop', apron = cut === 'braids';
  if (hips) {
    const hem = broad ? -.099 : apron ? -.334 : -.222;
    const w = broad ? .271 : apron ? .354 : .303;
    const d = broad ? .164 : .206;
    g.loft('coat',[[hem,w,d],[hem+.052,w-.01,d-.004],[-.013,.241,.161],
      [.086,.208,.144],[.134,.192,.132]],40,.033);
    g.loft('trim',[[hem+.012,w+.004,d+.004],[hem+.033,w,d+.002]],40,.033);
    g.loft('lining',[[hem+.049,w-.005,d+.003],[hem+.058,w-.005,d]],40,.033);
    g.loft('boot',[[.049,.224,.162],[.059,.227,.164],[.11,.218,.151],[.12,.212,.147]],24);
    g.oval('trim',0,.082,.166,.059,.045,.015);
    g.oval('jewel',0,.083,.18,.027,.027,.013);
    g.loft('glove',[[-.073,.066,.042,.218,.107],[-.048,.084,.057,.218,.107],
      [.048,.079,.051,.218,.107],[.073,.057,.037,.218,.107]]);
    g.oval('lining',.218,.025,.15,.081,.045,.018);
    g.oval('trim',.218,.008,.166,.014,.014,.01,8);
  } else {
    g.loft('skin',[[.127,.093,.083],[.221,.081,.082],[.341,.099,.094]]);
    g.loft('coat',[[-.226,.196,.133],[-.178,.206,.138],[-.114,.18,.129],
      [.028,.206,.15],[.108,.242,.158],[.156,.212,.132],[.195,.111,.109]],28);
    g.loft('cape',[[.074,.263,.178],[.105,.275,.18],[.156,.245,.161],
      [.202,.134,.12],[.23,.103,.104]],32,.02);
    g.loft('trim',[[.071,.267,.182],[.084,.271,.184]],32,.02);
    g.loft(ivory,[[.159,.118,.12],[.197,.132,.121],[.219,.129,.118],
      [.245,.113,.11]],28,.025);
    for (const s of [-1,1]) {
      g.stroke('trim',[s*.113,.158,.139],[s*.088,.034,.184],[s*.026,.037,.16],.009,1,10);
      g.stroke('lining',[s*.123,.07,.142],[s*.079,-.043,.154],[s*.064,-.183,.135],.014,.86);
      g.stroke('trim',[s*.099,.072,.154],[s*.063,-.043,.16],[s*.049,-.179,.141],.005,1);
      g.oval(ivory,s*.05,.111,.168,.052,.034,.021);
    }
    g.oval('trim',0,.108,.183,.045,.054,.024);
    g.oval('jewel',0,.108,.2,.027,.035,.022);
    for (let j = 0; j < 3; j++) g.oval('trim',0,.009-j*.061,.15-j*.008,.012,.012,.011,8);
  }
  return g.finish();
}

function limb(name: string, s: number) {
  const g = new Sculpt();
  switch (name) {
    case 'upper_arm':
      g.loft('coat',[[-.31,.066,.071],[-.196,.085,.084],[-.126,.087,.093],
        [-.065,.105,.114],[.01,.092,.096],[.058,.056,.068],[.076,.022,.028]],20);
      g.loft('trim',[[-.153,.089,.094],[-.134,.093,.098]]);
      g.oval('trim',s*.082,-.064,.049,.022,.041,.031,10);
      break;
    case 'forearm':
      g.loft('coat',[[-.247,.059,.06],[-.157,.067,.074],[-.038,.074,.077],[.033,.064,.069]]);
      g.loft('lining',[[-.258,.07,.073],[-.24,.079,.078],[-.185,.075,.075],[-.165,.069,.074]]);
      g.loft('trim',[[-.247,.08,.081],[-.23,.081,.082]]);
      g.loft(ivory,[[-.276,.065,.063],[-.252,.07,.068]],20,.032);
      break;
    case 'hand':
      g.oval('glove',0,-.046,.001,.058,.083,.057);
      g.oval('skin',-s*.042,-.045,.045,.026,.048,.031,10);
      for (let j = 0; j < 4; j++) {
        g.oval('skin',0,-.101-.011*Math.sin(j),.036-.024*j,.038,.034,.015,8);
      }
      break;
    case 'upper_leg':
      g.loft('lining',[[-.463,.076,.081],[-.387,.087,.088],[-.226,.093,.098],
        [-.117,.118,.127],[.038,.117,.129]],20);
      break;
    case 'shin':
      g.loft('lining',[[-.282,.069,.079],[-.165,.083,.091],[.021,.078,.083]]);
      g.loft('boot',[[-.449,.075,.103,0,.01],[-.351,.079,.087],[-.27,.085,.091],
        [-.149,.096,.107],[-.119,.091,.099]]);
      g.loft('trim',[[-.169,.098,.108],[-.151,.099,.11]]);
      g.loft('glove',[[-.38,.087,.096],[-.344,.086,.093]]);
      g.oval('trim',s*.081,-.364,.04,.014,.021,.019,10);
      break;
    case 'ankle':
      g.loft('#492636',[[-.1,.094,.155,0,.048],[-.093,.101,.164,0,.048],
        [-.065,.103,.166,0,.048],[-.056,.096,.158,0,.048]],24);
      g.loft('boot',[[-.069,.098,.161,0,.047],[-.044,.103,.166,0,.049],
        [-.012,.101,.162,0,.048],[.011,.092,.146,0,.037],[.032,.081,.115,0,.018],
        [.076,.079,.092]],24);
      g.stroke('trim',[-.08,-.013,.135],[0,.048,.137],[.08,-.013,.135],.008,1);
  }
  return g.finish();
}

// Legs, gloves and sleeves have identical tailoring across the four styles.
// Each form has its own face, hairstyle, clothing silhouette and embroidery.
export function sculptWardrobe() {
  const pieces: Wardrobe = {};
  for (const side of ['l', 'r']) {
    for (const name of ['upper_arm','forearm','hand','upper_leg','shin','ankle']) {
      pieces[name+'_'+side] = limb(name, side === 'l' ? -1 : 1);
    }
  }
  for (const cut of ['bob','crop','braids','waves'] as const) {
    for (const name of ['head','eyes','lids','mouth'] as const) pieces[cut+'_'+name] = expression(cut, name);
    pieces[cut+'_chest'] = tunic(cut, false);
    pieces[cut+'_hips'] = tunic(cut, true);
  }
  return pieces;
}
