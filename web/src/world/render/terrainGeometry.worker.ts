import { terrainGrid, terrainMasks, type TerrainRequest } from './terrainGrid';
import { cutDeckHeight, terracedHeight } from './terrainRelief';
import { finishRidge, type RidgeRequest } from './escarpmentGrid';

self.onmessage = ({ data }: MessageEvent<TerrainRequest | RidgeRequest>) => {
  if ('ridge' in data) {
    const ridge = finishRidge(data.terraces);
    self.postMessage(ridge, {transfer: Object.values(ridge).map(array => array.buffer)});
    return;
  }
  const { xs, zs, heights, terraces, decks } = data;
  // Resolve ambiguous float32 samples on this engine, with the same double
  // precision knots and the same terrace order as the synchronous sampler.
  const grid = terrainGrid(xs, zs, heights, (x, z) =>
    cutDeckHeight(x, z, terracedHeight(x, z, terraces), decks));
  const buffers = { ...grid, ...terrainMasks(grid.xyz) };
  self.postMessage(buffers, { transfer: Object.values(buffers).map(array => array.buffer) });
};
