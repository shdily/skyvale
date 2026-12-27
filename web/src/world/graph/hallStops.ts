import { SUMMIT } from '../render/heroSites';
import { LAKE_AXIS, LAKE_BANK, LAKE_HALL, QUAY_HALL, STORM_HALL } from '../render/strongholdSites';

// A pin marks the room. A warp stops outside, lined up with the entrance.
// This keeps the compass and checkpoints meaningful after a return trip.
export const HALL_STOPS = [
  {
    id:'hall-harbor', hall:'quay', sectorId:'sector-start', name:'逐帆海堡',
    x:QUAY_HALL.x-1.4, z:QUAY_HALL.z, landing:{x:-121,z:QUAY_HALL.z,name:'海堡栈桥'},
    hint:'沿海上栈桥穿过双扇门，登上石阶，在金色花窗下找到航海罗盘。',
  },
  {
    id:'hall-summit-east', hall:'summit', sectorId:'sector-start', name:'双曦山城',
    x:SUMMIT.x+7, z:SUMMIT.z+4, landing:{x:SUMMIT.x,z:SUMMIT.z+19,name:'山城南门'},
    hint:'穿过南门向右走进琥珀厅。隔着中央拱廊，对面是蓝晶厅。',
  },
  {
    id:'hall-orrery', hall:'orrery', sectorId:'sector-arch', name:'星汐天文塔',
    x:LAKE_HALL.x+2.52, z:LAKE_AXIS, landing:{x:LAKE_BANK+1.9,z:LAKE_AXIS,name:'镜湖东岸'},
    hint:'从镜湖东岸走过青灯石桥，进入塔底，寻找星仪。',
  },
  {
    id:'hall-tempest', hall:'tempest', sectorId:'sector-deep', name:'雷庭王城',
    x:STORM_HALL.x, z:STORM_HALL.z-2, landing:{x:STORM_HALL.x,z:-77,name:'雷庭南门'},
    hint:'通过南面的城门，越过前庭，沿紫金地纹走到雷晶前。',
  },
] as const;

export type HallStop = (typeof HALL_STOPS)[number];
export const HALL_REACH = 1.42;

export function hallAt(x:number,z:number):HallStop|undefined {
  // Use interior bounds as well as distance. The rear of the tempest
  // crystal is only a few metres from the opposite side of the wall.
  if(x<-141 && Math.abs(z-QUAY_HALL.z)<5.2 && x>-158.08 &&
      Math.hypot(x-QUAY_HALL.x-QUAY_HALL.table,z-QUAY_HALL.z)<5.62)return HALL_STOPS[0];
  if(Math.abs(x-SUMMIT.x)<13 && Math.abs(z-SUMMIT.z)<8){
    const dx=x-SUMMIT.x,dz=z-SUMMIT.z;
    const along=dx*Math.sin(SUMMIT.yaw)+dz*Math.cos(SUMMIT.yaw);
    const across=dx*Math.cos(SUMMIT.yaw)-dz*Math.sin(SUMMIT.yaw);
    if(Math.abs(across)>4.97 && Math.abs(across)<11.24 && Math.abs(along)<5.62)return HALL_STOPS[1];
  }
  if(Math.abs(x-LAKE_HALL.x)<4 && Math.hypot(x-LAKE_HALL.x,z-LAKE_AXIS)<3.97)return HALL_STOPS[2];
  if(Math.abs(x-STORM_HALL.x)<5.9 && z>-116.1 &&
      Math.hypot(x-STORM_HALL.x,z-STORM_HALL.z-STORM_HALL.table)<5.8)return HALL_STOPS[3];
}
