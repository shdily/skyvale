import { cream, FABRIC, LAMP, STONE, WOOD, type Craft, type Point } from './marketCraft';
import { beacon, brass, Facade, jade, pi, sides, turn, type StreetArt } from './townDetail';
import { GLASSHOUSE as g } from './townPlan';
import { tileTurret } from './townRoofs';
import { pavement, rose } from './townStreets';

const iron='#17515b',copper='#e5a342',sea='#289997';
const shades=['#72d6c8','#379aa8','#5ececd','#3289a1','#67bdc5'];
const eggs=['#74efdc','#ffca64','#ed8eac','#a8a0ee'];

// Each sprout is a folded leaf with a lighter vein, arranged around a nest.
function leaf(c:Craft,x:number,y:number,z:number,a:number,w:number,h:number,r:number,i:number) {
  const p=(u:number,v:number,d:number):Point=>[x+u*Math.cos(a)+d*Math.sin(a),y+v,z-u*Math.sin(a)+d*Math.cos(a)];
  const root=p(0,0,0),mid=p(0,h*.64,r*.38),tip=p(0,h,r);
  for(const s of sides) {
    const side=p(s*w,h*.54,r*.59), hue=(s>0?['#8cbb46','#b3d448','#4daba1']:['#438456','#629538','#207a6e'])[i%3];
    c.panel(hue,FABRIC,root,side,mid);
    c.panel(hue,FABRIC,mid,side,tip);
  }
}

// Hand-painted spots follow the egg's taper. The crown is narrower than
// the base, unlike a stretched sphere. Keep the nests off the visitor aisle.
function nest(art:StreetArt,x:number,z:number,index:number) {
  const {base:c,near:n}=art;
  const palette=eggs[index%eggs.length];
  c.column(iron,x,.68,z,2.51,1.25,STONE);
  c.column(jade,x,1.35,z,2.6,.37,STONE);
  c.column(copper,x,1.59,z,2.66,.21);
  c.column('#523b49',x,1.73,z,2.49,.15);
  for(let i=0;i<13;i++) {
    const a=i*turn/13;
    leaf(c,x+Math.sin(a)*1.2,1.75,z+Math.cos(a)*1.2,a,.47,1.02+.42*Math.sin(2.37*i),1.08,i);
    if(i%2===0)n.jewel(i%4===0?cream:palette,x+2.21*Math.sin(a),2.07,z+2.21*Math.cos(a),.27,.35,.27,LAMP);
  }
  const slices=c.compact?9:12;
  const shell=(i:number,j:number):Point=>{
    const t=pi*(j/7-.5),a=turn*i/slices;
    const r=Math.cos(t)*(1.37-.27*Math.sin(t));
    return [x+r*Math.sin(a),3.49+1.89*Math.sin(t),z+r*Math.cos(a)];
  };
  for(let i=0;i<slices;i++){
    for(let j=0;j<7;j++) {
      const hue=j===2?palette:cream;
      if(j===0)c.panel(hue,LAMP,shell(i,j),shell(i+1,j+1),shell(i,j+1));
      else if(j===6)c.panel(hue,LAMP,shell(i,j),shell(i+1,j),shell(i,j+1));
      else c.panel(hue,LAMP,shell(i,j),shell(i+1,j),shell(i+1,j+1),shell(i,j+1));
    }
    if(i%2===0) {
      const a=turn*i/slices;
      for(const k of [-1,1]) {
        const r=k===1?1.06:1.32;
        const p=(d:number,y:number):Point=>[x+r*Math.sin(a)+d*Math.cos(a),3.82+k*.53+y,z+r*Math.cos(a)-d*Math.sin(a)];
        n.panel(palette,0,p(0,-.24),p(.27,.02),p(0,.35),p(-.27,.02));
      }
    }
    const a=i*turn/slices;
    if(i%3===0)c.jewel(palette,x+Math.sin(a)*2.99,4.76+1.33*Math.sin(a*2.3),z+Math.cos(a)*2.99,.13,.248,.126,LAMP);
  }
}

function vault(art:StreetArt) {
  const {base:c,near:n}=art;
  const panes=12;
  const chord=(a:number,v:number,off=0):Point=>
    [g.x+(17.26+off)*Math.cos(pi*a/panes),9.27+(11.4+off)*Math.sin(pi*a/panes),g.z+v];
  for(let i=0;i<panes;i++) {
    for(let j=0;j<8;j++){
      const z=-16.4+j*4.1,k=(j+1)*4.1-16.4;
      const gap=i>=5&&i<=6 && (j===2||j===5);
      if(!gap){
        c.panel(shades[(i*2+j)%5],LAMP,chord(i,z),chord(i+1,z),chord(i+1,k),chord(i,k));
        if((i+j)%3===1){
          n.panel('#d9ffed',LAMP,chord(i+.07,z+.72,.12),chord(i+.86,z+2.68,.12),
            chord(i+.86,z+2.96,.12),chord(i+.07,z+.96,.12));
        }
      }
      if(!c.compact || j%2===0)n.beam(iron,chord(i,z),chord(i+1,z),.157);
      if(j%2===0)c.beam(iron,chord(i,z,-.26),chord(i+1,z,-.26),.38);
    }
    for(const s of sides) {
      const p=(a:number)=>chord(a,16.79*s,.02);
      c.beam(copper,p(i),p(i+1),.422,0);
      c.beam(iron,chord(i,16.9*s,-.53),chord(i+1,16.9*s,-.53),.403);
      const hub:Point=[g.x,9.5,g.z+16.22*s];
      const end=(a:number)=>chord(a,16.22*s,0);
      c.panel(shades[(i+1)%5],LAMP,hub,end(i),end(i+1));
      if(i>0)n.beam(iron,hub,end(i),.24);
    }
    c.beam(i%2?iron:copper,chord(i,-16.83),chord(i,16.83),i%2?.158:.236,0);
  }
  // A little lantern crowns the ridge. Its open struts repeat the arches below.
  c.column(iron,g.x,20.8,g.z,4.71,.68,STONE);
  c.column(brass,g.x,21.24,g.z,4.8,.19);
  for(let i=0;i<8;i++) {
    const a=i*pi/4;
    c.column(iron,g.x+3.85*Math.sin(a),22.44,g.z+3.85*Math.cos(a),.19,2.48,WOOD);
  }
  c.jewel('#ffdc67',g.x,22.55,g.z,1.1,1.58,1.1,LAMP);
  tileTurret(art,g.x,g.z,23.54,4.99,4.75,jade);
}

// The lower cast-iron bays are visible from both the canal and the
// interior aisle. Place the sprout motif on bevelled enamel insets.
function apron(f:Facade,u:number,index:number) {
  const {base:c,near:n}=f.art;
  const hue=index%2?'#277576':'#245766';
  for(const dir of sides){
    const edge=(s:number,y:number,t:number)=>f.point(u+s*(1.653-.149*t),y,(.445+.112*t)*dir);
    c.panel(hue,WOOD,edge(-1,.51,1),edge(1,.51,1),edge(1,2.173,1),edge(-1,2.173,1));
    for(const s of sides)c.panel(iron,WOOD,edge(s,.375,0),edge(s,.51,1),edge(s,2.173,1),edge(s,2.327,0));
    c.panel(sea,0,edge(-1,.375,0),edge(1,.375,0),edge(1,.51,1),edge(-1,.51,1));
    c.panel(brass,0,edge(-1,2.173,1),edge(1,2.173,1),edge(1,2.327,0),edge(-1,2.327,0));
    f.paint(c,iron,u,1.339,.091,1.682,.561*dir);
    f.diamond(n,copper,u,1.198,.488,.693,.575*dir);
    for(const s of sides) {
      const q=(x:number,y:number,d:number)=>f.point(u+x*s,y,d*dir);
      n.panel(iron,WOOD,q(1.064,.501,.56),q(1.176,.501,.641),
        q(1.176,2.184,.641),q(1.064,2.184,.56));
      n.panel(copper,0,q(1.176,.501,.641),q(1.227,.501,.559),
        q(1.227,2.184,.559),q(1.176,2.184,.641));
      n.panel(s>0?'#91cb72':'#6ca770',FABRIC,q(.027,1.53,.601),q(.32,1.917,.638),
        q(.917,1.96,.612),q(.51,1.637,.64));
      f.ribbon(n,brass,u+.421*s,1.214,u+1.077*s,1.214,.086,.572*dir,0);
    }
  }
}

function panels(art:StreetArt) {
  const {base:c,near:n}=art;
  for(const s of sides) {
    const f=new Facade(art,g.x,g.z+s*16,s===1?0:pi);
    for(const side of sides) {
      f.plank(c,iron,11*side,1.31,12.57,2.62,.88,0,STONE);
      f.plank(c,sea,11*side,7.86,12.59,3.06,.47,0);
      for(let j=0;j<4;j++) {
        const u=side*(4.8+4.11*j);
        f.plank(c,iron,u,4.77,.59,9.54,.92,0);
        f.plank(c,brass,u,1.17,.79,2.34,1.07,0,0);
        f.plank(c,brass,u,6.37,.83,.33,1.11,0,0);
        if(j<3) {
          apron(f,u+side*2.055,j);
          for(const dir of sides) {
            n.beam(copper,f.point(u,2.61,dir*.062),f.point(u+side*4.1,6.42,dir*.062),.121);
            n.beam(copper,f.point(u,6.42,dir*.062),f.point(u+side*4.1,2.61,dir*.062),.121);
          }
          f.arch(c,'#9ce6d1',u+side*2.07,6.77,2.55,1.14,.89,.26,LAMP);
        }else beacon(n,f.point(side*4.88,4.43,.97),.57);
      }
      const vertical=(i:number):Point=>f.point(side*(4.38-4.38*i/7),6.59+2.54*Math.sqrt(i/7),0);
      for(let j=0;j<7;j++) {
        c.panel(iron,WOOD,vertical(j),vertical(j+1),f.point(side*(4.38-4.38*(j+1)/7),9.57),f.point(side*(4.38-4.38*j/7),9.57));
        c.beam(copper,vertical(j),vertical(j+1),.56);
      }
    }
    f.disc(c,iron,0,12.2,4.1,4.1,.84,WOOD,16);
    f.disc(c,brass,0,12.2,3.84,3.84,.91,0,16);
    f.disc(c,jade,0,12.2,3.55,3.55,.96,0,16);
    f.disc(c,cream,0,11.6,1.48,1.92,.99,LAMP);
    for(const side of sides){
      n.panel('#abdf60',LAMP,f.point(0,13.3,1.02),f.point(side*.78,14.41,1.02),
        f.point(side*2.26,14.54,1.02),f.point(side*1.41,13.32,1.02));
      f.diamond(n,brass,side*.72,11.7,.68,.93,1.04);
    }
    const x=g.x+s*17;
    c.box(iron,x,1.23,g.z,.83,2.46,32.6,STONE);
    for(const y of [2.45,6.84,9.28])c.box(y===6.84?copper:iron,x,y,g.z,.81,.43,32.95,WOOD);
    for(let j=-4;j<=4;j++) {
      const z=g.z+4*j;
      c.box(iron,x,4.73,z,.57,9.46,.59,WOOD);
      if(j===4)continue;
      c.panel(shades[(j+7)%5],LAMP,[x,6.84,z],[x,9.17,z],[x,9.17,z+4],[x,6.84,z+4]);
      n.beam(iron,[x,2.53,z],[x,6.73,z+4],.13);
      n.beam(iron,[x,6.73,z],[x,2.53,z+4],.13);
    }
  }
}

export function greenhouse(art:StreetArt) {
  const {base:c}=art;
  vault(art);panels(art);
  pavement(c,'#ddf4ca',g.x,g.z,g.w,g.d,.027);
  pavement(c,'#61a986',g.x,g.z,8,g.d,.031);
  rose(c,g.x,g.z,5.68,'#2d7866',.05);
  for(const s of sides)for(const t of sides) {
    const x=g.x+s*10.7,z=g.z+t*5.32;
    nest(art,x,z,(s===1?2:0)+(t===1?1:0));
    for(let k=-1;k<=1;k++)leaf(c,x+.76*k,1.66,z-2.47*t,k*.63+(t===1?pi:0),.77,3.44+.88*k,.51,k+1);
  }
}
