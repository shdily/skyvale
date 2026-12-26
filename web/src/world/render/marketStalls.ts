import { shopSign, stallLamp, counterCloth } from './marketOrnament';
import type { Goods, STALLS } from './marketLayout';
import { Craft, cream, ink, oak, teal, trim, vermilion, FABRIC, LAMP, WOOD, type Point } from './marketCraft';

const silks=['#499ba8','#ee566c','#ffc764','#9355a7','#e57836'];
const fruit=['#ef5336','#fac63e','#99c856'];
const jars=['#629fab',cream,'#c95e48'];
function merchandise(c:Craft,x:number,z:number,f:number,k:number,stock:Goods){
  const base=1.12;
  // A low tray between the two taller displays keeps the merchant visible.
  if(k===1){
    c.box(ink,x,base+.04,z,1.24,.08,.73,WOOD);
    c.box('#af6451',x,base+.09,z,1.08,.039,.61,FABRIC);
    for(const s of [-1,0,1])c.column(s?trim:cream,x+s*.31,base+.162,z+s*.07,.128,s?.107:.176);
    return;
  }
  if(stock==='silk'){
    for(let i=0;i<(k===0?2:3);i++){
      c.box(silks[(k*2+i)%5],x,base+.13+i*.261,z,1.11,.26,.89,FABRIC,0,.05*(i-1));
      c.box(trim,x,base+.13+i*.261,z,.13,.27,.93,FABRIC,0,.05*(i-1));
    }
  }else if(stock==='loaves' || stock==='fruit'){
    c.box('#b67239',x,base+.11,z,1.31,.22,.94,WOOD);
    c.box(ink,x,base+.217,z,1.18,.046,.82,WOOD);
    if(stock==='fruit'){
      for(const s of [-1,1])for(const t of [-1,0,1]) {
        const dx=x+t*.39,dz=z+s*.21;
        c.jewel(fruit[k],dx,base+.32,dz,.24);
        c.panel('#729638',0,[dx,base+.48,dz],[dx,base+.62,dz-.05],[dx+.21,base+.63,dz],[dx+.14,base+.56,dz+.05]);
      }
      if(!c.compact)for(const s of [-1,1])c.jewel(fruit[k],x+s*.21,base+.62,z,.24);
    }else{
      for(const s of [-1,0,1]){
        c.jewel(k===2?'#d7742e':'#ffb851',x+s*.415,base+.36,z,.25,.28,.53);
        if(!c.compact)for(const a of [-1,1])c.box('#ffe299',x+s*.415,base+.581,z+a*.107,.245,.046,.06,0,0,-.28);
      }
    }
  }else if(stock==='pots'){
    for(const s of [-1,1]){
      const px=x+s*.37, h=.43+.14*s;
      c.jewel(jars[k],px,base+h*.52,z,.42,h*.74,.42);
      c.column(jars[k],px,base+h,z,.196,.26);
      c.column(trim,px,base+h+.135,z,.222,.087);
      c.column(ink,px,base+h+.186,z,.154,.025);
    }
  }else if(stock==='bottles'){
    for(const s of [-1,0,1]){
      const px=x+s*.396, h=.49+.076*(s+k), dye=[teal,'#5662ad','#ca6d36'][k];
      c.column(dye,px,base+h*.5,z,.185,h);
      c.column(dye,px,base+h,z,.09,.39);
      c.column(trim,px,base+h+.21,z,.104,.097);
      c.column(cream,px,base+h*.49,z,.195,.19);
    }
  }else{
    c.column('#a65939',x,base+.24,z,.398,.48,WOOD);
    c.column(trim,x,base+.46,z,.429,.115);
    for(let i=0;i<(c.compact?5:8);i++){
      const px=x+Math.cos(i*2.4)*.41, pz=z+Math.sin(i*2.4)*.39;
      const y=base+.83+.11*(i%3);
      c.beam('#568539',[x,base+.42,z],[px,y,pz],.069);
      c.jewel('#71ab36',px,y-.19,pz,.25,.18,.29);
      const tint=([['#ffa5c7','#e5445e'],['#fff5d5','#febc3f'],['#a877e1','#ff8fd6']][k])[i%2];
      const tip=(a:number,r:number,dy:number):Point=>[px+r*Math.cos(a),y+r*Math.sin(a)+dy*.51,pz+f*(dy-r*.4*Math.sin(a))];
      for(let j=0;j<6;j++){
        const a=i+j*Math.PI/3;
        c.panel(tint,FABRIC,tip(a,.012,0),tip(a+.55,.151,.09),tip(a,.238,.121),tip(a-.55,.151,.09));
      }
      c.panel('#ffde42',LAMP,tip(0,.095,.065),tip(1.57,.095,.065),tip(3.14,.095,.065),tip(4.71,.095,.065));
    }
  }
}

export function stall(c:Craft,cart:typeof STALLS[number]){
  const {x,z,dye,stock}=cart;
  shopSign(c,cart);
  const f=z<0?1:-1;
  for(const s of [-1,1]){
    for(const a of [-1,1]){
      const px=x+s*2.87,pz=z+a*1.87;
      c.box(oak,px,1.865,pz,.27,3.73,.27,WOOD);
      c.box(trim,px,.37,pz,.31,.19,.31);
      c.box(ink,px,3.26,pz,.31,.22,.31,WOOD);
      if(!c.compact)c.beam(oak,[px,2.77,pz],[px-s*.91,3.54,pz],.14);
    }
    c.beam(ink,[x+s*2.87,3.73,z-2.13],[x+s*2.87,4.57,z],.16);
    c.beam(ink,[x+s*2.87,3.73,z+2.13],[x+s*2.87,4.57,z],.16);
    c.box(oak,x,3.62,z+s*1.87,6.52,.193,.188,WOOD);
    for(let j=-3;j<=3;j++){
      const a=x+(j-.5)*.98,b=a+.98, end=z+s*2.67, mid=z+s*1.54;
      const hue=j%2===0?dye:cream;
      c.panel(hue,FABRIC,[a,4.62,z],[b,4.62,z],[b,3.85,mid],[a,3.85,mid]);
      c.panel(hue,FABRIC,[a,3.85,mid],[b,3.85,mid],[b,3.62,end],[a,3.62,end]);
      c.panel(hue,FABRIC,[a,3.62,end],[b,3.62,end],[b,3.31,end],[a,3.31,end]);
      c.pennant(hue,[a,3.31,end],[b,3.31,end],[a+.49,3.06,end]);
    }
    c.panel(dye,FABRIC,[x+s*3.42,4.6,z],[x+s*3.42,3.615,z+2.57],[x+s*3.42,3.615,z-2.57]);
    stallLamp(c,x+s*2.36,z+f*1.875);
  }
  c.box(ink,x,4.62,z,6.94,.153,.16,WOOD);
  const counter=z+1.16*f;
  c.box(oak,x,.542,counter,5.08,1.01,1,WOOD);
  c.box('#bc7842',x,1.026,counter,5.28,.183,1.162,WOOD);
  c.box(ink,x,.15,counter,5.16,.187,1.09,WOOD);
  for(let i=-1;i<=1;i++){
    const dx=x+1.57*i;
    counterCloth(c,dx,counter,f,dye,i?cream:vermilion);
    merchandise(c,dx,counter,f,i+1,stock);
  }
}
