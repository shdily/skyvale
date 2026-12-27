import { SHOPS, STALLS } from '../render/marketLayout';
import { GLASSHOUSE, TOWN_COVERINGS, TOWN_HOUSES } from '../render/townPlan';
import { ACADEMY, CONSERVATORY, HOUSES, SANCTUM } from '../render/royalParcels';

// Both the street guide and the world terrain use these local metre plans.
// Origins are MARKET and CASTLE, independent of the warp and landmark pins.
export const marketStreets=[
  ['M-176 0H105M0-77V78M-82-77V55M-135-18V39',10],
  ['M-149-49H74V44H-110V-49M-48 42V-48M46-49V44M-39-34H44M-39 33H44M-60 32V-47',5],
] as const;
export const courtStreets=[
  ['M0 120V-111M-157 17H157M-64-150V92M64-150V92M-124 70H124M-119-69H120',9],
  ['M-32-96V-42M32-96V-42M-118-43H-31M30-43H119M-117-93H118',5],
] as const;

export interface Roof {x:number;z:number;w:number;d:number;tile?:string}
export const marketRoofs:Roof[]=[
  ...SHOPS,...TOWN_HOUSES,
  ...TOWN_COVERINGS.map((p,i)=>({...p,tile:p===GLASSHOUSE?'#5fc7bb':i%2?'#a94b43':'#3a6f98'})),
  ...STALLS.map(p=>({...p,w:6,d:4,tile:p.dye})),
];
export const courtRoofs:Roof[]=[
  {...CONSERVATORY,w:35,d:20,tile:'#41b897'},
  {...ACADEMY,tile:'#297a97'}, {...SANCTUM,tile:'#83589c'},
  {x:0,z:-24,w:45,d:45,tile:'#4c679f'}, ...HOUSES,
];
