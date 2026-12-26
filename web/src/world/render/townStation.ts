import { cream, ink, lamp, oak, trim, FABRIC, LAMP, STONE, WOOD, type Point } from './marketCraft';
import { barrel, beacon, brass, cherry, crate, Facade, jade, navy, pi, post, sides, type StreetArt } from './townDetail';
import { COACH, INN } from './townPlan';
import { roof, tileTurret } from './townRoofs';
import { pavement, rose } from './townStreets';

function postHall(art:StreetArt) {
  const {base:c,near:n}=art;
  const {x,z,w,d,h}=INN;
  pavement(c,'#d9a368',x,z,w,d,.033,WOOD);
  pavement(c,cherry,x,z+2.8,6.15,18,.043,FABRIC);
  for(const side of sides)pavement(c,trim,x+side*2.77,z+2.8,.14,18,.049);
  rose(c,x,z,2.72,jade,.059);
  c.box('#e2ba88',x,h/2,z-d/2,w,h,.87,STONE);
  const wall=new Facade(art,x,z-d/2+.44,0);
  const back=new Facade(art,x,z-d/2-.44,pi);
  for(const s of sides) {
    wall.door(s*7.28,jade);
    wall.banner(s*4.76,h-.61,1.64,4.31,cherry,.13);
    for(const i of [2.5,7.68])back.window(i*s,1.52,2.32,3.34,oak,'slat');
    for(const f of [wall,back])f.paint(c,ink,s*5.92,3.3,.27,6.62,.046);
    const u=x+s*w/2;
    c.box('#e2ba88',u,h/2,z,.77,h,d,STONE);
    for(const a of sides) {
      const face=new Facade(art,u+a*.392,z,a*pi/2);
      for(let i=-2;i<=2;i++){
        face.window(i*4.41,1.33,2.31,3.48,jade,'curve');
        if(i!==2)face.paint(c,ink,i*4.41+2.2,3.24,.27,6.49,.043);
      }
    }
    for(const end of sides)c.box(ink,u,h/2,z+end*d/2,1.01,h,1.09,WOOD);
    c.box('#f4d8a8',x+s*7.26,h/2,z+d/2,7.32,h,.92,STONE);
    const front=new Facade(art,x,z+d/2+.46,0);
    front.window(s*7.32,1.08,3.16,3.84,cherry,'curve',true);
    const inside=new Facade(art,x,z+d/2-.46,pi);
    inside.window(s*7.32,1.08,3.16,3.84,cherry,'curve');
    post(c,x+s*3.83,z+d/2,h,.511,navy);
    const p=x+s*6.28;
    if(s<0){
      crate(c,p,.034,z-.76,3.31,1.63,1.15);
      crate(n,p+.65,1.2,z-.92,1.48,1.22,1.07);
      barrel(c,p-.94,.034,z+1.05,.815,1.43,oak);
      barrel(c,p+1.06,.034,z+1.02,.813,1.43,oak);
    }else{
      c.column(oak,p,1.18,z,1.18,.26,WOOD);
      c.taper(ink,p,.58,z,.416,1.17,WOOD);
      for(const k of sides) {
        c.column(ink,p+.16,.39,z+1.65*k,.46,.78,WOOD);
        n.column(cream,p+.67*k,1.52,z,.189,.387);
        n.column('#6e332d',p+.67*k,1.719,z,.145,.022);
      }
      n.column('#488d84',p,1.553,z,.355,.469);
      n.taper('#488d84',p,1.876,z,.311,.298);
      n.jewel(trim,p,2.038,z,.134);
    }
  }
  // The desk, cubbyholes and red seals retain their read at character scale.
  wall.plank(c,ink,0,3.74,7.99,4.47,.21,.122);
  for(let i=-3;i<=3;i++)for(let j=0;j<4;j++) {
    const u=i*1.12,v=2.12+j*1.09;
    wall.paint(c,'#9e5533',u,v,.971,.98,.24);
    if((i+j)%2===0) {
      wall.paint(n,cream,u,v,.85,.55,.265,0);
      for(const s of sides)wall.ribbon(n,oak,u,v-.048,u+s*.39,v+.25,.037,.281);
      wall.disc(n,cherry,u,v-.04,.088,.094,.3,0,6);
    } else wall.diamond(n,brass,u,v,.18,.24,.281);
  }
  c.box('#98402b',x,.75,z-8.4,9.81,1.47,2.27,WOOD);
  c.box(ink,x,1.55,z-8.4,9.97,.24,2.42,WOOD);
  for(const s of sides){
    c.box(navy,x+s*3.96,1.84,z-8.57,1.29,.316,1.43,FABRIC);
    n.box(cream,x+s*3.99,2.052,z-8.53,1.14,.126,1.29,FABRIC,0,.25);
  }
  c.taper(brass,x,1.94,z-8.22,.428,.54);
  c.jewel(trim,x,2.24,z-8.22,.171);
  c.column(ink,x,h-.85,z,.087,1.79,WOOD);
  for(const s of sides)beacon(c,[x+.73*s,5.13,z],.51);
  c.box(ink,x,5.67,z,1.82,.172,.181,WOOD);
}

function innRoof(art:StreetArt) {
  const {base:c,near:n}=art;
  const {x,z,w,d,h}=INN;
  c.box(ink,x,6.43,z,w+1.48,.44,d+1.53,WOOD);
  c.box('#f8da9f',x,9.82,z,w+1.04,6.67,d+1.21);
  for(const y of [6.81,12.77]) {
    c.box(oak,x,y,z,w+1.65,.355,d+1.76,WOOD);
    c.box(brass,x,y-.236,z,w+1.68,.133,d+1.81);
  }
  for(let edge=0;edge<4;edge++){
    const a=edge*pi/2,len=edge%2?d+1.21:w+1.04,run=edge%2?w+1.04:d+1.21;
    const f=new Facade(art,x+Math.sin(a)*run/2,z+Math.cos(a)*run/2,a);
    for(let i=-2;i<=2;i++) {
      const u=i*len/5;
      for(const s of sides) {
        const px=u+s*len/10;
        if(i===2||s===-1)f.paint(c,ink,px,9.91,.261,6.12,.062);
        f.ribbon(n,oak,px,10.95,px-s*.985,12.74,.18,.078);
      }
      if(edge!==0||Math.abs(i)===2)f.window(u,7.62,2.24,3.42,cherry,'slat',edge%2===0);
    }
  }
  roof(art,x,z,13.016,w+3.19,d+3.41,6.91,'#c84057','gambrel',true);
  roof(art,x,z+8.11,12.86,11.91,11.16,5.82,cherry,'cross');
  for(const s of sides){
    const a=x+s*8.44;
    c.column('#f4c689',a,14.18,z+9.33,2.47,5.43,STONE);
    c.column(ink,a,16.61,z+9.33,2.69,.522,WOOD);
    tileTurret(art,a,z+9.33,16.72,3.38,6.93,jade);
    const f=new Facade(art,a,z+11.62,0);
    f.arch(c,navy,0,13.67,1.24,1.74,.656,.023);
    f.arch(c,lamp,0,13.84,.85,1.59,.481,.066,LAMP);
  }
  const g=new Facade(art,x,z+13.491,0);
  g.disc(c,brass,0,14.48,1.48,1.48,.007);
  g.disc(c,lamp,0,14.48,1.27,1.27,.044,LAMP);
  for(const s of sides)g.ribbon(n,ink,s*.94,13.61,-s*.94,15.35,.148,.076);
  const f=new Facade(art,x,z+12,0);
  f.plank(c,oak,0,5.71,8.77,1.88,3.91,.93);
  f.awning(8.87,h-.127,cherry,3.22);
  for(const s of sides){
    f.banner(s*5.08,h+5.53,1.48,5.12,jade,.78);
    beacon(c,f.point(s*3.42,5.17,2.93),.426);
  }
  // A winged letter in relief over the inn, visible from the landing point.
  f.disc(c,brass,0,9.81,2.68,2.68,.88);
  f.disc(c,navy,0,9.81,2.48,2.48,.93);
  for(const side of sides)for(let i=0;i<3;i++) {
    const p=(u:number,y:number)=>f.point(u*side,y,1.06);
    c.panel(cream,LAMP,p(1.01,10.41-i*.41),p(4.18-.41*i,11.34-i*.68),
      p(3.69-.39*i,10.81-i*.68),p(1,10.04-i*.41));
  }
  f.paint(c,'#fff1b3',0,9.79,3.15,2.14,1.081,LAMP);
  for(const side of sides)f.ribbon(c,oak,0,9.46,1.55*side,10.79,.12,1.11);
  f.disc(c,cherry,0,9.51,.442,.444,1.141);
  f.diamond(c,trim,0,9.52,.44,.56,1.172,LAMP);
}

export function inn(art:StreetArt) {
  postHall(art);
  innRoof(art);
}

// Open shed with scissor trusses, used by the mail coach and the cider press.
export function shed(art:StreetArt,lot:typeof COACH,color:string) {
  const {base:c,near:n}=art;
  const {x,z,w,d,h}=lot;
  c.box('#ba8356',x,h/2,z+d/2,w,h,.79,WOOD);
  for(const side of sides) {
    const a=x+side*w/2;
    for(const sign of sides){
      const b=z+sign*d/2;
      post(c,a,b,h,.515);
      c.beam(oak,[a,h-1.39,b],[a-side*1.83,h,b],.296);
      n.beam(ink,[a,h-1.39,b],[a,h,b-sign*1.87],.216);
    }
    c.box(oak,a,h,z,.454,.434,d+.87,WOOD);
    for(const s of sides){
      const wall=new Facade(art,x,z+d/2+s*.397,s>0?0:pi);
      wall.window(side*w*.324,2.19,3.27,3.29,navy,'curve');
      wall.paint(c,ink,side*w*.235,3.5,.316,7,.078);
    }
  }
  for(const side of [-1,0,1]){
    const b=z+side*d/2;
    c.box(ink,x,h,b,w+1.28,.46,.42,WOOD);
    for(const s of sides) {
      c.beam(oak,[x+s*w/2,h,b],[x,h+4.71,b],.354);
      n.beam(ink,[x+s*w*.25,h,b],[x,h+4.71,b],.218);
    }
  }
  roof(art,x,z,h+.167,w+2.71,d+2.87,5.39,color,'cross');
}

function wagon(art:StreetArt,x:number,z:number) {
  const {base:c,near:n}=art;
  c.box(navy,x,1.06,z,5.79,.51,3.77,WOOD);
  c.box(cherry,x,1.89,z,5.46,1.32,3.59,WOOD);
  c.box(brass,x,2.51,z,5.66,.166,3.82);
  for(let i=-3;i<=3;i++) {
    const u=x+.781*i;
    const p=(s:number,t:number):Point=>[u+s*.391,2.6+1.021*Math.cos(t*pi/8),z+1.82*Math.sin(t*pi/8)];
    for(let t=-4;t<4;t++) {
      c.panel(i%2?cream:'#ce643c',FABRIC,p(-1,t),p(1,t),p(1,t+1),p(-1,t+1));
      if(Math.abs(i)===3)c.beam(ink,p(Math.sign(i),t),p(Math.sign(i),t+1),.102);
    }
  }
  for(const s of sides)for(const t of sides){
    const a=x+s*1.992,b=z+t*2.015;
    c.ring(ink,a,1.06,b,1.02);
    c.column(brass,a,1.06,b,.342,.422,0,pi/2,0);
    for(let i=0;i<4;i++){
      const p=(r:number):Point=>[a+r*Math.sin(i*pi/4),1.06+r*Math.cos(i*pi/4),b];
      n.beam(brass,p(-1),p(1),.118);
    }
  }
}

export function stable(art:StreetArt) {
  const {base:c,near:n}=art;
  const {x,z}=COACH;
  shed(art,COACH,'#1b8b93');
  const f=new Facade(art,x,z-10.241,pi);
  f.disc(c,brass,0,8.37,1.71,1.71,.002);
  f.disc(c,navy,0,8.37,1.52,1.52,.031);
  for(let i=0;i<3;i++)f.ribbon(c,cream,-.86,8.37,.96,8.37+(i-1)*.98,.192,.061,LAMP);
  for(const s of sides)f.banner(s*8.82,8.85,2.09,5.23,cherry,-1.18);
  wagon(art,x+5.5,z+2);
  const u=x-5.2,v=z-2;
  // Draft bird with a high crest, leather harness, saddlebags and a feed box.
  c.jewel('#c57132',u,2.38,v,1.87,1.48,2.18);
  c.jewel('#ffd47d',u,2.11,v-.76,1.51,1.23,1.56);
  c.jewel('#ee9d32',u,3.53,v-1.32,1.23,1.13,1.227);
  c.jewel('#c35324',u,3.22,v-2.36,.69,.346,.57);
  for(let i=-1;i<=1;i++)c.jewel('#bb4244',u+i*.454,4.49-.17*Math.abs(i),v-.88,.33,.746,.321);
  for(const s of sides){
    c.beam('#9d5141',[u+s*.55,.152,v],[u+s*.51,1.67,v],.292);
    c.jewel(oak,u+s*.55,.246,v-.256,.517,.28,.81);
    c.jewel('#a65134',u+s*1.61,2.48,v+.35,.716,.928,1.476);
    n.jewel('#fff5d8',u+s*.57,3.67,v-2.19,.321,.355,.198,LAMP);
    n.jewel(ink,u+s*.59,3.67,v-2.36,.203,.281,.108);
    n.jewel(cream,u+s*.545,3.757,v-2.436,.08,.094,.058,LAMP);
    c.jewel('#764338',u+s*.39,2.78,v+1.59,.65,.52,1.06);
    c.box(cherry,u+s*1.63,2.41,v+.96,1.23,1.26,1.146,FABRIC);
    n.box(ink,u+s*1.63,2.448,v+1.542,.238,1.273,.142,WOOD);
    n.jewel(brass,u+s*1.63,2.46,v+1.66,.176);
  }
  c.ring(navy,u,2.947,v-1.089,1.261,0,pi/2);
  c.jewel(brass,u,2.871,v-2.32,.31);
  crate(n,u-2.31,.01,v-2.8,1.45,1.41,.892);
  for(let i=-2;i<=2;i++)n.jewel('#f6c146',u-2.31+i*.243,1.064,v-2.86,.261,.338,.372);
}
