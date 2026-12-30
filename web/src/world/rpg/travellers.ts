import { palettes } from '../nodes/art/travellers.bind.json';

/** Visual identity only. Movement, collision, teams and saves never depend on an outfit. */
export const TRAVELLERS = [
  {
    id: 'rowan', name: '岚音', role: '逐风信使', detail: '红斗篷 · 星芒发夹',
    ...palettes.rowan,
  },
  {
    id: 'reef', name: '潮屿', role: '潮汐领航员', detail: '护目镜 · 领航罗盘',
    ...palettes.reef,
  },
  {
    id: 'clover', name: '谷芽', role: '林间采集师', detail: '双花辫 · 雏菊杖',
    ...palettes.clover,
  },
  {
    id: 'dusk', name: '星澈', role: '夜空绘师', detail: '高马尾 · 星月双刃',
    ...palettes.dusk,
  },
  {
    id: 'alder', name: '森羽', role: '青藤游侠', detail: '藤编长弓 · 肩上翠叶龙',
    ...palettes.alder,
  },
] as const;

export type Traveller = typeof TRAVELLERS[number];
export type TravellerId = Traveller['id'];
export const DEFAULT_TRAVELLER_ID: TravellerId = 'rowan';
export const travellerById = (id: unknown): Traveller => TRAVELLERS.find(t => t.id === id) ?? TRAVELLERS[0];
