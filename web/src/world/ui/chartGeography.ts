import { EXPEDITION_PLACES } from '../graph/expeditionLayout';
import { SKY_STOPS } from '../graph/skyTrail';
import { CITY_WARP } from '../graph/windReach';
import { FRONTIER_SITES, INNER_BOUNDS } from '../graph/outerRanges';
import { WORLD_SECTORS } from '../graph/worldContent';
import { weatherAt } from '../render/regionalSky';
import { RIDGE_HIKE } from '../rpg/ridgeHike';

const westIsles = new Set(FRONTIER_SITES.filter(site => site.shore).map(site => site.id));
const southTrail = new Set(EXPEDITION_PLACES.map(site => site.id));
const ridge = RIDGE_HIKE[RIDGE_HIKE.length - 1];

/** Use the landmark's world position, never the label position or its safe approach. */
export function chartRegion(site: { id: string; sectorId: string; x: number; z: number }): string {
  const { id, sectorId, x, z } = site;
  // Overlapping x/z footprints have different weather and travel rules.
  // Use the island's altitude before consulting ground climate.
  const sky = SKY_STOPS.find(stop => stop.id === id);
  if (sky) return '高空群岛 · '+sky.y+' 米';
  if (id === CITY_WARP.id) return '银叶林海 · 地表风桥';
  if (westIsles.has(id)) return '西海群岛';
  if (southTrail.has(id)) return '南境步道';
  if (RIDGE_HIKE.some(stop => stop !== ridge && stop.x === x && stop.z === z)) return ridge.name;
  if (id === 'hall-orrery') return '镜湖';
  const local = weatherAt(x, z);
  if (local.weight > 0) return local.name;
  const sector = WORLD_SECTORS.find(area => area.id === sectorId)?.name ?? '';
  if (z < INNER_BOUNDS.minZ) return sector + '北境';
  if (z > INNER_BOUNDS.maxZ) return sector + '南境';
  if (x < INNER_BOUNDS.minX) return sector + '西境';
  if (x > INNER_BOUNDS.maxX) return sector + '东境';
  return sector;
}
